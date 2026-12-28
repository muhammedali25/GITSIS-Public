// ============================================================================
//  coverage.js  —  DO-178C kapsam (coverage) analiz mantigi.
//  Saf (pure) fonksiyonlar: gireni gereksinimler + baglar, cikani metrikler.
//  Hicbir yan etki yok -> kolayca test edilebilir.
// ============================================================================
import { LINK_TYPE, DAL_WEIGHT, REQ_TYPE } from './constants.js'
import { getModel } from './dataModelStore.js'

/**
 * Bir gereksinimin "kapsanmis" sayilmasi icin en az bir Test Case'e
 * Verifies bagiyla baglanmis olmasi gerekir.
 * @returns {Set<string>} kapsanmis gereksinim id'leri
 */
export function getCoveredRequirementIds(links, testCases = null) {
  // `testCases` verilirse YALNIZCA var olan bir teste giden Verifies baglari
  // sayilir: testi silinmis/yetim bir Verifies bagi kapsami sisirmesin (FE-17).
  const testIds = Array.isArray(testCases) ? new Set(testCases.map((tc) => tc.id)) : null
  const covered = new Set()
  for (const l of links) {
    if (l.type === LINK_TYPE.VERIFIES && (!testIds || testIds.has(l.toId))) covered.add(l.fromId)
  }
  return covered
}

// text_id bos (null) olabilir: karsilastirma asla firlatmaz; dogal sayi sirasi.
const byCode = (a, b) =>
  String(a?.text_id ?? '').localeCompare(String(b?.text_id ?? ''), undefined, { numeric: true })

/**
 * Tum kapsam metriklerini hesaplar.
 * @param {Array} requirements
 * @param {Array} links
 * @returns {{
 *   total:number, coveredCount:number, uncoveredCount:number,
 *   score:number, covered:Array, uncovered:Array
 * }}
 */
export function computeCoverage(requirements, links, testCases = null) {
  const coverableReqs = requirements.filter((r) =>
    getModel().reqTypes({ active: false }).includes(r.type),
  )
  const coveredIds = getCoveredRequirementIds(links, testCases)

  const covered = []
  const uncovered = []
  for (const r of coverableReqs) {
    if (coveredIds.has(r.id)) covered.push(r)
    else uncovered.push(r)
  }

  // Kritik olanlar (DAL agirligi yuksek) en uste gelsin.
  uncovered.sort(
    (a, b) => (DAL_WEIGHT[b.dal_level] || 0) - (DAL_WEIGHT[a.dal_level] || 0) || byCode(a, b),
  )

  const total = coverableReqs.length
  const coveredCount = covered.length
  const score = total === 0 ? 0 : Math.round((coveredCount / total) * 100)

  return {
    total,
    coveredCount,
    uncoveredCount: uncovered.length,
    score,
    covered,
    uncovered,
  }
}

/**
 * SATISFY (ust izlenebilirlik) kapsami.
 *  DO-178C cift yonlu izlenebilirlik: her Sistem gereksinimi bir Kullanici
 *  gereksinimini, her Yazilim/Donanim gereksinimi bir Sistem gereksinimini
 *  karsilamalidir (Satisfies). Kullanici gereksinimleri en tepededir, ust bag
 *  gerektirmez. Bir gereksinimin "ust bagi var" sayilmasi: Satisfies bagininda
 *  COCUK (toId) olarak yer almasi.
 * @returns {{ total, satisfiedCount, openCount, score, satisfied:Array, open:Array }}
 */
export function computeSatisfyCoverage(requirements, links) {
  const needing = requirements.filter(
    (r) => getModel().expectsParent(r.type) && getModel().hasType(r.type),
  )
  const hasParent = new Set()
  for (const l of links) {
    if (l.type === LINK_TYPE.SATISFIES) hasParent.add(l.toId)
  }
  // TRC-23: PBS agacinda ust kaydi (parentId) olan gereksinim de "ust bagi var"
  // sayilir — yalniz Satisfies bagina bakmak, agacta yeri belli kayitlari
  // "ust bagi yok" diye raporluyordu. Ust kayit mevcut (silinmemis) olmali.
  const idSet = new Set(requirements.map((r) => r.id))
  for (const r of requirements) {
    if (r.parentId && idSet.has(r.parentId)) hasParent.add(r.id)
  }
  const satisfied = []
  const open = []
  for (const r of needing) {
    if (hasParent.has(r.id)) satisfied.push(r)
    else open.push(r)
  }
  open.sort(
    (a, b) => (DAL_WEIGHT[b.dal_level] || 0) - (DAL_WEIGHT[a.dal_level] || 0) || byCode(a, b),
  )
  const total = needing.length
  const score = total === 0 ? 100 : Math.round((satisfied.length / total) * 100)
  return { total, satisfiedCount: satisfied.length, openCount: open.length, score, satisfied, open }
}

/**
 * Belirli bir gereksinim icin bagli alt/ust nesneleri ozetler.
 * Gereksinim detayinda ve matriste kullanilir.
 */
export function getTraceForRequirement(reqId, requirements, links, testCases = []) {
  // Test senaryolari AYRI koleksiyondadir (testCases); Verifies baginin toId'si
  // onlara isaret eder — yalniz `requirements`ten indeks kurulursa verifiedBy
  // her zaman bos kalirdi (FE-25).
  const byId = Object.fromEntries([...requirements, ...(testCases || [])].map((r) => [r.id, r]))
  const satisfiedBy = [] // bu (system) reqi karsilayan software'ler
  const satisfies = [] // bu (software) reqin karsiladigi system'ler
  const verifiedBy = [] // bu reqi dogrulayan test case'ler
  const verifies = [] // bu (test case) in dogruladigi reqler

  for (const l of links) {
    if (l.type === LINK_TYPE.SATISFIES) {
      if (l.fromId === reqId && byId[l.toId]) satisfiedBy.push({ link: l, req: byId[l.toId] })
      if (l.toId === reqId && byId[l.fromId]) satisfies.push({ link: l, req: byId[l.fromId] })
    }
    if (l.type === LINK_TYPE.VERIFIES) {
      if (l.fromId === reqId && byId[l.toId]) verifiedBy.push({ link: l, req: byId[l.toId] })
      if (l.toId === reqId && byId[l.fromId]) verifies.push({ link: l, req: byId[l.fromId] })
    }
  }
  return { satisfiedBy, satisfies, verifiedBy, verifies }
}

// NOT (FE-08/FE-25): gereksinim DURUMU istemcide TURETILMEZ — backend cascade'i
// (bkz. backend/src/cascade.js) tek kaynaktir; arayuz `req.status` /
// utils/verification.js okur. Eski computeRequirementStatus/recomputeStatuses
// kaldirildi.

/** Degeri bos olan kayitlarin sayim anahtari. */
export const EMPTY_BUCKET = '—'

/** Tipe gore gruplanmis sayim (dashboard kartlari icin). */
export function countByField(requirements, field) {
  const out = {}
  for (const r of requirements) {
    // Alani bos kayit "undefined"/"null" anahtari olmasin (panoda "DAL: undefined").
    const key = r[field] == null || r[field] === '' ? EMPTY_BUCKET : r[field]
    out[key] = (out[key] || 0) + 1
  }
  return out
}

export { REQ_TYPE }
