import { paragraphText } from './docxTemplate.js';
import { purposeCatalog } from './purposeCatalog.js';

// Only inspect the packaged template, after native form extraction and before
// substitution. In particular, never scan user text for template placeholders.
// Skip the intact reference table in TDK 14B as a unit. Its cells are not
// body paragraphs, even when they use the same Normal style as stock prose.
const bodyParts = /<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl>|<w:p\b[^>]*?(?:\/>|>[\s\S]*?<\/w:p>)/g;
const styleOf = (p) => /<w:pStyle\b[^>]*\bw:val="([^"]+)"/.exec(p)?.[1];
// TDK 38 keeps the numeric Word style IDs from its original template.
const depthOf = (style) => {
  if (style === '1070' || style === '1071') return Number(style) - 1069;
  return Number(/^Heading([1-9])$/.exec(style)?.[1]);
};
const slot = '<w:p><w:r><w:t>{{belge_bilgisi}}</w:t></w:r></w:p>';

async function capture(blocks, key) {
  const parts = [];
  await blocks[key]((part) => {
    if (part) parts.push(part);
  });
  blocks[key] = async (write) => {
    for (const part of parts) await write(part);
  };
  return parts;
}

// A caption must not outlive its table. Keep the enclosing TOC field runs
// intact when dropping a cached hyperlink to an omitted table or figure.
async function pruneCaptions(xml, blocks, plan) {
  const omitted = new Set();
  const anchors = new Set();
  let caption;
  for (const [p] of xml.matchAll(bodyParts)) {
    if (p.startsWith('<w:tbl')) {
      caption = null;
      continue;
    }
    if (['Caption', '1249'].includes(styleOf(p))) {
      caption = p;
      continue;
    }
    if (!caption) continue;
    const text = paragraphText(p).trim();
    if (!text) continue;
    const key = /^\{\{(tdk[\w.]+)\}\}$/.exec(text)?.[1];
    if (key && blocks[key]) {
      const parts = await capture(blocks, key);
      if (plan) plan[key] = parts.length > 0;
      const present = key === 'tdk16.yapi' ? parts.length : parts.some((part) => /<w:tbl\b/.test(part));
      if (!present) {
        omitted.add(caption);
        const name = /<w:bookmarkStart\b[^>]*\bw:name="([^"]+)"/.exec(caption)?.[1];
        if (name) anchors.add(name);
      }
    }
    caption = null;
  }
  if (!omitted.size) return xml;
  return xml
    .replace(bodyParts, (p) => (omitted.has(p) ? '' : p))
    .replace(/<w:hyperlink\b[^>]*\bw:anchor="([^"]+)"[^>]*>[\s\S]*?<\/w:hyperlink>/g, (link, name) =>
      anchors.has(name) ? '' : link,
    );
}

// Ek B has two unnumbered appendix pages, each with a separate page break,
// title and index entry. Suppress only pages with no authorized records.
async function planAppendices(xml, blocks, plan) {
  const reverse = await capture(blocks, 'tdk14b.geri');
  const present = { A: reverse.length || plan['tdk14b.ileri'] !== false, B: plan['tdk14b.faaliyet'] !== false };
  if (present.A && present.B) return xml;
  let index = false;
  let page;
  return xml.replace(bodyParts, (p) => {
    if (p.startsWith('<w:tbl')) return p;
    const text = paragraphText(p).trim();
    const item = /^(?:EK|APPENDIX)\s*–\s*([AB])/.exec(text);
    if (item) {
      if (item[0] === text) page = item[1];
      else index = true;
      return present[item[1]] ? p : '';
    }
    if (index && !text && /<w:br\b[^>]*w:type="page"/.test(p)) {
      const next = page ? 'B' : 'A';
      return present[next] ? p : '';
    }
    if (page && !present[page]) return '';
    if (!present.A && /^(?:Bkz\. Ek A,|See Appendix A,)/.test(text)) return '';
    if (/^(?:Test planı Bölüm 2’de,|Section 2 contains the test plan\.)/.test(text)) return '';
    return p;
  });
}

export function purposeBody(ctx, xml) {
  const { purposeKey, purposeNodes, details } = ctx.wordCover;
  if (!purposeKey || purposeKey !== ctx.tdk || !xml) return;
  const sections = purposeCatalog[purposeKey]?.sections;
  // The catalog follows actual body headings, including levels omitted from
  // the cached TOC. Never guess by translated, edited or repeated titles.
  const depths = [];
  const markers = new Map();
  for (const [p] of xml.matchAll(bodyParts)) {
    if (p.startsWith('<w:tbl')) continue;
    const depth = depthOf(styleOf(p));
    if (depth) depths.push(depth);
    const marker = /^\{\{(tdk[\w.]+)\}\}$/.exec(paragraphText(p).trim())?.[1];
    if (marker) markers.set(marker, sections?.[depths.length - 1]?.key);
  }
  if (!sections || depths.length !== sections.length || depths.some((d, i) => d !== sections[i].depth)) {
    const message =
      ctx.lang === 'en'
        ? 'The Word template headings do not match the selected document purpose.'
        : 'Word şablonundaki başlıklar seçilen doküman amacıyla uyuşmuyor.';
    throw Object.assign(new Error(message), { code: 'TDK_SOURCE', status: 422 });
  }
  const byNode = new Map();
  const content = new Map();
  for (const s of sections) {
    const id = purposeNodes?.[s.key];
    if (id) byNode.set(id, s);
  }
  const stack = [];
  const hasFieldBody = (field) => sections.some((s) => s.field === field && content.has(s.key));

  // forEachBlock emits only readable entries, in DFS order, with zero-based
  // depth. Render immediately while the chunk's rich references are available.
  async function emit(block, render, section, fallback) {
    stack.length = block.depth ?? 0;
    if (block.kind === 'heading') {
      stack.push({ title: block.title, target: byNode.get(block.nodeId) });
      return;
    }
    const index = stack.findLastIndex((h) => h?.target);
    const target = stack[index]?.target;
    const path = stack
      .map((h) => h?.title)
      .filter(Boolean)
      .join(' / ');
    const write = (part) => {
      if (!target) return fallback(part);
      if (!content.has(target.key)) content.set(target.key, []);
      content.get(target.key).push(part);
    };
    const append = async (part) => {
      if (!part) return;
      // Suppress generated headings only. Keep user subheadings once, with
      // their first non-empty descendant, and never add a synthetic dash.
      for (const h of stack.slice(index + 1)) {
        if (!h?.title || h.written) continue;
        await write(section(h.title));
        h.written = true;
      }
      await write(part);
    };
    await render(block, append, path, target?.key);
  }

  async function mount(blocks) {
    // A section can precede icerik. Populate the existing indexes once before
    // any producer runs, leaving unbound root content, totals and retired IDs
    // in the original (mandatory, unique) icerik slot.
    await capture(blocks, 'icerik');
    const plan = purposeKey === 'tdk14b' ? {} : null;
    let template = await pruneCaptions(xml, blocks, plan);
    if (plan) template = await planAppendices(template, blocks, plan);
    const slots = [];
    let heading = -1;
    let filled = false;
    let next = 0;
    // This block is unused by the institutional templates. Reuse its normal
    // block insertion point so user XML never passes through fillPart again.
    blocks.belge_bilgisi = async (write) => {
      for (const part of slots[next++]) await write(part);
    };
    return template.replace(bodyParts, (p) => {
      if (p.startsWith('<w:tbl')) return p;
      const style = styleOf(p);
      if (depthOf(style)) {
        const s = sections[++heading];
        const parts = content.get(s.key);
        filled = Boolean(parts || (s.field && details?.[s.field]?.trim()));
        if (!parts) return p;
        slots.push(parts);
        return p + slot;
      }
      if (heading < 0 || !['Normal', 'TDKBody'].includes(style)) return p;
      const text = paragraphText(p).trim();
      if (text === '—') return '';
      // Only replace fallback directions, never the template's explanatory
      // notes (e.g. TDK 14B verification method definitions).
      if (
        filled &&
        (text === '{{tdk.aciklama}}' ||
          /^(?:Bkz\. |See (?:[Ss]ection|Appendix) |Kayıtlı test ortamları bölüm |Recorded test environments appear in section |Test adımları ve beklenen sonuçlar bölüm )/.test(
            text,
          ))
      )
        return '';
      return p;
    });
  }

  return { emit, mount, hasFieldBody, markers };
}
