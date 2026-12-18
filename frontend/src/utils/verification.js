// ============================================================================
//  verification.js  —  Issue #105: Gereksinim DOGRULAMA durumu.
//
//  Bir gereksinim KENDI basina onaylanmaz; "dogrulanmis" sayilmasi tamamen onu
//  DOGRULAYAN (Verifies) test senaryolarinin sonucundan turetilir (backend
//  cascade ayni kurali uygular — bkz. backend/src/cascade.js). Bu modul o
//  turetmeyi TEK KAYNAKTAN, dort ayri ve okunabilir duruma ayirir:
//
//    unverifiable  Hicbir test senaryosu bagli degil  -> "Doğrulanamaz"
//    pending       Bagli test var, sonuc bekleniyor   -> "Doğrulanmayı Bekliyor"
//    verified      Tum bagli testler onayli (gecti)   -> "Doğrulandı"
//    failed        En az bir bagli test reddedildi    -> "Doğrulama Başarısız"
//
//  SUPHELI bag (TRC-12): gereksinim, test gectikten sonra degistiyse bag
//  supheli isaretlenir ve o "gecti" sonucu SAYILMAZ -> "pending". "Kaldi"
//  sonucu supheli olsa da "failed" kalir. Cascade ile ayni kural.
//
//  Planlanan yontemi A / I / D / C iceren gereksinimde sonuc yalniz testlerden
//  gelmez: sunucunun kayitli `status` hesabi (faaliyetler + testler) esas alinir;
//  boylece blok, yan panel ve tablolar ayni sozu soyler.
//
//  Eskiden tabloda yalnizca "Doğrulanamaz" ile ham `r.status` (In Review /
//  Approved / Rejected) gorunuyordu; bu, "beklemede" ile "gercekten
//  dogrulandi" ayrimini kullanici tarafinda belirsiz birakiyordu.
//
//  Saf (pure) fonksiyonlar: yan etki yok, kolay test edilir.
// ============================================================================
import { LINK_TYPE } from './constants.js'
import { isTestPassed, isTestFailed } from './testVerification.js'
import { parsePlannedMethods } from './plannedMethods.js'

export const VERIFICATION = {
  UNVERIFIABLE: 'unverifiable',
  PENDING: 'pending',
  VERIFIED: 'verified',
  FAILED: 'failed',
}

/** Dogrulamasi faaliyet kayitlarindan da gelen planli yontemler (sunucu ile ayni ayrim). */
export const ACTIVITY_METHOD_KEYS = Object.freeze(['A', 'I', 'D', 'C'])

/** Gereksinimin durumu sunucunun faaliyet hesabindan mi okunur? */
export function usesActivityStatus(req) {
  return parsePlannedMethods(req?.plannedVerificationMethod).some((k) =>
    ACTIVITY_METHOD_KEYS.includes(k),
  )
}

/** Gereksinimde dogrulayan test beklenir mi? (yontem belirtilmemis ya da "T" iceriyor) */
export function expectsTest(req) {
  const planned = parsePlannedMethods(req?.plannedVerificationMethod)
  return planned.length === 0 || planned.includes('T')
}

/** "Test yok" eksigi (blok cipi, iz sutunu, durum suzgeci): test beklenir ama bagli test yok. */
export function hasTestGap(req, testCount) {
  return !testCount && expectsTest(req)
}

/** Filtre / rozet siralamasi: en kotuden en iyiye (kullanici once acigi gorsun). */
export const VERIFICATION_ORDER = [
  VERIFICATION.UNVERIFIABLE,
  VERIFICATION.FAILED,
  VERIFICATION.PENDING,
  VERIFICATION.VERIFIED,
]

/** Rozet stilleri (StatusBadge ile ayni Tailwind sozlesmesi). */
export const VERIFICATION_STYLES = {
  [VERIFICATION.UNVERIFIABLE]:
    'bg-slate-100 text-slate-500 ring-slate-300 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-700',
  [VERIFICATION.PENDING]:
    'bg-amber-100 text-amber-800 ring-amber-300 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800/60',
  [VERIFICATION.VERIFIED]:
    'bg-emerald-100 text-emerald-800 ring-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-800/60',
  [VERIFICATION.FAILED]:
    'bg-rose-100 text-rose-800 ring-rose-300 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-800/60',
}

/** Dagilim cubugu (Dashboard BreakdownBar) renkleri. */
export const VERIFICATION_BAR = {
  [VERIFICATION.UNVERIFIABLE]: 'bg-slate-400',
  [VERIFICATION.PENDING]: 'bg-amber-500',
  [VERIFICATION.VERIFIED]: 'bg-emerald-500',
  [VERIFICATION.FAILED]: 'bg-rose-500',
}

/** i18n anahtarlari — etiket ve aciklama (tooltip) icin. */
export const VERIFICATION_LABEL_KEY = {
  [VERIFICATION.UNVERIFIABLE]: 'ver.unverifiable',
  [VERIFICATION.PENDING]: 'ver.pending',
  [VERIFICATION.VERIFIED]: 'ver.verified',
  [VERIFICATION.FAILED]: 'ver.failed',
}
export const VERIFICATION_HINT_KEY = {
  [VERIFICATION.UNVERIFIABLE]: 'ver.unverifiable.hint',
  [VERIFICATION.PENDING]: 'ver.pending.hint',
  [VERIFICATION.VERIFIED]: 'ver.verified.hint',
  [VERIFICATION.FAILED]: 'ver.failed.hint',
}

const EMPTY_INFO = Object.freeze({
  state: VERIFICATION.UNVERIFIABLE,
  total: 0,
  approved: 0,
  rejected: 0,
  pending: 0,
  suspect: 0,
  tests: [],
})

/** Bos (hicbir test bagli olmayan) dogrulama ozeti. */
export function emptyVerification() {
  return EMPTY_INFO
}

/**
 * Bagli test listesinden durumu turetir. Sira onemlidir: bir RED, bekleyen
 * testler olsa bile sonucu "basarisiz" yapar (cascade ile ayni oncelik).
 */
function stateOf({ total, approved, rejected }) {
  if (total === 0) return VERIFICATION.UNVERIFIABLE
  if (rejected > 0) return VERIFICATION.FAILED
  if (approved === total) return VERIFICATION.VERIFIED
  return VERIFICATION.PENDING
}

/**
 * Proje genelinde gereksinim -> dogrulama ozeti indeksi kurar.
 * Tek gecis (O(bag + test)) — satir basina filtreleme yapilmaz.
 *
 * @param {Array} links      Tum izlenebilirlik baglari
 * @param {Array} testCases  Proje test senaryolari (yoksa sonuc bilinmez sayilir)
 * @param {Array} requirements  Faaliyet yontemli (A/I/D/C) maddenin durumu kayitli
 *   `status` alanindan okunur; verilmezse yalniz bag turetimi yapilir.
 * @returns {Map<string, {state,total,approved,rejected,pending,suspect,tests,activity?}>}
 *   suspect: gectigi halde bagi supheli oldugu icin sayilmayan test sayisi
 *   (bunlar `pending` icindedir).
 */
export function buildVerificationIndex(links, testCases = [], requirements = []) {
  const testById = new Map((testCases || []).map((tc) => [tc.id, tc]))
  const index = new Map()
  for (const l of links || []) {
    if (l.type !== LINK_TYPE.VERIFIES) continue
    let info = index.get(l.fromId)
    if (!info) {
      info = {
        state: VERIFICATION.PENDING,
        total: 0,
        approved: 0,
        rejected: 0,
        pending: 0,
        suspect: 0,
        tests: [],
      }
      index.set(l.fromId, info)
    }
    const tc = testById.get(l.toId)
    const suspect = isSuspectEvidence(l)
    info.total += 1
    // Test senaryosu bu sayfada yuklu degilse sonucu BILINMEZ kabul edilir:
    // "bekleyen" sayilir, asla "dogrulandi" demez (guvenli taraf).
    // "Gecti" = DOGRULAMA sonucu (verificationStatus), tanim onayi degil;
    // Blocked / Stale / Not Run "bekleyen" sayilir.
    const result = tc ? testResultState(tc, { suspect }) : VERIFICATION.PENDING
    if (result === VERIFICATION.VERIFIED) info.approved += 1
    else if (result === VERIFICATION.FAILED) info.rejected += 1
    else info.pending += 1
    if (suspect && tc && isTestPassed(tc)) info.suspect += 1
    info.tests.push({
      id: l.toId,
      text_id: tc?.text_id || null,
      title: tc?.title || null,
      status: tc?.status || null,
      verificationStatus: tc?.verificationStatus || null,
      suspect,
    })
  }
  for (const info of index.values()) info.state = stateOf(info)
  for (const r of requirements || []) {
    if (!r?.status || !usesActivityStatus(r)) continue
    const info = index.get(r.id) || { ...EMPTY_INFO, tests: [] }
    const state = requirementStatusState(r.status)
    // Supheli bag varken kayitli "dogrulandi" gosterilmez (guvenli taraf).
    const doubtful = state === VERIFICATION.VERIFIED && info.tests.some((x) => x.suspect)
    info.state = doubtful ? VERIFICATION.PENDING : state
    info.activity = true
    index.set(r.id, info)
  }
  return index
}

/** Bag supheli mi? (sunucu alani `isSuspect`; `suspect` eski/indeks adi). */
export function isSuspectEvidence(link) {
  return Boolean(link?.isSuspect ?? link?.suspect)
}

/**
 * TEK bir test senaryosunun sonucunu dogrulama durumuna cevirir (Issue #123:
 * bagli testler listede sonucuyla gorunur). Onaylanan test "doğrulandı",
 * reddedilen "başarısız", digerleri (Draft / In Review / bilinmeyen)
 * "bekliyor" sayilir — buildVerificationIndex ile AYNI oncelik.
 * `suspect`: test ile gereksinim arasindaki bag supheliyse "gecti" sayilmaz.
 */
export function testResultState(statusOrTest, { suspect = false } = {}) {
  // Kayit (verificationStatus'lu) ya da eski `status` metni kabul eder.
  const tc =
    typeof statusOrTest === 'object' && statusOrTest ? statusOrTest : { status: statusOrTest }
  if (isTestFailed(tc)) return VERIFICATION.FAILED
  if (isTestPassed(tc) && !suspect) return VERIFICATION.VERIFIED
  return VERIFICATION.PENDING
}

/**
 * Kayitli gereksinim `status` degerini (sunucu hesabi) dogrulama durumuna cevirir.
 * `status` ONAY degildir: 'Approved' = dogrulandi, 'Rejected' = dogrulama basarisiz.
 * Bilinmeyen / eski deger "bekliyor" sayilir (asla "dogrulandi" demez).
 */
export function requirementStatusState(status) {
  if (status === 'Approved') return VERIFICATION.VERIFIED
  if (status === 'Rejected') return VERIFICATION.FAILED
  return VERIFICATION.PENDING
}

/** Indeksten tek bir gereksinimin ozeti (yoksa "doğrulanamaz"). */
export function verificationOf(index, reqId) {
  return index?.get(reqId) || EMPTY_INFO
}

/**
 * Bir gereksinim kumesinin durum dagilimi — Dashboard / Kapsam raporu icin.
 * @returns {{counts:Object, total:number, verifiedScore:number}}
 *   verifiedScore: gercekten dogrulanmis gereksinim yuzdesi (0-100).
 */
export function summarizeVerification(requirements, index) {
  const counts = {
    [VERIFICATION.UNVERIFIABLE]: 0,
    [VERIFICATION.FAILED]: 0,
    [VERIFICATION.PENDING]: 0,
    [VERIFICATION.VERIFIED]: 0,
  }
  for (const r of requirements || []) counts[verificationOf(index, r.id).state] += 1
  const total = (requirements || []).length
  const verifiedScore = total === 0 ? 0 : Math.round((counts[VERIFICATION.VERIFIED] / total) * 100)
  return { counts, total, verifiedScore }
}
