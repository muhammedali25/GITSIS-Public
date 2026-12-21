import { repeatForm } from './tdkForms.js';

export const field = (key, tr, en) => ({ key, tr, en, max: 2000 });
export const heading = (key, depth, tr, en, helpTr, helpEn, options) => ({
  key,
  depth,
  tr,
  en,
  helpTr,
  helpEn,
  ...options,
});

export const overview = [
  field('sistem', 'Sistemin amacı, yapısı ve kullanım ortamı', 'System purpose, structure and operating environment'),
  field(
    'ozet',
    'Dokümanın amacı, içeriği ve gizlilik koşulları',
    'Document purpose, contents and disclosure restrictions',
  ),
];

export function scope(boundaryTr, boundaryEn, idTr, idEn) {
  return [
    heading('kapsam', 1, 'Kapsam', 'Scope', boundaryTr, boundaryEn),
    heading('kimlik', 2, 'Tanım', 'Identification', idTr, idEn, { action: 'cover', field: 'kimlik' }),
    heading(
      'sistem',
      2,
      'Sisteme Genel Bakış',
      'System Overview',
      'Sistemin amacını, üst sistemle ilişkisini, kullanıcılarını ve çalışma ortamını özetleyin.',
      'Summarize the system purpose, its role in the larger system, its users and operating environment.',
      { field: 'sistem' },
    ),
    heading(
      'ozet',
      2,
      'Dokümana Genel Bakış',
      'Document Overview',
      'Dokümanın nasıl kullanılacağını, diğer dokümanlarla ilişkisini ve bilgi paylaşım sınırlarını belirtin.',
      'Explain how to use this document, how it relates to other documents and which disclosure restrictions apply.',
      { field: 'ozet' },
    ),
    heading(
      'referanslar',
      1,
      'Referanslar',
      'Referenced Documents',
      'Atıf yapılan dokümanların numaralarını, adlarını, sürümlerini ve tarihlerini kontrol edin.',
      'Check the numbers, titles, revisions and dates of the cited documents.',
      { action: 'references', auto: 'references' },
    ),
  ];
}

export const notes = [
  field('notlar', 'Açıklayıcı notlar', 'Explanatory notes'),
  field('kisaltmalar', 'Kısaltmalar ve açılımları', 'Abbreviations and expansions'),
  field('tanimlar', 'Terimler ve tanımları', 'Terms and definitions'),
  field('ekler', 'Ek numaraları ve başlıkları', 'Appendix numbers and titles'),
];

export const closing = [
  heading(
    'notlar',
    1,
    'Notlar',
    'Notes',
    'Tabloları ve çizimleri yorumlamak için gereken varsayımları ve gösterimleri açıklayın.',
    'Explain the assumptions and notation needed to interpret tables and drawings.',
    { field: 'notlar' },
  ),
  heading(
    'kisaltmalar',
    2,
    'Kısaltmalar',
    'Abbreviations',
    'Her satıra bir kısaltma ve açılımını yazın. İkisini iki noktayla ayırın.',
    'Enter one abbreviation and expansion per line, separated by a colon.',
    { field: 'kisaltmalar' },
  ),
  heading(
    'tanimlar',
    2,
    'Tanımlar',
    'Definitions',
    'Projeye özgü terimleri ilk kullanıldıkları bağlamda tanımlayın.',
    'Define project terms in the context where they first appear.',
    { field: 'tanimlar' },
  ),
  heading(
    'ekler',
    1,
    'Ekler',
    'Appendices',
    'Her ekin numarasını, adını ve ilgili bölümünü belirtin.',
    'Give the number, title and corresponding section of each appendix.',
    { field: 'ekler', action: 'references' },
  ),
];

export const marker = (mode, key) => mode + '.' + key.toLowerCase();
export const value = (v) => ((typeof v === 'string' || typeof v === 'number') && String(v).trim()) || '—';

export function form(ctx, purpose, key, records) {
  return async (write) => {
    const rows = records();
    if (purpose && !rows.length) return;
    await write(repeatForm(ctx.forms[key], 1, rows));
  };
}

export function referenceRows(ctx) {
  return (ctx.tdkData?.references || []).map((r, i) => [
    ['[' + (i + 1) + '] ' + value(r.code), value(r.documentNumber)],
    value(r.title),
    [value(r.versionLabel), value(r.date?.slice(0, 10))],
  ]);
}

export function commonBlocks(mode, fields, ctx, { paragraph, section, purpose, l }) {
  const details = ctx.wordCover?.details || {};
  const result = { 'tdk.referanslar': form(ctx, purpose, 'references', () => referenceRows(ctx)) };
  for (const { key } of fields) {
    const name = marker(mode, key);
    const input = details[key]?.trim();
    if (key === 'kisaltmalar') {
      result[name] = form(ctx, purpose, 'abbreviations', () =>
        (input || '')
          .split(/\r\n?|\n/)
          .filter((line) => line.trim())
          .map((line) => {
            const pair = /^(.+?)(?:\t|:|\s+[–—-]\s+)(.+)$/.exec(line);
            return pair ? [pair[1].trim(), pair[2].trim()] : [line, ''];
          }),
      );
      continue;
    }
    result[name] = async (write) => {
      const fallback = key === 'sistem' && !purpose?.hasFieldBody(key) ? ctx.docRow?.description?.trim() : '';
      const body = input || fallback;
      if (!body && purpose) return;
      if (body && key === 'kaynaklar') await write(section(l('Donanım kaynakları', 'Hardware resources')));
      if (body && mode === 'tdk24' && key === 'ekler') await write(section(l('Ekler', 'Appendices')));
      for (const line of value(body).split(/\r\n?|\n/)) await write(paragraph(line || ' '));
    };
  }
  return result;
}

export function interfaces(ctx, kind) {
  const rows = ctx.tdkData?.interfaces;
  return Array.isArray(rows)
    ? rows.filter((r) => ['mechanical', 'electrical', 'data'].includes(r?.kind) && (!kind || r.kind === kind))
    : [];
}

export function interfaceList(rows, l) {
  return rows.map((r) => [
    [value(r.code), value(r.name)],
    value(r.source),
    value(r.target),
    [value(r.revision), ...(r.needsReview === true ? [l('İnceleme gerekli', 'Review required')] : [])],
  ]);
}

export function signalDetails(r, l) {
  return [
    [l('Mesaj kimliği', 'Message ID'), r.messageId],
    [l('Sinyal', 'Signal'), r.signal],
    [l('Birim', 'Unit'), r.unit],
    [l('Periyot (ms)', 'Period (ms)'), r.periodMs],
  ]
    .filter(([, v]) => value(v) !== '—')
    .map(([label, v]) => label + ': ' + value(v));
}

export function specifications(rows, { l, join }, separateMessages = false) {
  const types = {
    mechanical: l('Mekanik', 'Mechanical'),
    electrical: l('Elektriksel', 'Electrical'),
    data: l('Veri', 'Data'),
  };
  const codes = (items) => join(Array.isArray(items) ? items.filter((v) => typeof v === 'string') : []);
  return rows.map((r) => {
    const properties = separateMessages ? [] : signalDetails(r, l);
    if (!separateMessages && value(r.protocol) !== '—')
      properties.unshift(l('Protokol', 'Protocol') + ': ' + r.protocol);
    return [
      [value(r.code), types[r.kind]],
      [...properties, ...(r.description ? [value(r.description)] : [])],
      codes(r.requirements),
      codes(r.tests),
    ];
  });
}
