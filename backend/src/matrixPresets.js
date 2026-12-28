// ============================================================================
//  matrixPresets.js — V6 "Bağ matrisi": hazır görünümler (veri; saf).
//
//  Hazır görünüm = kayıtlı sütun kümesi + kapsam + satır biçimi (+ varsayılan
//  süzgeç). Her biri müşterinin istediği çıktının adını taşır. `columns` ekran
//  varsayılanıdır; `exportColumns` dışa aktarımın varsayılanı (bugünkü dosyaların
//  sütunları, anahtar anahtar eşlenmiş); `exportColumnsByFormat` biçime özel
//  sütunlar (Teknik İster Doğrulama Matrisi Word: 8 sütun, ID + metin tek hücrede).
//  `display` gösterim ayrıntılarıdır (yöntem kodlu mu, bölüm başlıklı mı, metin
//  başlık + açıklama mı). `activityColumns`: doğrulama etkinliği varsa eklenen
//  dışa aktarım sütunları (Doğrulama Matrisi bugünkü kuralı).
// ============================================================================
import { bad } from './chainCommon.js';

const freeze = (o) => Object.freeze(o);

export const DEFAULT_DISPLAY = freeze({ method: 'codes', section: 'number', text: 'body' });

export const PRESETS = freeze({
  tidm: freeze({
    key: 'tidm',
    labelTr: 'Teknik İster Doğrulama Matrisi',
    labelEn: 'Technical Requirements Verification Matrix',
    scope: freeze({ customer: true }),
    rows: 'item',
    columns: freeze([
      'item.clauseNo',
      'item.id',
      'item.text',
      'compliance.status',
      'compliance.justification',
      'compliance.remark',
      'compliance.responsible',
      'child.idText',
      'compliance.warnings',
    ]),
    // Bugünkü /compliance/export XLSX'in 10 sütunu.
    exportColumns: freeze([
      'item.clauseNo',
      'item.id',
      'item.text',
      'compliance.status',
      'compliance.justification',
      'compliance.remark',
      'compliance.responsible',
      'child.ref',
      'item.document',
      'child.idText',
    ]),
    // Bugünkü Word çıktısının 8 sütunu (karşılayan ID + metin tek hücrede).
    exportColumnsByFormat: freeze({
      docx: freeze([
        'item.clauseNo',
        'item.id',
        'item.text',
        'compliance.status',
        'compliance.justification',
        'compliance.remark',
        'compliance.responsible',
        'child.idText',
      ]),
    }),
    gaps: freeze([]),
    display: DEFAULT_DISPLAY,
    // Başlık: "Teknik İster Doğrulama Matrisi — <müşteri tipi> ↔ <sistem tipi>" (compliance.typeLabel).
    titleRule: 'complianceTypes',
  }),
  gim: freeze({
    key: 'gim',
    labelTr: 'Gereksinim İzlenebilirlik Matrisi',
    labelEn: 'Requirements Traceability Matrix',
    scope: freeze({ customer: true }),
    rows: 'chain',
    columns: freeze([
      'item.clauseNo',
      'item.id',
      'item.text',
      'level:system.id',
      'subsystem.name',
      'level:subsystem.id',
      'test.id',
      'method.effective',
      'test.verdict',
    ]),
    // Bugünkü /reports/traceability-matrix XLSX'in 19 sütunu.
    exportColumns: freeze([
      'item.clauseNo',
      'item.id',
      'item.text',
      'compliance.status',
      'level:system.document',
      'level:system.section',
      'level:system.id',
      'level:system.title',
      'subsystem.name',
      'level:subsystem.document',
      'level:subsystem.section',
      'level:subsystem.id',
      'level:subsystem.title',
      'test.document',
      'test.id',
      'test.title',
      'method.effective',
      'test.verdict',
      'chain.status',
    ]),
    gaps: freeze([]),
    display: DEFAULT_DISPLAY,
    summary: 'chain',
  }),
  // TİD → TDAP: her müşteri isteri için planlanan yöntem ve onu doğrulayan testler (TDAP/TAD belgesindeki maddeler).
  tdap: freeze({
    key: 'tdap',
    labelTr: 'TİD → TDAP Doğrulama Planı',
    labelEn: 'Requirement → TDAP Verification Plan',
    scope: freeze({ customer: true }),
    rows: 'item',
    columns: freeze([
      'item.clauseNo',
      'item.id',
      'item.text',
      'method.planned',
      'method.effective',
      'test.document',
      'test.id',
      'test.verdict',
      'gap.noMethod',
      'gap.noTest',
    ]),
    exportColumns: freeze([
      'item.clauseNo',
      'item.id',
      'item.text',
      'method.planned',
      'method.effective',
      'test.document',
      'test.id',
      'test.verdict',
      'gap.noMethod',
      'gap.noTest',
    ]),
    gaps: freeze([]),
    display: DEFAULT_DISPLAY,
  }),
  // Ters yön: her alt düzey madde (SGD/ASGD…) ve karşıladığı üst madde(ler) (müşteri TİD maddesi). GİM üstten alta,
  // bu görünüm alttan üste okur.
  rgim: freeze({
    key: 'rgim',
    labelTr: 'Ters İzlenebilirlik Matrisi (alttan üste)',
    labelEn: 'Reverse Traceability Matrix (bottom-up)',
    scope: freeze({ requirementDocs: true, placedOnly: true }),
    rows: 'item',
    columns: freeze([
      'item.document',
      'item.section',
      'item.id',
      'item.text',
      'parent.document',
      'parent.id',
      'parent.text',
      'test.id',
      'test.verdict',
    ]),
    exportColumns: freeze([
      'item.document',
      'item.section',
      'item.id',
      'item.text',
      'parent.document',
      'parent.id',
      'parent.text',
      'test.id',
      'test.verdict',
    ]),
    gaps: freeze([]),
    display: DEFAULT_DISPLAY,
  }),
  dm: freeze({
    key: 'dm',
    labelTr: 'Doğrulama Matrisi',
    labelEn: 'Verification Matrix',
    scope: freeze({ requirementDocs: true }),
    rows: 'item',
    columns: freeze([
      'item.document',
      'item.section',
      'item.id',
      'item.title',
      'item.type',
      'method.planned',
      'method.effective',
      'test.id',
      'test.verdict',
      // Ekranda tek doğrulama sütunu; kayıtlı durum (item.status) yalnız teslim dosyasındadır.
      'verification',
      'gap.noMethod',
      'gap.noTest',
    ]),
    // Bugünkü /reports/verification-matrix XLSX'in 13 sütunu (+ etkinlik varsa 2).
    exportColumns: freeze([
      'item.document',
      'item.section',
      'item.id',
      'item.title',
      'item.type',
      'method.planned',
      'method.effective',
      'test.ref',
      'test.idVerdict',
      'verification',
      'item.status',
      'gap.noMethod',
      'gap.noTest',
    ]),
    activityColumns: freeze(['activities', 'activityPartial']),
    gaps: freeze([]),
    display: DEFAULT_DISPLAY,
  }),
  // Sahip kararı (V6): TDAP (ana test planı) belgesinin Tablo görünümünün varsayılanı; proje kapsamı.
  methods: freeze({
    key: 'methods',
    labelTr: 'Yöntem tablosu',
    labelEn: 'Method table',
    scope: freeze({ requirementDocs: true, placedOnly: true }),
    rows: 'item',
    columns: freeze(['item.id', 'item.text', 'item.document', 'method.planned', 'test.id']),
    exportColumns: freeze(['item.id', 'item.text', 'item.document', 'method.planned', 'test.id']),
    gaps: freeze([]),
    display: DEFAULT_DISPLAY,
  }),
  // Her belgenin Tablo görünümünün varsayılanı (docTableExport.js sütunları).
  document: freeze({
    key: 'document',
    labelTr: 'Doküman tablosu',
    labelEn: 'Document table',
    scope: freeze({ documentIds: null, includeTests: true }),
    scopeRequires: 'documentIds',
    rows: 'item',
    columns: freeze(['item.id', 'item.section', 'item.text', 'parent.id', 'method.planned', 'test.id', 'item.status']),
    exportColumns: freeze([
      'item.id',
      'item.section',
      'item.text',
      'parent.id',
      'method.planned',
      'test.id',
      'item.status',
    ]),
    gaps: freeze([]),
    display: freeze({ method: 'names', section: 'numberAndHeading', text: 'titleAndBody' }),
  }),
  // Belge haritası (SOZLESME §4): bağlı İKİ belge. Satırlar = ilk belgenin maddeleri, `pair.*` sütunları =
  // ikinci belgede o maddeye (herhangi bir bağ tipiyle, iki yönde) bağlı maddeler. Parametre:
  //   scope.documentIds = [satır belgesi, karşı belge]  (yön = sıra; tersine çevirmek = sırayı değiştirmek)
  //   ya da scope { fromDocumentId, toDocumentId, reverse? }: varsayılan satırlar = TO (karşılanan /
  //   doğrulanan belge), reverse = satırlar FROM. `gap.noPair` / eksik süzgeci `noPair` = karşı belgede bağı yok.
  pair: freeze({
    key: 'pair',
    labelTr: 'Doküman çifti matrisi',
    labelEn: 'Document pair matrix',
    scope: freeze({ documentIds: null, pair: true, includeTests: true }),
    scopeRequires: 'documentIds',
    rows: 'item',
    columns: freeze(['item.id', 'item.section', 'item.text', 'pair.id', 'pair.text', 'pair.linkType', 'gap.noPair']),
    exportColumns: freeze([
      'item.id',
      'item.section',
      'item.text',
      'pair.id',
      'pair.text',
      'pair.linkType',
      'gap.noPair',
    ]),
    gaps: freeze([]),
    display: freeze({ method: 'names', section: 'numberAndHeading', text: 'titleAndBody' }),
  }),
});

export const PRESET_KEYS = Object.freeze(Object.keys(PRESETS));

/** Hazır görünüm (bilinmeyen -> 400 MATRIX_BAD_PRESET). */
export function presetOf(key) {
  const p = typeof key === 'string' ? PRESETS[key] : null;
  if (!p) throw bad('Bilinmeyen hazır görünüm.', 400, 'MATRIX_BAD_PRESET', { preset: key ?? null });
  return p;
}

/**
 * İsteğin etkin tanımı: açık alanlar hazır görünümün alanlarını ezer.
 * @param {object|null} preset  presetOf(...) ya da null (hazır görünümsüz istek)
 * @param {{scope?:object, rows?:string, columns?:string[], gaps?:string[], filters?:object, display?:object}} body
 */
export function effectiveSpec(preset, body = {}) {
  const rows = body.rows ?? preset?.rows ?? 'item';
  if (!['item', 'chain'].includes(rows))
    throw bad("rows 'item' ya da 'chain' olmalıdır.", 400, 'MATRIX_BAD_SCOPE', { rows });
  const scope = { ...(preset?.scope || {}), ...(body.scope || {}) };
  // TİDM'de müşteri kapsamı yalnız proje varsayılanıdır. Belge tablosu test
  // satırlarını da isteyebilir, ancak uyumun çapası her zaman gereksinimdir.
  if (preset?.key === 'tidm' && rows === 'item' && scope.documentIds?.length) {
    scope.customer = false;
    scope.includeTests = false;
  }
  return {
    preset: preset?.key ?? null,
    rows,
    scope,
    columns: body.columns ?? [...(preset?.columns || [])],
    gaps: body.gaps ?? [...(preset?.gaps || [])],
    filters: { ...(body.filters || {}) },
    display: { ...DEFAULT_DISPLAY, ...(preset?.display || {}), ...(body.display || {}) },
  };
}

/** Dışa aktarımın varsayılan sütunları (biçime özel olan önce; etkinlik sütunları istenirse eklenir). */
export function exportColumnsOf(preset, format, { withActivities = false } = {}) {
  const base = preset.exportColumnsByFormat?.[format] || preset.exportColumns || preset.columns;
  return withActivities && preset.activityColumns ? [...base, ...preset.activityColumns] : [...base];
}

/** Katalog görünümü (GET .../catalogue `presets`). */
export const presetView = (p) => ({
  key: p.key,
  labelTr: p.labelTr,
  labelEn: p.labelEn,
  scope: { ...p.scope },
  rows: p.rows,
  columns: [...p.columns],
  exportColumns: [...(p.exportColumns || p.columns)],
  gaps: [...(p.gaps || [])],
});
