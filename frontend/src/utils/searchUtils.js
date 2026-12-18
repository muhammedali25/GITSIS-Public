// ============================================================================
//  searchUtils.js — Aşama 2b-3: sunucu arama sonuçlarının sunumu ve kayıtlı aramalar.
//   * segmentsOf(text, ranges): metin + vurgu aralıkları -> [{ text, hit }] (DÜZ METİN; HTML değil)
//   * TYPE_KINDS / pageOfResult / resultLink: sonuç türü -> gidilecek sayfa + ?item=
//   * composeQuery / parseFilters: arama sayfası süzgeçleri <-> sorgu dizesi nitelikleri
//   * kayıtlı aramalar: kullanıcı başına, proje başına, tarayıcıda (uiPrefs; erişilemezse bellek)
// ============================================================================
import { getModel } from './dataModelStore.js'
import { readPref, writePref } from './uiPrefs.js'
import { VERIFICATION, requirementStatusState, usesActivityStatus } from './verification.js'

/** Metni vurgu aralıklarına bölerek segment dizisi üretir (aralıklar sıralı/birleşik olmalı ya da düzeltilir). */
export function segmentsOf(text, ranges) {
  const s = String(text ?? '')
  const list = (Array.isArray(ranges) ? ranges : [])
    .map(([a, b]) => [Math.max(0, Number(a)), Math.min(s.length, Number(b))])
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a)
    .sort((x, y) => x[0] - y[0])
  const out = []
  let at = 0
  for (const [a, b] of list) {
    if (b <= at) continue
    const from = Math.max(a, at)
    if (from > at) out.push({ text: s.slice(at, from), hit: false })
    out.push({ text: s.slice(from, b), hit: true })
    at = b
  }
  if (at < s.length) out.push({ text: s.slice(at), hit: false })
  return out.length ? out : [{ text: s, hit: false }]
}

/**
 * Gereksinim sonucunun doğrulama durumu: bloktaki ve tablodaki sözle aynı. `status` doğrulama
 * sonucudur (onay değil); `hasVerifier` görülebilir doğrulayan test var mı bilgisidir. Faaliyet
 * yöntemli (A/I/D/C) madde kayıtlı durumdan okunur; şüpheli bağ "doğrulandı" dedirtmez.
 * Bilinemiyorsa null.
 */
export function resultVerificationState(r) {
  const activity = usesActivityStatus(r)
  if (!activity && r?.hasVerifier === false) return VERIFICATION.UNVERIFIABLE
  const state = requirementStatusState(r?.status)
  if (state === VERIFICATION.VERIFIED && r?.suspectVerifier) return VERIFICATION.PENDING
  if (state !== VERIFICATION.PENDING) return state
  return activity || r?.hasVerifier ? state : null
}

/** Sonuç türü -> grup anahtarı (i18n: nav2.search.type.<tür>) ve sıra. */
export const RESULT_TYPES = [
  'requirement',
  'testcase',
  'documentNode',
  'document',
  'glossary',
  'thread',
  'finding',
  'hazard',
]

// Tip -> tablo sayfasi: veri modelinin izin bileseni (ozel tipler dahil; bilinmeyen tip eski dusus kuralini izler).
const pageOfType = (type) => {
  const c = getModel().componentOf(type)
  return c && c !== 'glossary' ? c : undefined
}
const REQ_PAGE = { get: pageOfType }
const TEST_PAGE = { get: pageOfType }

/**
 * Bir sonucun açılacağı yer: { page, search }. Gereksinim/test: tablo sayfası + ?item=;
 * belge/bölüm: şartname sayfası (?doc= [&node=]); sözlük: terim sayfası + ?item=;
 * bulgu (eski gözden geçirme): hedef öğe; yorum: hedef öğenin Tartışmalar sekmesi (zincir odaklı); ikisi de yoksa
 * İşlerim.
 */
export function resultLink(r) {
  if (!r) return null
  if (r.type === 'hazard') return { page: 'hazards', search: `hazard=${encodeURIComponent(r.id)}` }
  if (r.type === 'requirement')
    return {
      page: REQ_PAGE.get(r.subtype) || 'req-system',
      search: `item=${encodeURIComponent(r.id)}`,
    }
  if (r.type === 'testcase')
    return {
      page: TEST_PAGE.get(r.subtype) || 'test-system',
      search: `item=${encodeURIComponent(r.id)}`,
    }
  if (r.type === 'glossary') return { page: 'glossary', search: `item=${encodeURIComponent(r.id)}` }
  if (r.type === 'document')
    return { page: 'spec-document', search: `doc=${encodeURIComponent(r.id)}` }
  if (r.type === 'documentNode')
    return {
      page: 'spec-document',
      search: `doc=${encodeURIComponent(r.documentId)}&node=${encodeURIComponent(r.id)}`,
    }
  // Bulgu: gözden geçirme kampanyaları kalktı (07-belge-onayi 2.3); bulgu hedef öğesinde açılır.
  // Yorum zinciri: hedef öğenin kayıt panelinin Tartışmalar sekmesi (?item=&thread=) ya da şartnamede
  // düğüm + zincir (?doc=&node=&thread=); bulgu yalnız hedef öğeyi açar.
  const thr = r.type === 'thread' ? `&thread=${encodeURIComponent(r.id)}` : ''
  if (r.documentId && r.nodeId)
    return {
      page: 'spec-document',
      search: `doc=${encodeURIComponent(r.documentId)}&node=${encodeURIComponent(r.nodeId)}${thr}`,
    }
  const tg = r.target
  if (tg?.entityId && (tg.entityType === 'requirement' || tg.entityType === 'testcase'))
    return {
      page:
        tg.entityType === 'requirement'
          ? REQ_PAGE.get(tg.subtype) || 'req-system'
          : TEST_PAGE.get(tg.subtype) || 'test-system',
      search: `item=${encodeURIComponent(tg.entityId)}${thr}`,
    }
  if (tg?.entityId && tg.entityType === 'glossary')
    return { page: 'glossary', search: `item=${encodeURIComponent(tg.entityId)}${thr}` }
  return { page: 'review', search: '' }
}

/**
 * "Etki analizi" hedefi: sonuctan etki motorunun varlik turu + kimligi ({ entityType, id }) ya da null.
 * Gereksinim / test / sozluk terimi dogrudan; belge bolumu (dugum) kendi kimligiyle; yorum zinciri ve
 * bulgu hedef ogeleriyle (dugum ya da kayit). Belgenin kendisi bir etki hedefi degildir (bolumleri vardir).
 */
export function impactTargetOf(r) {
  if (!r) return null
  if (r.type === 'requirement') return { entityType: 'requirement', id: r.id }
  if (r.type === 'testcase') return { entityType: 'testcase', id: r.id }
  if (r.type === 'glossary') return { entityType: 'glossary', id: r.id }
  if (r.type === 'documentNode') return { entityType: 'documentNode', id: r.id }
  if (r.type === 'document') return null
  if (r.nodeId) return { entityType: 'documentNode', id: r.nodeId }
  const tg = r.target
  if (tg?.entityId && ['requirement', 'testcase', 'glossary'].includes(tg.entityType))
    return { entityType: tg.entityType, id: tg.entityId }
  return null
}

/** Sonuctan Etki analizi sayfasi baglantisi { page, search } (hedef yoksa null). */
export function impactLinkOf(r) {
  const t = impactTargetOf(r)
  if (!t) return null
  return {
    page: 'impact',
    search: `type=${encodeURIComponent(t.entityType)}&id=${encodeURIComponent(t.id)}`,
  }
}

/**
 * Süzgeçleri (tür / belge / durum / seviye) sorgu dizesine nitelik olarak ekler.
 * (Sunucu parametre olarak da alır; palet ve kayıtlı aramalar tek dizeyle çalışsın diye.)
 */
export function composeQuery(q, { types = [], doc = '', status = '', level = '' } = {}) {
  const parts = [String(q || '').trim()]
  for (const t of types) parts.push(`type:${t}`)
  if (doc) parts.push(`doc:${/\s/.test(doc) ? `"${doc}"` : doc}`)
  if (status) parts.push(`status:${/\s/.test(status) ? `"${status}"` : status}`)
  if (level) parts.push(`level:${level}`)
  return parts.filter(Boolean).join(' ')
}

/** Sonuç sayfası için parametre nesnesi (sunucuya gider). */
export function searchParams({ q, types = [], doc = '', status = '', level = '', cursor = '' }) {
  return {
    q: String(q || ''),
    types: types.length ? types.join(',') : undefined,
    doc: doc || undefined,
    status: status || undefined,
    level: level || undefined,
    cursor: cursor || undefined,
    limit: 25,
  }
}

// --- Kayıtlı aramalar (tarayıcı; kullanıcı + proje başına) ---------------------------------
const MAX_SAVED = 30
const savedName = (projectId) => `searches:${projectId || 'none'}`

export function readSavedSearches(userId, projectId) {
  const list = readPref(userId, savedName(projectId), [])
  return Array.isArray(list)
    ? list.filter((s) => s && typeof s.id === 'string' && typeof s.name === 'string')
    : []
}

export function saveSearch(userId, projectId, { name, q, filters }) {
  const trimmed = String(name || '')
    .trim()
    .slice(0, 60)
  if (!trimmed || !String(q || '').trim()) return readSavedSearches(userId, projectId)
  const cur = readSavedSearches(userId, projectId).filter((s) => s.name !== trimmed)
  const next = [
    {
      id: `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      name: trimmed,
      q,
      filters,
    },
    ...cur,
  ].slice(0, MAX_SAVED)
  writePref(userId, savedName(projectId), next)
  return next
}

export function deleteSavedSearch(userId, projectId, id) {
  const next = readSavedSearches(userId, projectId).filter((s) => s.id !== id)
  writePref(userId, savedName(projectId), next)
  return next
}
