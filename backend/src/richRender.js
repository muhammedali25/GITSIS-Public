// ============================================================================
//  richRender.js — Asama 6 (IP-6.1): zengin metin modelinin (richText.js)
//  Word (WordprocessingML) ve HTML yazicilari. docExport / templateExport
//  aciklama ve metin dugumlerini bununla yazar.
//
//  - Paragraf: liste (sirasiz = numaralandirma 2, sirali = "n." + sekme; eski
//    davranis), aciklama ici baslik (kalin + boyut), hiza, alinti (girinti).
//  - Tablo: gercek w:tbl; colspan = gridSpan, rowspan = vMerge (izgara
//    doluluk algoritmasi), thead satirlari tekrar eden baslik + golge, hucre
//    hizasi / dikey hiza, sutun genisligi (yuzde / piksel), baslik (caption)
//    tablonun ustunde italik paragraf; ic ice tablo desteklenir.
//  - Baglanti: dis adres TIKLANAMAZ metin + "⟨adres⟩" (kapali ag; Word ve HTML
//    hicbir adresi otomatik acmaz). RICH_TEXT_EXTERNAL_LINKS=clickable iken
//    HTML'de rel="noopener noreferrer" ile <a>. Ic oge atfi "KOD — Baslik"
//    (HTML'de ayni ciktidaysa #capa baglantisi); erisilemeyen hedef notr isaret.
//  - Gorsel: medya iliskisiyle gomulu (PNG / JPEG / GIF).
// ============================================================================
import { orderedLabel } from './orderedLists.js';
import { createHash } from 'node:crypto';
import { xmlEscape } from './xlsxStream.js';
import { validDocxFill, validDocxGrid } from './richText.js';

const esc = xmlEscape;
const wt = (s) => `<w:t xml:space="preserve">${esc(s)}</w:t>`;
const wrun = (text, rPr = '') => `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}${wt(text)}</w:r>`;
const wpara = (inner, pPr = '') => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${inner}</w:p>`;
const pStyle = (id) => `<w:pStyle w:val="${id}"/>`;
const JC = { left: 'left', right: 'right', center: 'center', justify: 'both' };
const VALIGN = { top: 'top', middle: 'center', bottom: 'bottom' };
const HEADING_PT = { 3: 13, 4: 12, 5: 11, 6: 11 };

export const externalLinksClickable = (env = process.env) => env.RICH_TEXT_EXTERNAL_LINKS === 'clickable';

// ---------------------------------------------------------------------------
//  DOCX
// ---------------------------------------------------------------------------
export function docxImage(img, media, width = 9638) {
  const key = `${img.ext}:${createHash('sha256').update(img.data).digest('hex')}`;
  let m = media.byKey.get(key);
  if (!m) {
    const ext = img.ext === 'jpeg' ? 'jpg' : img.ext === 'gif' ? 'gif' : 'png';
    m = { rid: `rIdImg${media.list.length + 1}`, name: `image${media.list.length + 1}.${ext}`, img };
    media.byKey.set(key, m);
    media.list.push(m);
  }
  // Bir medya ilişkisi tekrar kullanılabilir, wp:docPr kimliği her çizime özgüdür.
  const id = (media.drawingCount = (media.drawingCount || 0) + 1);
  const available = Math.max(1, Math.floor(width * (media.widthScale || 1)));
  const scale = Math.min(1, available / (15 * img.cx), (media.height || 13000) / (15 * img.cy));
  const cx = Math.max(1, Math.round(img.cx * 9525 * scale));
  const cy = Math.max(1, Math.round(img.cy * 9525 * scale));
  const alt = img.alt ? ' descr="' + esc(img.alt) + '"' : '';
  return (
    '<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">' +
    `<wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Image ${id}"${alt}/>` +
    '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>' +
    `<pic:nvPicPr><pic:cNvPr id="${id}" name="${m.name}"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${m.rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
    '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>'
  );
}

function rPrOf(r, extra = {}) {
  const f = { ...r, ...extra };
  let rPr = '';
  if (f.code) rPr += '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/>';
  if (f.bold) rPr += '<w:b/>';
  if (f.italic) rPr += '<w:i/>';
  if (f.strike) rPr += '<w:strike/>';
  if (f.color) rPr += `<w:color w:val="${f.color}"/>`;
  if (f.size) rPr += `<w:sz w:val="${Math.round(f.size * 2)}"/>`;
  if (f.underline) rPr += '<w:u w:val="single"/>';
  if (f.sub) rPr += '<w:vertAlign w:val="subscript"/>';
  else if (f.sup) rPr += '<w:vertAlign w:val="superscript"/>';
  return rPr;
}

export function docxRuns(runs, media, extra = {}, width) {
  let xml = '';
  for (const r of runs) {
    if (r.br) {
      xml += '<w:r><w:br/></w:r>';
    } else if (r.image) {
      const imageXml = docxImage(r.image, media, width);
      xml += media.wrapRichRun ? media.wrapRichRun(r, imageXml) : imageXml;
    } else if (r.text) {
      const link = r.link;
      if (!link) {
        const text = wrun(r.text, rPrOf(r, extra));
        xml += r.wordRef && media.wordIndexes ? media.wordIndexes.reference(r, text) : text;
      } else if (link.kind === 'external') {
        xml += wrun(r.text, rPrOf(r, { ...extra, color: '1F4E79', underline: true }));
        if (r.text.trim() !== link.href) xml += wrun(` ⟨${link.href}⟩`, rPrOf({}, { ...extra, color: '595959' }));
      } else if (link.available) {
        const refXml = wrun(r.text, rPrOf(r, { ...extra, color: '1F4E79' }));
        xml += media.wrapRichRun ? media.wrapRichRun(r, refXml) : (media.wordIndexes?.reference(r, refXml) ?? refXml);
      } else {
        xml += wrun(r.text, rPrOf({}, { ...extra, italic: true, color: '808080' }));
      }
    }
  }
  return xml;
}

function paraXml(b, media, style, runExtra = {}, width) {
  let pPr = pStyle(style);
  const extra = { ...runExtra };
  if (b.heading) {
    extra.bold = true;
    extra.size = HEADING_PT[b.heading] || 11;
    if (b.heading === 6) extra.italic = true;
  }
  const inset = (b.quote ? 567 : 0) + (b.list ? 360 * (Math.min(b.list.level, 8) + 1) : 0);
  let inner = docxRuns(b.runs, media, extra, Math.max(1, width - inset));
  let ind = '';
  if (b.list) {
    const lvl = Math.min(b.list.level, 9);
    if (b.list.ordered && media?.orderedLists) {
      const id = media.orderedLists.id(b.list);
      pPr += `<w:numPr><w:ilvl w:val="${lvl - 1}"/><w:numId w:val="${id}"/></w:numPr>`;
      if (b.quote) ind = `<w:ind w:left="${360 * (lvl + 1) + 567}" w:hanging="360"/>`;
    } else if (b.list.ordered) {
      ind = `<w:ind w:left="${360 * (lvl + 1) + (b.quote ? 567 : 0)}" w:hanging="360"/>`;
      inner = `${wrun(orderedLabel(b.list))}<w:r><w:tab/></w:r>${inner}`;
    } else {
      pPr += `<w:numPr><w:ilvl w:val="${lvl - 1}"/><w:numId w:val="2"/></w:numPr>`;
    }
  } else if (b.quote) ind = '<w:ind w:left="567"/>';
  if (b.heading) pPr += '<w:keepNext/>';
  pPr += ind;
  if (b.align) pPr += `<w:jc w:val="${JC[b.align]}"/>`;
  return wpara(inner, pPr);
}

/** Genislik (yuzde / piksel) -> twips; bilinmiyorsa null. */
function widthTw(w, avail) {
  if (!w) return null;
  const m = /^(\d+(?:\.\d+)?)(px|%)$/.exec(String(w));
  if (!m) return null;
  return m[2] === '%' ? Math.round((avail * Math.min(100, Number(m[1]))) / 100) : Math.round(Number(m[1]) * 15);
}

/** Satir/hucre listesini izgaraya yerlestirir (colspan + rowspan). */
export function layoutGrid(rows) {
  // Word'de en fazla 63 sütun. Geniş birleşimleri açmadan önce bütçeyi denetle.
  let slots = 0;
  const occupied = []; // occupied[r][c] = { origin, cont }
  const placed = []; // satir basina [{ cell, col, span, cont? }]
  let nCols = 0;
  rows.forEach((row, ri) => {
    occupied[ri] = occupied[ri] || [];
    const out = [];
    let c = 0;
    for (const cell of row.cells) {
      while (occupied[ri][c]) c += 1;
      const span = cell.colspan || 1;
      const rs = cell.rowspan || 1;
      if (!Number.isInteger(span) || !Number.isInteger(rs) || span < 1 || rs < 1 || ri + rs > rows.length)
        throw tableError('DOCX_TABLE_INVALID');
      slots += span * rs;
      if (c + span > 63 || slots > 50000) throw tableError('DOCX_TABLE_LIMIT');
      for (let k = 0; k < span; k++) if (occupied[ri][c + k]) throw tableError('DOCX_TABLE_INVALID');
      out.push({ cell, col: c, span });
      for (let k = 0; k < span; k++) occupied[ri][c + k] = { origin: true };
      for (let rr = 1; rr < rs && ri + rr < rows.length; rr++) {
        occupied[ri + rr] = occupied[ri + rr] || [];
        for (let k = 0; k < span; k++) occupied[ri + rr][c + k] = { cont: k === 0 ? { span, cell } : 'skip' };
      }
      c += span;
      nCols = Math.max(nCols, c);
    }
    placed.push(out);
  });
  // Dikey birlesme devam hucrelerini satira ekle (sutun sirasina gore).
  placed.forEach((out, ri) => {
    const occ = occupied[ri] || [];
    occ.forEach((o, c) => {
      if (o?.cont && o.cont !== 'skip') out.push({ cont: true, col: c, span: o.cont.span, cell: o.cont.cell });
    });
    out.sort((a, b) => a.col - b.col);
    const last = out.length ? out[out.length - 1].col + out[out.length - 1].span : 0;
    nCols = Math.max(nCols, last);
  });
  return { placed, nCols: Math.max(1, nCols) };
}

function tableError(code) {
  return Object.assign(new Error('Word tablosunun boyutlarını ve birleştirilmiş hücrelerini inceleyin.'), {
    code,
    status: code === 'DOCX_TABLE_LIMIT' ? 413 : 422,
  });
}

function docxTableBlock(tb, media, t, avail, depth) {
  let layout;
  try {
    layout = layoutGrid(tb.rows);
  } catch (e) {
    if (!media.tableFallback || !['DOCX_TABLE_LIMIT', 'DOCX_TABLE_INVALID'].includes(e.code)) throw e;
    media.tableFallback(e.code);
    // Okuma kopyasında hücreleri içerik sırasıyla koru. Onayda ve geri aktarımda bu yol kapalıdır.
    const en = t.locale === 'en-US';
    let out = wpara(wrun(en ? '[Table shown by cell]' : '[Tablo hücre sırasıyla gösterildi]', '<w:b/>'));
    if (tb.caption?.length) out += wpara(docxRuns(tb.caption, media, { italic: true }, avail));
    tb.rows.forEach((row, ri) => {
      row.cells.forEach((cell, ci) => {
        out += wpara(wrun(`[${ri + 1}, ${ci + 1}]`, '<w:b/>'), pStyle('Label'));
        out += docxBlocks(cell, media, t, { width: avail, depth: depth + 1 });
      });
    });
    return out;
  }
  const { placed, nCols } = layout;
  const tableW = Math.min(avail, widthTw(tb.width, avail) || avail);
  // Sutun genislikleri: <col> > ilk satir hucre genisligi > esit.
  const widths = new Array(nCols).fill(null);
  tb.colWidths.forEach((w, i) => {
    if (i < nCols) widths[i] = widthTw(w, tableW);
  });
  for (const p of placed[0] || [])
    if (!p.cont && p.span === 1 && widths[p.col] == null) widths[p.col] = widthTw(p.cell.width, tableW);
  const fixed = widths.reduce((a, w) => a + (w || 0), 0);
  const free = widths.filter((w) => w == null).length;
  const each = free ? Math.max(300, Math.floor(Math.max(0, tableW - fixed) / free)) : 0;
  const weights = widths.map((w) => (Number.isSafeInteger(w) && w > 0 ? w : each || 300));
  const total = weights.reduce((sum, w) => sum + w, 0);
  const grid = weights.map((w) => Math.max(1, Math.floor((w * (tableW - nCols)) / total) + 1));
  grid[grid.length - 1] += Math.max(0, tableW - grid.reduce((sum, w) => sum + w, 0));
  let xml = '';
  if (tb.caption?.length)
    xml += wpara(docxRuns(tb.caption, media, { italic: true }, avail), pStyle('Body') + '<w:keepNext/>');
  const [size, color] = (validDocxGrid(tb.docxGrid) ? tb.docxGrid : '4:808080').split(':');
  const borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
    .map((side) => `<w:${side} w:val="single" w:sz="${size}" w:space="0" w:color="${color}"/>`)
    .join('');
  xml +=
    `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="${grid.reduce((a, b) => a + b, 0)}" w:type="dxa"/>` +
    `<w:tblBorders>${borders}</w:tblBorders>` +
    '<w:tblLayout w:type="fixed"/></w:tblPr>' +
    `<w:tblGrid>${grid.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`;
  tb.rows.forEach((row, ri) => {
    const head = row.section === 'thead';
    xml += `<w:tr><w:trPr>${head ? '<w:tblHeader/>' : ''}</w:trPr>`;
    for (const p of placed[ri]) {
      const w = grid.slice(p.col, p.col + p.span).reduce((a, b) => a + b, 0);
      let tcPr = `<w:tcW w:w="${w}" w:type="dxa"/>`;
      if (p.span > 1) tcPr += `<w:gridSpan w:val="${p.span}"/>`;
      if (p.cont) tcPr += '<w:vMerge/>';
      else if ((p.cell.rowspan || 1) > 1) tcPr += '<w:vMerge w:val="restart"/>';
      const fill = validDocxFill(p.cell.docxFill)
        ? p.cell.docxFill
        : !p.cont && (p.cell.header || head)
          ? 'D9E2F3'
          : null;
      if (fill) tcPr += `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>`;
      if (!p.cont && p.cell.valign) tcPr += `<w:vAlign w:val="${VALIGN[p.cell.valign]}"/>`;
      let inner = '';
      if (!p.cont) {
        const blocks = p.cell.align
          ? p.cell.blocks.map((b) => (b.kind ? b : { ...b, align: b.align || p.cell.align }))
          : p.cell.blocks;
        inner = docxBlocks({ blocks }, media, t, {
          style: 'Cell',
          width: Math.max(1, w - 216),
          depth: depth + 1,
          runExtra: p.cell.header || head ? { bold: true } : {},
        });
      }
      // Her hucre bir paragrafla bitmeli (OOXML kurali).
      if (!/<\/w:p>$/.test(inner)) inner += wpara('', pStyle('Cell'));
      xml += `<w:tc><w:tcPr>${tcPr}</w:tcPr>${inner}</w:tc>`;
    }
    xml += '</w:tr>';
  });
  return `${xml}</w:tbl>`;
}

/**
 * Model bloklarini WordprocessingML'e cevirir.
 * opts: { style='Body', width (twips), depth, runExtra }
 */
export function docxBlocks(desc, media, t, opts = {}) {
  const style = opts.style || 'Body';
  const width = opts.width || 9638;
  const depth = opts.depth || 0;
  const indexes = media?.wordIndexes;
  const index = (depth === 0 || indexes?.inCells) && indexes?.plan(desc.blocks, opts.wordBody, style);
  let xml = '';
  for (const b of desc.blocks) {
    const caption = index && index.captions.get(b);
    if (caption) {
      const align = JC[caption.align] ? `<w:jc w:val="${JC[caption.align]}"/>` : '';
      xml += wpara(
        caption.prefix + docxRuns(caption.title, media, {}, width),
        pStyle('Caption') + (caption.keep ? '<w:keepNext/>' : '') + align,
      );
      if (b.kind !== 'table') continue;
    }
    if (b.kind === 'hr') {
      xml += wpara(
        '',
        `${pStyle(style)}<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr>`,
      );
    } else if (b.kind === 'table') {
      xml += docxTableBlock(caption ? { ...b.table, caption: null } : b.table, media, t, width, depth);
      // Ardisik iki tablo Word'de birlesir; ayirici bos paragraf.
      xml += wpara('', pStyle(style));
    } else {
      const runs = index ? index.references(b.runs) : b.runs;
      xml += paraXml(runs === b.runs ? b : { ...b, runs }, media, style, opts.runExtra, width);
    }
  }
  return xml;
}

// ---------------------------------------------------------------------------
//  HTML
// ---------------------------------------------------------------------------
export const escHtml = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export function htmlRuns(runs, opts = {}) {
  let html = '';
  for (const r of runs) {
    if (r.br) html += '<br>';
    else if (r.image) {
      html += `<img alt="${escHtml(r.image.alt || '')}" width="${r.image.cx}" height="${r.image.cy}" src="data:${r.image.mime};base64,${r.image.data.toString('base64')}">`;
    } else if (r.text) {
      let st = '';
      if (r.bold) st += 'font-weight:700;';
      if (r.italic) st += 'font-style:italic;';
      if (r.underline) st += 'text-decoration:underline;';
      if (r.strike) st += 'text-decoration:line-through;';
      if (r.color) st += `color:#${r.color};`;
      if (r.size) st += `font-size:${r.size}pt;`;
      let inner = escHtml(r.text);
      if (r.code) inner = `<code>${inner}</code>`;
      if (r.sub) inner = `<sub>${inner}</sub>`;
      else if (r.sup) inner = `<sup>${inner}</sup>`;
      let h = st ? `<span style="${st}">${inner}</span>` : inner;
      const link = r.link;
      if (link?.kind === 'external') {
        h = externalLinksClickable(opts.env)
          ? `<a href="${escHtml(link.href)}" rel="noopener noreferrer">${h}</a>`
          : `<span class="ext-link" title="${escHtml(link.href)}">${h}</span>${
              r.text.trim() !== link.href ? ` <span class="ext-url">⟨${escHtml(link.href)}⟩</span>` : ''
            }`;
      } else if (link?.kind === 'item' || link?.kind === 'doc') {
        const anchor = link.available && link.kind === 'item' && opts.anchorOf ? opts.anchorOf(link.id) : null;
        if (!link.available) h = `<span class="ref-unavailable">${escHtml(r.text)}</span>`;
        else if (anchor) h = `<a class="ref" href="#${escHtml(anchor)}">${h}</a>`;
        else h = `<span class="ref">${h}</span>`;
      }
      html += h;
    }
  }
  return html;
}

function htmlTableBlock(tb, opts) {
  let h = '<table class="rt">';
  if (tb.caption?.length) h += `<caption>${htmlRuns(tb.caption, opts)}</caption>`;
  if (tb.colWidths.some(Boolean))
    h += `<colgroup>${tb.colWidths.map((w) => (w ? `<col style="width:${escHtml(w)}">` : '<col>')).join('')}</colgroup>`;
  let section = null;
  for (const row of tb.rows) {
    if (row.section !== section) {
      if (section) h += `</${section}>`;
      section = row.section;
      h += `<${section}>`;
    }
    h += '<tr>';
    for (const c of row.cells) {
      const tag = c.header ? 'th' : 'td';
      let st = '';
      if (c.align) st += `text-align:${c.align};`;
      if (c.valign) st += `vertical-align:${c.valign};`;
      if (c.width) st += `width:${c.width};`;
      h +=
        `<${tag}${c.colspan > 1 ? ` colspan="${c.colspan}"` : ''}${c.rowspan > 1 ? ` rowspan="${c.rowspan}"` : ''}` +
        `${st ? ` style="${st}"` : ''}>${htmlBlocks({ blocks: c.blocks }, opts)}</${tag}>`;
    }
    h += '</tr>';
  }
  if (section) h += `</${section}>`;
  return `${h}</table>`;
}

/** Model bloklarini (guvenli, yeniden uretilmis) HTML'e cevirir. */
export function htmlBlocks(desc, opts = {}) {
  let h = '';
  for (const b of desc.blocks) {
    if (b.kind === 'hr') h += '<hr>';
    else if (b.kind === 'table') h += htmlTableBlock(b.table, opts);
    else {
      const st = b.align ? ` style="text-align:${b.align}"` : '';
      let p;
      if (b.list) {
        const marker = b.list.ordered ? orderedLabel(b.list) : ['•', '–', '▪'][(b.list.level - 1) % 3];
        p = `<p class="li" style="margin-left:${b.list.level * 1.4}em;text-indent:-1.1em">${escHtml(marker)}&nbsp;${htmlRuns(b.runs, opts)}</p>`;
      } else if (b.heading) p = `<h${b.heading} class="rt-h"${st}>${htmlRuns(b.runs, opts)}</h${b.heading}>`;
      else p = `<p${st}>${htmlRuns(b.runs, opts)}</p>`;
      h += b.quote ? `<blockquote>${p}</blockquote>` : p;
    }
  }
  return h;
}
