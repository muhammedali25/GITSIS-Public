// ============================================================================
//  revisionRich.js — yeni dosyayla guncellemede tablo ve gorsel karsilastirmasi.
//  Duz metin farki tabloyu ve gorseli goremez. Burada saklanan HTML ile yeni
//  dosyanin adayi AYNI kuralla bir icerik anahtarina iner; bicim, sutun genisligi
//  ve gorsel boyutu sayilmaz. Anahtarlar yalniz sunucuda kalir (summary._rich*).
// ============================================================================
import { createHash } from 'node:crypto';
import { currentClearance } from './access.js';
import { textToHtml } from './chainCommon.js';
import { candidateRichHtml, candidateRichPlan } from './docxIngestionRich.js';
import { parseRichText, plainTextOf } from './richText.js';
import { containsRetainedRich } from './roundTripRich.js';

const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const IMG = /<img\b[^>]*>/gi;
const FILE_ID = /\bdata-file-id="([^"]+)"/i;
const collapse = (text) =>
  String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();

/** Cozulemeyen gorsel tasiyan icerik: hicbir seyle esit sayilmaz. */
export const UNRESOLVED_KEY = 'unresolved';
export const sameRichKey = (a, b) => Boolean(a) && a === b && a !== UNRESOLVED_KEY;

/** Kutuphane gorsellerinin kimlikleri (belge sirasiyla, yinelenenler dahil). */
export const richFileIds = (html) =>
  (String(html ?? '').match(IMG) || []).map((tag) => FILE_ID.exec(tag)?.[1]).filter(Boolean);

function shapeOf(blocks) {
  const out = [];
  for (const block of blocks) {
    if (block.kind === 'hr') continue;
    if (block.kind === 'table') {
      out.push({
        caption: collapse((block.table.caption || []).map((run) => run.text || ' ').join('')),
        rows: block.table.rows.map((row) =>
          row.cells.map((cell) => [cell.colspan, cell.rowspan, shapeOf(cell.blocks)]),
        ),
      });
      continue;
    }
    const text = collapse(plainTextOf({ blocks: [block] }));
    if (text) out.push(text);
  }
  return out;
}

function contentKey(html, digestOf) {
  let resolved = true;
  const text = String(html ?? '').replace(IMG, (tag) => {
    const id = FILE_ID.exec(tag)?.[1];
    const data = id ? null : /\bsrc="data:image\/[a-z]+;base64,([^"]+)"/i.exec(tag)?.[1];
    const digest = id ? digestOf(id) : data ? sha256(Buffer.from(data.replace(/\s+/g, ''), 'base64')) : null;
    if (!digest) resolved = false;
    return ` [[gorsel:${digest}]] `;
  });
  if (!resolved) return UNRESOLVED_KEY;
  const { blocks, truncated } = parseRichText(text);
  return truncated ? UNRESOLVED_KEY : sha256(JSON.stringify(shapeOf(blocks)));
}

/** Metin, tablo duzeni ve gorseller ayniysa ayni deger. Duz metinde null (eski metin karsilastirmasi gecerli). */
export const richKey = (html, digestOf) => (containsRetainedRich(html) ? contentKey(html, digestOf) : null);

/** Duz metnin ayni kuralla anahtari: yalniz karsi taraf zenginse karsilastirilir. */
export const plainKey = (html) => contentKey(html, () => null);
export const plainTextKey = (text) => plainKey(textToHtml(text));

/** Yeni dosyadaki hazir zengin adaylarin anahtarlari. `units`: readDocxMaterial birimleri. */
export function candidateKeys(candidates, units) {
  const keys = {};
  for (const c of candidates) {
    if (c.rich?.state !== 'ready') continue;
    const blocks = candidateRichPlan(c, units);
    if (!blocks) continue;
    const identity = { get: (digest) => ({ id: digest, width: 1, height: 1 }) };
    const key = richKey(candidateRichHtml(blocks, identity), (digest) => digest);
    if (key) keys[c.id] = key;
  }
  return keys;
}

/** Saklanan bloklarin anahtarlari: { dugum kimligi: anahtar }. Dosya baytlari veritabaninda ozetlenir. */
export async function storedKeys(tx, pid, prev, level = currentClearance() ?? 1) {
  const rich = prev.filter((entry) => containsRetainedRich(entry.text));
  if (!rich.length) return {};
  const ids = [...new Set(rich.flatMap((entry) => richFileIds(entry.text)))];
  const rows = ids.length
    ? await tx.$queryRaw`SELECT id, encode(sha256(content),'hex') AS digest FROM "ProjectDocument"
        WHERE "projectId"=${pid} AND id=ANY(${ids}::text[]) AND "clearanceLevel"<=${level}::int`
    : [];
  const digests = new Map(rows.map((row) => [row.id, row.digest]));
  return Object.fromEntries(rich.map((entry) => [entry.node.id, richKey(entry.text, (id) => digests.get(id))]));
}

/** Onizlemeden sonra ayni anahtarlar bulunmali: gorsel degistiyse karsilastirma eskimistir. */
export const sameStoredKeys = (a, b) => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((id) => a[id] === b[id]);
};

const PREVIEW_ROWS = 40;
const PREVIEW_CELL = 400;
const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** richPreview ile ayni sekil, saklanan HTML'den. HTML istemciye gitmez. */
export function storedPreview(html) {
  const text = (blocks, max) => clip(collapse(plainTextOf({ blocks })), max);
  return parseRichText(String(html ?? ''))
    .blocks.filter((block) => block.kind !== 'hr')
    .slice(0, 20)
    .map((block) => {
      if (block.kind !== 'table') return { kind: 'p', text: text([block], 2000) };
      const { rows } = block.table;
      return {
        kind: 'table',
        rows: rows.slice(0, PREVIEW_ROWS).map((row) => ({
          header: row.cells.every((cell) => cell.header),
          cells: row.cells.map((cell) => ({
            text: text(cell.blocks, PREVIEW_CELL),
            ...(cell.colspan > 1 ? { span: cell.colspan } : {}),
            ...(cell.rowspan > 1 ? { rowSpan: cell.rowspan } : {}),
          })),
        })),
        ...(rows.length > PREVIEW_ROWS ? { more: rows.length - PREVIEW_ROWS } : {}),
      };
    });
}

const plainOf = (html) => collapse(plainTextOf(parseRichText(String(html ?? '').replace(IMG, ' '))));

/** Kisa ad: tabloda ilk satirin hucreleri, digerlerinde metnin basi. Gorselde bos kalir. */
export function blockLabel(html) {
  const table = parseRichText(String(html ?? '').replace(IMG, ' ')).blocks.find((block) => block.kind === 'table');
  const first = table?.table.rows[0]?.cells.map((cell) => collapse(plainTextOf({ blocks: cell.blocks })));
  return (first ? first.filter(Boolean).join(' · ') : plainOf(html)).slice(0, 80);
}

/** 'item' madde, digerleri metin dugumunun gorunen turu. */
export function blockKind(node, html) {
  if (node.kind !== 'text') return 'item';
  if (/<table\b/i.test(html)) return 'table';
  return /<img\b/i.test(html) && !plainOf(html) ? 'image' : 'text';
}

/** Dokumana son ice aktarmalarin yazdigi zengin icerik: { dugum kimligi: sha256 }. */
export async function writtenDigests(tx, pid, documentId) {
  const rows = await tx.$queryRaw`SELECT summary->'_richWritten' AS written FROM "IngestionProposal"
    WHERE "projectId"=${pid} AND "targetDocumentId"=${documentId} AND status='committed'
      AND jsonb_typeof(summary->'_richWritten')='object' AND summary->>'undoneAt' IS NULL
    ORDER BY "committedAt", id`;
  return Object.assign({}, ...rows.map((row) => row.written));
}

/** Icerige aktarimdan sonra uygulamada dokunulmus mu? Eski veride kayit yoksa ilk surum olcu alinir. */
export function isUntouched({ node, text }, written) {
  if (written[node.id]) return written[node.id] === sha256(text);
  return node.version === 1 && (!node.requirement || node.requirement.version === 1);
}

/** Bu islemde yazilan bloklarin son hali; sonraki guncellemede "elle degisti mi" sorusunu yanitlar. */
export async function writtenNow(tx, pid, nodeIds) {
  if (!nodeIds.length) return {};
  const rows = await tx.$queryRaw`
    SELECT n.id, encode(sha256(convert_to(COALESCE(r.description, n.body, ''),'UTF8')),'hex') AS digest
    FROM "DocumentNode" n LEFT JOIN "Requirement" r ON r.id=n."requirementId"
    WHERE n."projectId"=${pid} AND n.id=ANY(${nodeIds}::text[])`;
  return Object.fromEntries(rows.map((row) => [row.id, row.digest]));
}
