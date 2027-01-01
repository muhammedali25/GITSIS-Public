const ROWS = [
  ['visit.title', 'Son girişinizden beri', 'Since your last visit'],
  [
    'visit.projectBadge',
    'Son girişinizden beri {count} değişiklik',
    'Updates since your last visit ({count})',
  ],
  [
    'visit.projectBadgeDefault',
    'Son 7 günde {count} değişiklik',
    'Updates in the last 7 days ({count})',
  ],
  ['visit.defaultWindow', 'Son 7 gün', 'Last 7 days'],
  ['visit.since', '{date} tarihinden beri', 'Since {date}'],
  ['visit.loading', 'Ziyaret özeti yükleniyor…', 'Loading visit summary…'],
  ['visit.loadError', 'Ziyaret özeti yüklenemedi.', 'Could not load the visit summary.'],
  [
    'visit.markError',
    'Ziyaret işaretlenemedi. Yeniden deneyebilirsiniz.',
    'Could not mark the visit. You can try again.',
  ],
  ['visit.mark', 'Görüldü olarak işaretle', 'Mark as seen'],
  ['visit.marking', 'İşaretleniyor…', 'Marking as seen…'],
  ['visit.retry', 'Yeniden dene', 'Try again'],
  ['visit.empty', 'Bu dönemde yeni değişiklik yok.', 'There are no new updates in this period.'],
  ['visit.requirements', 'Değişen gereksinimler', 'Changed requirements'],
  ['visit.tests', 'Değişen testler', 'Changed tests'],
  ['visit.findings', 'Yeni bulgular', 'New findings'],
  ['visit.baselines', 'Yeni Baseline’lar', 'New baselines'],
  ['visit.work', 'Bekleyen işler ({count})', 'Pending tasks ({count})'],
  ['visit.workDelta', 'son ziyaretten beri {count}', '{count} since last visit'],
  ['visit.details', 'Son değişiklikleri göster', 'Show recent updates'],
  ['visit.changedItems', 'Değişen gereksinim ve testler', 'Changed requirements and tests'],
  ['visit.awaitingSignature', 'İmzanız bekleniyor', 'Awaiting your signature'],
  ['visit.documents', 'Yeni ve değişen dokümanlar', 'New and changed documents'],
  ['visit.docNew', 'oluşturdu', 'created'],
  ['visit.docChanged', 'değiştirdi', 'changed'],
  [
    'visit.scope',
    'Başkalarının oluşturduğu veya değiştirdiği dokümanlar ile size ait, izlediğiniz veya size atanan maddelerdeki değişiklikler. Yeni Baseline kayıtlarının tümü dahildir.',
    'Documents others created or changed, and changes to items you own, follow or are assigned to. All new baselines are included.',
  ],
]

export const VISIT_SUMMARY_STRINGS = {
  tr: Object.fromEntries(ROWS.map(([key, tr]) => [key, tr])),
  en: Object.fromEntries(ROWS.map(([key, , en]) => [key, en])),
}
