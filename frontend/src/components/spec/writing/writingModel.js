// ============================================================================
//  writingModel.js — Yerinde düzenleyici için SAF (React'siz) model: bloğun hangi varlığa karşılık
//  geldiği, neden atlanacağı (düzenlenemez nedenleri), sıradaki / önceki düzenlenebilir blok,
//  kaydedilecek değişiklik gövdesi ve "yeni madde" yerleşimi. Sunucu kuralları burada
//  YENİDEN YAZILMAZ: yalnız önceden bilinen nedenler (onay kilidi, başkasının düzenleme kilidi,
//  `POST /editability` yanıtı) blok atlatmak için kullanılır; asıl sınır yazma isteğidir.
// ============================================================================
import { insertPlacement, placementAllowsKind, insertTypesFor } from '../documentModel.js'
import { DEFAULT_VERIFICATION_METHOD } from '../../../utils/testVerification.js'
import { canonicalPlannedMethods, joinPlannedMethods } from '../../../utils/plannedMethods.js'

export const WRITING_KINDS = ['heading', 'text', 'clause', 'requirement', 'testItem']

/** Atlama nedeni kodları (rozet ve ipucu metinleri `wr.skip.<kod>`). */
export const SKIP_CODES = [
  'PERMISSION_DENIED',
  'DOCUMENT_LOCKED',
  'APPROVAL_LOCKED',
  'ITEM_LOCKED',
  'WORKFLOW_LOCKED',
  'WORKFLOW_STATE_ROLE',
  'NOT_FOUND',
]
/** Blokta ayrı rozet gösterilmeyen (genel) nedenler: durum şeridi anlatır. */
export const QUIET_SKIP_CODES = ['PERMISSION_DENIED', 'DOCUMENT_LOCKED', 'NOT_FOUND']

const norm = (s) => String(s ?? '').trim()

/** Düğümün düzenlenen asıl varlığı: { entity: 'requirement' | 'testcase' | 'documentNode', id }. */
export function entityOfNode(node) {
  if (!node) return null
  if (node.kind === 'requirement') return { entity: 'requirement', id: node.requirementId }
  if (node.kind === 'testItem') return { entity: 'testcase', id: node.testCaseId }
  return { entity: 'documentNode', id: node.id }
}

/** Kilit hedefi (useEditLock.acquire): { kind, id }. */
export function lockTargetOfNode(node) {
  const e = entityOfNode(node)
  return e ? { kind: e.entity, id: e.id } : null
}

/** `expectedVersion` için bloğun düzenlenen satırının sürümü. */
export function versionOfNode(node, reqRow = null) {
  if (!node) return undefined
  if (node.kind === 'requirement') return node.requirement?.version ?? reqRow?.version
  if (node.kind === 'testItem') return node.testCase?.version
  return node.version
}

/**
 * Kayıttan hemen sonra, belge yeniden yüklenene kadar bloğun anlık görüntüsü: kaydedilen alanlar ve yeni sürüm.
 * Hemen geri dönülen bloğun eski sürümle açılıp kendi kaydına karşı 409 almasını önler.
 */
export function applyFieldsToNode(node, fields, version) {
  if (!node) return node
  const v = version === undefined ? {} : { version }
  if (node.kind === 'requirement')
    return { ...node, requirement: { ...(node.requirement || {}), ...fields, ...v } }
  if (node.kind === 'testItem')
    return { ...node, testCase: { ...(node.testCase || {}), ...fields, ...v } }
  return { ...node, ...fields, ...v }
}

/** Bloğun içerik satırı (gereksinim / test / düğüm). */
export function rowOfNode(node) {
  if (!node) return null
  if (node.kind === 'requirement') return node.requirement || null
  if (node.kind === 'testItem') return node.testCase || null
  return node
}

// --- Atlama nedeni ------------------------------------------------------------------------
/**
 * Bu blok yazım akışında atlanmalı mı? Atlanmıyorsa null.
 * ctx: {
 *   canEdit(node): bool       — izin (+ belge düğümleri için `manage_documents`)
 *   docLocked: bool           — belge yaşam döngüsü kilidi (başlık / metin / madde düğümleri için)
 *   lockOf(node): { lock, mine } | null — belgedeki düzenleme kilitleri
 *   editability: Map<id, item> — `POST /editability` sonucu (gereksinim / test / heading-text-clause düğümü)
 *   runtime: Map<nodeId, reason> — çalışma sırasında öğrenilenler (423, kayıtta yaşam döngüsü hatası)
 *   reqOf(id): canlı gereksinim satırı (onay kilidi için)
 * }
 */
export function skipReasonOf(node, ctx) {
  if (!node || !WRITING_KINDS.includes(node.kind)) return { code: 'NOT_FOUND' }
  const rt = ctx.runtime?.get(node.id)
  if (rt) return rt
  const docNode = node.kind !== 'requirement' && node.kind !== 'testItem'
  if (docNode && ctx.docLocked) return { code: 'DOCUMENT_LOCKED' }
  if (!ctx.canEdit(node)) return { code: 'PERMISSION_DENIED' }
  const row =
    node.kind === 'requirement'
      ? ctx.reqOf?.(node.requirementId) || node.requirement
      : node.kind === 'testItem'
        ? node.testCase
        : null
  if (row?.locked) return { code: 'APPROVAL_LOCKED' }
  const lk = ctx.lockOf?.(node)
  if (lk && !lk.mine) return { code: 'ITEM_LOCKED', holder: lk.lock || null }
  const e = entityOfNode(node)
  const ed = e ? ctx.editability?.get(e.id) : null
  if (ed) {
    for (const r of ed.reasons || []) {
      if (r.resolvable) continue // değişiklik talebiyle düzenlenebilir: atlanmaz
      // ITEM_LOCKED burada YOK: düzenleme kilidi geçicidir; canlı kilit haritası (lockOf) ve 423 yolu esastır.
      // Açılışta alınmış bir anlık görüntüdeki kilit, sahibi bıraktıktan sonra bloğu boş yere atlatırdı.
      if (r.code === 'WORKFLOW_LOCKED')
        return { code: 'WORKFLOW_LOCKED', stateName: r.stateName || r.state || '' }
      if (r.code === 'WORKFLOW_STATE_ROLE')
        return {
          code: 'WORKFLOW_STATE_ROLE',
          stateName: r.stateName || r.state || '',
          roles: r.roles,
        }
      if (r.code === 'APPROVAL_LOCKED') return { code: 'APPROVAL_LOCKED' }
      if (r.code === 'PERMISSION_DENIED') return { code: 'PERMISSION_DENIED' }
      if (r.code === 'NOT_FOUND') return { code: 'NOT_FOUND' }
    }
  }
  return null
}

/** Sunucunun yazma yanıtındaki koddan çalışma-zamanı atlama nedeni (kayıt sırasında öğrenilen). */
export function runtimeReasonFromError(err) {
  const code = err?.code
  if (code === 'WORKFLOW_LOCKED')
    return { code, stateName: err?.data?.stateName || err?.data?.state || '' }
  if (code === 'WORKFLOW_STATE_ROLE')
    return {
      code,
      stateName: err?.data?.stateName || err?.data?.state || '',
      roles: err?.data?.roles,
    }
  if (code === 'APPROVAL_LOCKED') return { code }
  return null
}

/** `from` düğümünden `dir` yönünde (+1 / -1) görünür düğümler (kendisi hariç), sırayla. */
export function candidatesFrom(visible, fromId, dir) {
  const i =
    fromId == null ? (dir > 0 ? -1 : visible.length) : visible.findIndex((n) => n.id === fromId)
  if (i < 0 && fromId != null) return []
  const out = []
  for (let j = i + dir; j >= 0 && j < visible.length; j += dir) out.push(visible[j])
  return out
}

/** Belge sırasına göre "12 / 148": bloğun 1 tabanlı sırası ve toplam. */
export function positionOf(nodes, nodeId) {
  const i = nodeId ? nodes.findIndex((n) => n.id === nodeId) : -1
  return { index: i < 0 ? 0 : i + 1, total: nodes.length }
}

// --- Değerler ve kayıt gövdesi ---------------------------------------------------------------
/** Düzenleyicinin başlangıç değerleri. */
export function initialValues(node) {
  const r = node?.requirement
  const tc = node?.testCase
  return {
    heading: node?.heading || '',
    body: node?.body || '',
    clauseNo: node?.clauseNo || '',
    title: node?.kind === 'testItem' ? tc?.title || '' : r?.title || '',
    description: node?.kind === 'testItem' ? tc?.description || '' : r?.description || '',
    method: canonicalPlannedMethods(r?.plannedVerificationMethod),
    testMethod: tc?.verificationMethod || DEFAULT_VERIFICATION_METHOD,
    steps: tc?.steps || [],
  }
}

/**
 * Değerlerin düğümdekinden FARKI: sunucuya yalnız değişen alanlar gider.
 * @returns {{ kind: 'requirement'|'testcase'|'node', fields: object }} fields boşsa değişiklik yoktur.
 */
export function diffOfValues(node, values) {
  const fields = {}
  if (node.kind === 'requirement') {
    const r = node.requirement || {}
    if (norm(values.title) !== norm(r.title)) fields.title = norm(values.title)
    if ((values.description || '') !== (r.description || ''))
      fields.description = values.description || ''
    if (
      canonicalPlannedMethods(values.method) !==
      canonicalPlannedMethods(r.plannedVerificationMethod)
    )
      fields.plannedVerificationMethod = joinPlannedMethods(values.method)
    return { kind: 'requirement', fields }
  }
  if (node.kind === 'testItem') {
    const tc = node.testCase || {}
    if (norm(values.title) !== norm(tc.title)) fields.title = norm(values.title)
    if ((values.description || '') !== (tc.description || ''))
      fields.description = values.description || ''
    // Yöntemi boş kayıtta seçicinin varsayılanı tek başına değişiklik sayılmaz.
    if (values.testMethod !== (tc.verificationMethod || DEFAULT_VERIFICATION_METHOD))
      fields.verificationMethod = values.testMethod
    if (JSON.stringify(values.steps || []) !== JSON.stringify(tc.steps || []))
      fields.steps = values.steps || []
    return { kind: 'testcase', fields }
  }
  if (node.kind === 'heading') {
    if (norm(values.heading) !== norm(node.heading)) fields.heading = norm(values.heading)
  } else {
    if ((values.body || '') !== (node.body || '')) fields.body = values.body || ''
    if (node.kind === 'clause' && norm(values.clauseNo) !== norm(node.clauseNo))
      fields.clauseNo = norm(values.clauseNo) || null
  }
  return { kind: 'node', fields }
}

export const isDirty = (node, values) => Object.keys(diffOfValues(node, values).fields).length > 0

// --- "Sonrasına yeni madde" --------------------------------------------------------------------
/**
 * Alt+Enter aynı bölümde, önceki maddeyle aynı seviyede devam eder.
 * env: { doc, can(perm, comp), componentKeyOf, canManage, byId }
 * @returns {{ ok: true, body: object } | { ok: false, reason: string }}
 */
export function newItemAfter(node, env, dir = 'new') {
  if (!node) return { ok: false, reason: 'wr.new.none' }
  if (!env.canManage || env.reviewActive || env.docLocked || env.busy || env.ready === false)
    return { ok: false, reason: 'wr.new.noPermission' }
  if (
    dir !== 'new' ||
    node.pendingChange ||
    (node.kind === 'requirement' && !requirementDocument(env.doc))
  )
    return { ok: false, reason: 'wr.new.notAllowed' }
  const docType = env.doc?.type || {}
  // Boş ya da hiç bildirilmemiş `nodeKinds` = serbest (sunucu kuralı ve documentModel.allowsKind ile aynı).
  const kinds =
    Array.isArray(docType.nodeKinds) && docType.nodeKinds.length ? docType.nodeKinds : null
  const allowedKind = (k) => !kinds || kinds.includes(k)
  const where = node.kind === 'heading' ? 'firstChild' : 'after'
  const placement = insertPlacement(node, where, env.byId, node.kind)
  const fits = (k) => placementAllowsKind(env.byId, node, where, k)

  if (node.kind === 'requirement' || node.kind === 'heading') {
    if (allowedKind('requirement') && fits('requirement')) {
      const [type] = insertTypesFor(docType, 'requirement', { can: env.can })
      if (type)
        return { ok: true, body: { kind: 'requirement', ...placement, requirement: { type } } }
      if (node.kind === 'requirement') return { ok: false, reason: 'wr.new.noPermission' }
    }
    if (node.kind === 'requirement') return { ok: false, reason: 'wr.new.notAllowed' }
  }
  if (node.kind === 'testItem') {
    const [type] = insertTypesFor(docType, 'test', { can: env.can })
    if (type && fits('testItem'))
      return { ok: true, body: { kind: 'testItem', ...placement, testCase: { type, title: '' } } }
    return { ok: false, reason: 'wr.new.noPermission' }
  }
  // başlık (gereksinim eklenemiyorsa), metin ve kaynak madde: serbest metin düğümü
  if (allowedKind('text') && fits('text'))
    return { ok: true, body: { kind: 'text', ...placement, body: '' } }
  return { ok: false, reason: 'wr.new.notAllowed' }
}

// Eski tiplerde authoringPurpose yoktur. Tür ve bileşen izni yine insertTypesFor'dan gelir.
const requirementDocument = (doc) =>
  !doc?.type?.authoringPurpose || doc.type.authoringPurpose === 'requirement'

export function canQuickInsert(env) {
  return Boolean(
    env.ready &&
    env.canManage &&
    env.onInsert &&
    !env.reviewActive &&
    !env.docLocked &&
    !env.busy &&
    requirementDocument(env.doc) &&
    insertTypesFor(env.doc?.type, 'requirement', { can: env.can }).length,
  )
}

const placementsByKind = {
  heading: ['lastChild'],
  requirement: ['after'],
  text: ['after'],
}

/** Başlığın bölümüne, metnin ardına veya gereksinimle aynı seviyeye. */
export function quickPlacements(node, byId) {
  if (!node || node.pendingChange) return []
  return (placementsByKind[node.kind] || []).filter((where) =>
    placementAllowsKind(byId, node, where, 'requirement'),
  )
}

/** Düğümün şu anki içeriği, `diffOfValues` alan adlarıyla (sürüm çakışmasında "farkı gör" için). */
export function fieldValuesOf(node) {
  if (!node) return {}
  if (node.kind === 'requirement') {
    const r = node.requirement || {}
    return {
      title: r.title || '',
      description: r.description || '',
      plannedVerificationMethod: canonicalPlannedMethods(r.plannedVerificationMethod),
    }
  }
  if (node.kind === 'testItem') {
    const tc = node.testCase || {}
    return {
      title: tc.title || '',
      description: tc.description || '',
      verificationMethod: tc.verificationMethod || '',
      steps: tc.steps || [],
    }
  }
  if (node.kind === 'heading') return { heading: node.heading || '' }
  return { body: node.body || '', clauseNo: node.clauseNo || '' }
}

/** Blok etiketi (kod / bölüm no / tür): kısa bildirim metinleri için. */
export function labelOfNode(node, kindLabel) {
  if (!node) return ''
  return (
    node.requirement?.text_id ||
    node.testCase?.text_id ||
    (node.number ? String(node.number) : '') ||
    node.clauseNo ||
    kindLabel ||
    node.kind
  )
}

// --- Kaydırma ---------------------------------------------------------------------------------
/**
 * `el`i YALNIZ `container` içinde kaydırır (`scrollIntoView` üst kabukları da kaydırıp belge başlığını
 * ekran dışına iter). block: 'start' | 'center' | 'end' | 'nearest' ('end': alt kenar görünene dek; üst kenar sınırlanmaz). Kaydırılan miktarı döndürür.
 */
export function scrollWithin(container, el, block = 'nearest') {
  if (!container || !el) return 0
  const c = container.getBoundingClientRect()
  const r = el.getBoundingClientRect()
  let delta = 0
  if (block === 'start') delta = r.top - c.top
  else if (block === 'end') delta = r.bottom > c.bottom ? r.bottom - c.bottom + 8 : 0
  else if (block === 'center') delta = r.top - c.top - (c.height - r.height) / 2
  else if (r.top < c.top) delta = r.top - c.top
  else if (r.bottom > c.bottom) delta = Math.min(r.bottom - c.bottom, r.top - c.top)
  if (delta) container.scrollTop += delta
  return delta
}
