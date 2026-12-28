// ============================================================================
//  redlineExport.js — 5a (IP-3.7 / IP-5.4): belge farkinin kirmizi cizgili
//  ciktisi. Belge YENI sirasiyla yazilir; eklenen metin alti cizili, silinen
//  metin ustu cizili; tasinan dugumde eski -> yeni bolum numarasi. Basta
//  degisiklik ozeti ve degisiklik tablosu.
//    format = docx  WordprocessingML (elle, ZipStreamWriter ile akista)
//    format = html  tek dosya, yazdirmaya hazir (betik yok, CSP sandbox)
//    format = xlsx  degisiklik listesi (Ozet + Degisiklikler sayfalari)
//  Ham HTML aktarilmaz: metin alanlari wordDiff.htmlToText ile duz metne cevrilir.
// ============================================================================
import { ZipStreamWriter } from './zipUtil.js';
import { XlsxStreamWriter, XLSX_STYLE, xmlEscape } from './xlsxStream.js';
import { htmlToText } from './wordDiff.js';
import { safeFileName } from './chainCommon.js';
import { localDay, localMinute } from './localTime.js';
import { lossParagraph, lossText, recordLoss, sendReviewedWord } from './wordExportQuality.js';
import { MARKS, markText } from './markLabels.js';

const L = {
  tr: {
    title: 'Değişiklik raporu (kırmızı çizgili)',
    from: 'Eski',
    to: 'Yeni',
    live: 'Güncel (canlı)',
    marking: 'Gizlilik',
    generated: 'Oluşturma',
    summary: 'Değişiklik özeti',
    changes: 'Değişiklikler',
    document: 'Belge (yeni sıra)',
    kind: 'Tür',
    change: 'Değişiklik',
    code: 'Kod / Bölüm',
    detail: 'Ayrıntı',
    field: 'Alan',
    oldV: 'Eski değer',
    newV: 'Yeni değer',
    version: 'Sürüm',
    label: 'Başlık / Etiket',
    section: 'Bölüm',
    moved: 'Taşındı',
    added: 'Eklendi',
    removed: 'Çıkarıldı',
    changed: 'Değişti',
    noChanges: 'Fark yok.',
    approval: 'Onay durumu',
    kinds: { node: 'Düğüm', item: 'Madde', link: 'Bağlantı', compliance: 'Uyum', document: 'Belge' },
    metric: 'Ölçüt',
    value: 'Değer',
    legend: 'Altı çizili: eklenen · Üstü çizili: silinen',
    levels: ['', 'Tasnif dışı', 'Hizmete özel', 'Gizli', 'Çok gizli', 'Çok gizli'],
  },
  en: {
    title: 'Change report (redline)',
    from: 'From',
    to: 'To',
    live: 'Current (live)',
    marking: 'Classification',
    generated: 'Generated',
    summary: 'Change summary',
    changes: 'Changes',
    document: 'Document (new order)',
    kind: 'Kind',
    change: 'Change',
    code: 'Code / Section',
    detail: 'Detail',
    field: 'Field',
    oldV: 'Old value',
    newV: 'New value',
    version: 'Version',
    label: 'Title / Label',
    section: 'Section',
    moved: 'Moved',
    added: 'Added',
    removed: 'Removed',
    changed: 'Changed',
    noChanges: 'No differences.',
    approval: 'Approval state',
    kinds: { node: 'Node', item: 'Item', link: 'Link', compliance: 'Compliance', document: 'Document' },
    metric: 'Metric',
    value: 'Value',
    legend: 'Underlined: inserted · Struck through: deleted',
    levels: ['', 'Unclassified', 'Restricted', 'Secret', 'Top secret', 'Top secret'],
  },
};

const sideLabel = (m, t) =>
  m.live
    ? t.live
    : `${m.versionLabel || ''}${m.name ? ` — ${m.name}` : ''}${m.createdAt ? ` (${localDay(m.createdAt)})` : ''}`;

const plain = (v) => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') return JSON.stringify(v);
  return htmlToText(String(v));
};

function changeDetail(c, t) {
  const parts = [];
  if (c.change === 'moved') parts.push(`${t.moved}: ${c.fromSection || '-'} → ${c.toSection || '-'}`);
  for (const f of c.fields || []) parts.push(f.field);
  for (const a of c.attributes || []) parts.push(`${a.label || a.key}: ${plain(a.from)} → ${plain(a.to)}`);
  if (c.approval)
    parts.push(
      `${t.approval}: ${c.approval.from.approvalStatus}${c.approval.from.locked ? '🔒' : ''} → ${c.approval.to.approvalStatus}${c.approval.to.locked ? '🔒' : ''}`,
    );
  if (c.kind === 'link')
    parts.push(
      `${c.fromCode} —${c.type}→ ${c.toCode}${c.external && c.otherDocumentCode ? ` (${c.otherDocumentCode})` : ''}`,
    );
  if ((c.fromVersion != null || c.toVersion != null) && c.kind === 'item')
    parts.push(`v${c.fromVersion ?? '-'} → v${c.toVersion ?? '-'}`);
  return parts.join('; ');
}

const codeOfChange = (c) =>
  c.kind === 'node'
    ? `${c.toSection || c.fromSection || ''} ${c.label || ''}`.trim()
    : c.kind === 'item'
      ? `${c.code || ''}${c.title ? ` — ${c.title}` : ''}`
      : c.kind === 'link'
        ? `${c.fromCode} → ${c.toCode}`
        : c.code || c.documentId || '';

/** Yeni sira + cikarilan dugumler eski konumlarina yakin yerde. */
function redlineOrder(A, B) {
  const listB = [...B.st.nodes.values()].sort((a, b) => a.order - b.order);
  const listA = [...A.st.nodes.values()].sort((a, b) => a.order - b.order);
  const after = new Map(); // B dugum kimligi (ya da '__start') -> sonrasina konacak cikarilanlar
  let anchor = '__start';
  for (const n of listA) {
    if (B.st.nodes.has(n.id)) {
      anchor = n.id;
      continue;
    }
    if (!after.has(anchor)) after.set(anchor, []);
    after.get(anchor).push(n);
  }
  const out = [];
  for (const n of after.get('__start') || []) out.push({ node: n, side: 'A' });
  for (const n of listB) {
    out.push({ node: n, side: 'B' });
    for (const r of after.get(n.id) || []) out.push({ node: r, side: 'A' });
  }
  return out;
}

/**
 * Bir dugumun yazdirma blogu (renderer'dan bagimsiz).
 * @returns {{ depth, status, heading?, code?, number, segments: Array<{label?, ops}> , note? }}
 */
function blocksFor(diff, t, ctx) {
  const { from: A, to: B } = diff;
  const nodeCh = new Map();
  const itemCh = new Map();
  for (const c of diff.changes) {
    if (c.kind === 'node') {
      if (!nodeCh.has(c.nodeId)) nodeCh.set(c.nodeId, []);
      nodeCh.get(c.nodeId).push(c);
    } else if (c.kind === 'item') itemCh.set(c.entityId, c);
  }
  const blocks = [];
  for (const { node: n, side } of redlineOrder(A, B)) {
    const st = side === 'A' ? A.st : B.st;
    const chs = nodeCh.get(n.id) || [];
    const status = side === 'A' ? 'removed' : chs.some((c) => c.change === 'added') ? 'added' : null;
    const moved = chs.find((c) => c.change === 'moved');
    const changed = chs.find((c) => c.change === 'changed');
    // The comparison renderer displays text and changed cell grids, never embedded images.
    // Count placements once per compared node, including images only on the old side.
    const sourceOf = (state) => {
      const row = state.nodes.get(n.id);
      if (!row) return '';
      return String(state.items.get(row.requirementId || row.testCaseId)?.data?.description ?? row.body ?? '');
    };
    const old = sourceOf(A.st),
      fresh = sourceOf(B.st);
    const countTag = (re) => Math.max(old.match(re)?.length || 0, fresh.match(re)?.length || 0);
    recordLoss(ctx, 'images', countTag(/<img\b/gi));
    const whole = (text) => [{ op: status === 'removed' ? 'del' : status === 'added' ? 'ins' : 'eq', text }];
    const fieldOps = (fields, name, current) => {
      const f = (fields || []).find((x) => x.field === name);
      if (f?.diff) return f.diff;
      return whole(plain(current));
    };
    const fieldTables = (fields, name) => {
      const f = (fields || []).find((x) => x.field === name);
      return f?.tables?.some((tb) => tb.status !== 'eq') ? f.tables : null;
    };
    const blk = {
      depth: n.depth || 0,
      status,
      number: n.number || n.sectionNumber || '',
      note: moved ? `${t.moved}: ${moved.fromSection || '-'} → ${moved.toSection || '-'}` : null,
      kind: n.kind,
      segments: [],
    };
    if (n.kind === 'heading') {
      blk.headingOps = status ? whole(n.heading || '') : fieldOps(changed?.fields, 'heading', n.heading);
    } else if (n.requirementId || n.testCaseId) {
      const it = st.items.get(n.requirementId || n.testCaseId);
      if (!it) {
        recordLoss(ctx, 'missing');
        continue;
      }
      const ic = status ? null : itemCh.get(it.id);
      blk.code = it.data.text_id;
      blk.version =
        ic && ic.fromVersion !== ic.toVersion
          ? `v${ic.fromVersion ?? '-'} → v${ic.toVersion ?? '-'}`
          : `v${it.data.version ?? '-'}`;
      blk.titleOps = ic ? fieldOps(ic.fields, 'title', it.data.title) : whole(it.data.title || '');
      blk.segments.push({
        ops: ic ? fieldOps(ic.fields, 'description', it.data.description) : whole(plain(it.data.description)),
        tables: ic ? fieldTables(ic.fields, 'description') : null,
      });
      for (const f of (ic?.fields || []).filter((x) => !['title', 'description'].includes(x.field)))
        blk.segments.push({
          label: f.field,
          ops: f.diff || [
            { op: 'del', text: plain(f.from) },
            { op: 'ins', text: plain(f.to) },
          ],
        });
      for (const a of ic?.attributes || [])
        blk.segments.push({
          label: a.label || a.key,
          ops: [
            ...(a.from != null ? [{ op: 'del', text: plain(a.from) }] : []),
            ...(a.from != null && a.to != null ? [{ op: 'eq', text: ' ' }] : []),
            ...(a.to != null ? [{ op: 'ins', text: plain(a.to) }] : []),
          ],
        });
      if (ic?.approval)
        blk.segments.push({
          label: t.approval,
          ops: [
            { op: 'del', text: String(ic.approval.from.approvalStatus) },
            { op: 'eq', text: ' ' },
            { op: 'ins', text: String(ic.approval.to.approvalStatus) },
          ],
        });
    } else {
      if (n.clauseNo) blk.code = n.clauseNo;
      blk.segments.push({
        ops: status ? whole(plain(n.body)) : fieldOps(changed?.fields, 'body', n.body),
        tables: status ? null : fieldTables(changed?.fields, 'body'),
      });
    }
    const shown = blk.segments.reduce((count, segment) => count + (segment.tables?.length || 0), 0);
    recordLoss(ctx, 'flattened', Math.max(0, countTag(/<table\b/gi) - shown));
    blocks.push(blk);
  }
  return blocks;
}

function summaryRows(diff, t) {
  const s = diff.summary;
  return [
    [`${t.kinds.node} — ${t.added}`, s.nodes.added],
    [`${t.kinds.node} — ${t.removed}`, s.nodes.removed],
    [`${t.kinds.node} — ${t.moved}`, s.nodes.moved],
    [`${t.kinds.node} — ${t.changed}`, s.nodes.changed],
    [`${t.kinds.item} — ${t.added}`, s.items.added],
    [`${t.kinds.item} — ${t.removed}`, s.items.removed],
    [`${t.kinds.item} — ${t.changed}`, s.items.changed],
    [t.approval, s.approval.changed],
    [`${t.kinds.link} — ${t.added}`, s.links.added],
    [`${t.kinds.link} — ${t.removed}`, s.links.removed],
    [`${t.kinds.compliance} — ${t.changed}`, s.compliance.changed + s.compliance.added + s.compliance.removed],
    [`${t.kinds.document} — ${t.changed}`, s.documents.changed],
  ];
}

// ---------------------------------------------------------------------------
//  DOCX
// ---------------------------------------------------------------------------
const W_NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
// eslint-disable-next-line no-control-regex
const BAD = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g;
const wt = (s) => `<w:t xml:space="preserve">${xmlEscape(String(s ?? '').replace(BAD, ''))}</w:t>`;
const wruns = (text, rPr = '') =>
  String(text ?? '')
    .split('\n')
    .map((line, i) => `${i ? '<w:r><w:br/></w:r>' : ''}<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}${wt(line)}</w:r>`)
    .join('');
const wp = (inner, pPr = '') => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${inner}</w:p>`;
const OP_RPR = {
  eq: '',
  ins: '<w:color w:val="1F6F2B"/><w:u w:val="single"/>',
  del: '<w:color w:val="B00020"/><w:strike/>',
};
const opsRuns = (ops, extra = '') => (ops || []).map((o) => wruns(o.text, `${extra}${OP_RPR[o.op] || ''}`)).join('');
const cellXml = (w, inner, head = false) =>
  `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${head ? '<w:shd w:val="clear" w:color="auto" w:fill="D9E2F3"/>' : ''}</w:tcPr>${wp(inner, '<w:spacing w:before="20" w:after="20"/>')}</w:tc>`;
function tableXml(widths, head, rows) {
  const total = widths.reduce((a, b) => a + b, 0);
  let x =
    `<w:tbl><w:tblPr><w:tblW w:w="${total}" w:type="dxa"/><w:tblLayout w:type="fixed"/>` +
    '<w:tblBorders><w:top w:val="single" w:sz="4" w:color="999999"/><w:left w:val="single" w:sz="4" w:color="999999"/>' +
    '<w:bottom w:val="single" w:sz="4" w:color="999999"/><w:right w:val="single" w:sz="4" w:color="999999"/>' +
    '<w:insideH w:val="single" w:sz="4" w:color="999999"/><w:insideV w:val="single" w:sz="4" w:color="999999"/></w:tblBorders></w:tblPr>' +
    `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`;
  if (head)
    x += `<w:tr><w:trPr><w:tblHeader/></w:trPr>${head.map((h, i) => cellXml(widths[i], wruns(h, '<w:b/><w:sz w:val="18"/>'), true)).join('')}</w:tr>`;
  for (const r of rows)
    x += `<w:tr>${r.map((v, i) => cellXml(widths[i], wruns(v, '<w:sz w:val="18"/>'))).join('')}</w:tr>`;
  return `${x}</w:tbl>`;
}

// Asama 6: tablo hucre farki. Degisen hucre sari, eklenen satir yesil, cikarilan kirmizi + ustu cizili.
const CELL_FILL = { changed: 'FFF2CC', added: 'E2EFDA', removed: 'FCE4E4' };
function tableDiffXml(tb) {
  const nCols = Math.max(1, ...tb.rows.map((r) => r.cells.length));
  const width = Math.floor(14000 / nCols);
  let x =
    (tb.caption ? wp(wruns(tb.caption, '<w:i/>')) : '') +
    `<w:tbl><w:tblPr><w:tblW w:w="${width * nCols}" w:type="dxa"/><w:tblLayout w:type="fixed"/>` +
    '<w:tblBorders><w:top w:val="single" w:sz="4" w:color="999999"/><w:left w:val="single" w:sz="4" w:color="999999"/>' +
    '<w:bottom w:val="single" w:sz="4" w:color="999999"/><w:right w:val="single" w:sz="4" w:color="999999"/>' +
    '<w:insideH w:val="single" w:sz="4" w:color="999999"/><w:insideV w:val="single" w:sz="4" w:color="999999"/></w:tblBorders></w:tblPr>' +
    `<w:tblGrid>${`<w:gridCol w:w="${width}"/>`.repeat(nCols)}</w:tblGrid>`;
  for (const r of tb.rows) {
    x += '<w:tr>';
    for (let k = 0; k < nCols; k++) {
      const c = r.cells[k] || { status: r.status, text: '' };
      const st = r.status === 'added' || r.status === 'removed' ? r.status : c.status;
      const inner = c.ops
        ? opsRuns(c.ops)
        : wruns(c.text, st === 'removed' ? OP_RPR.del : st === 'added' ? OP_RPR.ins : '');
      x +=
        `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${CELL_FILL[st] ? `<w:shd w:val="clear" w:color="auto" w:fill="${CELL_FILL[st]}"/>` : ''}</w:tcPr>` +
        `${wp(inner)}</w:tc>`;
    }
    x += '</w:tr>';
  }
  return `${x}</w:tbl>`;
}
function tableDiffHtml(tb) {
  let h = `<table class="tdiff">${tb.caption ? `<caption>${escHtml(tb.caption)}</caption>` : ''}`;
  for (const r of tb.rows) {
    h += `<tr class="${r.status}">`;
    for (const c of r.cells) {
      const st = r.status === 'added' || r.status === 'removed' ? r.status : c.status;
      const inner = c.ops ? htmlOps(c.ops) : escHtml(c.text);
      h += `<td class="${st}">${st === 'removed' ? `<del>${inner}</del>` : st === 'added' ? `<ins>${inner}</ins>` : inner}</td>`;
    }
    h += '</tr>';
  }
  return `${h}</table>`;
}

async function writeDocx(res, ctx) {
  const { t, diff, doc, project, marking } = ctx;
  const zip = new ZipStreamWriter(res);
  await zip.addFile(
    '[Content_Types].xml',
    `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '</Types>',
  );
  await zip.addFile(
    '_rels/.rels',
    `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  );
  await zip.addFile(
    'word/_rels/document.xml.rels',
    `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`,
  );
  await zip.addEntry('word/document.xml', async (write) => {
    let buf = '';
    const w = async (s) => {
      buf += s;
      if (buf.length > 65536) {
        const c = buf;
        buf = '';
        await write(c);
      }
    };
    const mark = markText(MARKS[ctx.lang === 'en' ? 'en' : 'tr'], marking);
    await w(`${XML}<w:document ${W_NS}><w:body>`);
    await w(wp(wruns(mark, '<w:b/><w:sz w:val="16"/>'), '<w:jc w:val="center"/>'));
    await w(wp(wruns(project?.name || '', '<w:sz w:val="28"/>')));
    await w(wp(wruns(`${doc.code} — ${doc.title}`, '<w:b/><w:sz w:val="32"/>')));
    await w(wp(wruns(t.title, '<w:sz w:val="24"/>')));
    await w(
      tableXml([2600, 11000], null, [
        [t.from, sideLabel(diff.from.meta, t)],
        [t.to, sideLabel(diff.to.meta, t)],
        [t.generated, localMinute(new Date())],
        [t.marking, t.levels[marking] || String(marking)],
      ]),
    );
    await w(wp(wruns(t.legend, '<w:i/><w:sz w:val="18"/>')));
    await w(wp(wruns(t.summary, '<w:b/><w:sz w:val="26"/>')));
    await w(
      tableXml(
        [9000, 2000],
        [t.metric, t.value],
        summaryRows(diff, t).map(([k, v]) => [k, String(v)]),
      ),
    );
    await w(wp(wruns(t.changes, '<w:b/><w:sz w:val="26"/>')));
    if (!diff.changes.length) await w(wp(wruns(t.noChanges)));
    else {
      for (let start = 0; start < diff.changes.length; start += 500) {
        const rows = diff.changes
          .slice(start, start + 500)
          .map((c) => [t.kinds[c.kind] || c.kind, t[c.change] || c.change, codeOfChange(c), changeDetail(c, t)]);
        await w(tableXml([1600, 1600, 4400, 6000], [t.kind, t.change, t.code, t.detail], rows));
      }
    }
    await w('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
    await w(wp(wruns(t.document, '<w:b/><w:sz w:val="26"/>')));
    for (const b of blocksFor(diff, t, ctx)) {
      const ind = `<w:ind w:left="${Math.min(b.depth, 8) * 360}"/>`;
      const baseRpr = b.status === 'removed' ? OP_RPR.del : b.status === 'added' ? OP_RPR.ins : '';
      if (b.kind === 'heading') {
        await w(
          wp(`${wruns(`${b.number} `, `<w:b/>${baseRpr}`)}${opsRuns(b.headingOps, '<w:b/><w:sz w:val="26"/>')}`, ind),
        );
      } else {
        const head = b.code ? `${wruns(`${b.code} `, `<w:b/>${baseRpr}`)}${opsRuns(b.titleOps, '<w:b/>')}` : '';
        if (head)
          await w(
            wp(
              `${head}${wruns(b.version ? `  (${b.version})` : '', '<w:color w:val="666666"/><w:sz w:val="16"/>')}`,
              ind,
            ),
          );
        for (const sgm of b.segments) {
          await w(wp(`${sgm.label ? wruns(`${sgm.label}: `, '<w:i/>') : ''}${opsRuns(sgm.ops)}`, ind));
          for (const tb of sgm.tables || []) await w(tableDiffXml(tb) + wp(''));
        }
      }
      if (b.note) await w(wp(wruns(b.note, '<w:i/><w:color w:val="1F4E79"/><w:sz w:val="16"/>'), ind));
    }
    await w(lossParagraph(ctx));
    await w(wp(wruns(mark, '<w:b/><w:sz w:val="16"/>'), '<w:jc w:val="center"/>'));
    await w(
      '<w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>',
    );
    if (buf) await write(buf);
  });
  await zip.finish({ endStream: false });
}

// ---------------------------------------------------------------------------
//  HTML
// ---------------------------------------------------------------------------
const escHtml = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const htmlOps = (ops) =>
  (ops || [])
    .map((o) => {
      const text = escHtml(o.text).replace(/\n/g, '<br>');
      return o.op === 'ins' ? `<ins>${text}</ins>` : o.op === 'del' ? `<del>${text}</del>` : text;
    })
    .join('');
const CSS =
  'body{font-family:system-ui,Segoe UI,Arial,sans-serif;margin:24px;color:#111}ins{color:#1f6f2b;text-decoration:underline}' +
  'del{color:#b00020;text-decoration:line-through}table{border-collapse:collapse;margin:8px 0}td,th{border:1px solid #999;padding:3px 6px;font-size:13px;vertical-align:top}' +
  'th{background:#d9e2f3}.mark{text-align:center;font-weight:bold;font-size:12px}.blk{margin:4px 0}.note{color:#1f4e79;font-style:italic;font-size:12px}' +
  '.removed{color:#b00020;text-decoration:line-through}.added{color:#1f6f2b}.v{color:#666;font-size:11px}h2{margin-top:24px}' +
  'table.tdiff td.changed{background:#fff2cc}table.tdiff td.added{background:#e2efda}table.tdiff td.removed{background:#fce4e4}';

async function writeHtml(res, ctx) {
  const { t, diff, doc, project, marking } = ctx;
  let buf = '';
  const w = async (s) => {
    buf += s;
    if (buf.length > 65536) {
      const c = buf;
      buf = '';
      if (!res.write(c)) await new Promise((r) => res.once('drain', r));
    }
  };
  const mark = markText(MARKS[ctx.lang === 'en' ? 'en' : 'tr'], marking);
  await w(
    `<!doctype html><html lang="${ctx.lang}"><head><meta charset="utf-8"><title>${escHtml(`${doc.code} — ${t.title}`)}</title><style>${CSS}</style></head><body>`,
  );
  await w(
    `<div class="mark">${escHtml(mark)}</div><h1>${escHtml(`${doc.code} — ${doc.title}`)}</h1><div>${escHtml(project?.name || '')}</div><h3>${escHtml(t.title)}</h3>`,
  );
  await w(
    `<table><tr><th>${escHtml(t.from)}</th><td>${escHtml(sideLabel(diff.from.meta, t))}</td></tr><tr><th>${escHtml(t.to)}</th><td>${escHtml(sideLabel(diff.to.meta, t))}</td></tr><tr><th>${escHtml(t.marking)}</th><td>${escHtml(t.levels[marking] || marking)}</td></tr></table><p><em>${escHtml(t.legend)}</em></p>`,
  );
  await w(`<h2>${escHtml(t.summary)}</h2><table><tr><th>${escHtml(t.metric)}</th><th>${escHtml(t.value)}</th></tr>`);
  for (const [k, v] of summaryRows(diff, t)) await w(`<tr><td>${escHtml(k)}</td><td>${v}</td></tr>`);
  await w(`</table><h2>${escHtml(t.changes)}</h2>`);
  if (!diff.changes.length) await w(`<p>${escHtml(t.noChanges)}</p>`);
  else {
    await w(
      `<table><tr><th>${escHtml(t.kind)}</th><th>${escHtml(t.change)}</th><th>${escHtml(t.code)}</th><th>${escHtml(t.detail)}</th></tr>`,
    );
    for (const c of diff.changes)
      await w(
        `<tr><td>${escHtml(t.kinds[c.kind] || c.kind)}</td><td>${escHtml(t[c.change] || c.change)}</td><td>${escHtml(codeOfChange(c))}</td><td>${escHtml(changeDetail(c, t))}</td></tr>`,
      );
    await w('</table>');
  }
  await w(`<h2>${escHtml(t.document)}</h2>`);
  for (const b of blocksFor(diff, t, ctx)) {
    const cls = b.status ? ` ${b.status}` : '';
    const pad = `style="margin-left:${Math.min(b.depth, 8) * 1.2}em"`;
    if (b.kind === 'heading')
      await w(`<h3 class="blk${cls}" ${pad}>${escHtml(b.number)} ${htmlOps(b.headingOps)}</h3>`);
    else {
      if (b.code)
        await w(
          `<div class="blk${cls}" ${pad}><strong>${escHtml(b.code)}</strong> <strong>${htmlOps(b.titleOps)}</strong> <span class="v">${escHtml(b.version || '')}</span></div>`,
        );
      for (const sgm of b.segments) {
        await w(
          `<div class="blk${cls}" ${pad}>${sgm.label ? `<em>${escHtml(sgm.label)}:</em> ` : ''}${htmlOps(sgm.ops)}</div>`,
        );
        for (const tb of sgm.tables || []) await w(`<div ${pad}>${tableDiffHtml(tb)}</div>`);
      }
    }
    if (b.note) await w(`<div class="note" ${pad}>${escHtml(b.note)}</div>`);
  }
  if (lossText(ctx)) await w(`<p><strong>${escHtml(lossText(ctx))}</strong></p>`);
  await w(`<div class="mark">${escHtml(mark)}</div></body></html>`);
  if (buf && !res.write(buf)) await new Promise((r) => res.once('drain', r));
}

// ---------------------------------------------------------------------------
//  XLSX (degisiklik listesi)
// ---------------------------------------------------------------------------
async function writeXlsx(res, ctx) {
  const { t, diff } = ctx;
  const sum = ctx.lang === 'en' ? 'Summary' : 'Özet';
  const chg = ctx.lang === 'en' ? 'Changes' : 'Değişiklikler';
  const x = new XlsxStreamWriter(res, [sum, chg]);
  await x.start();
  await x.addSheet(sum, { widths: [40, 30] }, async (s) => {
    await s.addRow([t.from, sideLabel(diff.from.meta, t)]);
    await s.addRow([t.to, sideLabel(diff.to.meta, t)]);
    await s.addRow([t.metric, t.value], XLSX_STYLE.HEADER_BLUE);
    for (const [k, v] of summaryRows(diff, t)) await s.addRow([k, v]);
  });
  await x.addSheet(chg, { widths: [12, 12, 18, 40, 16, 22, 50, 50, 12], freezeHeader: true }, async (s) => {
    await s.addRow(
      [t.kind, t.change, t.code, t.label, t.section, t.field, t.oldV, t.newV, t.version],
      XLSX_STYLE.HEADER_BLUE,
    );
    for (const c of diff.changes) {
      const code =
        c.kind === 'item' || c.kind === 'compliance'
          ? c.code
          : c.kind === 'link'
            ? `${c.fromCode} → ${c.toCode}`
            : c.code || '';
      const label = c.kind === 'node' ? c.label : c.kind === 'item' ? c.title : c.kind === 'link' ? c.type : '';
      const section =
        c.kind === 'node'
          ? c.change === 'moved'
            ? `${c.fromSection || '-'} → ${c.toSection || '-'}`
            : c.toSection || c.fromSection || ''
          : '';
      const version = c.kind === 'item' ? `${c.fromVersion ?? '-'} → ${c.toVersion ?? '-'}` : '';
      const base = [t.kinds[c.kind] || c.kind, t[c.change] || c.change, code || '', label || '', section];
      const rows = [
        ...(c.fields || []).map((f) => [f.field, plain(f.from), plain(f.to)]),
        ...(c.attributes || []).map((a) => [`attr:${a.label || a.key}`, plain(a.from), plain(a.to)]),
        ...(c.approval ? [[t.approval, c.approval.from.approvalStatus, c.approval.to.approvalStatus]] : []),
      ];
      if (!rows.length) await s.addRow([...base, '', '', '', version]);
      for (const r of rows) await s.addRow([...base, ...r, version]);
    }
  });
  await x.finish();
}

export async function writeRedline(res, ctx) {
  const t = L[ctx.lang] || L.tr;
  const full = { ...ctx, t };
  const toLabel = ctx.diff.to.meta.live ? 'guncel' : ctx.diff.to.meta.versionLabel || 'B';
  const base = `${safeFileName(ctx.doc.code)}_fark_${safeFileName(ctx.diff.from.meta.versionLabel || 'A')}_${safeFileName(toLabel)}`;
  if (ctx.format === 'docx') {
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename="${base}.docx"`);
    await sendReviewedWord(res, full, base, (out) => writeDocx(out, full));
  } else if (ctx.format === 'xlsx') {
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${base}.xlsx"`);
    await writeXlsx(res, full);
  } else {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    res.setHeader('Content-Disposition', `${ctx.download ? 'attachment' : 'inline'}; filename="${base}.html"`);
    await writeHtml(res, full);
  }
}
