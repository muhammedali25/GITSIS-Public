// ============================================================================
//  overviewVisualKeys.js — Genel Bakış görselleri: proje sağlığı halkası, V görünümü (seviye adları),
//  menü rozeti. translations.js sonunda STRINGS'e birleştirilir; TR/EN anahtar eşitliği testle korunur.
// ============================================================================
export const OVERVIEW_VISUAL_STRINGS = {
  tr: {
    'ovv.health.title': 'Proje sağlığı',
    'ovv.health.approved': 'Onaylandı',
    'ovv.health.pending': 'Onay bekliyor',
    'ovv.health.open': 'Açık eksik',
    'ovv.health.aria':
      'Proje sağlığı: yüzde {pct} doğrulandı; {a} onaylı, {p} bekleyen, {g} açık eksik',
    'ovv.health.empty': 'Henüz gereksinim yok',
    'ovv.health.hint':
      'Onaylı: doğrulanan, bekleyen: sonucu beklenen, açık eksik: testi olmayan ya da başarısız.',
    'ovv.vm.title': 'V görünümü',
    'ovv.vm.left': 'Gereksinim seviyeleri',
    'ovv.vm.right': 'Test seviyeleri',
    'ovv.vm.plan': 'Ana test planı',
    'ovv.vm.reqs': '{n} gereksinim',
    'ovv.vm.tests': '{n} test',
    'ovv.vm.ratio': 'doğrulanan {v}/{n}',
    'ovv.vm.pair': '{a}: {ra} gereksinim, eşleşen {b}: {tb} test, {v} doğrulandı',
    'ovv.level.requirement': 'Gereksinim',
    'ovv.level.test': 'Test',
    'ovv.level.sgd': 'Sistem',
    'ovv.level.asgd': 'Alt sistem',
    'ovv.level.tdap': 'Plan',
    'ovv.level.tad': 'Test',
    'ovv.rail.pending': 'Bekleyen iş: {n}',
  },
  en: {
    'ovv.health.title': 'Project health',
    'ovv.health.approved': 'Approved',
    'ovv.health.pending': 'Pending approval',
    'ovv.health.open': 'Open gaps',
    'ovv.health.aria':
      'Project health: {pct} percent verified; {a} approved, {p} pending, {g} open gaps',
    'ovv.health.empty': 'No requirements yet',
    'ovv.health.hint':
      'Approved: verified, pending: awaiting a result, open gaps: no test or failed.',
    'ovv.vm.title': 'V view',
    'ovv.vm.left': 'Requirement levels',
    'ovv.vm.right': 'Test levels',
    'ovv.vm.plan': 'Master test plan',
    'ovv.vm.reqs': '{n} requirements',
    'ovv.vm.tests': '{n} tests',
    'ovv.vm.ratio': 'verified {v}/{n}',
    'ovv.vm.pair': '{a}: {ra} requirements, paired {b}: {tb} tests, {v} verified',
    'ovv.level.requirement': 'Requirement',
    'ovv.level.test': 'Test',
    'ovv.level.sgd': 'System',
    'ovv.level.asgd': 'Subsystem',
    'ovv.level.tdap': 'Plan',
    'ovv.level.tad': 'Test',
    'ovv.rail.pending': 'Pending work: {n}',
  },
}
