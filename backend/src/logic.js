// ============================================================================
//  logic.js  —  Bag dogrulama + otomatik/cascade durum hesabi (saf mantik).
//  Hem seed hem de API bu tek kaynaktan beslenir.
// ============================================================================
import { REQ_TYPE, TEST_TYPE, STATUS, LINK_TYPE } from './constants.js';
import { currentModel } from './dataModel.js';

/**
 * Bir bagin kurulup kurulamayacagini dogrular — 1b: kurallar projenin veri
 * modelinden (dataModel.js) okunur; model verilmezse istek kapsamindaki model
 * (kapsam yoksa yerlesik model = bugunku sabit kurallar).
 * @param {object} from  ust nesne (gereksinim)  { id, type }
 * @param {object} to    alt nesne (gereksinim / test / glossary) { id, type }
 * @param {string} type  bag tipi anahtari
 * @param {string} toKind 'requirement' | 'test' | 'glossary'
 * @param {object} [model]
 * @param {{fromKind?:string, forCreate?:boolean}} [opts]
 */
export function validateLink(from, to, type, toKind, model = currentModel(), opts = {}) {
  return model.validateLink(from, to, type, toKind, opts);
}

/**
 * PBS agaci: bir gereksinimin verilen ebeveyne baglanip baglanamayacagini
 * birincil ust kurallarina gore dogrular (yerlesik modelde SATISFIES_PARENT_OF).
 * parentId = null (kok) yalniz birincil ust kurali olmayan tipler icindir.
 * @param {object} child  { type }
 * @param {object|null} parent { id, type } — kok dugum icin null
 * @param {object} [model]
 */
export function validateParentType(child, parent, model = currentModel()) {
  return model.validateParentType(child, parent);
}

/**
 * Bir gereksinimin otomatik durumunu, ona Verifies ile bagli test
 * senaryolarina gore hesaplar.
 *   - hicbir test bagli degil            -> 'In Review' (kilitli)
 *   - en az bir test hukmu 'Failed'      -> 'Rejected'
 *   - bagli tum testlerin hukmu 'Passed'  -> 'Approved'
 *   (hukum: testVerdictOf — K7, kosumdan turetilen verificationStatus)
 *   - aksi (bekleyen/incelemede test var) -> 'In Review'
 * @param {string} reqId
 * @param {Array}  links      tum baglar
 * @param {Map}    testById   id -> test senaryosu
 */
// K7: testin DOGRULAMA hukmu. verificationStatus (kosumdan turetilen) varsa
// odur; yoksa (eski bellek ici veri) eski status aynasindan okunur.
export function testVerdictOf(tc) {
  if (tc?.verificationStatus) return tc.verificationStatus;
  if (tc?.status === STATUS.APPROVED) return 'Passed';
  if (tc?.status === STATUS.REJECTED) return 'Failed';
  return 'Not Run';
}

export function computeRequirementStatus(reqId, links, testById, model = currentModel()) {
  const ver = model.verificationLinkTypes;
  const linkedTests = links
    .filter((l) => ver.includes(l.type) && l.fromId === reqId)
    .map((l) => testById.get(l.toId))
    .filter(Boolean);

  if (linkedTests.length === 0) return STATUS.IN_REVIEW;
  if (linkedTests.some((tc) => testVerdictOf(tc) === 'Failed')) return STATUS.REJECTED;
  if (linkedTests.every((tc) => testVerdictOf(tc) === 'Passed')) return STATUS.APPROVED;
  return STATUS.IN_REVIEW;
}

/**
 * Tum gereksinimlerin durumunu yeniden hesaplar (cascade).
 * @returns {{ id, from, to }[]} degisen gereksinimler
 */
export function recomputeAllStatuses(requirements, testCases, links) {
  const testById = new Map(testCases.map((t) => [t.id, t]));
  const changes = [];
  for (const r of requirements) {
    const next = computeRequirementStatus(r.id, links, testById);
    if (next !== r.status) changes.push({ id: r.id, text_id: r.text_id, from: r.status, to: next });
  }
  return changes;
}

export { REQ_TYPE, TEST_TYPE, STATUS, LINK_TYPE };
