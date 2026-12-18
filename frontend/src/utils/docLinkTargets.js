// ============================================================================
//  docLinkTargets.js — Belge haritasındaki bir belge bağından matris / Bağ kur hedefi.
//  Bkz. denetim/belge-haritasi/SOZLESME.md §4. Dönen hedef `onNavigate`'in (App.jsx `navigate(page, search)`;
//  docmap/mapMath.js `navigateTo`) kabul ettiği `{ page, search }` biçimidir; hedef yoksa `null` (düğme gizlenir).
//
//  Belge bağı türü -> madde bağ tipi (sunucudaki documentLinkRules.js ile aynı kural):
//    satisfies  -> ağacı tanımlayan bağ tipi
//    verifies   -> ilk aktif doğrulama sayılan bağ tipi
//    references -> aktif, yapısal olmayan 'reference' kategorili tip ('related' öncelikli); yoksa hedef yok
//
//  matrixTarget   -> `link-matrix?preset=pair&docs=<satır belgesi>,<karşı belge>`
//                    varsayılan satırlar = TO belgesi (karşılanan / doğrulanan / atıf yapılan), sütunlar = FROM
//                    belgesindeki bağlı maddeler; `reverse: true` satırları FROM belgesi yapar.
//  workbenchTarget -> `link-workbench?leftDoc=<FROM>&rightDoc=<TO>&linkType=<madde bağ tipi>&linkDir=<yön>`
//                    Bağ kur'da kaynaklar soldaki (FROM) maddeler, hedef sağdaki (TO) madde. Madde bağı yönü
//                    (backend/src/documentLinkCoverage.js): satisfies / verifies için madde bağının `fromId`'si
//                    üst / gereksinim = TO belgesinin maddesi, `toId`'si FROM belgesinin maddesi
//                    -> `reverse` (hedef -> kaynak). references: FROM, TO'ya atıf yapar -> `forward`.
//                    Yanlış yön kapsamı %0'da bırakır ve gereksinim ağacını ters çevirir.
//  Veri modeli verilmezse etkin projenin modeli (dataModelStore) kullanılır.
// ============================================================================
import { getModel } from './dataModelStore.js'
import { matrixPageTarget } from './matrixUrl.js'

export const WORKBENCH_PAGE = 'link-workbench'
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/
// Ek ve diğer bilgi bağlarının madde kuralı, matrisi veya çalışma ekranı yoktur.
const ITEM_LINK_KINDS = ['satisfies', 'verifies', 'references']

/** `references` için madde bağ tipi (aktif, yapısal olmayan 'reference' kategorisi; 'related' öncelikli). */
export function referenceLinkTypeOf(model) {
  const refs = (model?.linkTypes || []).filter(
    (t) =>
      t.isActive !== false &&
      t.category === 'reference' &&
      !t.definesTree &&
      !t.countsAsVerification,
  )
  return (refs.find((t) => t.key === 'related') || refs[0])?.key || null
}

/** Belge bağı türüne karşılık gelen madde bağ tipi (aktif; yoksa null). */
export function itemLinkTypeFor(model, kind) {
  if (!model) return null
  if (kind === 'satisfies') {
    const key = model.treeLinkType
    const lt = key && model.linkType?.(key)
    return key && (!lt || lt.isActive !== false) ? key : null
  }
  if (kind === 'verifies')
    return (
      (model.linkTypes || []).find((t) => t.countsAsVerification && t.isActive !== false)?.key ||
      null
    )
  if (kind === 'references') return referenceLinkTypeOf(model)
  return null
}

/**
 * Bağ kur'da (kaynak = FROM belgesinin maddesi, hedef = TO belgesinin maddesi) madde bağının yönü.
 * @returns {'forward'|'reverse'}
 */
export const itemLinkDirection = (kind) =>
  kind === 'satisfies' || kind === 'verifies' ? 'reverse' : 'forward'

function endsOf(link) {
  if (!link || !ITEM_LINK_KINDS.includes(link.kind)) return null
  const from = link.fromDocumentId
  const to = link.toDocumentId
  if (!ID_RE.test(String(from || '')) || !ID_RE.test(String(to || '')) || from === to) return null
  return { from, to }
}

/** Bağın iki belgesi arasındaki matrisin gezinme hedefi (yoksa null). */
export function matrixTarget(projectId, link, opts = {}) {
  const ends = endsOf(link)
  if (!projectId || !ends) return null
  const model = opts.model || getModel()
  if (!itemLinkTypeFor(model, link.kind)) return null
  const docs = opts.reverse ? [ends.from, ends.to] : [ends.to, ends.from]
  return matrixPageTarget({ preset: 'pair', docs })
}

/** Bağ kur ekranının bu iki belgeyle açılacağı gezinme hedefi (yoksa null). */
export function workbenchTarget(projectId, link, opts = {}) {
  const ends = endsOf(link)
  if (!projectId || !ends) return null
  const linkType = itemLinkTypeFor(opts.model || getModel(), link.kind)
  if (!linkType) return null
  const p = new URLSearchParams()
  p.set('leftDoc', ends.from)
  p.set('rightDoc', ends.to)
  p.set('linkType', linkType)
  p.set('linkDir', itemLinkDirection(link.kind))
  return { page: WORKBENCH_PAGE, search: `?${p.toString()}` }
}

/**
 * 50 madde (34): belgenin bağsız madde raporu (Test Kapsamı Raporu sayfasındaki "Bağsız maddeler"
 * bölümü, o belgeye süzülmüş). Belge haritasının durum satırındaki "N bağsız madde" bağlantısı.
 * @returns {{ page: 'coverage', search: string }|null}
 */
export function orphanReportTarget(projectId, documentId) {
  if (!projectId || !ID_RE.test(String(documentId || ''))) return null
  return { page: 'coverage', search: `?orphans=${encodeURIComponent(documentId)}` }
}
