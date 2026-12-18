// ============================================================================
//  vModel.js — Belge zincirinin V diyagramı modeli (SAF; yalnız sunucunun verdiği
//  belge / belge tipi listesinden hesaplanır, hiçbir ad ya da sayı uydurmaz).
//
//  V6 (S15): yerleşim ROL DALI değil, belge tipinin VERİSİdir — `featuresOf(type).vArm / vLevel`
//  (utils/docTypeFeatures.js; boş `features` = rolün varsayılanı = bugünkü yerleşim):
//    vArm left + vLevel customer   = müşteri belgesi       ↔ o belgenin kabul testleri
//    vArm left + vLevel system     = sistem gereksinimleri ↔ sistem test açıklaması
//    vArm left + vLevel subsystem  = alt sistem belgesi    ↔ o alt sistemin test açıklaması
//    vArm right                    = test açıklaması (sağ kol)
//    vArm top                      = ana test planı: bir seviyenin sağ kolu DEĞİLDİR (ikinci tur
//                                    sahip kararı 8); diyagramın üstünde ayrı kutudur (`plan`).
//    vArm none (ya da seviyesiz sol kol) = "Diğer belgeler".
//  Aşağıda "rol" kelimesi bu YUVA anlamındadır (customer / system / subsystem / test-plan /
//  test-description); metin anahtarları ve oluşturma adımları ona göre seçilir.
//  İçe alma adımı yalnız `acceptsIngestion` taşıyan tip için önerilir.
//  Birden çok müşteri belgesi (karar 9): her biri müşteri seviyesinde kendi satırındadır; ilki sistem
//  belgesinin üst belgesi olandır (yoksa oluşturulma sırasıyla ilk belge).
//  Alt sistem belgeleri üst belgelerine (`parentDocumentId`) göre iç içe dizilir; sınır yoktur.
//  Test açıklaması eşleşmesi: (1) üst belgesi bir gereksinim belgesiyse (müşteri dahil) o belge,
//  (2) değilse aynı bileşene bağlı alt sistem belgesi, (3) hiçbiri değilse ve sistem
//  seviyesi boşsa sistem seviyesi. Yerleşemeyen her belge `others` listesinde kalır.
// ============================================================================
import { creatableTypes } from '../../spec/NewDocumentDialog.jsx'
import { featuresOf } from '../../../utils/docTypeFeatures.js'

/** Belgenin tipi: DTO'daki `type`, yoksa tip listesinden. */
export const typeOfDoc = (d, types = []) =>
  d?.type || types.find((ty) => ty.key === d?.typeKey) || null

/** Belgenin rolü (yalnız etiket için: "spec.role.*"); yerleşim için `vSlotOfType` kullanılır. */
export const roleOfDoc = (d, types = []) => typeOfDoc(d, types)?.role || 'generic'

/**
 * Tipin V diyagramındaki yuvası, tipin özelliklerinden (vArm / vLevel):
 * 'customer' | 'system' | 'subsystem' | 'test-plan' | 'test-description' | null (yerleşmez).
 */
export function vSlotOfType(type) {
  if (!type) return null
  const f = featuresOf(type)
  if (f.vArm === 'top') return 'test-plan'
  if (f.vArm === 'right') return 'test-description'
  if (f.vArm === 'left') return f.vLevel || null
  return null
}

/** Belgenin yuvası (tipinden). */
export const vSlotOfDoc = (d, types = []) => vSlotOfType(typeOfDoc(d, types))

const bySort = (a, b) => (a.sortIndex ?? 0) - (b.sortIndex ?? 0)

/** Yuva için önerilen belge tipi: etkin, listelenen, profil sırasındaki ilk tip. */
export function typeForRole(role, types = []) {
  return (
    [...types]
      .filter((ty) => vSlotOfType(ty) === role && ty.isActive !== false && featuresOf(ty).listed)
      .sort(bySort)[0] || null
  )
}

/** Yuva için şu an OLUŞTURULABİLİR tip (tekrarlanamaz ve dolu tipler çıkar). */
export function creatableTypeForRole(role, types = [], documents = []) {
  return (
    creatableTypes(types, documents)
      .filter((ty) => vSlotOfType(ty) === role && featuresOf(ty).listed)
      .sort(bySort)[0] || null
  )
}

/** Yuvadaki etkin tiplerden biri müşteri kaynağı içe almayı kabul ediyor mu (boş kutu için). */
export function slotAcceptsIngestion(role, types = []) {
  return types.some(
    (ty) =>
      vSlotOfType(ty) === role &&
      ty.isActive !== false &&
      featuresOf(ty).listed &&
      featuresOf(ty).acceptsIngestion,
  )
}

/** Belgenin tipi içe almayı kabul ediyor mu. */
export const docAcceptsIngestion = (d, types = []) =>
  featuresOf(typeOfDoc(d, types) || {}).acceptsIngestion === true

/**
 * @returns {{
 *   levels: Array<{ key, kind:'customer'|'system'|'subsystem', depth:number, nest:number,
 *                   left:object|null, right:object|null, leftRole:string, rightRole:string,
 *                   parent:object|null, hasChildren:boolean }>,
 *   others: object[], customer, customers: object[], system, plan }}
 */
export function buildVModel(documents = [], types = []) {
  const docs = Array.isArray(documents) ? documents : []
  const of = (role) => docs.filter((d) => vSlotOfDoc(d, types) === role)
  const customers = of('customer')
  const systems = of('system')
  const subsystems = of('subsystem')
  const plans = of('test-plan')
  const tads = of('test-description')

  const system = systems[0] || null
  const customer = customers.find((c) => c.id === system?.parentDocumentId) || customers[0] || null
  // Müşteri belgeleri: birincil (sistem belgesinin üstü) önce, diğerleri oluşturulma sırasıyla.
  const customerRows = customer ? [customer, ...customers.filter((c) => c.id !== customer.id)] : []
  const plan = plans[0] || null
  const placed = new Set([...customerRows, system, plan].filter(Boolean).map((d) => d.id))

  // --- Alt sistem ağacı (üst belgeye göre; döngü ve bilinmeyen üst kök sayılır) ---
  const subIds = new Set(subsystems.map((s) => s.id))
  const parentOf = (s) =>
    s.parentDocumentId && s.parentDocumentId !== s.id && subIds.has(s.parentDocumentId)
      ? s.parentDocumentId
      : null
  const kids = new Map()
  for (const s of subsystems) {
    const p = parentOf(s)
    if (!kids.has(p)) kids.set(p, [])
    kids.get(p).push(s)
  }
  const ordered = []
  const seen = new Set()
  const walk = (parentId, nest, parentDoc) => {
    for (const s of kids.get(parentId) || []) {
      if (seen.has(s.id)) continue
      seen.add(s.id)
      ordered.push({ doc: s, nest, parent: parentDoc })
      walk(s.id, nest + 1, s)
    }
  }
  walk(null, 0, system)
  // Döngüde kalanlar (kökten erişilemeyen) kaybolmasın: köke eklenir.
  for (const s of subsystems) {
    if (seen.has(s.id)) continue
    seen.add(s.id)
    ordered.push({ doc: s, nest: 0, parent: system })
    walk(s.id, 1, s)
  }
  for (const s of subsystems) placed.add(s.id)

  // --- Test açıklaması eşleşmesi ---
  const reqIds = new Set(
    [...customerRows.map((c) => c.id), system?.id, ...subsystems.map((s) => s.id)].filter(Boolean),
  )
  const pair = new Map() // gereksinim belgesi kimliği | '_system' -> test açıklaması
  const loose = []
  for (const tad of tads) {
    let target = null
    if (tad.parentDocumentId && reqIds.has(tad.parentDocumentId)) target = tad.parentDocumentId
    else if (tad.componentId) {
      const same = subsystems.filter((s) => s.componentId === tad.componentId)
      if (same.length === 1) target = same[0].id
    }
    if (target && !pair.has(target)) pair.set(target, tad)
    else if (!target) loose.push(tad)
  }
  const systemKey = system?.id || '_system'
  if (!pair.has(systemKey) && loose.length) pair.set(systemKey, loose[0])
  for (const tad of pair.values()) placed.add(tad.id)

  const customerLevel = (doc, i) => ({
    key: i === 0 ? 'customer' : `customer:${doc.id}`,
    kind: 'customer',
    depth: 0,
    nest: 0,
    left: doc,
    // Müşteri seviyesinin karşılığı kabul testleridir: üst belgesi bu müşteri belgesi olan test açıklaması.
    right: doc ? pair.get(doc.id) || null : null,
    leftRole: 'customer',
    rightRole: 'test-description',
    parent: null,
    hasChildren: Boolean(system),
    index: i,
    count: Math.max(customerRows.length, 1),
  })
  const levels = [
    ...(customerRows.length ? customerRows.map(customerLevel) : [customerLevel(null, 0)]),
    {
      key: 'system',
      kind: 'system',
      depth: 1,
      nest: 0,
      left: system,
      right: pair.get(systemKey) || null,
      leftRole: 'system',
      rightRole: 'test-description',
      parent: customer,
      // Sistem gereksinimleri birden çok müşteri belgesinden türeyebilir (kapsama her biri için okunur).
      parents: customerRows,
      hasChildren: ordered.some((o) => o.nest === 0),
    },
    ...ordered.map((o) => ({
      key: o.doc.id,
      kind: 'subsystem',
      depth: 2 + o.nest,
      nest: o.nest,
      left: o.doc,
      right: pair.get(o.doc.id) || null,
      leftRole: 'subsystem',
      rightRole: 'test-description',
      parent: o.parent,
      hasChildren: (kids.get(o.doc.id) || []).length > 0,
    })),
  ]
  return {
    levels,
    others: docs.filter((d) => !placed.has(d.id)),
    customer,
    customers: customerRows,
    system,
    plan,
  }
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/**
 * Bir kutunun TEK önerilen sonraki adımı. Yalnız eldeki veriden; bilinmeyen sayı = o adım önerilmez.
 * @param {{ level, side:'left'|'right', types, documents, status, can:{manage:boolean, ingest:boolean} }} a
 * @returns {{ kind:string, n?:number, typeKey?:string, parentId?:string|null, docId?:string, role?:string }|null}
 *   kind: ingest | create | defineType | derive | write | link | method | verify | export
 */
export function nextStep({ level, side, types = [], documents = [], status = {}, can = {} }) {
  const doc = level[side]
  const role = side === 'left' ? level.leftRole : level.rightRole
  if (!doc) {
    // Kabul testleri belgesi müşteri belgesine bağlanır; müşteri belgesi yokken önerilmez.
    if (side === 'right' && level.kind === 'customer' && !level.left) return null
    const type = creatableTypeForRole(role, types, documents)
    // Sağ koldaki belge soldaki gereksinim belgesine; gereksinim belgesi bir üst seviyeye bağlanır.
    const parentId = side === 'right' ? level.left?.id || null : level.parent?.id || null
    if (role === 'customer' && can.ingest && slotAcceptsIngestion(role, types))
      return { kind: 'ingest', role }
    if (!can.manage) return null
    if (!type) return typeForRole(role, types) ? null : { kind: 'defineType', role }
    return {
      kind: 'create',
      role,
      typeKey: type.key,
      parentId,
      ...(side === 'right' && level.kind === 'customer' ? { acceptance: true } : {}),
    }
  }
  const counts = doc.counts || {}
  if (side === 'right') {
    if ((counts.testItems ?? 0) === 0) return { kind: 'write', docId: doc.id, role }
    return { kind: 'export', docId: doc.id, role }
  }
  const reqs = counts.requirements ?? 0
  if (role === 'customer') {
    if (reqs === 0)
      return can.ingest && docAcceptsIngestion(doc, types)
        ? { kind: 'ingest', role }
        : { kind: 'write', docId: doc.id, role }
    const down = status.down?.[doc.id]?.counts
    const uncovered = num(down?.uncoveredSourceItems)
    if (down && status.down[doc.id].targetId && uncovered > 0)
      return { kind: 'derive', docId: doc.id, n: uncovered, role }
    return { kind: 'export', docId: doc.id, role }
  }
  if (reqs === 0) {
    const parentReqs = level.parent?.counts?.requirements ?? 0
    if (level.parent && parentReqs > 0) return { kind: 'derive', docId: level.parent.id, role }
    return { kind: 'write', docId: doc.id, role }
  }
  const orphans = num(status.up?.[doc.id]?.counts?.orphanTargetItems)
  if (orphans > 0) return { kind: 'link', docId: doc.id, n: orphans, role }
  const ver = status.ver?.[doc.id]
  if (num(ver?.noMethod) > 0) return { kind: 'method', docId: doc.id, n: ver.noMethod, role }
  if (num(ver?.noVerifyingItem) > 0)
    return { kind: 'verify', docId: doc.id, n: ver.noVerifyingItem, role }
  return { kind: 'export', docId: doc.id, role }
}

/**
 * Ana test planı kutusunun TEK adımı (diyagramın üstündeki kutu). `status.plan` = doğrulama matrisinin
 * tüm gereksinim belgeleri için özeti ({ requirements, noMethod }); bilinmiyorsa sayı önerilmez.
 * @returns {{ kind:'create'|'defineType'|'method'|'export', n?:number, typeKey?:string, docId?:string, role:'test-plan' }|null}
 */
export function planStep({ plan, types = [], documents = [], status = {}, can = {} }) {
  const role = 'test-plan'
  if (!plan) {
    if (!can.manage) return null
    const type = creatableTypeForRole(role, types, documents)
    if (!type) return typeForRole(role, types) ? null : { kind: 'defineType', role }
    return { kind: 'create', role, typeKey: type.key, parentId: null }
  }
  const missing = num(status.plan?.noMethod)
  if (missing > 0) return { kind: 'method', docId: plan.id, n: missing, role, plan: true }
  // Serbest metin bölümleri (genel yaklaşım) henüz yazılmamışsa.
  if ((plan.counts?.nodes ?? 0) === 0) return { kind: 'write', docId: plan.id, role }
  return { kind: 'export', docId: plan.id, role }
}

/** Ana test planı kutusunun anahtarı (`firstPendingSlot` bunu döndürebilir). */
export const PLAN_SLOT = 'plan'

/**
 * Sıradaki İLK adımın kutusu ("<seviye anahtarı>:<kol>" ya da 'plan'); her şey tamamsa null. Sıra öneridir:
 * müşteri belgeleri → sistem gereksinimleri → ana test planı (görev tanımı §5, adım 3 → 4) →
 * kabul testleri → sistem testleri → alt sistemler.
 * @param {(level, side) => object|null} stepOf
 * @param {() => object|null} [planStepOf]
 */
export function firstPendingSlot(levels, stepOf, planStepOf) {
  const order = []
  const customers = levels.filter((lv) => lv.kind === 'customer')
  for (const lv of customers) order.push([lv, 'left'])
  for (const lv of levels) {
    if (lv.kind === 'customer') continue
    order.push([lv, 'left'])
    if (lv.kind === 'system') {
      order.push(PLAN_SLOT)
      for (const c of customers) order.push([c, 'right'])
    }
    order.push([lv, 'right'])
  }
  for (const slot of order) {
    if (slot === PLAN_SLOT) {
      const step = planStepOf?.()
      if (step && step.kind !== 'export') return PLAN_SLOT
      continue
    }
    const [lv, side] = slot
    const step = stepOf(lv, side)
    if (step && step.kind !== 'export') return `${lv.key}:${side}`
  }
  return null
}

/**
 * Adımın açtığı yer (saf; V6 §5 adres sözleşmesi). Eksik gösteren adımlar ayrı matris sayfasına
 * DEĞİL, genel belge sayfasının Tablo görünümüne, ilgili eksik süzgeciyle gider:
 *   method (seviye belgesi)  → spec-document?doc=<id>&view=table&preset=dm&gap=noMethod
 *   verify                   → spec-document?doc=<id>&view=table&preset=dm&gap=noTest
 *   link                     → spec-document?doc=<id>&view=table&gap=noParent
 *   method (ana test planı)  → spec-document?doc=<plan>&view=table&gap=noMethod (tipin tablosu)
 *   derive                   → spec-document?doc=<kaynak>&derive=1 (türetme penceresi)
 *   write                    → spec-document?doc=<id>
 *   ingest                   → ingestion ;  defineType → document-types
 * `create` ve `export` bir sayfaya gitmez (diyalog / menü): null.
 * @returns {{ page:string, search:string }|null}
 */
export function stepTarget(step) {
  if (!step) return null
  const doc = step.docId ? `doc=${encodeURIComponent(step.docId)}` : ''
  switch (step.kind) {
    case 'ingest':
      return { page: 'ingestion', search: '' }
    case 'defineType':
      return { page: 'document-types', search: '' }
    case 'method':
      return step.plan
        ? { page: 'spec-document', search: `${doc}&view=table&gap=noMethod` }
        : { page: 'spec-document', search: `${doc}&view=table&preset=dm&gap=noMethod` }
    case 'verify':
      return { page: 'spec-document', search: `${doc}&view=table&preset=dm&gap=noTest` }
    case 'link':
      return { page: 'spec-document', search: `${doc}&view=table&gap=noParent` }
    case 'derive':
      return { page: 'spec-document', search: `${doc}&derive=1` }
    case 'write':
      return { page: 'spec-document', search: doc }
    default:
      return null
  }
}

/** Belgenin Tablo görünümü (tipin varsayılan tablosu; müşteri belgesinde Teknik İster Doğrulama Matrisi). */
export const documentTableTarget = (docId) => ({
  page: 'spec-document',
  search: `doc=${encodeURIComponent(docId)}&view=table`,
})
