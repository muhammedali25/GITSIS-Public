// ============================================================================
//  writingModel.js — Yerinde düzenleyici için SAF (React'siz) model: bloğun hangi varlığa karşılık
//  geldiği, neden atlanacağı (düzenlenemez nedenleri), sıradaki / önceki düzenlenebilir blok,
//  kaydedilecek değişiklik gövdesi ve "yeni madde" yerleşimi. Sunucu kuralları burada
//  YENİDEN YAZILMAZ: yalnız önceden bilinen nedenler (onay kilidi, başkasının düzenleme kilidi,
//  `POST /editability` yanıtı) blok atlatmak için kullanılır; asıl sınır yazma isteğidir.
// ============================================================================
import { tadOutline } from '../tadModel.js'
import { attachStepFields, stepAttributes } from '../tadSteps.js'
import { isTadRich, tadHtml, tadStored } from '../tadText.js'
import { textIdChange } from '../../../utils/textIdChange.js'
import { insertPlacement, placementAllowsKind, insertTypesFor } from '../documentModel.js'
import { DEFAULT_VERIFICATION_METHOD, stepsToForm } from '../../../utils/testVerification.js'
import { canonicalPlannedMethods, joinPlannedMethods } from '../../../utils/plannedMethods.js'
import { isBlankHtml } from '../../../utils/richDom.js'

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
export function applyFieldsToNode(node, input, version) {
  const fields = { ...input }
  delete fields.expectedTextId
  if (!node) return node
  const v = version === undefined ? {} : { version }
  if (node.kind === 'requirement')
    return { ...node, requirement: { ...(node.requirement || {}), ...fields, ...v } }
  if (node.kind === 'testItem') {
    const tc = { ...node.testCase, ...fields, ...v }
    // Notes are a patch. Link operations and their tokens are never test fields.
    if (fields.attributes) tc.attributes = { ...node.testCase?.attributes, ...fields.attributes }
    delete tc.tadLinks
    return { ...node, testCase: tc }
  }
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
    preconditions: tc?.preconditions || '',
    ...(node?.tadNumber ? { tad: { ...tc?.attributes } } : {}),
    steps: tc?.steps || [],
  }
}

/** Düzenleyici açıldığı andaki değerler. Sonradan eklenen test alanları boşa döner. */
export function openedValues(opened, current) {
  const base = initialValues(opened || current)
  if (!current?.tadNumber) return base
  const blank = Object.fromEntries(
    Object.keys(current.testCase?.attributes || {}).map((key) => [key, '']),
  )
  return { ...base, tad: { ...blank, ...base.tad } }
}

// --- İki kişinin değişikliğini birleştirme ----------------------------------------------------
const BLOCK_TAGS = /^(?:P|DIV|UL|OL|TABLE|H[1-6]|BLOCKQUOTE|PRE|FIGURE|HR)$/

/** HTML'in üst düzey blokları. Bloksuz duran yazı bir paragraf sayılır. */
function htmlBlocks(html) {
  const doc = new DOMParser().parseFromString(`<body>${html || ''}</body>`, 'text/html')
  const out = []
  let line = null
  for (const n of [...doc.body.childNodes]) {
    if (BLOCK_TAGS.test(n.nodeName)) {
      line = null
      out.push(n)
    } else {
      if (!line) out.push((line = doc.createElement('p')))
      line.append(n)
    }
  }
  return out.map((n) => n.outerHTML).filter((block) => !isBlankHtml(block))
}

/**
 * Karşı tarafın metni aynen kalır, sizin yazdığınız bloklar altına eklenir. Dokunmadığınız eski
 * bloklar (`base`) eklenmez: karşı tarafın değiştirdiği ya da sildiği metin geri gelmesin.
 */
function combineRich(theirs, mine, base) {
  const known = new Set([...htmlBlocks(theirs), ...htmlBlocks(base)])
  return (
    theirs +
    htmlBlocks(mine)
      .filter((block) => !known.has(block))
      .join('')
  )
}

function combineStored(theirs, mine, base) {
  if (!theirs || !mine) return theirs || mine
  if (!isTadRich(theirs) && !isTadRich(mine)) return `${theirs}\n${mine}`
  const rich = (value) => (isTadRich(value) ? tadHtml(value) : `<p>${tadHtml(value)}</p>`)
  return tadStored(combineRich(rich(theirs), rich(mine), rich(base || '')))
}

const STEP_FIELDS = ['tad_steprefs', 'tad_groups'] // Adım numarasına bağlıdır, adımlarla birlikte gider.
const same = (a, b) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '')

/**
 * Üç yönlü birleştirme: tek tarafta değişen alan alınır, iki tarafta değişen metin alt alta konur.
 * Üçü de `initialValues` biçimindedir. Bağ değişiklikleri ve kod birleşmez, sizinki korunur.
 */
export function mergeValues(base, theirs, mine) {
  const pick = (b, t, m, both) => (same(m, b) ? t : same(t, b) || same(t, m) ? m : both(t, m, b))
  const keepMine = (_t, m) => m
  const out = { ...mine }
  for (const key of ['heading', 'title', 'clauseNo', 'method', 'testMethod'])
    out[key] = pick(base[key], theirs[key], mine[key], keepMine)
  for (const key of ['description', 'body'])
    out[key] = pick(base[key], theirs[key], mine[key], (t, m, b) =>
      t && m ? combineRich(t, m, b || '') : t || m,
    )
  out.preconditions = pick(
    base.preconditions,
    theirs.preconditions,
    mine.preconditions,
    combineStored,
  )
  if (mine.tad) {
    out.tad = { ...mine.tad }
    for (const key of new Set([...Object.keys(theirs.tad || {}), ...Object.keys(mine.tad)]))
      if (!STEP_FIELDS.includes(key))
        out.tad[key] = pick(base.tad?.[key], theirs.tad?.[key], mine.tad[key], combineStored) ?? ''
  }
  const stepsOf = (v) => [v.steps || [], ...STEP_FIELDS.map((key) => v.tad?.[key] || '')]
  const side = pick(stepsOf(base), stepsOf(theirs), stepsOf(mine), () => null)
  if (side) {
    out.steps = side[0]
    if (out.tad)
      STEP_FIELDS.forEach((key, i) => {
        if (side[i + 1] || out.tad[key]) out.tad[key] = side[i + 1]
      })
  } else {
    const known = new Set(
      [...(theirs.steps || []), ...(base.steps || [])].map((step) => JSON.stringify(step)),
    )
    const added = (_row, i) => !known.has(JSON.stringify(mine.steps[i]))
    out.steps = [...(theirs.steps || []), ...(mine.steps || []).filter(added)]
    if (out.tad) {
      const theirRows = attachStepFields(stepsToForm(theirs.steps), theirs.tad)
      const myRows = attachStepFields(stepsToForm(mine.steps), mine.tad).filter(added)
      for (const key of STEP_FIELDS) out.tad[key] = theirs.tad?.[key] || ''
      out.tad = stepAttributes(out.tad, [...theirRows, ...myRows], theirRows)
    }
  }
  return out
}

/**
 * Değerlerin düğümdekinden FARKI: sunucuya yalnız değişen alanlar gider.
 * @returns {{ kind: 'requirement'|'testcase'|'node', fields: object }} fields boşsa değişiklik yoktur.
 */
export function diffOfValues(node, values) {
  const fields = textIdChange(node.requirement?.text_id || node.testCase?.text_id, values.text_id)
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
    if (
      typeof values.preconditions === 'string' &&
      values.preconditions !== (tc.preconditions || '')
    )
      fields.preconditions = values.preconditions
    if (node.tadNumber && values.tad) {
      const changes = Object.entries(values.tad).filter(
        ([key, value]) => value !== (tc.attributes?.[key] ?? ''),
      )
      if (changes.length) fields.attributes = Object.fromEntries(changes)
    }
    const links = values.tadLinks
    if (node.tadNumber && (links?.add?.length || links?.remove?.length)) fields.tadLinks = links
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

// Editing a reference can create a real link. Wait for an explicit save, so
// that a pause in the middle of a code cannot accidentally link another item.
export const changesTadLinks = (fields) =>
  Boolean(
    fields.tadLinks ||
    fields.attributes?.tad_refs?.trim() ||
    fields.attributes?.tad_steprefs?.trim(),
  )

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
    const outline = tadOutline(env.doc, env.byId)
    if (outline && !outline.caseIds.has(node.parentNodeId))
      return { ok: false, reason: 'wr.new.notAllowed' }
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

/** Dokümana artıyla gereksinim eklenebiliyor mu? Düzenleme sürerken de değişmez. */
export function offersQuickInsert(env) {
  return Boolean(
    env.canManage &&
    env.onInsert &&
    !env.reviewActive &&
    !env.docLocked &&
    requirementDocument(env.doc) &&
    insertTypesFor(env.doc?.type, 'requirement', { can: env.can }).length,
  )
}

export function canQuickInsert(env) {
  return Boolean(env.ready && !env.busy && offersQuickInsert(env))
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
      preconditions: tc.preconditions || '',
      ...(node.tadNumber ? { attributes: tc.attributes || {} } : {}),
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

/**
 * Ekran dışındaki blokların boyu tahminidir, görünür olunca değişir ve hedef kayar. Birkaç kare
 * izlenir, hedef yerinden oynadıysa yeniden kaydırılır. Dönen işlev izlemeyi bırakır.
 */
export function holdScroll(container, el, block, onMove, frames = 8) {
  let left = frames
  let top = el.getBoundingClientRect().top
  let id = 0
  const stop = () => {
    cancelAnimationFrame(id)
    container.removeEventListener('wheel', stop)
    container.removeEventListener('pointerdown', stop)
  }
  const check = () => {
    if (!el.isConnected) return stop()
    if (Math.abs(el.getBoundingClientRect().top - top) > 1) {
      scrollWithin(container, el, block)
      top = el.getBoundingClientRect().top
      onMove?.()
    }
    left -= 1
    if (left > 0) id = requestAnimationFrame(check)
    else stop()
    return undefined
  }
  container.addEventListener('wheel', stop, { passive: true })
  container.addEventListener('pointerdown', stop)
  id = requestAnimationFrame(check)
  return stop
}
