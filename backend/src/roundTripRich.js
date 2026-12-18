import { randomUUID } from 'node:crypto';
import { bytesDigest, docxRaster } from './docxSafePackage.js';
import { fieldDigest, projectGeneratedWordField, renderWordBlocks, wordAtoms } from './docxRichFields.js';
import { collectRichRefs, loadRichContext, prepareRichText } from './richRefs.js';
import { cleanRichText } from './sanitize.js';
import { fieldReview } from './roundTripReview.js';
import { decodeEntities } from './richText.js';

export const RICH_ROUNDTRIP_VERSION = 1;
const sourceAtomCount = (html) => [...String(html ?? '').matchAll(/<img\b|<a\b[^>]*data-(?:item|doc)-id=/gi)].length;
export const containsRetainedRich = (html) =>
  sourceAtomCount(html) > 0 || /<(?:table|ul|ol|blockquote|caption|hr)\b|<a\b[^>]*\bhref=/i.test(String(html ?? ''));

// Read only the already-sanitized server attributes, once per occurrence.
// Never take a file id or replacement text from a returned drawing.
function imageAttributes(html) {
  return [...String(html ?? '').matchAll(/<img\b[^>]*>/gi)].map(([tag]) => {
    const attrs = {};
    for (const [, key, value] of tag.matchAll(/\s(data-file-id|alt|width|height)="([^"]*)"/gi))
      attrs[key.toLowerCase()] = decodeEntities(value);
    return attrs;
  });
}

const restoredImage = (slot, escape) =>
  `<img data-file-id="${escape(slot.fileId)}" width="${escape(slot.width)}" height="${escape(slot.height)}"` +
  (slot.alt != null ? ` alt="${escape(slot.alt)}"` : '') +
  '>';

/** Only wraps material already admitted by the renderer's read and label scope. */
export function exportRichWordField({ sourceHtml, description, media, render, wrap }) {
  const requested = sourceAtomCount(sourceHtml);
  const sourceImages = imageAttributes(sourceHtml);
  let imageIndex = 0;
  const slots = new Map();
  let complete =
    !description.truncated && !/<(?:ul|ol|blockquote|caption|hr)\b|<a\b[^>]*\bhref=/i.test(sourceHtml ?? '');
  const previous = media.wrapRichRun;
  media.wrapRichRun = (value, xml) => {
    const token = randomUUID();
    if (value.image) {
      const { image } = value;
      const attributes = sourceImages[imageIndex++];
      if (attributes?.['data-file-id'] !== image.fileId) complete = false;
      if (!image.fileId || !docxRaster(image.data)) {
        complete = false;
        return xml;
      }
      slots.set(token, {
        token,
        kind: 'image',
        fileId: image.fileId,
        ext: image.ext,
        digest: bytesDigest(image.data),
        width: attributes?.width || Math.round(image.cx),
        height: attributes?.height || Math.round(image.cy),
        ...(attributes?.alt != null ? { alt: attributes.alt } : {}),
      });
    } else {
      const link = value.link;
      if (link.kind === 'item') slots.set(token, { token, kind: 'item', id: link.id });
      else if (link.kind === 'doc') slots.set(token, { token, kind: 'doc', id: link.docId, nodeId: link.nodeId });
      else return xml;
    }
    return wrap(token, xml);
  };
  let xml;
  try {
    xml = render();
  } finally {
    media.wrapRichRun = previous;
  }
  const images = new Map(media.list.map(({ rid, img }) => [rid, img]));
  const projected = projectGeneratedWordField(xml, (rid) => {
    const img = images.get(rid);
    return img ? { ext: img.ext, digest: bytesDigest(img.data) } : null;
  });
  const atoms = wordAtoms(projected.blocks);
  complete &&= !projected.unsupported && atoms.length === slots.size && atoms.length === requested;
  return {
    xml,
    rich: {
      version: RICH_ROUNDTRIP_VERSION,
      digest: fieldDigest(projected.blocks),
      review: fieldReview(projected.blocks),
      ...(typeof sourceHtml === 'string' ? { sourceDigest: bytesDigest(Buffer.from(sourceHtml)) } : {}),
      complete,
      atoms: atoms.map(({ token, display }) => ({
        ...slots.get(token),
        token,
        displayDigest: bytesDigest(Buffer.from(display)),
      })),
    },
  };
}

// Only a category can leave the server. Do not expose file IDs, display
// labels, tokens, hashes or replacement bytes from a failed proof.
export function richMismatch(entry, manifest) {
  const incoming = new Map(entry.atoms.map((atom) => [atom.token, atom]));
  const known = new Set(manifest.atoms.map((slot) => slot.token));
  const issues = new Set();
  for (const slot of manifest.atoms) {
    const atom = incoming.get(slot.token);
    if (slot.kind === 'image') {
      if (!atom?.image) issues.add('ROUNDTRIP_IMAGE_MISSING');
      else if (slot.digest !== atom.image.digest || slot.ext !== atom.image.ext) issues.add('ROUNDTRIP_IMAGE_CHANGED');
    } else if (!atom || atom.image || bytesDigest(Buffer.from(atom.display)) !== slot.displayDigest)
      issues.add('ROUNDTRIP_REFERENCE_CHANGED');
  }
  if (entry.atoms.some((atom) => atom.image && !known.has(atom.token))) issues.add('ROUNDTRIP_IMAGE_EXTRA');
  return [...issues];
}

export function verifyRoundTripField(entry, manifest) {
  if (!entry || manifest?.version !== RICH_ROUNDTRIP_VERSION) return 'ROUNDTRIP_RICH_UNVERIFIED';
  if (!Array.isArray(manifest.atoms) || !Array.isArray(entry.atoms) || !manifest.digest)
    return 'ROUNDTRIP_RICH_UNVERIFIED';
  if (!manifest.complete) return 'ROUNDTRIP_RICH_UNAVAILABLE';
  if (entry.unsupported) return 'ROUNDTRIP_RICH_ATOM_MISMATCH';
  const expected = new Map(manifest.atoms.map((atom) => [atom.token, atom]));
  if (expected.size !== manifest.atoms.length) return 'ROUNDTRIP_RICH_UNVERIFIED';
  const seen = new Set();
  if (entry.atoms.length !== expected.size) return 'ROUNDTRIP_RICH_ATOM_MISMATCH';
  for (const atom of entry.atoms) {
    const slot = expected.get(atom.token);
    if (!slot || seen.has(atom.token)) return 'ROUNDTRIP_RICH_ATOM_MISMATCH';
    seen.add(atom.token);
    if (slot.kind === 'image') {
      if (
        atom.image?.ext !== slot.ext ||
        atom.image?.digest !== slot.digest ||
        bytesDigest(Buffer.from(atom.display)) !== slot.displayDigest
      )
        return 'ROUNDTRIP_RICH_ATOM_MISMATCH';
    } else if (atom.image || bytesDigest(Buffer.from(atom.display)) !== slot.displayDigest)
      return 'ROUNDTRIP_RICH_ATOM_MISMATCH';
  }
  return null;
}

export async function restoreRoundTripField(db, pid, entry, manifest, { perms, clearanceLevel }) {
  const denied = () =>
    Object.assign(new Error('Bir zengin içerik dayanağı artık doğrulanamıyor.'), {
      code: 'ROUNDTRIP_RICH_UNAVAILABLE',
      status: 409,
    });
  const reason = verifyRoundTripField(entry, manifest);
  if (reason) throw Object.assign(denied(), { code: reason });
  const slots = new Map(manifest.atoms.map((atom) => [atom.token, atom]));
  const labels = new Map();
  const placeholders = renderWordBlocks(entry.blocks, (run, escape) => {
    const slot = slots.get(run.token);
    if (slot.kind === 'image') return restoredImage(slot, escape);
    if (slot.kind === 'item') return `<a data-item-id="${escape(slot.id)}">[ref]</a>`;
    return `<a data-doc-id="${escape(slot.id)}"${slot.nodeId ? ` data-node-id="${escape(slot.nodeId)}"` : ''}>[ref]</a>`;
  });
  const ctx = await loadRichContext(db, pid, collectRichRefs(placeholders), perms);
  for (const slot of slots.values()) {
    if (slot.kind === 'image') {
      const data = ctx.files?.get(slot.fileId)?.data;
      if (!data || bytesDigest(data) !== slot.digest) throw denied();
    } else if (slot.kind === 'item') {
      const item = ctx.refs.items.get(slot.id);
      if (!item) throw denied();
      labels.set(slot.token, item.code);
    } else {
      const doc = ctx.refs.docs.get(slot.id);
      const node = slot.nodeId && ctx.refs.nodes.get(slot.nodeId);
      if (!doc || (slot.nodeId && node?.documentId !== doc.id)) throw denied();
      labels.set(slot.token, doc.code);
    }
  }
  const html = cleanRichText(
    renderWordBlocks(entry.blocks, (run, escape) => {
      const slot = slots.get(run.token);
      if (slot.kind === 'image') return restoredImage(slot, escape);
      const label = escape(labels.get(slot.token));
      if (slot.kind === 'item') return `<a data-item-id="${escape(slot.id)}">${label}</a>`;
      return `<a data-doc-id="${escape(slot.id)}"${slot.nodeId ? ` data-node-id="${escape(slot.nodeId)}"` : ''}>${label}</a>`;
    }),
  );
  try {
    return await prepareRichText(db, pid, html, { perms, clearanceLevel });
  } catch {
    throw denied();
  }
}
