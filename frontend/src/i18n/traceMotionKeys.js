// ============================================================================
//  traceMotionKeys.js — İzlenebilirlik görsellerinin ekranlara bağlanması (kapsam raporu, izlenebilirlik
//  sayfası, madde ayrıntısı, Bağ kur) için dizeler (TR / EN).
// ============================================================================
export const TRACE_MOTION_STRINGS = {
  tr: {
    'tm.cov.heatTitle': 'Tür ve duruma göre kapsam',
    'tm.cov.heatHint':
      'Her hücrede o türdeki gereksinim sayısı yazar; koyuluk en büyük sayıya göredir.',
    'tm.cov.gapTitle': 'Boşluk haritası',
    'tm.cov.gapSummary': '{gaps} gereksinim teste bağlı değil ({total} gereksinimden).',
    'tm.trace.toggle': 'Bağlantı görselleri',
    'tm.trace.toggleHint': 'Bağlantı grafiği ve gereksinimlerden sistem maddelerine dağılım',
    'tm.trace.graphTitle': 'Bağlantı grafiği',
    'tm.trace.sankeyTitle': 'Gereksinimlerin sistem maddelerine dağılımı',
    'tm.trace.limit': '{n} bağlantı gösteriliyor, toplam {total} bağlantı var.',
    'tm.trace.empty': 'Gösterilecek bağlantı yok.',
    'tm.chain.title': 'İzlenebilirlik zinciri',
    'tm.link.removed': 'Bağlantı kaldırıldı: {from} → {to}',
  },
  en: {
    'tm.cov.heatTitle': 'Coverage by type and status',
    'tm.cov.heatHint':
      'Each cell shows the number of requirements of that type; shading is relative to the largest count.',
    'tm.cov.gapTitle': 'Gap map',
    'tm.cov.gapSummary': '{gaps} requirements are not linked to a test (of {total} requirements).',
    'tm.trace.toggle': 'Link visuals',
    'tm.trace.toggleHint': 'Link graph and distribution of requirements to system items',
    'tm.trace.graphTitle': 'Link graph',
    'tm.trace.sankeyTitle': 'Distribution of requirements to system items',
    'tm.trace.limit': 'Showing {n} links of {total} in total.',
    'tm.trace.empty': 'No links to show.',
    'tm.chain.title': 'Traceability chain',
    'tm.link.removed': 'Link removed: {from} → {to}',
  },
}
