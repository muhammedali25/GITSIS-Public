// ============================================================================
//  dataModel.js — Yapılandırılabilir veri modeli (1b): SAF yardımcılar (React yok).
//  Sunucu modeli (GET /api/projects/:pid/data-model) `makeModel` ile bir "görünüme" çevrilir; ekranlar tip
//  listelerini, bağ kurallarını, adları ve renkleri BU görünümden okur. Model alınamazsa ya da projede model
//  satırı yoksa (version 0) yerleşik model geçerlidir (constants.js'in birebir karşılığı) — yerleşik projeler
//  bugünküyle aynı görünür. Saklanan değer her zaman tipin `key`'idir; ad yalnız görünümdür.
// ============================================================================
import {
  REQ_TYPE,
  TEST_TYPE,
  LINK_TYPE,
  SATISFIES_ALLOWED_PARENTS,
  SATISFIES_PARENT_OF,
  VERIFIES_TARGET_TYPES,
  ASSIGNABLE_REQ_TYPES,
  TYPE_SUFFIX,
  TYPE_STYLES,
} from './constants.js'

export const GLOSSARY_KEY = 'glossary'

export const ITEM_KINDS = ['requirement', 'test']
export const LEVELS = ['other']
export const LINK_CATEGORIES = [
  'hierarchy',
  'verification',
  'allocation',
  'reference',
  'conflict',
  'glossary',
]
/** Yeni bağ tipinde seçilebilen kategoriler (yerleşik kategoriler değişmez). */
export const CUSTOM_LINK_CATEGORIES = ['hierarchy', 'allocation', 'reference', 'conflict']
export const LINK_PERMISSION_KEYS = ['link_satisfies', 'link_verifies', 'link_assigned']
export const REQ_COMPONENTS = ['req-system']
export const TEST_COMPONENTS = ['test-system']

// --- Renk anahtarları: rozet sınıfları (Tailwind sabitleri) + SVG renkleri ---------------------------
export const COLOR_KEYS = [
  'slate',
  'blue',
  'indigo',
  'violet',
  'fuchsia',
  'pink',
  'rose',
  'amber',
  'emerald',
  'teal',
  'cyan',
  'sky',
]
export const COLOR_HEX = {
  slate: '#64748b',
  blue: '#3b82f6',
  indigo: '#6366f1',
  violet: '#8b5cf6',
  fuchsia: '#d946ef',
  pink: '#ec4899',
  rose: '#f43f5e',
  amber: '#f59e0b',
  emerald: '#10b981',
  teal: '#14b8a6',
  cyan: '#06b6d4',
  sky: '#0ea5e9',
}
export const COLOR_STYLES = {
  slate:
    'bg-slate-100 text-slate-700 ring-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700',
  blue: 'bg-blue-100 text-blue-800 ring-blue-300 dark:bg-blue-950/50 dark:text-blue-300 dark:ring-blue-800/60',
  indigo:
    'bg-indigo-100 text-indigo-800 ring-indigo-300 dark:bg-indigo-950/50 dark:text-indigo-300 dark:ring-indigo-800/60',
  violet:
    'bg-violet-100 text-violet-800 ring-violet-300 dark:bg-violet-950/50 dark:text-violet-300 dark:ring-violet-800/60',
  fuchsia:
    'bg-fuchsia-100 text-fuchsia-800 ring-fuchsia-300 dark:bg-fuchsia-950/50 dark:text-fuchsia-300 dark:ring-fuchsia-800/60',
  pink: 'bg-pink-100 text-pink-800 ring-pink-300 dark:bg-pink-950/50 dark:text-pink-300 dark:ring-pink-800/60',
  rose: 'bg-rose-100 text-rose-800 ring-rose-300 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-800/60',
  amber:
    'bg-amber-100 text-amber-800 ring-amber-300 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800/60',
  emerald:
    'bg-emerald-100 text-emerald-800 ring-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-800/60',
  teal: 'bg-teal-100 text-teal-800 ring-teal-300 dark:bg-teal-950/50 dark:text-teal-300 dark:ring-teal-800/60',
  cyan: 'bg-cyan-100 text-cyan-800 ring-cyan-300 dark:bg-cyan-950/50 dark:text-cyan-300 dark:ring-cyan-800/60',
  sky: 'bg-sky-100 text-sky-800 ring-sky-300 dark:bg-sky-950/50 dark:text-sky-300 dark:ring-sky-800/60',
}
const NEUTRAL_STYLE = COLOR_STYLES.slate
/** Dağılım çubukları için düz arka plan sınıfları (Tailwind sabitleri). */
export const COLOR_BAR = {
  slate: 'bg-slate-500',
  blue: 'bg-blue-500',
  indigo: 'bg-indigo-500',
  violet: 'bg-violet-500',
  fuchsia: 'bg-fuchsia-500',
  pink: 'bg-pink-500',
  rose: 'bg-rose-500',
  amber: 'bg-amber-500',
  emerald: 'bg-emerald-500',
  teal: 'bg-teal-500',
  cyan: 'bg-cyan-500',
  sky: 'bg-sky-500',
}

// --- Yerleşik tohum (backend/src/dataModel.js ile aynı; constants.js'ten türetilir) ------------------
const BUILTIN_ITEMS = [
  [REQ_TYPE.GENERIC, 'requirement', 'Gereksinim', 'other', 10, 'indigo', 'req-system'],
  [TEST_TYPE.GENERIC, 'test', 'Test', 'other', 20, 'emerald', 'test-system'],
  [GLOSSARY_KEY, 'glossary', 'Sözlük Terimi', 'other', 200, 'slate', 'glossary'],
]
/** Sunucunun yerleşik tip adları: bunlardan farklı ad = proje liderinin verdiği ad. */
export const BUILTIN_DEFAULT_NAMES = Object.fromEntries(
  BUILTIN_ITEMS.map(([key, , nameTr]) => [key, nameTr]),
)

export function builtinData() {
  const itemTypes = BUILTIN_ITEMS.map(
    ([key, kind, nameTr, level, rank, color, permissionComponent]) => ({
      key,
      kind,
      nameTr,
      nameEn: key === GLOSSARY_KEY ? 'Glossary Term' : key,
      description: '',
      level,
      rank,
      prefix: TYPE_SUFFIX[key],
      icon: kind,
      color,
      defaultAttributes: {},
      permissionComponent,
      isSystem: true,
      isActive: true,
    }),
  )
  const lt = (key, fTr, fEn, bTr, bEn, category, extra) => ({
    key,
    forwardNameTr: fTr,
    forwardNameEn: fEn,
    backwardNameTr: bTr,
    backwardNameEn: bEn,
    description: '',
    category,
    definesTree: false,
    countsAsVerification: false,
    suspectOnSourceChange: false,
    suspectOnTargetChange: false,
    cardinality: {},
    isSystem: true,
    isActive: true,
    ...extra,
  })
  const linkTypes = [
    lt(LINK_TYPE.SATISFIES, 'karşılanır', 'is satisfied by', 'karşılar', 'satisfies', 'hierarchy', {
      definesTree: true,
      suspectOnSourceChange: true,
      suspectOnTargetChange: true,
      permissionKey: 'link_satisfies',
      rank: 10,
    }),
    lt(LINK_TYPE.VERIFIES, 'doğrulanır', 'is verified by', 'doğrular', 'verifies', 'verification', {
      countsAsVerification: true,
      suspectOnSourceChange: true,
      suspectOnTargetChange: true,
      permissionKey: 'link_verifies',
      rank: 20,
    }),
    lt(
      LINK_TYPE.ASSIGNED_TO,
      'terim kullanır',
      'uses term',
      'kullanılır',
      'is used by',
      'glossary',
      {
        permissionKey: 'link_assigned',
        rank: 30,
      },
    ),
  ]
  const rules = []
  let rank = 0
  const add = (linkTypeKey, fromItemType, toItemType, isPrimaryParentRule = false) =>
    rules.push({
      id: null,
      linkTypeKey,
      fromItemType,
      toItemType,
      allowed: true,
      isPrimaryParentRule,
      rank: (rank += 10),
      isSystem: true,
    })
  for (const [child, parents] of Object.entries(SATISFIES_ALLOWED_PARENTS))
    for (const parent of parents)
      add(LINK_TYPE.SATISFIES, parent, child, SATISFIES_PARENT_OF[child] === parent)
  for (const [test, reqs] of Object.entries(VERIFIES_TARGET_TYPES))
    for (const r of reqs) add(LINK_TYPE.VERIFIES, r, test)
  for (const r of ASSIGNABLE_REQ_TYPES) add(LINK_TYPE.ASSIGNED_TO, r, GLOSSARY_KEY)
  return {
    version: 0,
    isBuiltin: true,
    profile: null,
    treeLinkType: LINK_TYPE.SATISFIES,
    verificationLinkTypes: [LINK_TYPE.VERIFIES],
    itemTypes,
    linkTypes,
    rules,
    graph: null,
  }
}

const byRank = (a, b) =>
  (a.rank ?? 0) - (b.rank ?? 0) || String(a.key ?? '').localeCompare(String(b.key ?? ''))
const uniq = (arr) => [...new Set(arr)]

/**
 * Sunucu modelinden (ya da yerleşik veriden) okuma görünümü kurar. Tüm listeler rank sırasındadır.
 * `active` seçeneği: yeni kayıt/bağ için sunulacak listelerde pasif tipler dışarıda kalır (mevcut kayıtlar
 * etiket/stil bakımından yine doğru görünür).
 */
export function makeModel(raw) {
  const data = raw && Array.isArray(raw.itemTypes) ? raw : builtinData()
  // Eski proje önbelleğindeki sınıflar yeni kayıt, kural veya diyagram seçeneği olamaz.
  const itemTypes = data.itemTypes
    .filter((it) =>
      BUILTIN_ITEMS.some(
        ([key, kind, , level, , , component]) =>
          it.key === key &&
          it.kind === kind &&
          it.level === level &&
          it.permissionComponent === component,
      ),
    )
    .sort(byRank)
  const linkTypes = [...(data.linkTypes || [])].sort(byRank)
  const itemMap = new Map(itemTypes.map((t) => [t.key, t]))
  const rules = (data.rules || []).filter(
    (r) => itemMap.has(r.fromItemType) && itemMap.has(r.toItemType),
  )
  const linkMap = new Map(linkTypes.map((t) => [t.key, t]))
  const treeLinkType =
    data.treeLinkType || linkTypes.find((l) => l.definesTree)?.key || LINK_TYPE.SATISFIES
  const verificationLinkTypes = data.verificationLinkTypes?.length
    ? data.verificationLinkTypes
    : linkTypes.filter((l) => l.countsAsVerification).map((l) => l.key)
  const allowedRules = rules.filter((r) => r.allowed !== false)
  const isActiveType = (key) => itemMap.has(key) && itemMap.get(key).isActive !== false
  const rulesOf = (linkKey) => allowedRules.filter((r) => r.linkTypeKey === linkKey)

  const model = {
    version: Number(data.version) || 0,
    isBuiltin: Boolean(data.isBuiltin ?? !data.version),
    profile: data.profile || null,
    graph: data.graph?.nodes?.every((n) => itemMap.has(n.id)) ? data.graph : null,
    itemTypes,
    linkTypes,
    rules,
    treeLinkType,
    verificationLinkTypes,
    itemType: (key) => itemMap.get(key) || null,
    linkType: (key) => linkMap.get(key) || null,
    hasType: (key) => itemMap.has(key),
    isActive: isActiveType,
    isActiveLinkType: (key) => linkMap.get(key)?.isActive !== false,
    isCustomType: (key) => Boolean(itemMap.get(key)) && !itemMap.get(key).isSystem,
    isCustomLinkType: (key) => Boolean(linkMap.get(key)) && !linkMap.get(key).isSystem,
    /** Tip anahtarları: kind = 'requirement' | 'test'; active=true pasifleri dışarıda bırakır. */
    typeKeys(kind, { active = true } = {}) {
      return itemTypes
        .filter((t) => t.kind === kind && (!active || t.isActive !== false))
        .map((t) => t.key)
    },
    authoringType(kind, can = null) {
      const key = model.typeKeys(kind)[0]
      if (!key || !ITEM_KINDS.includes(kind)) return null
      const component = model.componentOf(key)
      if (!component) return null
      const permission = kind === 'test' ? 'add_test' : 'add_requirement'
      if (can && (!can('read', component) || !can(permission, component))) return null
      return key
    },
    reqTypes: (opts) => model.typeKeys('requirement', opts),
    testTypes: (opts) => model.typeKeys('test', opts),
    levelOf: (key) => itemMap.get(key)?.level || 'other',
    prefixOf: (key) => itemMap.get(key)?.prefix || TYPE_SUFFIX[key] || '',
    componentOf: (key) => itemMap.get(key)?.permissionComponent || null,
    /** Ağaç üstü olabilecek tipler (birincil üst kuralı). Boş = kök olabilir. */
    primaryParentTypes(childKey, { active = true } = {}) {
      return uniq(
        rulesOf(treeLinkType)
          .filter((r) => r.isPrimaryParentRule && r.toItemType === childKey)
          .map((r) => r.fromItemType),
      ).filter((k) => !active || isActiveType(k))
    },
    /** Bir tipin ağaçta doğrudan alt tipleri (birincil üst kuralının tersi). */
    primaryChildTypes(parentKey, { active = true } = {}) {
      return uniq(
        rulesOf(treeLinkType)
          .filter((r) => r.isPrimaryParentRule && r.fromItemType === parentKey)
          .map((r) => r.toItemType),
      ).filter((k) => !active || isActiveType(k))
    },
    // Sunucudaki requirementParents.js canBeRoot kuralının tersi. Kapsam sayıları iki yanda aynı çıkar.
    expectsParent: (key) => model.primaryParentTypes(key, { active: false }).length > 0,
    // Aynı türün üst olabilmesi, ağaçta kök olmayı engellemez.
    canBeRoot: (key) => !model.primaryParentTypes(key, { active: false }).some((k) => k !== key),
    /** Ağaç bağ tipinde (izlenebilirlik bağı) izinli üst tipler ve alt tipler. */
    treeParentTypes(childKey, { active = true } = {}) {
      return model.ruleSources(treeLinkType, childKey, { active })
    },
    treeChildTypes(parentKey, { active = true } = {}) {
      return model.ruleTargets(treeLinkType, parentKey, { active })
    },
    /** from tipinden bağ tipi `linkKey` ile ulaşılabilen to tipleri. */
    ruleTargets(linkKey, fromKey, { active = true } = {}) {
      return uniq(
        rulesOf(linkKey)
          .filter((r) => r.fromItemType === fromKey)
          .map((r) => r.toItemType),
      ).filter((k) => !active || k === GLOSSARY_KEY || isActiveType(k))
    },
    ruleSources(linkKey, toKey, { active = true } = {}) {
      return uniq(
        rulesOf(linkKey)
          .filter((r) => r.toItemType === toKey)
          .map((r) => r.fromItemType),
      ).filter((k) => !active || isActiveType(k))
    },
    /** Test tipinin doğruladığı gereksinim tipleri (ilk doğrulama bağ tipi). */
    verifiesTargets(testKey, opts) {
      return uniq(verificationLinkTypes.flatMap((lk) => model.ruleSources(lk, testKey, opts)))
    },
    /** Gereksinim tipini doğrulayabilen test tipleri. */
    verifyingTestTypes(reqKey, opts) {
      return uniq(verificationLinkTypes.flatMap((lk) => model.ruleTargets(lk, reqKey, opts)))
    },
    /** Sözlük terimi atanabilen gereksinim tipleri. */
    assignableTypes(opts) {
      const gl = linkTypes.find((l) => l.category === 'glossary')?.key || LINK_TYPE.ASSIGNED_TO
      return model.ruleSources(gl, GLOSSARY_KEY, opts)
    },
    /** Bir bağ tipi şüpheli politikası bayraklarından birini taşıyor mu? */
    suspectLinkTypes() {
      return linkTypes
        .filter((l) => l.suspectOnSourceChange || l.suspectOnTargetChange)
        .map((l) => l.key)
    },
    /** Tip adı (TR/EN); model adı. */
    nameOf(key, lang = 'tr') {
      const it = itemMap.get(key)
      if (!it) return null
      return (lang === 'en' ? it.nameEn : it.nameTr) || it.nameTr || it.nameEn || key
    },
    /** Rozet stili: yerleşik ve rengi değişmemiş tip bugünkü stilini korur. */
    styleOf(key) {
      const it = itemMap.get(key)
      if (!it) return TYPE_STYLES[key] || NEUTRAL_STYLE
      const def = BUILTIN_ITEMS.find((b) => b[0] === key)
      if (it.isSystem && def && def[5] === it.color && TYPE_STYLES[key]) return TYPE_STYLES[key]
      return COLOR_STYLES[it.color] || NEUTRAL_STYLE
    },
    /**
     * Yalnız MODELİN verdiği görünen ad: özel tipte ad, yerleşik tipte yalnız lider adı değiştirdiyse;
     * aksi halde null (çağıran yerel çeviriye düşer — yerleşik projeler bugünküyle aynı görünür).
     */
    customLabelOf(key, lang = 'tr') {
      const it = itemMap.get(key)
      if (!it) return null
      if (it.isSystem && BUILTIN_DEFAULT_NAMES[key] === it.nameTr) return null
      return model.nameOf(key, lang)
    },
    /** Bağ tipi: ileri/geri ad (model). */
    linkName(key, dir = 'forward', lang = 'tr') {
      const l = linkMap.get(key)
      if (!l) return null
      const f = dir === 'backward' ? 'backwardName' : 'forwardName'
      return l[f + (lang === 'en' ? 'En' : 'Tr')] || l[f + 'Tr'] || l[f + 'En'] || key
    },
    customLinkLabelOf(key, lang = 'tr') {
      const l = linkMap.get(key)
      if (!l || l.isSystem) return null
      return model.linkName(key, 'forward', lang)
    },
    /** Kural (from → to) kayıt var mı ve izinli mi? */
    ruleFor(linkKey, fromKey, toKey) {
      return rules.find(
        (r) => r.linkTypeKey === linkKey && r.fromItemType === fromKey && r.toItemType === toKey,
      )
    },
  }
  return model
}

/** Yerleşik model görünümü (modül başına tek). */
let builtinView = null
export function builtinModel() {
  if (!builtinView) builtinView = makeModel(builtinData())
  return builtinView
}

/** Gereksinim ve test solda, sözlük sağda. */
export function layoutModelGraph(graph, { nodeW = 200, nodeH = 46, gapX = 86, gapY = 26 } = {}) {
  const pad = 24
  const nodes = [...(graph?.nodes || [])].sort(byRank).map((n) => ({
    ...n,
    x: pad + (n.kind === 'glossary' ? nodeW + gapX : 0),
    y: pad + (n.kind === 'test' ? nodeH + gapY + 18 : 0),
    w: nodeW,
    h: nodeH,
  }))
  return {
    nodes,
    width: pad + Math.max(pad + nodeW, ...nodes.map((n) => n.x + n.w)),
    height: pad + Math.max(pad + nodeH, ...nodes.map((n) => n.y + n.h)),
  }
}

/** Sunucu `graph` alanı yoksa (yerleşik model) kuraldan türetir; varsa olduğu gibi döner. */
export function graphOf(model) {
  if (model.graph?.nodes?.length) return model.graph
  const nodes = model.itemTypes.map((t) => ({
    id: t.key,
    kind: t.kind,
    level: t.level,
    rank: t.rank,
    labelTr: t.nameTr,
    labelEn: t.nameEn,
    color: t.color,
    icon: t.icon,
    active: t.isActive !== false,
  }))
  const edges = model.rules
    .filter((r) => r.allowed !== false)
    .map((r) => {
      const lt = model.linkType(r.linkTypeKey)
      return {
        id: `${r.linkTypeKey}|${r.fromItemType}|${r.toItemType}`,
        ruleId: r.id,
        linkType: r.linkTypeKey,
        from: r.fromItemType,
        to: r.toItemType,
        category: lt?.category || 'reference',
        definesTree: Boolean(lt?.definesTree),
        isPrimaryParentRule: Boolean(r.isPrimaryParentRule),
        active:
          lt?.isActive !== false &&
          model.isActive(r.fromItemType) &&
          (r.toItemType === GLOSSARY_KEY || model.isActive(r.toItemType)),
        labelTr: lt?.forwardNameTr,
        labelEn: lt?.forwardNameEn,
      }
    })
  return { nodes, edges }
}
