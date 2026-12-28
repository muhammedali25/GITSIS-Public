// ============================================================================
//  richText.js  —  Kayitli ACIKLAMA HTML'ini (sanitize.js beyaz listesi,
//  sozlesme 14 bolum 2) guvenli bir ARA TEMSILE cevirir. Word ve HTML cikti
//  yazicilari (richRender.js) bu temsilden uretir; ham HTML ASLA ciktiya
//  aktarilmaz (enjeksiyon yok).
//
//  Cikti: { blocks: Block[], truncated: boolean }
//    Block = Paragraph | Table | Rule
//    Paragraph = { list: null | { ordered, level, n }, runs: Run[],
//                  heading?: 3..6, align?: 'left'|'right'|'center'|'justify', quote?: true }
//    Table     = { kind: 'table', list: null, runs: [], table: {
//                    caption: Run[] | null, colWidths: (string|null)[],
//                    rows: [{ section: 'thead'|'tbody'|'tfoot', cells: [{ header, colspan, rowspan,
//                             align?, valign?, width?, blocks: Block[] }] }] } }
//    Rule      = { kind: 'hr', list: null, runs: [] }
//    Run       = { text, bold?, italic?, underline?, strike?, sub?, sup?, code?, color?, size?, link? }
//              | { br: true }
//              | { image: { ext, mime, data: Buffer, cx, cy, fileId? } }
//    link      = { kind: 'external', href } | { kind: 'item', id, available }
//              | { kind: 'doc', docId, nodeId, available }
//  Ic atiflarin (oge / belge) metni KAYITTAKI metin degil, ctx.refs ile
//  cozulmus "KOD — Baslik"tir; cozulemeyen (silinmis, cop kutusunda, gizli)
//  hedef notr "erişilemeyen öğe" isaretiyle yazilir — baslik asla sizmaz.
//  Bilinmeyen etiketler yok sayilir (metinleri korunur); script/style/iframe
//  gibi etiketlerin ICERIGI tamamen atilir. Eski (tablosuz) icerik icin
//  cikti onceki surumle AYNIDIR (paragraf bloklarina yeni alan eklenmez).
// ============================================================================

const SKIP_CONTENT = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'template',
  'noscript',
  'svg',
  'math',
  'head',
  'title',
  'textarea',
]);
const BLOCK_TAGS = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'tr', 'table']);
const FMT_TAGS = new Set([
  'b',
  'strong',
  'i',
  'em',
  'u',
  'span',
  'font',
  'ins',
  'mark',
  's',
  'strike',
  'del',
  'sub',
  'sup',
  'code',
]);

export const RICH_LIMITS = {
  maxChars: 500_000, // aciklama basina
  maxImageBytes: 5 * 1024 * 1024,
  maxImageDim: 480, // px (A4 icerik genisligine sigsin)
};

const ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  copy: '©',
  reg: '®',
  deg: '°',
  plusmn: '±',
  micro: 'µ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  le: '≤',
  ge: '≥',
};
export function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|[a-zA-Z]{2,8});/g, (m, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code < 32 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '';
      return String.fromCodePoint(code);
    }
    return ENTITIES[body] ?? m;
  });
}

function parseAttrs(src) {
  const out = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let m;
  while ((m = re.exec(src))) out[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  return out;
}

// Inert Word table metadata only. No arbitrary CSS or source XML is stored.
export const validDocxFill = (v) => typeof v === 'string' && /^[A-F0-9]{6}$/.test(v);
export const validDocxGrid = (v) => typeof v === 'string' && /^(?:[2-9]|[1-8]\d|9[0-6]):[A-F0-9]{6}$/.test(v);

function parseStyle(src) {
  const out = {};
  for (const decl of String(src || '').split(';')) {
    const i = decl.indexOf(':');
    if (i > 0)
      out[decl.slice(0, i).trim().toLowerCase()] = decl
        .slice(i + 1)
        .trim()
        .toLowerCase();
  }
  return out;
}

/** '#abc' | '#aabbcc' | 'rgb(r,g,b)' -> 'AABBCC' | null (beyaz-liste; baska deger yok). */
export function normalizeColor(v) {
  if (!v) return null;
  let m = /^#([0-9a-f]{3})$/i.exec(v);
  if (m)
    return m[1]
      .split('')
      .map((c) => c + c)
      .join('')
      .toUpperCase();
  m = /^#([0-9a-f]{6})$/i.exec(v);
  if (m) return m[1].toUpperCase();
  m = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i.exec(v);
  if (m) {
    const parts = [m[1], m[2], m[3]].map((n) => Math.min(255, Number(n)));
    return parts
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
  }
  return null;
}

function fmtDelta(tag, attrs) {
  const d = {};
  if (tag === 'b' || tag === 'strong') d.bold = true;
  if (tag === 'i' || tag === 'em') d.italic = true;
  if (tag === 'u' || tag === 'ins') d.underline = true;
  if (tag === 's' || tag === 'strike' || tag === 'del') d.strike = true;
  if (tag === 'sub') d.sub = true;
  if (tag === 'sup') d.sup = true;
  if (tag === 'code') d.code = true;
  if (tag === 'font' && attrs.color) d.color = normalizeColor(attrs.color) || undefined;
  const st = parseStyle(attrs.style);
  if (st.color) d.color = normalizeColor(st.color) || d.color;
  if (st['font-weight'] === 'bold' || Number(st['font-weight']) >= 600) d.bold = true;
  if (st['font-style'] === 'italic') d.italic = true;
  if ((st['text-decoration'] || '').includes('underline')) d.underline = true;
  if ((st['text-decoration'] || '').includes('line-through')) d.strike = true;
  const fs = /^(\d+(?:\.\d+)?)(px|pt)?$/.exec(st['font-size'] || '');
  if (fs) {
    const pt = fs[2] === 'pt' ? Number(fs[1]) : Number(fs[1]) * 0.75;
    if (pt >= 6 && pt <= 48) d.size = Math.round(pt * 2) / 2;
  }
  return d;
}

// --- Gorsel boyutu (PNG / JPEG / GIF) -----------------------------------------
export function sniffImage(buf) {
  if (
    buf.length > 10 &&
    buf
      .subarray(0, 6)
      .toString('latin1')
      .match(/^GIF8[79]a$/)
  ) {
    return { ext: 'gif', mime: 'image/gif', w: buf.readUInt16LE(6), h: buf.readUInt16LE(8) };
  }
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47 && buf.readUInt32BE(4) === 0x0d0a1a0a) {
    return { ext: 'png', mime: 'image/png', w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  }
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) break;
      const marker = buf[i + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { ext: 'jpeg', mime: 'image/jpeg', h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
      }
      i += 2 + buf.readUInt16BE(i + 2);
    }
  }
  return null;
}

export const UNAVAILABLE_LABEL = 'erişilemeyen öğe';
const HEADING_TAGS = { h1: 3, h2: 3, h3: 3, h4: 4, h5: 5, h6: 6 };
const CELL_LIMIT_DEPTH = 6; // ic ice tablo siniri (daha derini duz metin olur)

// The library lookup reads just the header. Full PNGs also pass the chunk checks below.
export const MAX_RASTER_PIXELS = 24_000_000;
export function validPngHeader(data, info = sniffImage(data)) {
  return (
    info?.ext === 'png' &&
    info.w > 0 &&
    info.h > 0 &&
    info.w * info.h <= MAX_RASTER_PIXELS &&
    data.length >= 33 &&
    data.readUInt32BE(8) === 13 &&
    data.toString('latin1', 12, 16) === 'IHDR'
  );
}

export function matchesPngShape(data, info = sniffImage(data)) {
  if (!validPngHeader(data, info)) return false;
  let offset = 8;
  let imageData = false;
  for (let chunkCount = 0; offset + 12 <= data.length && chunkCount < 4096; chunkCount += 1) {
    const length = data.readUInt32BE(offset);
    const type = data.toString('latin1', offset + 4, offset + 8);
    const next = offset + length + 12;
    if (next > data.length || !/^[A-Za-z]{4}$/.test(type)) return false;
    if (type === 'IDAT') imageData ||= length > 0;
    if (type === 'IEND') return length === 0 && next === data.length && imageData;
    offset = next;
  }
  return false;
}

function alignOf(attrs) {
  const a = parseStyle(attrs.style)['text-align'];
  return a && /^(left|right|center|justify)$/.test(a) ? a : null;
}

/** Ic oge / belge atfinin gorunen etiketi (ctx.refs ile cozulur). */
function refLabel(ctx, kind, id, nodeId) {
  const refs = ctx.refs;
  if (kind === 'item') {
    const r = refs?.items?.get(id);
    if (!r) return { text: UNAVAILABLE_LABEL, available: false };
    return { text: r.title ? `${r.code} — ${r.title}` : r.code, available: true };
  }
  const d = refs?.docs?.get(id);
  if (!d) return { text: UNAVAILABLE_LABEL, available: false };
  if (nodeId) {
    const n = refs?.nodes?.get(nodeId);
    if (!n || n.documentId !== id) return { text: `${d.code} — ${UNAVAILABLE_LABEL}`, available: false };
    return { text: `${d.code} §${n.number || ''}${n.title ? ` ${n.title}` : ''}`.trim(), available: true };
  }
  return { text: d.title ? `${d.code} — ${d.title}` : d.code, available: true };
}

/**
 * @param {string} input  sanitize edilmis (veya duz metin) aciklama
 * @param {{ images?: { count:number, bytes:number, maxCount:number, maxBytes:number },
 *           captionIndexOnly?: boolean,
 *           files?: Map<string, { data: Buffer } | null>,
 *           refs?: { items?: Map, docs?: Map, nodes?: Map } }} [ctx]
 *   images: tum export boyunca PAYLASILAN gorsel butcesi (asilirsa gorsel yerine metin).
 *   files : kutuphane gorselleri (data-file-id -> icerik; null = gorulemiyor/yok).
 *   refs  : ic atif cozumleri (richRefs.loadRichContext).
 */
export function parseRichText(input, ctx = {}) {
  let html = String(input ?? '');
  let truncated = false;
  let limit = RICH_LIMITS.maxChars;
  // The PNG and editor state are not prose. Keep their own budgets, within the
  // normal rich field ceiling, without cutting a data URI into visible text.
  if (html.length > limit && html.includes('data-gitsis-diagram=')) {
    for (const match of html.matchAll(/<img\b[^<>]*>/gi)) {
      if (match.index >= limit) break;
      const tag = match[0];
      if (!tag.includes(' data-gitsis-diagram="')) continue;
      const source = / data-gitsis-diagram="([A-Za-z0-9_-]+)"/.exec(tag)?.[1];
      if (!source || source.length > 65536) continue;
      const png = / src="data:image\/png;base64,([A-Za-z0-9+/=\s]+)"/i.exec(tag)?.[1];
      limit = Math.min(4_000_000, limit + source.length + (png?.length ?? 0));
    }
  }
  if (html.length > limit) {
    html = html.slice(0, limit);
    const start = html.lastIndexOf('<');
    if (start > html.lastIndexOf('>') && /^<img\b/i.test(html.slice(start))) html = html.slice(0, start);
    truncated = true;
  }
  const plain = !/<[a-zA-Z!/]/.test(html);
  if (plain) {
    const blocks = [];
    for (const line of html.split(/\r?\n/)) {
      const s = decodeEntities(line);
      if (s.trim()) blocks.push({ list: null, runs: [{ text: s.trim() }] });
    }
    return { blocks, truncated };
  }

  // Yazim hedefi ("sink"): kok, tablo hucresi ya da tablo basligi.
  const newSink = () => ({ blocks: [], runs: [], pendingList: null, listStack: [], blockAttr: [] });
  const root = newSink();
  const sinks = [root];
  const sink = () => sinks[sinks.length - 1];
  const tables = []; // { table, section, row }
  const fmtStack = [{ tag: null, fmt: {} }];
  const curFmt = () => fmtStack[fmtStack.length - 1].fmt;
  let skipUntil = null;

  const pushRun = (run) => sink().runs.push(run);
  function paraProps(s) {
    const p = {};
    for (const a of s.blockAttr) {
      if (a.heading) p.heading = a.heading;
      if (a.align) p.align = a.align;
      if (a.quote) p.quote = true;
    }
    return p;
  }
  function flush(force = false) {
    const s = sink();
    let runs = s.runs;
    // bastaki/sondaki bosluk (HTML beyaz-bosluk daraltma)
    while (runs.length && runs[0].text !== undefined && /^\s*$/.test(runs[0].text)) runs.shift();
    if (runs.length && runs[0].text !== undefined) runs[0] = { ...runs[0], text: runs[0].text.replace(/^\s+/, '') };
    while (runs.length && runs[runs.length - 1].text !== undefined && /^\s*$/.test(runs[runs.length - 1].text))
      runs.pop();
    const last = runs[runs.length - 1];
    if (last && last.text !== undefined) runs[runs.length - 1] = { ...last, text: last.text.replace(/\s+$/, '') };
    const hasContent = runs.some((r) => r.br || r.image || (r.text && r.text.length));
    if (hasContent || (force && s.pendingList)) {
      s.blocks.push({ list: s.pendingList, runs, ...paraProps(s) });
      s.pendingList = null;
    }
    s.runs = [];
  }

  function text(raw) {
    if (skipUntil || !raw) return;
    let s = decodeEntities(raw);
    s = s.replace(/[ \t\r\n\f]+/g, ' ');
    if (s === '') return;
    const top = tables[tables.length - 1];
    // Tablo yapisi icindeki (hucre disi) bosluk yok sayilir.
    if (top && sink() === top.outer && s.trim() === '') return;
    pushRun({ text: s, ...curFmt() });
  }

  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
  let last = 0;
  let m;
  while ((m = re.exec(html))) {
    if (m.index > last) text(html.slice(last, m.index));
    last = re.lastIndex;
    if (m[0].startsWith('<!--')) continue;
    const closing = m[1] === '/';
    const tag = m[2].toLowerCase();
    if (skipUntil) {
      if (closing && tag === skipUntil) skipUntil = null;
      continue;
    }
    if (!closing && SKIP_CONTENT.has(tag)) {
      if (!/\/\s*$/.test(m[3])) skipUntil = tag;
      continue;
    }
    const attrs = closing ? {} : parseAttrs(m[3]);
    const selfClosing = !closing && /\/\s*$/.test(m[3]);

    if (tag === 'br') {
      if (!closing) pushRun({ br: true });
    } else if (tag === 'img') {
      if (!closing) handleImage(attrs);
    } else if (tag === 'hr') {
      if (!closing) {
        flush();
        sink().blocks.push({ kind: 'hr', list: null, runs: [] });
      }
    } else if (tag === 'a') {
      if (closing) popFmt('a');
      else if (attrs['data-item-id'] || attrs['data-doc-id']) {
        const kind = attrs['data-item-id'] ? 'item' : 'doc';
        const id = String(attrs['data-item-id'] || attrs['data-doc-id']).toLowerCase();
        const nodeId = attrs['data-node-id'] ? String(attrs['data-node-id']).toLowerCase() : null;
        const lab = refLabel(ctx, kind, id, nodeId);
        const link =
          kind === 'item'
            ? { kind: 'item', id, available: lab.available }
            : { kind: 'doc', docId: id, nodeId, available: lab.available };
        pushRun({ text: lab.text, ...curFmt(), link });
        if (!selfClosing) skipUntil = 'a'; // kayittaki ic metin gosterilmez
      } else if (attrs.href && !selfClosing) {
        fmtStack.push({ tag: 'a', fmt: { ...curFmt(), link: { kind: 'external', href: String(attrs.href) } } });
      } else if (!selfClosing) fmtStack.push({ tag: 'a', fmt: { ...curFmt() } });
    } else if (tag === 'table') {
      if (closing) closeTable();
      else if (tables.length >= CELL_LIMIT_DEPTH) flush();
      else {
        flush();
        const t = { caption: null, colWidths: [], rows: [] };
        if (validDocxGrid(attrs['data-docx-grid'])) t.docxGrid = attrs['data-docx-grid'];
        tables.push({ table: t, section: 'tbody', row: null, outer: sink() });
      }
    } else if (
      tables.length &&
      ['caption', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'col', 'colgroup'].includes(tag)
    ) {
      tableTag(tag, closing, attrs);
    } else if (tag === 'ul' || tag === 'ol') {
      flush();
      const s = sink();
      if (closing) s.listStack.pop();
      else
        s.listStack.push({
          ordered: tag === 'ol',
          type: /^[aAiI]$/.test(attrs.type || '') ? attrs.type : null,
          restart: Number(attrs.start) > 1,
          count: /^\d{1,4}$/.test(attrs.start || '') && Number(attrs.start) > 0 ? Number(attrs.start) - 1 : 0,
        });
    } else if (tag === 'li') {
      flush();
      const s = sink();
      if (!closing) {
        const top = s.listStack[s.listStack.length - 1] || { ordered: false, count: 0 };
        top.count += 1;
        s.pendingList = {
          ordered: top.ordered,
          level: Math.max(1, s.listStack.length),
          n: top.count,
          ...(top.ordered && top.type ? { type: top.type } : {}),
          ...(top.ordered && top.restart ? { restart: true } : {}),
        };
        top.restart = false;
      } else {
        s.pendingList = null;
      }
    } else if (BLOCK_TAGS.has(tag)) {
      flush();
      const s = sink();
      if (closing) {
        for (let i = s.blockAttr.length - 1; i >= 0; i--)
          if (s.blockAttr[i].tag === tag) {
            s.blockAttr.splice(i, 1);
            break;
          }
      } else if (!selfClosing && tag !== 'tr' && tag !== 'table') {
        const a = { tag };
        if (HEADING_TAGS[tag] && tag !== 'h1' && tag !== 'h2') a.heading = HEADING_TAGS[tag];
        if (tag === 'blockquote') a.quote = true;
        const al = alignOf(attrs);
        if (al) a.align = al;
        s.blockAttr.push(a);
      }
    } else if (FMT_TAGS.has(tag)) {
      if (closing) popFmt(tag);
      else if (!selfClosing) {
        fmtStack.push({ tag, fmt: { ...curFmt(), ...fmtDelta(tag, attrs) } });
      }
    }
    // diger etiketler: yok sayilir (icerigi korunur)
  }
  if (last < html.length) text(html.slice(last));
  while (tables.length) closeTable();
  flush();
  return { blocks: root.blocks, truncated };

  function popFmt(tag) {
    for (let i = fmtStack.length - 1; i > 0; i--) {
      if (fmtStack[i].tag === tag) {
        fmtStack.splice(i, 1);
        break;
      }
    }
  }

  function closeCellSink() {
    const top = tables[tables.length - 1];
    if (!top || sink() === top.outer) return;
    flush();
    const s = sinks.pop();
    if (top.cell) {
      top.cell.blocks = s.blocks;
      top.cell = null;
    } else if (top.inCaption) {
      top.table.caption = s.blocks.flatMap((b, i) => (i ? [{ br: true }, ...b.runs] : b.runs));
      top.inCaption = false;
    }
  }

  function tableTag(tag, closing, attrs) {
    const top = tables[tables.length - 1];
    if (tag === 'col' || tag === 'colgroup') {
      if (!closing && tag === 'col') {
        const w = parseStyle(attrs.style).width || null;
        const span = Math.min(100, Math.max(1, Number(attrs.span) || 1));
        for (let i = 0; i < span; i++) top.table.colWidths.push(w);
      }
      return;
    }
    if (tag === 'caption') {
      if (closing) closeCellSink();
      else {
        closeCellSink();
        top.inCaption = true;
        sinks.push(newSink());
      }
      return;
    }
    if (tag === 'thead' || tag === 'tbody' || tag === 'tfoot') {
      closeCellSink();
      top.section = closing ? 'tbody' : tag;
      return;
    }
    if (tag === 'tr') {
      closeCellSink();
      if (!closing) {
        top.row = { section: top.section, cells: [] };
        top.table.rows.push(top.row);
      } else top.row = null;
      return;
    }
    // td / th
    closeCellSink();
    if (closing) return;
    if (!top.row) {
      top.row = { section: top.section, cells: [] };
      top.table.rows.push(top.row);
    }
    const st = parseStyle(attrs.style);
    const cell = {
      header: tag === 'th',
      colspan: Math.min(100, Math.max(1, Number(attrs.colspan) || 1)),
      rowspan: Math.min(2000, Math.max(1, Number(attrs.rowspan) || 1)),
      blocks: [],
    };
    if (st['text-align'] && /^(left|right|center|justify)$/.test(st['text-align'])) cell.align = st['text-align'];
    if (st['vertical-align'] && /^(top|middle|bottom)$/.test(st['vertical-align'])) cell.valign = st['vertical-align'];
    if (st.width) cell.width = st.width;
    if (validDocxFill(attrs['data-docx-fill'])) cell.docxFill = attrs['data-docx-fill'];
    top.row.cells.push(cell);
    top.cell = cell;
    sinks.push(newSink());
  }

  function closeTable() {
    const top = tables[tables.length - 1];
    if (!top) return;
    closeCellSink();
    tables.pop();
    // Bos satirlari at; tamamen bos tablo yazilmaz.
    top.table.rows = top.table.rows.filter((r) => r.cells.length);
    if (top.table.rows.length) sink().blocks.push({ kind: 'table', list: null, runs: [], table: top.table });
  }

  function handleImage(attrs) {
    // A caption still belongs to this position when the image is unavailable.
    // The outline pass needs only the position, never the file or its bytes.
    const placeholder = (label = '[görsel]') => pushRun({ text: label, italic: true, imagePlaceholder: true });
    if (ctx.captionIndexOnly) return placeholder();
    let data;
    let fileId = null;
    if (attrs['data-file-id']) {
      fileId = String(attrs['data-file-id']).toLowerCase();
      const f = ctx.files?.get(fileId);
      if (!f || !f.data) return placeholder(ctx.files ? '[görsel erişilemiyor]' : '[görsel]');
      data = Buffer.from(f.data);
      if (data.length > RICH_LIMITS.maxImageBytes) return placeholder();
    } else {
      const mm = /^data:image\/(png|jpe?g|gif);base64,([A-Za-z0-9+/=\s]+)$/i.exec(attrs.src || '');
      if (!mm) return placeholder();
      const approx = Math.floor((mm[2].length * 3) / 4);
      if (approx > RICH_LIMITS.maxImageBytes) return placeholder();
      data = Buffer.from(mm[2].replace(/\s+/g, ''), 'base64');
    }
    const budget = ctx.images;
    if (budget && (budget.count >= budget.maxCount || budget.bytes >= budget.maxBytes)) return placeholder();
    const info = sniffImage(data);
    if (!info || !info.w || !info.h) return placeholder();
    if (attrs['data-gitsis-diagram'] && !matchesPngShape(data, info)) return placeholder();
    if (budget) {
      if (budget.bytes + data.length > budget.maxBytes) return placeholder();
      budget.count += 1;
      budget.bytes += data.length;
    }
    let w = Number(attrs.width) > 0 ? Number(attrs.width) : info.w;
    let h = Number(attrs.height) > 0 ? Number(attrs.height) : Math.round((w * info.h) / info.w);
    // An explicit diagram width is a layout choice. The Word renderer fits it
    // to the remaining page or cell width while preserving the aspect ratio.
    const limit = attrs['data-gitsis-diagram'] && Number(attrs.width) > 0 ? 1600 : RICH_LIMITS.maxImageDim;
    if (w > limit) {
      h = Math.round((h * limit) / w);
      w = limit;
    }
    const image = { ext: info.ext, mime: info.mime, data, cx: Math.max(1, w), cy: Math.max(1, h) };
    if (fileId) image.fileId = fileId;
    if (attrs.alt) image.alt = attrs.alt.slice(0, 300).replace(/[\ud800-\udbff]$/, '');
    pushRun({ image });
  }
}

// ---------------------------------------------------------------------------
//  Duz metin ve icerik bicimi
// ---------------------------------------------------------------------------
function runsText(runs) {
  return runs.map((r) => (r.br ? '\n' : r.text || '')).join('');
}

/**
 * Modelden kararli duz metin: paragraflar satir; tablo satiri = hucreler " | "
 * ile; ic atif = cozulmus etiket (cozumsuz modelde notr isaret). Arama, etiket,
 * kalite denetimi ve gidis-donus karsilastirmasi bu bicimi kullanir.
 */
export function plainTextOf(model) {
  const lines = [];
  const walk = (blocks) => {
    for (const b of blocks) {
      if (b.kind === 'hr') continue;
      if (b.kind === 'table') {
        if (b.table.caption?.length) lines.push(runsText(b.table.caption).trim());
        for (const row of b.table.rows)
          lines.push(
            row.cells
              .map((c) => {
                const inner = [];
                const saved = lines.length;
                walk(c.blocks);
                inner.push(...lines.splice(saved));
                return inner.join(' ').trim();
              })
              .join(' | '),
          );
        continue;
      }
      const t = runsText(b.runs).trim();
      if (t) lines.push(t);
    }
  };
  walk(model.blocks);
  return lines.filter((l) => l.trim()).join('\n');
}

/** HTML -> duz metin (ic atiflarda KAYITTAKI metin degil, notr/cozulmus etiket). */
export function richPlainText(html, ctx = {}) {
  return plainTextOf(parseRichText(String(html ?? ''), ctx));
}

/**
 * ICERIK BICIMI (sozlesme 14 §2.6): bicimlendirme disindaki her seyi tasir.
 * Yalniz bicim (b/i/u/strong/em/span/font, stil oznitelikleri, sutun
 * genislikleri) degisikligi bu bicimi DEGISTIRMEZ; metin, tablo yapisi
 * (satir/hucre/birlestirme), alt/ust simge, baglanti hedefi ve gorsel degisirse
 * degisir. SQL karsiligi: gitsis_rich_content(text) (migration phase16) —
 * test icerik parmak izi bunu kullanir; ikisi AYNI kurali uygular.
 */
export function richContentForm(html) {
  // Bosluk sinifi PostgreSQL ARE ile ayni tutulur (yalniz ASCII bosluk + U+00A0).
  const WS = '[ \\t\\n\\r\\f\\v]';
  let s = String(html ?? '');
  s = s.replace(new RegExp(`${WS}+style="[^"]*"`, 'gi'), '');
  s = s.replace(new RegExp(`</?(b|i|u|strong|em|span|font|mark)(${WS}[^>]*)?>`, 'gi'), '');
  s = s.replace(new RegExp(`</?colgroup(${WS}[^>]*)?>|<col(${WS}[^>]*)?/?>`, 'gi'), '');
  s = s.replace(/&nbsp;|\u00a0/g, ' ');
  s = s.replace(new RegExp(`${WS}+`, 'g'), ' ');
  return s.replace(new RegExp(`^${WS}+|${WS}+$`, 'g'), '');
}
