// ============================================================================
//  qualityVisualKeys.js — Kalite kadranı, doğrulama yöntemi halka grafiği ve test sonucu yığın
//  çubuğunun metinleri (qv.*). Her satır [anahtar, TR, EN]; TR/EN eşitliği yapısal olarak garantidir.
//  Mevcut etiketler (Geçti / Kaldı / Koşulmadı, yöntem adları) tv.* sözlüğünden yeniden kullanılır.
// ============================================================================
const ROWS = [
  [
    'qv.gauge.aria',
    'Kalite puanı: 100 üzerinden {n} ({zone})',
    'Quality score: {n} out of 100 ({zone})',
  ],
  ['qv.gauge.none', 'Kalite puanı yok', 'No quality score'],
  ['qv.gauge.zone.ok', 'iyi', 'good'],
  ['qv.gauge.zone.warn', 'orta', 'fair'],
  ['qv.gauge.zone.err', 'düşük', 'poor'],
  ['qv.chart.empty', 'Gösterilecek veri yok.', 'No data to show.'],
  ['qv.chart.legendItem', '{label}: {n} (%{p})', '{label}: {n} ({p}%)'],
  ['qv.method.title', 'Doğrulama yöntemleri', 'Verification methods'],
  [
    'qv.method.aria',
    'Planlanan doğrulama yöntemlerinin dağılımı, toplam {n} gereksinim: {summary}',
    'Distribution of planned verification methods, {n} requirements in total: {summary}',
  ],
  [
    'qv.method.hint',
    'Birden çok yöntemli gereksinim her yöntemde sayılır.',
    'A requirement with several methods counts under each one.',
  ],
  ['qv.method.C', 'UB — Uygunluk belgesi', 'CoC — Certificate of conformance'],
  ['qv.method.none', 'Yöntem belirtilmemiş', 'No method planned'],
  ['qv.method.center', 'gereksinim', 'requirements'],
  ['qv.result.title', 'Test sonuçları', 'Test results'],
  [
    'qv.result.aria',
    'Test sonuçlarının dağılımı, toplam {n} test: {summary}',
    'Distribution of test results, {n} tests in total: {summary}',
  ],
  ['qv.result.other', 'Diğer (engellendi / eski)', 'Other (blocked / stale)'],
]

export const QUALITY_VISUAL_STRINGS = {
  tr: Object.fromEntries(ROWS.map(([k, tr]) => [k, tr])),
  en: Object.fromEntries(ROWS.map(([k, , en]) => [k, en])),
}
