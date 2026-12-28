// ============================================================================
//  testVerification.js  —  Test senaryosunun IKI AYRI ekseni.
//
//    1) TANIM ONAYI   (approvalStatus / locked): testin TANIMI (baslik,
//       aciklama, adimlar, on kosullar, yontem) onaylandi mi?
//    2) DOGRULAMA SONUCU (verificationStatus): en son hala GECERLI kosumun
//       sonucu — Not Run | Passed | Failed | Blocked | Stale. Salt okunur;
//       yalnizca kosum kaydetmekle degisir (backend turetir).
//
//  `status` eski tek-durum alanidir ve yalnizca AYNADIR
//  (Passed -> 'Approved', Failed -> 'Rejected', digerleri -> 'In Review').
//  "Gecti" anlami DAIMA verificationStatus'tan okunur; alan yoksa (eski
//  veri / test verisi) aynadan geriye donuk turetilir.
//
//  Saf (pure) fonksiyonlar: yan etki yok, kolay test edilir.
// ============================================================================

export const TEST_VERIFICATION = {
  NOT_RUN: 'Not Run',
  PASSED: 'Passed',
  FAILED: 'Failed',
  BLOCKED: 'Blocked',
  STALE: 'Stale',
  PROVISIONAL: 'Provisional',
}

/** Filtre / dagilim siralamasi. */
export const TEST_VERIFICATION_ORDER = [
  TEST_VERIFICATION.PASSED,
  TEST_VERIFICATION.FAILED,
  TEST_VERIFICATION.BLOCKED,
  TEST_VERIFICATION.STALE,
  TEST_VERIFICATION.PROVISIONAL,
  TEST_VERIFICATION.NOT_RUN,
]

export const TEST_VERIFICATION_STYLES = {
  [TEST_VERIFICATION.PROVISIONAL]:
    'bg-amber-100 text-amber-900 ring-amber-300 dark:bg-amber-950/50 dark:text-amber-200 dark:ring-amber-800/60',
  [TEST_VERIFICATION.NOT_RUN]:
    'bg-slate-100 text-slate-600 ring-slate-300 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-700',
  [TEST_VERIFICATION.PASSED]:
    'bg-emerald-100 text-emerald-800 ring-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-800/60',
  [TEST_VERIFICATION.FAILED]:
    'bg-rose-100 text-rose-800 ring-rose-300 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-800/60',
  [TEST_VERIFICATION.BLOCKED]:
    'bg-orange-100 text-orange-800 ring-orange-300 dark:bg-orange-950/50 dark:text-orange-300 dark:ring-orange-800/60',
  [TEST_VERIFICATION.STALE]:
    'bg-violet-100 text-violet-800 ring-violet-300 dark:bg-violet-950/50 dark:text-violet-300 dark:ring-violet-800/60',
}

export const TEST_VERIFICATION_BAR = {
  [TEST_VERIFICATION.PROVISIONAL]: 'bg-amber-500',
  [TEST_VERIFICATION.NOT_RUN]: 'bg-slate-400',
  [TEST_VERIFICATION.PASSED]: 'bg-emerald-500',
  [TEST_VERIFICATION.FAILED]: 'bg-rose-500',
  [TEST_VERIFICATION.BLOCKED]: 'bg-orange-500',
  [TEST_VERIFICATION.STALE]: 'bg-violet-500',
}

export const TEST_VERIFICATION_LABEL_KEY = {
  [TEST_VERIFICATION.NOT_RUN]: 'tv.notRun',
  [TEST_VERIFICATION.PASSED]: 'tv.passed',
  [TEST_VERIFICATION.FAILED]: 'tv.failed',
  [TEST_VERIFICATION.BLOCKED]: 'tv.blocked',
  [TEST_VERIFICATION.STALE]: 'tv.stale',
  [TEST_VERIFICATION.PROVISIONAL]: 'tv.provisional',
}
export const TEST_VERIFICATION_HINT_KEY = {
  [TEST_VERIFICATION.NOT_RUN]: 'tv.notRun.hint',
  [TEST_VERIFICATION.PASSED]: 'tv.passed.hint',
  [TEST_VERIFICATION.FAILED]: 'tv.failed.hint',
  [TEST_VERIFICATION.BLOCKED]: 'tv.blocked.hint',
  [TEST_VERIFICATION.STALE]: 'tv.stale.hint',
  [TEST_VERIFICATION.PROVISIONAL]: 'tv.provisional.hint',
}

const KNOWN = new Set(Object.values(TEST_VERIFICATION))

/** Aynadan (eski `status`) geriye donuk turetme: yalniz alan yoksa kullanilir. */
function fromMirror(status) {
  if (status === 'Approved') return TEST_VERIFICATION.PASSED
  if (status === 'Rejected') return TEST_VERIFICATION.FAILED
  return TEST_VERIFICATION.NOT_RUN
}

/** Bir test kaydinin dogrulama sonucu (daima bilinen bir deger doner). */
export function testVerificationOf(tc) {
  if (tc && KNOWN.has(tc.verificationStatus)) return tc.verificationStatus
  return fromMirror(tc?.status)
}

export const isTestPassed = (tc) => testVerificationOf(tc) === TEST_VERIFICATION.PASSED
export const isTestFailed = (tc) => testVerificationOf(tc) === TEST_VERIFICATION.FAILED

/** TANIM onayi durumu: 'approved' | 'rejected' | 'pending'. */
export function definitionApprovalOf(tc) {
  if (tc?.approvalStatus === 'Approved') return 'approved'
  if (tc?.approvalStatus === 'Rejected') return 'rejected'
  return 'pending'
}

// --- Dogrulama yontemi ------------------------------------------------------
export const VERIFICATION_METHODS = ['Inspection', 'Analysis', 'Demonstration', 'Test']
export const DEFAULT_VERIFICATION_METHOD = 'Test'

/**
 * Testin doğrulama yöntemi için gösterilen ad: gereksinimin planlanan yöntemiyle AYNI sözlük
 * (T — Test, G — Gösterim, A — Analiz, M — Muayene; EN: T, D, A, I). Depolanan değer
 * ('Inspection' / 'Analysis' / 'Demonstration' / 'Test') değişmez; yalnız gösterim çevrilir.
 */
export function verificationMethodLabel(method, t) {
  const key = `tv.method.${method}`
  const out = t(key)
  return out === key ? String(method ?? '') : out
}

// --- Adimlar ----------------------------------------------------------------
export const MAX_STEPS = 200
export const MAX_STEP_TEXT = 4000

/** Sunucu adimlarini duzenlenebilir forma cevirir (her satira yerel anahtar). */
export function stepsToForm(steps) {
  return (Array.isArray(steps) ? steps : []).map((s, i) => ({
    key: `s${i}-${Math.random().toString(36).slice(2, 7)}`,
    action: s?.action || '',
    expected: s?.expected || '',
  }))
}

/**
 * Form adimlarini istege cevirir. Tamamen bos satirlar atilir; yalniz biri
 * dolu olan satir hatadir (sunucu iki alani da zorunlu tutar).
 * @returns {{steps: Array<{action,expected}>, error: null|{key:string, n:number}}}
 */
export function stepsFromForm(rows) {
  const steps = []
  let n = 0
  for (const r of rows || []) {
    n += 1
    const action = String(r.action || '').trim()
    const expected = String(r.expected || '').trim()
    if (!action && !expected && !r.tad_steprefs && !r.tad_groups) continue
    if (!action || !expected) return { steps: [], error: { key: 'tv.step.incomplete', n } }
    if (action.length > MAX_STEP_TEXT || expected.length > MAX_STEP_TEXT)
      return { steps: [], error: { key: 'tv.step.tooLong', n } }
    steps.push({ action, expected })
  }
  if (steps.length > MAX_STEPS) return { steps: [], error: { key: 'tv.step.tooMany', n: 0 } }
  return { steps, error: null }
}

/** Satirlari yukari/asagi tasir (yeni dizi); sinir disinda ayni diziyi doner. */
export function moveRow(rows, index, delta) {
  const to = index + delta
  if (to < 0 || to >= rows.length) return rows
  const next = rows.slice()
  const [item] = next.splice(index, 1)
  next.splice(to, 0, item)
  return next
}

// --- Kosum kaydi ------------------------------------------------------------
export const RUN_RESULTS = ['Passed', 'Failed', 'Blocked']
export const STEP_RESULTS = ['Passed', 'Failed', 'Blocked', 'Not Run']

/**
 * Kosum formunu dogrular ve istek govdesini uretir (sunucu kurallariyla
 * ayni): genel sonuc secili; Failed/Blocked icin not zorunlu; Passed
 * kosumda girilen her adim sonucu Passed olmali.
 * @returns {{error: null|string, payload: object|null}}  error = i18n anahtari
 */
export function buildRunPayload(form, steps, expectedVersion) {
  const result = form.result
  if (!RUN_RESULTS.includes(result)) return { error: 'tv.run.err.result', payload: null }
  const notes = String(form.notes || '').trim()
  if ((result === 'Failed' || result === 'Blocked') && !notes)
    return { error: 'tv.run.err.notes', payload: null }
  // 'Not Run' secilen adimlar gonderilmez (varsayilan durum); yalniz kayit altina
  // alinan sonuclar iletilir.
  const stepResults = []
  ;(steps || []).forEach((_, index) => {
    const sr = form.stepResults?.[index]
    if (!sr || !sr.result || sr.result === 'Not Run') return
    const item = { index, result: sr.result }
    const actual = String(sr.actual || '').trim()
    if (actual) item.actual = actual
    stepResults.push(item)
  })
  if (result === 'Passed' && stepResults.some((s) => s.result !== 'Passed'))
    return { error: 'tv.run.err.stepsPassed', payload: null }
  const payload = { result }
  if (notes) payload.notes = notes
  for (const k of ['environment', 'build', 'evidence']) {
    const v = String(form[k] || '').trim()
    if (v) payload[k] = v
  }
  if (stepResults.length) payload.stepResults = stepResults
  if (expectedVersion != null) payload.expectedVersion = expectedVersion
  return { error: null, payload }
}
