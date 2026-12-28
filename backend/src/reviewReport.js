// ============================================================================
//  reviewReport.js — Faz 2 (IP-2.6): gozden gecirme kaydinin DOCX / XLSX
//  ciktisi. Kapanmis kampanyada degistirilemez kayittan (ReviewRecord.content),
//  acik kampanyada canli icerikten "TASLAK" isaretiyle uretilir. docxTables.js
//  ve xlsxStream.js YALNIZ OKUNARAK kullanilir (dis kitaplik yok, kapali ag).
// ============================================================================
import { buildTableDocx } from './docxTables.js';
import { XlsxStreamWriter, XLSX_STYLE } from './xlsxStream.js';
import { safeFileName } from './chainCommon.js';
import { localMinute } from './localTime.js';

const LABELS = {
  tr: {
    title: 'Gözden Geçirme Kaydı',
    draft: 'TASLAK — kampanya kapanmadı; bu çıktı kayıt değildir',
    purpose: 'Amaç',
    scope: 'Kapsam',
    moderator: 'Moderatör',
    opened: 'Açılış',
    closed: 'Kapanış',
    hash: 'İçerik özeti (SHA-256)',
    signature: 'İmza',
    signed: 'İmzalı',
    unsigned: 'İmzasız',
    reviewer: 'Gözden geçiren',
    item: 'Madde',
    summary: 'Özet',
    reviewers: 'Gozden gecirenler',
    items: 'Maddeler',
    findings: 'Bulgular',
    waived: 'muaf',
    none: 'karar yok',
    cols: ['Bulgu', 'Madde', 'Tür', 'Önem', 'Metin', 'Yazar', 'Durum', 'Karar', 'Gerekçe', 'Öneri'],
    revCols: [
      'Ad',
      'Rol',
      'Zorunlu',
      'Karar',
      'Açıklama',
      'Karar zamanı',
      'İmza',
      'Muaf',
      'Muafiyet gerekçesi',
      'İncelenen madde',
    ],
    itemCols: [
      'Madde',
      'Bölüm',
      'Tür',
      'Açılış sürümü',
      'Kapanış sürümü',
      'Gözden geçirme sırasında değişti',
      'İnceleyen sayısı',
      'Bulgu sayısı',
      'Kapsam',
    ],
    scopeIn: 'kapsamda',
    scopeAdded: 'sonradan eklendi',
    scopeRemoved: 'kapsamdan çıkarıldı',
    yes: 'Evet',
    no: 'Hayır',
    marking: 'Gizlilik seviyesi',
  },
  en: {
    title: 'Review Record',
    draft: 'DRAFT — campaign not closed; this output is not a record',
    purpose: 'Purpose',
    scope: 'Scope',
    moderator: 'Moderator',
    opened: 'Opened',
    closed: 'Closed',
    hash: 'Content digest (SHA-256)',
    signature: 'Signature',
    signed: 'Signed',
    unsigned: 'Unsigned',
    reviewer: 'Reviewer',
    item: 'Item',
    summary: 'Summary',
    reviewers: 'Reviewers',
    items: 'Items',
    findings: 'Findings',
    waived: 'waived',
    none: 'no verdict',
    cols: ['Finding', 'Item', 'Type', 'Severity', 'Text', 'Author', 'Status', 'Disposition', 'Rationale', 'Proposal'],
    revCols: [
      'Name',
      'Role',
      'Required',
      'Verdict',
      'Comment',
      'Verdict time',
      'Signature',
      'Waived',
      'Waiver reason',
      'Reviewed items',
    ],
    itemCols: [
      'Item',
      'Section',
      'Type',
      'Version at start',
      'Version at close',
      'Changed during review',
      'Reviewers',
      'Findings',
      'Scope',
    ],
    scopeIn: 'in scope',
    scopeAdded: 'added later',
    scopeRemoved: 'removed from scope',
    yes: 'Yes',
    no: 'No',
    marking: 'Classification level',
  },
};

const proposalText = (p) =>
  p ? `${p.code} ${p.field}: ${p.status}${p.appliedVersion ? ` (v${p.appliedVersion})` : ''}` : '';

/** Maddenin kapsama giris / kapsamdan cikis notu (sonradan eklenen ya da cikarilan icin). */
function scopeNote(T, i, sep) {
  const log = Array.isArray(i.scopeEvents) ? i.scopeEvents : [];
  const parts = [];
  for (const e of log)
    parts.push(
      `${e.action === 'add' ? T.scopeAdded : T.scopeRemoved} ${String(e.at || '')
        .slice(0, 16)
        .replace('T', ' ')}${e.reason ? ` (${e.reason})` : ''}`,
    );
  if (!parts.length && i.inScope === false) parts.push(T.scopeRemoved);
  return parts.length ? `${sep}${parts.join('; ')}` : '';
}

function findingRows(content) {
  return content.findings.map((f) => [
    f.code,
    f.item || '',
    f.type,
    f.severity,
    f.text,
    `${f.author?.name || ''}${f.author?.roleKey ? ` (${f.author.roleKey})` : ''}`,
    f.status,
    f.disposition || '',
    f.dispositionRationale || '',
    proposalText(f.proposal),
  ]);
}

/**
 * Raporu yanita yazar.
 * @param {import('express').Response} res
 * @param {object} content  kayit icerigi (buildRecordContent)
 * @param {{ draft:boolean, contentHash:string, signed:boolean, clearanceLevel:number }} meta
 */
export async function writeReviewReport(res, content, meta, { format = 'docx', lang = 'tr' } = {}) {
  const T = LABELS[lang] || LABELS.tr;
  const c = content.campaign;
  const base = `${safeFileName(c.code)}_${safeFileName(c.title)}${meta.draft ? '_TASLAK' : ''}`;
  res.setHeader('X-Classification-Level', String(meta.clearanceLevel ?? 1));
  res.setHeader('X-Content-Hash', meta.contentHash);
  if (format === 'json')
    return res.json({ draft: meta.draft, contentHash: meta.contentHash, signed: meta.signed, content });
  if (format === 'docx') {
    const info = [
      [T.purpose, c.purpose || '-'],
      [
        T.scope,
        c.document
          ? `${c.document.code} ${c.document.title || ''} ${c.document.versionLabel || ''}`.trim()
          : c.scopeType,
      ],
      [T.moderator, c.moderator?.name || '-'],
      [T.opened, localMinute(c.openedAt)],
      [T.closed, localMinute(c.closedAt) || '-'],
      [T.hash, meta.contentHash],
      [T.signature, meta.signed ? T.signed : T.unsigned],
    ];
    for (const p of content.participants)
      info.push([
        `${T.reviewer} — ${p.name} (${p.roleKey})`,
        `${p.waived ? `${T.waived}: ${p.waiveReason || ''}` : p.verdict || T.none}${p.verdictComment ? ` — ${p.verdictComment}` : ''}${p.signed ? ` — ${T.signed} ${localMinute(p.signedAt)}` : ''}; ${p.reviewedItems}/${content.items.length}`,
      ]);
    for (const i of content.items.slice(0, 1000))
      info.push([
        `${T.item} ${i.label}`,
        `v${i.versionAtStart} → v${i.versionAtClose ?? '-'}${i.changedDuringReview ? ' *' : ''}${scopeNote(T, i, ' — ')}`,
      ]);
    const widths = [1000, 2000, 1100, 1000, 3200, 1500, 1100, 1300, 1700, 1670];
    const buf = buildTableDocx({
      title: `${T.title} — ${c.code}${meta.draft ? ' (TASLAK)' : ''}`,
      subtitle: meta.draft ? `${c.title} — ${T.draft}` : c.title,
      info,
      columns: T.cols.map((head, i) => ({ head, width: widths[i] })),
      rows: findingRows(content),
      marking: `${T.marking}: ${meta.clearanceLevel ?? 1}${meta.draft ? ` — ${T.draft}` : ''}`,
    });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename="${base}.docx"`);
    return res.end(buf);
  }
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${base}.xlsx"`);
  const names = [T.summary, T.reviewers, T.items, T.findings];
  const w = new XlsxStreamWriter(res, names);
  await w.start();
  await w.addSheet(T.summary, { widths: [32, 80] }, async (s) => {
    await s.addRow([`${T.title} — ${c.code}`], XLSX_STYLE.TITLE);
    if (meta.draft) await s.addRow([T.draft]);
    for (const [k, v] of [
      ['Title', c.title],
      [T.purpose, c.purpose],
      [T.scope, c.document ? `${c.document.code} ${c.document.title || ''}` : c.scopeType],
      [T.moderator, c.moderator?.name || ''],
      [T.opened, localMinute(c.openedAt)],
      [T.closed, localMinute(c.closedAt)],
      [T.hash, meta.contentHash],
      [T.signature, meta.signed ? T.signed : T.unsigned],
      [T.items, content.summary.items],
      [T.findings, content.summary.findings.total],
      [T.marking, meta.clearanceLevel ?? 1],
    ])
      await s.addRow([k, v]);
  });
  await w.addSheet(T.reviewers, { widths: [24, 18, 10, 24, 40, 18, 18, 8, 30, 14] }, async (s) => {
    await s.addRow(T.revCols, XLSX_STYLE.HEADER_BLUE);
    for (const p of content.participants)
      await s.addRow([
        p.name,
        p.roleKey,
        p.required ? T.yes : T.no,
        p.verdict || '',
        p.verdictComment || '',
        localMinute(p.verdictAt),
        p.signed ? localMinute(p.signedAt) : '',
        p.waived ? T.yes : T.no,
        p.waiveReason || '',
        p.reviewedItems,
      ]);
  });
  await w.addSheet(T.items, { widths: [50, 10, 14, 12, 12, 12, 12, 10, 44] }, async (s) => {
    await s.addRow(T.itemCols, XLSX_STYLE.HEADER_BLUE);
    for (const i of content.items)
      await s.addRow([
        i.label,
        i.sectionNumber || '',
        i.entityType,
        i.versionAtStart,
        i.versionAtClose ?? '',
        i.changedDuringReview ? T.yes : T.no,
        i.reviewedBy.length,
        i.findings,
        scopeNote(T, i, '') || T.scopeIn,
      ]);
  });
  await w.addSheet(T.findings, { widths: [10, 40, 16, 10, 60, 24, 14, 18, 40, 30] }, async (s) => {
    await s.addRow(T.cols, XLSX_STYLE.HEADER_BLUE);
    for (const row of findingRows(content)) await s.addRow(row);
  });
  await w.finish();
}
