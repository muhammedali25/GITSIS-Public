// Sayfa anahtarı -> i18n başlık anahtarı (page.<anahtar>.title / .sub). Klasik üst çubuk ve yeni kabuk ortak.
export const TITLE_KEY = {
  dashboard: 'dashboard',
  'pbs-tree': 'pbsTree',
  'my-work': 'myWork',
  'req-system': 'reqSystem',
  // Issue #140: bilesen bazli gereksinim listesi (sanal sayfa).
  'req-component': 'reqComponent',
  'test-system': 'testSystem',
  glossary: 'glossary',
  coverage: 'coverage',
  traceability: 'traceability',
  'requirement-map': 'requirementMap',
  'traceability-export': 'traceabilityExport',
  'traceability-import': 'traceabilityImport',
  suspect: 'suspect',
  documents: 'documents',
  'document-library': 'documentLibrary',
  audit: 'audit',
  trash: 'trash',
  snapshots: 'snapshots',
  'document-view': 'documentView',
  'spec-documents': 'specDocuments',
  'v-model-guide': 'vModelGuide',
  'spec-document': 'specDocument',
  review: 'review',
  outputs: 'outputs',
}

// Kabuğun çizdiği başlığın alt metni varsayılan `page.<anahtar>.sub` değilse.
export const PAGE_SUB_KEY = {
  review: 'sn.work.sub',
  'my-work': 'sn.work.sub',
}
