// ============================================================================
//  workflow.js — Yaşam döngüsü (5b) SAF yardımcıları (React yok). Sözleşme 15.
//  Durum rozeti tonu / adı, engel ve karşılanmayan koşul cümleleri, geçiş gövdesi,
//  düzenleyici modeli için boş tanımlar ve istemci tarafı ön denetim.
//  Sunucu doğrulaması (`POST /workflows/validate`) ESAS olandır; buradaki denetimler UX içindir.
// ============================================================================

export const CATEGORIES = ['draft', 'review', 'approved', 'implemented', 'verified', 'obsolete']
export const CONDITION_KINDS = [
  'requiredFields',
  'noOpenSuspects',
  'closedReview',
  'noBlockingFindings',
  'approved',
  'noOpenTbd',
]
export const REQUIRED_FIELD_KEYS = [
  'title',
  'description',
  'plannedVerificationMethod',
  'verificationMethod',
  'preconditions',
  'steps',
  'versionLabel',
]
// Ek A.4: otomatik geçiş olayları; Ek A.2: durum başına en çok 20 zorunlu alan / rol; tanım başına 10 kural.
export const AUTOMATION_EVENTS = ['review_closed', 'consensus']
export const MAX_AUTOMATIONS = 10
export const MAX_STATE_LIST = 20
export const STATE_KEY_RE = /^[a-z][a-z0-9_]{0,39}$/
export const RESERVED_TRANSITION_KEY = '__reset'
export const MAX_STATES = 30
export const MAX_TRANSITIONS = 60
export const MAX_CONDITIONS = 10

/** Kategori -> Badge tonu (renk tek başına anlam taşımaz: ad + simge de var). */
export const CATEGORY_TONE = {
  draft: 'neutral',
  review: 'info',
  approved: 'ok',
  implemented: 'accent',
  verified: 'ok',
  obsolete: 'err',
}
export const CATEGORY_GLYPH = {
  draft: '○',
  review: '◉',
  approved: '✓',
  implemented: '◆',
  verified: '✓',
  obsolete: '✕',
}

/** Durumun arayüz dilindeki adı (nameEn varsa EN'de o). */
export function stateName(state, lang = 'tr') {
  if (!state) return ''
  if (lang === 'en' && state.nameEn) return state.nameEn
  return state.name || state.key || ''
}

/** Geçişin arayüz dilindeki adı. */
export const transitionName = stateName

/** Sunucunun StateView'u ya da toplu satırı -> rozet girdisi (ad toplu satırda yoktur: tanımdan çözülür). */
export function badgeOf(state, lang = 'tr') {
  if (!state) return null
  return {
    key: state.key ?? state.state,
    name: stateName(state, lang),
    category: state.category || 'draft',
    color: state.color || null,
    locksContent: Boolean(state.locksContent),
  }
}

/** '#RRGGBB' mi? */
export const isHexColor = (c) => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c)

/**
 * Toplu durum cevabı (`item-states`) + tanım listesi -> id -> { key, name, category, color, locksContent }.
 * Ad, durum anahtarından tanımlardan çözülür (toplu satırda ad yok); bulunamazsa anahtar gösterilir.
 */
export function indexItemStates(rows, workflows, lang = 'tr') {
  const names = new Map()
  for (const w of workflows || []) for (const s of w.states || []) names.set(`${w.key}:${s.key}`, s)
  const out = new Map()
  for (const r of rows || []) {
    const def = names.get(`${r.workflowKey}:${r.state}`)
    out.set(r.id, {
      key: r.state,
      name: def ? stateName(def, lang) : r.state,
      category: r.category || def?.category || 'draft',
      color: def?.color || null,
      locksContent: Boolean(r.locksContent),
      workflowKey: r.workflowKey,
    })
  }
  return out
}

/** Süzgeç için ayrık durumlar: [{ value: 'workflowKey:state', label }] (ada göre). */
export function stateFilterOptions(index) {
  const seen = new Map()
  for (const s of index.values()) {
    const v = s.key
    if (!seen.has(v)) seen.set(v, { value: v, label: s.name, category: s.category })
  }
  return [...seen.values()].sort((a, b) => a.label.localeCompare(b.label))
}

// --- Engeller ve koşullar -----------------------------------------------------------------
/** Koşul engeli mi? (15 §4.1 notu: iç `code` koşul kodunu taşır; ayırt etme `kind` ile.) */
export const isConditionBlocker = (b) => Boolean(b?.kind)

/** İç koşul kodu -> i18n anahtarı eki. */
export const CONDITION_CODES = [
  'REQUIRED_FIELDS',
  'OPEN_SUSPECTS',
  'NOT_REVIEWED',
  'OPEN_FINDINGS',
  'NOT_APPROVED',
  'OPEN_TBD',
]

/** Alan anahtarı -> i18n anahtarı (attr:<k> öznitelik adıyla gösterilir). */
export function fieldLabelKey(field) {
  return REQUIRED_FIELD_KEYS.includes(field) ? `wf.field.${field}` : null
}

/**
 * Karşılanmayan koşulu / engeli Türkçe (arayüz dili) cümleye çevirir.
 * u: { kind, code, count?, fields?, version?, message }. Bilinmeyen koda sunucu mesajı düşer.
 */
export function unmetSentence(u, t, attrLabel = (k) => k) {
  if (!u) return ''
  const code = u.code
  switch (code) {
    case 'REQUIRED_FIELDS': {
      const names = (u.fields || []).map((f) => {
        const k = fieldLabelKey(f)
        if (k) return t(k)
        return f.startsWith('attr:') ? attrLabel(f.slice(5)) : f
      })
      return t('wf.unmet.REQUIRED_FIELDS', { fields: names.join(', ') })
    }
    case 'OPEN_SUSPECTS':
      return t('wf.unmet.OPEN_SUSPECTS', { n: u.count ?? 0 })
    case 'NOT_REVIEWED':
      return t('wf.unmet.NOT_REVIEWED', { v: u.version ?? '' })
    case 'OPEN_FINDINGS':
      return t('wf.unmet.OPEN_FINDINGS', { n: u.count ?? 0 })
    case 'NOT_APPROVED':
      return t('wf.unmet.NOT_APPROVED')
    case 'OPEN_TBD':
      return t('wf.unmet.OPEN_TBD', { n: u.count ?? 0 })
    default:
      return u.message || String(code || '')
  }
}

/** Geçiş düğmesinin pasif nedeni (blockers[]) -> cümle listesi. */
export function blockerSentences(blockers, t, attrLabel) {
  return (blockers || []).map((b) => {
    if (isConditionBlocker(b)) return unmetSentence(b, t, attrLabel)
    if (b.code === 'WORKFLOW_ROLE')
      return t('wf.blocker.role', { roles: (b.roles || []).join(', ') })
    if (b.code === 'ITEM_LOCKED') return t('wf.blocker.locked', { name: b.holder?.name || '—' })
    if (b.code === 'PERMISSION_DENIED') return t('wf.blocker.permission')
    return b.message || String(b.code || '')
  })
}

/** Geçiş isteği gövdesi: yalnız dolu alanlar; `expectedVersion` her zaman öğenin açılış sürümü. */
export function transitionBody({ transition, reason, password, expectedVersion }) {
  const body = { transition }
  if (reason && reason.trim()) body.reason = reason.trim()
  if (password) body.password = password
  if (expectedVersion != null) body.expectedVersion = expectedVersion
  return body
}

/** Geçiş akışı bir gerekçe / imza ister mi? */
export const needsDialog = (tr) => Boolean(tr?.requiresReason || tr?.requiresSignature)

/** Anlamlı imza: geçiş anahtarı vars. */
export const signatureMeaningOf = (tr) => tr?.signatureMeaning || tr?.key

// --- Düzenleyici modeli --------------------------------------------------------------------
export function emptyState(over = {}) {
  return {
    key: '',
    name: '',
    nameEn: '',
    category: 'draft',
    initial: false,
    locksContent: false,
    approval: null,
    requiresApproval: false,
    color: '',
    requiredFields: [],
    editRoles: [],
    ...over,
  }
}

export function emptyTransition(over = {}) {
  return {
    key: '',
    name: '',
    nameEn: '',
    from: [],
    to: '',
    roles: [],
    requiresReason: false,
    requiresSignature: false,
    signatureMeaning: '',
    conditions: [],
    ...over,
  }
}

export function emptyWorkflow(over = {}) {
  return {
    key: '',
    name: '',
    description: '',
    appliesTo: [],
    isDefault: false,
    isActive: true,
    states: [
      emptyState({ key: 'draft', name: 'Taslak', nameEn: 'Draft', initial: true }),
      emptyState({
        key: 'approved',
        name: 'Onaylı',
        nameEn: 'Approved',
        category: 'approved',
        approval: 'Approved',
        locksContent: true,
      }),
    ],
    transitions: [],
    resetState: null,
    automations: [],
    ...over,
  }
}

/** Sunucu tanımı -> düzenleyici çalışma kopyası (derin kopya, null -> ''). */
export function toDraft(w) {
  const d = JSON.parse(JSON.stringify(w || emptyWorkflow()))
  d.description = d.description || ''
  d.appliesTo = d.appliesTo || []
  // `_existing`: sunucuda kayıtlı durum — anahtarı değişmez (öğelerde saklanır); yalnız arayüz içindir.
  d.states = (d.states || []).map((s) => ({
    ...emptyState({
      ...s,
      nameEn: s.nameEn || '',
      color: s.color || '',
      approval: s.approval || null,
      requiredFields: s.requiredFields || [],
      editRoles: s.editRoles || [],
    }),
    _existing: Boolean(w),
  }))
  d.transitions = (d.transitions || []).map((x) =>
    emptyTransition({
      ...x,
      nameEn: x.nameEn || '',
      signatureMeaning: x.signatureMeaning || '',
      from: x.from || [],
      roles: x.roles || [],
      conditions: x.conditions || [],
    }),
  )
  d.resetState = d.resetState || null
  d.automations = (d.automations || []).map((a) => ({
    event: a.event,
    from: [...(a.from || [])],
    to: a.to || '',
  }))
  return d
}

/** Çalışma kopyası -> sunucuya gidecek gövde (boş dizeler null; ham alanlar atılır). */
export function toPayload(d) {
  const nz = (s) => (s && String(s).trim() ? String(s).trim() : null)
  return {
    key: d.key,
    name: d.name,
    description: d.description || '',
    appliesTo: d.appliesTo || [],
    isDefault: Boolean(d.isDefault),
    isActive: d.isActive !== false,
    states: d.states.map((s) => ({
      key: s.key,
      name: s.name,
      nameEn: nz(s.nameEn),
      category: s.category,
      initial: Boolean(s.initial),
      locksContent: Boolean(s.locksContent),
      approval: s.approval || null,
      requiresApproval: Boolean(s.requiresApproval),
      color: isHexColor(s.color) ? s.color : null,
      // Ek A.2: boş liste hiç gönderilmez (varsayılan = bugün; başlangıç / onay durumu taşıyamaz).
      ...(s.requiredFields?.length ? { requiredFields: s.requiredFields } : {}),
      ...(s.editRoles?.length ? { editRoles: s.editRoles } : {}),
    })),
    transitions: d.transitions.map((x) => ({
      key: x.key,
      name: x.name,
      nameEn: nz(x.nameEn),
      from: x.from,
      to: x.to,
      roles: x.roles || [],
      requiresReason: Boolean(x.requiresReason),
      requiresSignature: Boolean(x.requiresSignature),
      signatureMeaning: x.requiresSignature ? nz(x.signatureMeaning) || x.key : null,
      conditions: (x.conditions || []).map((c) => ({ ...c })),
    })),
    resetState: d.resetState || null,
    automations: (d.automations || []).map((a) => ({ event: a.event, from: a.from, to: a.to })),
  }
}

/** Düzenleme gövdesi (PUT): `key` yok, isDefault/isActive dahil. */
export function toUpdateBody(d, extra = {}) {
  const { key: _key, ...rest } = toPayload(d)
  return { ...rest, ...extra }
}

/** İki çalışma kopyası eşit mi (kirli denetimi)? */
export const sameDraft = (a, b) => JSON.stringify(toPayload(a)) === JSON.stringify(toPayload(b))

/** 'transitions[2].to' -> { kind: 'transition', index: 2, prop: 'to' } (satır içi hata için). */
export function parseFieldPath(path) {
  const m = /^(states|transitions|conditions)\[(\d+)\](?:\.(\w+))?/.exec(path || '')
  if (!m) return { kind: 'root', prop: path || '' }
  return { kind: m[1] === 'states' ? 'state' : 'transition', index: Number(m[2]), prop: m[3] || '' }
}

/**
 * Sunucu alan yolunu düzenleyicide hatanın gösterildiği YUVAYA indirger: durum / geçiş öğesinde bilinen
 * alan yoksa öğenin kendisi; üst düzeyde bilinmeyen alan 'root' (genel hata satırı).
 */
const STATE_SLOTS = ['key', 'name', 'category', 'color', 'requiredFields', 'editRoles']
const TRANSITION_SLOTS = ['key', 'name', 'from', 'to', 'roles', 'conditions']
const ROOT_SLOTS = [
  'key',
  'name',
  'appliesTo',
  'isDefault',
  'resetState',
  'states',
  'transitions',
  'automations',
]
export function fieldSlot(path) {
  const am = /^automations\[(\d+)\](?:\.(\w+))?/.exec(path || '')
  if (am) return am[2] ? `automations[${am[1]}].${am[2]}` : `automations[${am[1]}]`
  const m = /^(states|transitions)\[(\d+)\](?:\.(\w+))?/.exec(path || '')
  if (m) {
    const [, list, i, prop] = m
    const known = list === 'states' ? STATE_SLOTS : TRANSITION_SLOTS
    return prop && known.includes(prop) ? `${list}[${i}].${prop}` : `${list}[${i}]`
  }
  return ROOT_SLOTS.includes(path) ? path : 'root'
}

/**
 * İstemci tarafı ön denetim (gecikmesiz ipucu): [{ field, code, params }]. Sunucu doğrulaması
 * ayrıca çalışır; bunlar yalnız bariz hataları kaydetmeden önce gösterir.
 */
export function quickCheck(d) {
  const out = []
  const add = (field, code, params) => out.push({ field, code, params })
  const keys = new Set()
  d.states.forEach((s, i) => {
    if (!STATE_KEY_RE.test(s.key || '')) add(`states[${i}].key`, 'stateKey')
    else if (keys.has(s.key)) add(`states[${i}].key`, 'stateKeyDup')
    keys.add(s.key)
    if (!String(s.name || '').trim()) add(`states[${i}].name`, 'name')
    if (s.color && !isHexColor(s.color)) add(`states[${i}].color`, 'color')
  })
  d.states.forEach((s, i) => {
    // Ek A.2: başlangıç ve onay durumu zorunlu alan / yazma rolü taşıyamaz.
    if (
      (s.initial || s.approval === 'Approved') &&
      (s.requiredFields?.length || s.editRoles?.length)
    )
      add(`states[${i}].requiredFields`, 'stateRules')
  })
  const initials = d.states.filter((s) => s.initial)
  if (initials.length !== 1) add('states', 'initialOne')
  if (d.states.filter((s) => s.approval === 'Approved').length !== 1) add('states', 'approvalOne')
  const tkeys = new Set()
  d.transitions.forEach((x, i) => {
    if (!STATE_KEY_RE.test(x.key || '') || x.key === RESERVED_TRANSITION_KEY)
      add(`transitions[${i}].key`, 'transitionKey')
    else if (tkeys.has(x.key)) add(`transitions[${i}].key`, 'transitionKeyDup')
    tkeys.add(x.key)
    if (!String(x.name || '').trim()) add(`transitions[${i}].name`, 'name')
    if (!x.from?.length) add(`transitions[${i}].from`, 'from')
    if (!x.to) add(`transitions[${i}].to`, 'to')
    if (x.to && x.from?.includes(x.to)) add(`transitions[${i}].to`, 'toInFrom')
    const target = d.states.find((s) => s.key === x.to)
    if (target?.approval === 'Approved') add(`transitions[${i}].to`, 'toApproval')
    for (const f of x.from || [])
      if (!keys.has(f)) add(`transitions[${i}].from`, 'fromUnknown', { state: f })
    if (x.to && !keys.has(x.to)) add(`transitions[${i}].to`, 'toUnknown', { state: x.to })
  })
  const seen = []
  ;(d.automations || []).forEach((a, i) => {
    if (!a.from?.length) add(`automations[${i}].from`, 'autoFrom')
    if (!a.to) add(`automations[${i}].to`, 'autoTo')
    else {
      const target = d.states.find((s) => s.key === a.to)
      if (a.from?.includes(a.to)) add(`automations[${i}].to`, 'autoSelf')
      if (a.event === 'review_closed' && (target?.approval || target?.requiresApproval))
        add(`automations[${i}].to`, 'autoReviewTarget')
      if (a.event === 'consensus' && target && !target.approval && !target.requiresApproval)
        add(`automations[${i}].to`, 'autoConsensusTarget')
    }
    if (seen.some((x) => x.event === a.event && x.from.some((f) => (a.from || []).includes(f))))
      add(`automations[${i}]`, 'autoDup')
    seen.push(a)
  })
  return out
}

/** Durum grafı: [{ from, to, key }] kenarları (SVG şeması için). */
export function graphEdges(d) {
  const out = []
  for (const x of d.transitions || [])
    for (const f of x.from || [])
      if (x.to) out.push({ from: f, to: x.to, key: x.key, name: x.name })
  return out
}

/**
 * Basit katmanlı yerleşim: başlangıç durumu 0. katman, kenarlarla BFS derinliği = katman,
 * ulaşılamayanlar son katmana. Dönüş: { nodes: [{ key, x, y, w, h }], width, height }.
 */
export function layoutStates(d, { colW = 290, rowH = 84, nodeW = 150, nodeH = 40, pad = 18 } = {}) {
  const states = d.states || []
  const edges = graphEdges(d)
  const layer = new Map()
  const init = states.find((s) => s.initial) || states[0]
  if (init) layer.set(init.key, 0)
  let queue = init ? [init.key] : []
  while (queue.length) {
    const next = []
    for (const k of queue)
      for (const e of edges)
        if (e.from === k && !layer.has(e.to)) {
          layer.set(e.to, layer.get(k) + 1)
          next.push(e.to)
        }
    queue = next
  }
  // Onay durumu hiçbir geçişle ulaşılmaz (yalnız oylarla): başlangıçtan sonra ikinci sütuna koy.
  const maxLayer = Math.max(0, ...layer.values())
  for (const s of states)
    if (!layer.has(s.key)) layer.set(s.key, s.approval === 'Approved' ? 1 : maxLayer + 1)
  const cols = new Map()
  for (const s of states) {
    const l = layer.get(s.key)
    if (!cols.has(l)) cols.set(l, [])
    cols.get(l).push(s.key)
  }
  const nodes = []
  let maxRows = 1
  for (const [l, keys] of [...cols.entries()].sort((a, b) => a[0] - b[0])) {
    maxRows = Math.max(maxRows, keys.length)
    keys.forEach((k, i) =>
      nodes.push({ key: k, x: pad + l * colW, y: pad + i * rowH, w: nodeW, h: nodeH }),
    )
  }
  const width = pad * 2 + (Math.max(0, ...cols.keys()) + 1) * colW - (colW - nodeW)
  const height = pad * 2 + (maxRows - 1) * rowH + nodeH
  return { nodes, width, height }
}

/**
 * Ok geometrisi (saf): her kenar için { d, lx, ly } — düğüm dikdörtgeninin kenarından (iki merkezi birleştiren
 * doğrunun kesiştiği nokta) çıkar; aynı iki durum arasındaki birden çok ok (çift yönlü dahil) dikey kaydırmayla
 * ayrılır, tek ok düz çizgidir. Etiket okun ortasında.
 */
export function edgeGeometry(nodes, edges, gap = 2, spread = 16) {
  const rect = new Map(
    nodes.map((n) => [n.key, { cx: n.x + n.w / 2, cy: n.y + n.h / 2, hw: n.w / 2, hh: n.h / 2 }]),
  )
  const anchor = (r, tx, ty) => {
    const dx = tx - r.cx
    const dy = ty - r.cy
    const len = Math.hypot(dx, dy)
    if (!len) return { x: r.cx, y: r.cy }
    const ux = dx / len
    const uy = dy / len
    const t = Math.min(ux ? r.hw / Math.abs(ux) : Infinity, uy ? r.hh / Math.abs(uy) : Infinity)
    return { x: r.cx + ux * (t + gap), y: r.cy + uy * (t + gap) }
  }
  const pairKey = (e) => (e.from < e.to ? `${e.from}>${e.to}` : `${e.to}>${e.from}`)
  const groups = new Map()
  for (const e of edges) {
    const k = pairKey(e)
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(e)
  }
  const out = []
  for (const e of edges) {
    const a = rect.get(e.from)
    const b = rect.get(e.to)
    if (!a || !b) continue
    const list = groups.get(pairKey(e))
    const idx = list.indexOf(e)
    const off = (idx - (list.length - 1) / 2) * spread
    // Dik birim vektör, çiftin kanonik yönüne göre (iki yön aynı tarafa yığılmaz).
    const [c1, c2] = e.from < e.to ? [a, b] : [b, a]
    const dx = c2.cx - c1.cx
    const dy = c2.cy - c1.cy
    const len = Math.hypot(dx, dy) || 1
    const px = -dy / len
    const py = dx / len
    const p0 = anchor(a, b.cx + px * off, b.cy + py * off)
    const p2 = anchor(b, a.cx + px * off, a.cy + py * off)
    const sx = p0.x + px * off
    const sy = p0.y + py * off
    const ex = p2.x + px * off
    const ey = p2.y + py * off
    const cx = (sx + ex) / 2 + px * off * 0.5
    const cy = (sy + ey) / 2 + py * off * 0.5
    const lx = 0.25 * sx + 0.5 * cx + 0.25 * ex
    const ly = 0.25 * sy + 0.5 * cy + 0.25 * ey
    out.push({
      ...e,
      d: `M${sx.toFixed(1)},${sy.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)}`,
      lx,
      ly: ly - 4,
    })
  }
  return out
}
