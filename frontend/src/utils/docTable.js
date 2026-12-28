// ============================================================================
//  docTable.js — belge sayfasının görünüm belleği ve uzman tablo sayfalarının belge yardımcıları.
//   * görünüm tercihi: kullanıcı + belge başına son kip ('doc' = Yaz, 'table' = Tablo) hatırlanır
//     (uiPrefs `docView:<docId>`). V6 (S10): Tablo artık belge sayfasının İÇİNDEDİR
//     (`spec-document?doc=&view=table`); belgeden ayrı tablo sayfasına giden geçiş kaldırıldı.
//   * uzman "tablolar" modülünün sayfaları (Hierarchy / TestCases) için hâlâ:
//     placementsOf / orderByPlacement (belge sırası) ve tableToDocLink (tablodan belgeye dönüş)
// ============================================================================
import { readPref, writePref } from './uiPrefs.js'

/** Belge düğümlerinden öğe -> yerleşim haritası (düğümler belge sırasındadır). */
export function placementsOf(documents, nodesByDoc) {
  const out = new Map()
  for (const d of documents || []) {
    const nodes = nodesByDoc.get(d.id) || []
    nodes.forEach((n, i) => {
      const itemId = n.requirementId || n.testCaseId
      if (!itemId) return
      out.set(itemId, {
        documentId: d.id,
        ownerId: d.ownerId,
        // Onay süreci başlamış doküman: maddenin üst maddesini de yalnız sahibi değiştirir.
        managed: d.rights?.qdmsManaged,
        code: d.code,
        title: d.title,
        nodeId: n.id,
        sectionNumber: n.sectionNumber || '',
        order: i,
      })
    })
  }
  return out
}

/**
 * Başkasının dokümanındaki maddede kapanan işlerin nedeni (cellEdit.js `documentBlock` bunu kullanır).
 * Kendi dokümanında, dokümansız maddede ve sahip bilinmiyorken null.
 */
export function ownerBlockOf(placement, userId, t) {
  if (placement?.ownerId === undefined || placement.ownerId === userId) return null
  return { reason: t('tbl.ownerOnly', { code: placement.code }), managed: placement.managed }
}

/** Tablodan belgeye: seçili öğenin düğümüne kaydırılır (SpecDocument ?item= çözer). */
export function tableToDocLink({ docId, itemId = null }) {
  const q = new URLSearchParams()
  q.set('doc', docId)
  q.set('view', 'doc')
  if (itemId) q.set('item', itemId)
  return { page: 'spec-document', search: q.toString() }
}

// --- Kullanıcı + belge başına son görünüm ------------------------------------------------
export const readDocView = (userId, docId) => {
  const v = readPref(userId, `docView:${docId}`, 'doc')
  return v === 'table' ? 'table' : 'doc'
}
export const writeDocView = (userId, docId, view) =>
  writePref(userId, `docView:${docId}`, view === 'table' ? 'table' : 'doc')

/** Belge sırası: yerleşimi olanlar belge sırasıyla, olmayanlar sonda (kararlı). */
export function orderByPlacement(rows, placementFor) {
  return rows
    .map((r, i) => ({ r, i, o: placementFor(r)?.order ?? Number.MAX_SAFE_INTEGER }))
    .sort((a, b) => a.o - b.o || a.i - b.i)
    .map((x) => x.r)
}
