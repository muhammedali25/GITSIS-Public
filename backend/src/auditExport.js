// ============================================================================
//  auditExport.js — Değişiklik Geçmişi ile doküman geçmişinin Excel dökümü.
//  Satırları çağıran okur. Burada yalnız sütunlar, bilgi sayfası ve dosyanın akışı vardır.
//  İki sıra kuralı: denetim kaydı yazılmadan dosya başlamaz, damgayı aşan satır yazılmaz.
// ============================================================================
import { bad, prisma, safeFileName } from './chainCommon.js';
import { XLSX_STYLE, XlsxStreamWriter } from './xlsxStream.js';
import { MARKS, markLabel, markText } from './markLabels.js';
import { localDay, localMinute } from './localTime.js';
import { resolveActorNames } from './actorNames.js';
import { enumLabel } from './reportLabels.js';
import { VALUE_MAX, actionName, entityName, fieldName, messageText, personIds, valueText } from './auditLabels.js';

export const AUDIT_EXPORT_MAX = 1_000_000;
const SHEETS = { tr: ['Değişiklik Geçmişi', 'Bilgi'], en: ['Change History', 'Info'] };

export const tooLarge = () => bad('Kayıt sayısı çok fazla. Süzgeçle daraltın.', 413, 'EXPORT_TOO_LARGE');

export const historyFileName = (name, ext) => `${safeFileName(name)}_Degisiklik_Gecmisi_${localDay()}.${ext}`;

const STATUS_LABELS = { status: ['requirementStatus', 'testVerdict'], verificationStatus: ['testVerdict'] };
const knownValue = (lang) => (field, value) => {
  for (const group of STATUS_LABELS[field] ?? []) {
    const label = enumLabel(group, value, lang);
    if (label !== String(value)) return label;
  }
  return null;
};

/**
 * İki sayfalı dökümü yanıta akıtır.
 * @param {{ filename, lang, marking, columns: string[], widths: number[], rows: AsyncIterable<any[]>,
 *           info: (counts: { rows: number, shortened: number }) => Array<[string, any]> }} o
 */
export async function streamHistoryXlsx(res, { filename, lang, marking, columns, widths, rows, info }) {
  const [main, about] = SHEETS[lang];
  const banner = markText(MARKS[lang], marking);
  const counts = { rows: 0, shortened: 0 };
  const cut = (value) => {
    if (typeof value !== 'string' || value.length <= VALUE_MAX) return value;
    counts.shortened += 1;
    return `${value.slice(0, VALUE_MAX - 20)}… ${lang === 'en' ? '(shortened)' : '(kısaltıldı)'}`;
  };
  res.status(200);
  res.set('Cache-Control', 'no-store');
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('X-Classification-Level', String(marking));
  res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.set('Content-Disposition', `attachment; filename="${filename}"`);
  const book = new XlsxStreamWriter(res, [main, about]);
  await book.start();
  await book.addSheet(
    main,
    { widths, freezeHeader: true, autoFilter: true, fitToWidth: true, landscape: true, banner },
    async (sheet) => {
      await sheet.addRow(columns, XLSX_STYLE.HEADER_BLUE);
      for await (const row of rows) {
        counts.rows += 1;
        await sheet.addRow(row.map(cut), XLSX_STYLE.WRAPPED);
      }
    },
  );
  await book.addSheet(about, { widths: [30, 80], fitToWidth: true, banner }, async (sheet) => {
    await sheet.addRow(lang === 'en' ? ['Field', 'Value'] : ['Alan', 'Değer'], XLSX_STYLE.HEADER_BLUE);
    for (const row of info(counts)) await sheet.addRow(row, XLSX_STYLE.WRAPPED);
    await sheet.addRow([MARKS[lang].marking, markLabel(MARKS[lang], marking)], XLSX_STYLE.WRAPPED);
  });
  await book.finish();
}

export const AUDIT_COLUMNS = {
  tr: ['Tarih ve Saat', 'Kullanıcı', 'İşlem', 'Kayıt', 'Açıklama', 'Alan', 'Eski Değer', 'Yeni Değer', 'Gerekçe'],
  en: ['Date and time', 'User', 'Action', 'Record', 'Description', 'Field', 'Old value', 'New value', 'Reason'],
};
export const AUDIT_WIDTHS = [18, 24, 28, 20, 60, 26, 50, 50, 40];
const BATCH_TAG = /\s*\[toplu:[0-9a-f-]{8,36}\]$/i;

const personName = (who, lang) => {
  if (!who) return '';
  const name = who.name || who.username;
  if (!who.deleted) return name ?? '';
  const gone = lang === 'en' ? 'Deleted user' : 'Silinmiş kullanıcı';
  return name ? `${name} (${gone})` : gone;
};

/** Okunan sayfayı Excel satırlarına çevirir. `names` sayfalar arasında korunur. */
export async function auditRows(rows, names, lang) {
  const wanted = rows.flatMap((r) => [r.actor, ...personIds(r)]).filter((id) => id && !names.has(id));
  if (wanted.length) {
    const found = await resolveActorNames(prisma, wanted);
    for (const id of wanted) names.set(id, found.get(id) ?? null);
  }
  const people = new Map([...names].flatMap(([id, who]) => (who ? [[id, personName(who, lang)]] : [])));
  const known = knownValue(lang);
  return rows.map((r) => {
    const value = (raw) => valueText(raw, { field: r.field, entityType: r.entityType, lang, names: people, known });
    const who = r.actor ? names.get(r.actor) : null;
    const gone = r.actor && !who ? personName({ deleted: true }, lang) : '';
    return [
      localMinute(r.createdAt),
      personName(who, lang) || gone,
      actionName(r.displayAction ?? r.action, lang),
      r.textId || entityName(r.entityType, lang),
      messageText(String(r.message ?? '').replace(BATCH_TAG, ''), r.action),
      fieldName(r.field, lang, r.entityType),
      value(r.oldValue),
      value(r.newValue),
      r.reason ?? '',
    ];
  });
}

const INFO = {
  tr: {
    project: 'Proje',
    document: 'Doküman',
    created: 'Oluşturulma zamanı',
    by: 'Oluşturan',
    rows: 'Kayıt sayısı',
    shortened: 'Kısaltılan hücre sayısı',
    filters: 'Süzgeçler',
    none: 'Yok',
    action: 'İşlem',
    entityType: 'Kayıt türü',
    entityId: 'Tek kaydın geçmişi',
    actor: 'Kullanıcı',
    q: 'Arama',
    from: 'Başlangıç',
    to: 'Bitiş',
    category: 'Olay türü',
    yes: 'Evet',
  },
  en: {
    project: 'Project',
    document: 'Document',
    created: 'Created at',
    by: 'Created by',
    rows: 'Number of records',
    shortened: 'Shortened cells',
    filters: 'Filters',
    none: 'None',
    action: 'Action',
    entityType: 'Record type',
    entityId: 'History of one record',
    actor: 'User',
    q: 'Search',
    from: 'From',
    to: 'To',
    category: 'Event type',
    yes: 'Yes',
    language: 'Language',
    recorded: 'Descriptions and reasons are in the language they were recorded in.',
    recordedReasons: 'Reasons are in the language they were recorded in.',
  },
};

/** Bilgi sayfasının ortak satırları. Süzgeçte kimlik değil ad yazılır. */
export function infoRows({ lang, project, document, by, filters = {}, names = new Map() }) {
  const t = INFO[lang];
  const list = (raw, map) =>
    String(raw)
      .split(',')
      .map((x) => map(x.trim()))
      .join(', ');
  const show = {
    action: (v) => list(v, (x) => actionName(x, lang)),
    entityType: (v) => list(v, (x) => entityName(x, lang)),
    actor: (v) => list(v, (x) => personName(names.get(x), lang) || '…'),
    entityId: () => t.yes,
    from: (v) => localMinute(v),
    to: (v) => localMinute(v),
  };
  const used = Object.entries(filters).map(([k, v]) => `${t[k] ?? k}: ${show[k] ? show[k](v) : v}`);
  return (counts) => [
    ...(project ? [[t.project, project]] : []),
    ...(document ? [[t.document, document]] : []),
    [t.created, localMinute(new Date())],
    [t.by, by],
    [t.rows, counts.rows],
    ...(counts.shortened ? [[t.shortened, counts.shortened]] : []),
    [t.filters, used.join('\n') || t.none],
    // Doküman geçmişinin açıklaması İngilizce kurulur, yalnız gerekçesi kayıttaki dildedir.
    ...(t.language ? [[t.language, document ? t.recordedReasons : t.recorded]] : []),
  ];
}

const HISTORY_COLUMNS = {
  tr: ['Tarih ve Saat', 'Kişi', 'Tür', 'İşlem', 'Açıklama', 'Gerekçe', 'Sürüm', 'Değişen Alanlar'],
  en: ['Date and time', 'Person', 'Type', 'Action', 'Description', 'Reason', 'Version', 'Changed fields'],
};
const HISTORY_WIDTHS = [18, 24, 18, 30, 70, 40, 10, 40];
const KINDS = {
  content: ['İçerik', 'Content'],
  metadata: ['Doküman bilgileri', 'Document details'],
  comment: ['Yorumlar', 'Comments'],
  approval: ['Onay', 'Approval'],
  ownership: ['Sahiplik', 'Ownership'],
  export: ['Dışa aktarım', 'Export'],
  other: ['Diğer', 'Other'],
};
const kindName = (kind, lang) => (KINDS[kind] ?? KINDS.other)[lang === 'en' ? 1 : 0];

/** İngilizce açıklama, sunucunun Türkçe özeti yerine satırın alanlarından kurulur. */
function englishSummary(row) {
  const place = (end) => (end.kind === 'top' ? 'the top level' : (end.name ?? 'another section'));
  const parts = [
    row.code,
    row.name,
    row.item && `version ${row.item.version}`,
    row.owners && `${row.owners.from ?? 'Unassigned'} → ${row.owners.to ?? 'Unassigned'}`,
    row.move && `${place(row.move.from)} → ${place(row.move.to)}`,
    row.transfer && `${row.transfer.from ?? 'another document'} → ${row.transfer.to ?? 'another document'}`,
    row.quote && `“${row.quote}”`,
    row.failed && 'The export did not complete',
    row.fileReverted && 'File returned to an earlier save',
  ];
  return parts.filter(Boolean).join(' · ');
}

/** Madde sürümünün satırında o günkü ad da görünür. */
const turkishSummary = (row) =>
  row.item
    ? [
        row.code,
        row.name,
        `${row.item.reverted ? 'Önceki içerik geri getirildi' : 'İçerik güncellendi'} (sürüm ${row.item.version})`,
      ]
        .filter(Boolean)
        .join(' · ')
    : row.summary;

const historyRow = (row, lang) => [
  localMinute(row.at),
  row.actor ?? '',
  kindName(row.category, lang),
  actionName(row.action, lang),
  lang === 'en' ? englishSummary(row) : turkishSummary(row),
  row.reason ?? '',
  row.version ?? '',
  row.changes?.length
    ? row.changes.map((c) => (lang === 'en' ? fieldName(c.field, lang) : c.label)).join(', ')
    : fieldName(row.fields.filter((f) => !['parentNodeId', 'sortKey'].includes(f)).join(','), lang),
];

/** Doküman geçmişi dökümü. `items` okuyanın gördüğü olaylardır, sırası ekranla aynıdır. */
export function streamDocumentHistoryXlsx(res, { doc, items, marking, lang, by, filters }) {
  const rows = (async function* () {
    for (const item of items) yield historyRow(item, lang);
  })();
  return streamHistoryXlsx(res, {
    filename: historyFileName(doc.documentNumber || doc.code, 'xlsx'),
    lang,
    marking,
    columns: HISTORY_COLUMNS[lang],
    widths: HISTORY_WIDTHS,
    rows,
    info: infoRows({
      lang,
      document: `${doc.documentNumber || doc.code} · ${doc.title}`,
      by,
      filters: { ...filters, ...(filters.category && { category: kindName(filters.category, lang) }) },
    }),
  });
}
