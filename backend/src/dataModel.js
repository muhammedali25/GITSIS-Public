// Projede madde türünü tablo belirler. Üstlük ve doğrulama yönü belge haritasından gelir.
// Model yalnızca uçların türünü doğrular. Yazma yolu ayrıca doğrudan belge bağını denetler.
import { REQ_TYPE, TEST_TYPE, TYPE_SUFFIX, LINK_TYPE, LINK_TYPE_LABELS, DEFAULT_CODE_PREFIX } from './constants.js';
import { getScopeValue, setScopeValue } from './access.js';

export const REQUIREMENT_TYPE_KEY = REQ_TYPE.GENERIC;
export const TEST_TYPE_KEY = TEST_TYPE.GENERIC;
export const GLOSSARY_TYPE_KEY = 'glossary';
export const ITEM_KINDS = Object.freeze(['requirement', 'test', 'glossary']);
export const ITEM_LEVELS = Object.freeze(['other']);
export const LINK_CATEGORIES = Object.freeze(['hierarchy', 'verification', 'glossary']);
/** Bag yetkisinin okundugu izin anahtarlari (matris patlatilmaz). */
export const LINK_PERMISSION_KEYS = Object.freeze(['link_satisfies', 'link_verifies', 'link_assigned']);
// Eski denetim kayıtlarında saklanan bileşenler hâlâ ayrı izin gerektirir.
export const REQUIREMENT_COMPONENTS = Object.freeze(['req-user', 'req-system', 'req-subsystem']);
export const TEST_COMPONENTS = Object.freeze(['test-acceptance', 'test-system', 'test-subsystem']);

/** Ucun madde turu (resolveNode kind) -> ItemType.kind. */
export const kindOfEntity = (entityType) =>
  entityType === 'requirement' ? 'requirement' : entityType === 'glossary' ? 'glossary' : 'test';

export const BUILTIN_ITEM_TYPES = Object.freeze(
  [
    {
      key: REQUIREMENT_TYPE_KEY,
      kind: 'requirement',
      nameTr: 'Gereksinim',
      nameEn: 'Requirement',
      rank: 10,
      icon: 'requirement',
      color: 'indigo',
      permissionComponent: 'req-system',
    },
    {
      key: TEST_TYPE_KEY,
      kind: 'test',
      nameTr: 'Test',
      nameEn: 'Test',
      rank: 20,
      icon: 'test',
      color: 'emerald',
      permissionComponent: 'test-system',
    },
    {
      key: GLOSSARY_TYPE_KEY,
      kind: 'glossary',
      nameTr: 'Sözlük Terimi',
      nameEn: 'Glossary Term',
      rank: 200,
      icon: 'glossary',
      color: 'slate',
      permissionComponent: 'glossary',
    },
  ].map((t) =>
    Object.freeze({
      description: '',
      level: 'other',
      prefix: TYPE_SUFFIX[t.key],
      defaultAttributes: Object.freeze({}),
      isSystem: true,
      isActive: true,
      ...t,
    }),
  ),
);

export const BUILTIN_LINK_TYPES = Object.freeze([
  {
    key: LINK_TYPE.SATISFIES,
    forwardNameTr: 'karşılanır',
    forwardNameEn: 'is satisfied by',
    backwardNameTr: LINK_TYPE_LABELS[LINK_TYPE.SATISFIES].tr.toLocaleLowerCase('tr'),
    backwardNameEn: LINK_TYPE_LABELS[LINK_TYPE.SATISFIES].en.toLowerCase(),
    category: 'hierarchy',
    definesTree: true,
    countsAsVerification: false,
    suspectOnSourceChange: true,
    suspectOnTargetChange: true,
    permissionKey: 'link_satisfies',
    cardinality: { treeParentsPerTarget: 1 },
    rank: 10,
  },
  {
    key: LINK_TYPE.VERIFIES,
    forwardNameTr: 'doğrulanır',
    forwardNameEn: 'is verified by',
    backwardNameTr: LINK_TYPE_LABELS[LINK_TYPE.VERIFIES].tr.toLocaleLowerCase('tr'),
    backwardNameEn: LINK_TYPE_LABELS[LINK_TYPE.VERIFIES].en.toLowerCase(),
    category: 'verification',
    definesTree: false,
    countsAsVerification: true,
    suspectOnSourceChange: true,
    suspectOnTargetChange: true,
    permissionKey: 'link_verifies',
    cardinality: {},
    rank: 20,
  },
  {
    key: LINK_TYPE.ASSIGNED_TO,
    forwardNameTr: 'terim kullanır',
    forwardNameEn: 'uses term',
    backwardNameTr: 'kullanılır',
    backwardNameEn: 'is used by',
    category: 'glossary',
    definesTree: false,
    countsAsVerification: false,
    suspectOnSourceChange: false,
    suspectOnTargetChange: false,
    permissionKey: 'link_assigned',
    cardinality: {},
    rank: 30,
  },
]).map((t) => Object.freeze({ description: '', isSystem: true, isActive: true, ...t }));

// Satisfies.fromId üst, Verifies.fromId doğrulanan gereksinimdir.
export const BUILTIN_LINK_RULES = Object.freeze(
  [
    [LINK_TYPE.SATISFIES, REQUIREMENT_TYPE_KEY],
    [LINK_TYPE.VERIFIES, TEST_TYPE_KEY],
    [LINK_TYPE.ASSIGNED_TO, GLOSSARY_TYPE_KEY],
  ].map(([linkTypeKey, toItemType], index) =>
    Object.freeze({
      linkTypeKey,
      fromItemType: REQUIREMENT_TYPE_KEY,
      toItemType,
      allowed: true,
      isPrimaryParentRule: linkTypeKey === LINK_TYPE.SATISFIES,
      isSystem: true,
      rank: (index + 1) * 10,
    }),
  ),
);

export function canonicalRule(linkTypeKey, fromItemType, toItemType) {
  return BUILTIN_LINK_RULES.find(
    (r) => r.linkTypeKey === linkTypeKey && r.fromItemType === fromItemType && r.toItemType === toItemType,
  );
}

// ---------------------------------------------------------------------------
//  Model nesnesi
// ---------------------------------------------------------------------------
const byRank = (a, b) => (a.rank ?? 0) - (b.rank ?? 0) || String(a.key ?? '').localeCompare(String(b.key ?? ''));
const ruleOrder = (a, b) => (a.rank ?? 0) - (b.rank ?? 0) || String(a.id ?? '').localeCompare(String(b.id ?? ''));

/** Bir ucun kural anahtari: sozluk terimi -> 'glossary', digerleri -> type. */
export const endpointTypeKey = (node, kind) => (kind === 'glossary' ? GLOSSARY_TYPE_KEY : node?.type);

const err = (error, code, rule) => ({ ok: false, error, code, ...(rule ? { rule } : {}) });

/**
 * Model nesnesi kurar (saf). Satirlar DB'den ya da tohumdan gelir.
 * @param {{itemTypes:object[], linkTypes:object[], rules:object[], version?:number, projectId?:string, profile?:string}} src
 */
export function buildModel({ itemTypes, linkTypes, rules, version = 0, projectId = null, profile = null }) {
  // Eski bir şablondan sızan türü veya yanlış izin bileşenini etkinleştirme.
  const its = itemTypes
    .filter((t) =>
      BUILTIN_ITEM_TYPES.some(
        (b) =>
          b.key === t.key &&
          b.kind === t.kind &&
          b.permissionComponent === t.permissionComponent &&
          t.level === 'other',
      ),
    )
    .sort(byRank);
  const itemMap = new Map(its.map((t) => [t.key, t]));
  // Only the three built-ins are choices. Keep retired labels addressable by key
  // for existing links, even when the input is a pre-migration template.
  const lts = [];
  const linkMap = new Map();
  for (const t of linkTypes) {
    const base = BUILTIN_LINK_TYPES.find((b) => b.key === t.key);
    if (!base) {
      linkMap.set(t.key, {
        ...t,
        isActive: false,
        definesTree: false,
        countsAsVerification: false,
        suspectOnSourceChange: false,
        suspectOnTargetChange: false,
      });
      continue;
    }
    const row = {
      ...t,
      category: base.category,
      permissionKey: base.permissionKey,
      definesTree: base.definesTree,
      countsAsVerification: base.countsAsVerification,
    };
    lts.push(row);
    linkMap.set(row.key, row);
  }
  lts.sort(byRank);
  const rls = rules
    .filter(
      (r) =>
        itemMap.has(r.fromItemType) &&
        itemMap.has(r.toItemType) &&
        linkMap.has(r.linkTypeKey) &&
        canonicalRule(r.linkTypeKey, r.fromItemType, r.toItemType),
    )
    .sort(ruleOrder);
  const allowedRules = rls.filter((r) => r.allowed !== false);
  const treeLinkType = linkMap.get(LINK_TYPE.SATISFIES)?.definesTree ? LINK_TYPE.SATISFIES : null;

  const itemType = (key) => (typeof key === 'string' ? (itemMap.get(key) ?? null) : null);
  const linkType = (key) => (typeof key === 'string' ? (linkMap.get(key) ?? null) : null);
  const typesOf = (kind, { active = false } = {}) =>
    its.filter((t) => t.kind === kind && (!active || t.isActive)).map((t) => t.key);

  /** Bag tipinin izinli kurallari (sirali). */
  const rulesFor = (linkKey) => allowedRules.filter((r) => r.linkTypeKey === linkKey);
  const allowedFromTypes = (linkKey, toKey) =>
    rulesFor(linkKey)
      .filter((r) => r.toItemType === toKey)
      .map((r) => r.fromItemType);
  const allowedToTypes = (linkKey, fromKey) =>
    rulesFor(linkKey)
      .filter((r) => r.fromItemType === fromKey)
      .map((r) => r.toItemType);
  const ruleFor = (linkKey, fromKey, toKey) =>
    rulesFor(linkKey).find((r) => r.fromItemType === fromKey && r.toItemType === toKey) ?? null;
  /** Birincil üst olabilecek tipler. Bir üst seçmek zorunlu değildir. */
  const primaryParentTypesOf = (childType) =>
    treeLinkType
      ? rulesFor(treeLinkType)
          .filter((r) => r.isPrimaryParentRule && r.toItemType === childType)
          .map((r) => r.fromItemType)
      : [];
  const pairsText = (linkKey) =>
    rulesFor(linkKey)
      .map((r) => `${r.fromItemType} → ${r.toItemType}`)
      .join(', ') || '(kural yok)';
  const ruleRef = (linkKey, fromKey, toKey, extra = {}) => ({
    linkType: linkKey,
    fromItemType: fromKey ?? null,
    toItemType: toKey ?? null,
    allowedPairs: rulesFor(linkKey).map((r) => ({ fromItemType: r.fromItemType, toItemType: r.toItemType })),
    ...extra,
  });

  /**
   * Bir bagin kurulup kurulamayacagini dogrular (logic.js validateLink'in
   * veriye dayali hali). Yerlesik bag tiplerinde hata metinleri bugunkuyle aynidir.
   * @param {object} from  { id, type }
   * @param {object} to    { id, type }
   * @param {string} type  bag tipi anahtari
   * @param {'requirement'|'test'|'glossary'} toKind
   * @param {{fromKind?:string, forCreate?:boolean}} [opts]
   */
  function validateLink(from, to, type, toKind, { fromKind = null, forCreate = false } = {}) {
    if (!from || !to) return err('Geçersiz seçim.', 'INVALID_LINK_ENDPOINT');
    if (from.id === to.id) return err('Bir nesne kendine bağlanamaz.', 'SELF_LINK');
    const lt = linkType(type);
    if (!lt) return err('Bilinmeyen bağlantı türü.', 'UNKNOWN_LINK_TYPE');
    if (forCreate && !lt.isActive)
      return err(`"${type}" bağlantı türü pasif. Yeni bağlantı kurulamaz.`, 'LINK_TYPE_INACTIVE', ruleRef(type));
    const fromKey = endpointTypeKey(from, fromKind ?? (from.type === 'Glossary' ? 'glossary' : null));
    const toKey = endpointTypeKey(to, toKind);
    const forbid = (msg, extra) =>
      err(
        msg,
        'LINK_RULE_FORBIDDEN',
        ruleRef(type, fromKey, toKey, { rule: `${type}: ${fromKey} → ${toKey}`, ...extra }),
      );
    if (forCreate) {
      if (!canonicalRule(type, fromKey, toKey))
        return forbid('Bu madde çifti için izlenebilirlik bağlantısı kurulamaz.');
      if (!itemType(fromKey) || !itemType(toKey)) return forbid('Geçersiz madde türü.');
      if ((fromKind && itemType(fromKey).kind !== fromKind) || itemType(toKey).kind !== toKind)
        return forbid('Bağlantı uçları madde türleriyle eşleşmiyor.');
      const inactive = [from, to].map((n, i) => itemType(i ? toKey : fromKey)).find((t) => t && !t.isActive);
      if (inactive)
        return err(
          `"${inactive.key}" madde türü pasif. Bu türe yeni bağlantı kurulamaz.`,
          'ITEM_TYPE_INACTIVE',
          ruleRef(type, fromKey, toKey),
        );
    }
    if (lt.category === 'hierarchy') {
      // to = ALT, from = UST (yerlesik Satisfies ile ayni yorum ve metin).
      const allowedParents = allowedFromTypes(type, toKey);
      if (!allowedParents.length) return forbid(`"${to.type}" bir ${type} bağlantısı başlatamaz.`);
      if (!allowedParents.includes(fromKey)) {
        return forbid(`"${to.type}" yalnızca ${allowedParents.join(' / ')} ile ${type} bağlantısı kurabilir.`);
      }
      return { ok: true };
    }
    if (lt.category === 'verification') {
      if (toKind !== 'test') return forbid(`${type} bağlantısının hedefi bir test senaryosu olmalıdır.`);
      const allowed = allowedFromTypes(type, toKey);
      if (!allowed.length) {
        if (!itemType(toKey)) return forbid(`Bilinmeyen test türü: ${to.type}.`);
        return forbid(`"${to.type}" için ${type} kuralı tanımlı değil. Hiçbir türü doğrulayamaz.`);
      }
      if (!allowed.includes(fromKey)) {
        return forbid(`"${to.type}" yalnızca ${allowed.join(' / ')} türünü doğrulayabilir.`);
      }
      return { ok: true };
    }
    if (lt.category === 'glossary') {
      if (toKind !== 'glossary') return forbid(`${type} hedefi bir Glossary terimi olmalıdır.`);
      if (!ruleFor(type, fromKey, toKey)) return forbid('Glossary yalnızca gereksinimlere atanabilir.');
      return { ok: true };
    }
    if (!ruleFor(type, fromKey, toKey)) {
      return forbid(
        `"${lt.forwardNameTr || type}" (${type}) bağlantısı ${from.type} → ${to.type} için izinli değil. ` +
          `İzinli çiftler: ${pairsText(type)}.`,
      );
    }
    return { ok: true };
  }

  // Aynı tür hem kök hem çocuk olabilir. Üst bağlantısı zorunlu değildir.
  function validateParentType(child, parent) {
    if (!child || child.type !== REQUIREMENT_TYPE_KEY) return { ok: false, error: 'Geçersiz gereksinim.' };
    if (!parent) return { ok: true };
    if (child.id && child.id === parent.id) return { ok: false, error: 'Bir gereksinim kendi üst düğümü olamaz.' };
    if (!primaryParentTypesOf(child.type).includes(parent.type))
      return { ok: false, error: 'Bu gereksinim üst düğüm olamaz.' };
    return { ok: true };
  }

  // A custom or reference link never establishes a parent by its rank or category.
  function upperEndOf(linkKey) {
    return linkType(linkKey) && (linkKey === treeLinkType || linkKey === LINK_TYPE.VERIFIES) ? 'from' : 'none';
  }

  function componentKeyOf(entityType, type) {
    const t = itemType(type);
    if (t && t.kind === kindOfEntity(entityType)) return t.permissionComponent;
    // null is an unscoped toggle in permits(). An unresolved type must fail closed.
    return 'unknown-item-type';
  }

  const model = {
    version,
    projectId,
    profile,
    isBuiltin: version === 0,
    itemTypes: its,
    linkTypes: lts,
    rules: rls,
    treeLinkType,
    itemType,
    linkType,
    typesOf,
    requirementTypes: (o) => typesOf('requirement', o),
    testTypes: (o) => typesOf('test', o),
    /** Kayitli (aktif ya da pasif) tip mi? */
    isKnownType: (kind, key) => itemType(key)?.kind === kind,
    /** Yeni kayit bu tiple olusturulabilir mi? (bilinen + aktif) */
    isCreatableType: (kind, key) => {
      const t = itemType(key);
      return !!t && t.kind === kind && t.isActive;
    },
    componentKeyOf,
    /** Bilesen anahtarina dusen tipler (bilinen tum tipler, sirali). */
    typesOfComponent: (componentKey, entityType) => {
      const kind = kindOfEntity(entityType);
      return its.filter((t) => t.kind === kind && t.permissionComponent === componentKey).map((t) => t.key);
    },
    prefixSegment: (type) => itemType(type)?.prefix || 'GEN',
    prefixFor: (codePrefix, type) => `${codePrefix || DEFAULT_CODE_PREFIX}-${itemType(type)?.prefix || 'GEN'}`,
    levelOf: (type) => itemType(type)?.level ?? null,
    typesAtLevel: (kind, level) => its.filter((t) => t.kind === kind && t.level === level).map((t) => t.key),
    verificationLinkTypes: lts.filter((t) => t.countsAsVerification).map((t) => t.key),
    /** Kaynak (fromId) icerigi degisince supheli olan bag tipleri. */
    suspectSourceTypes: lts.filter((t) => t.suspectOnSourceChange).map((t) => t.key),
    /** Hedef (toId) icerigi degisince supheli olan bag tipleri. */
    suspectTargetTypes: lts.filter((t) => t.suspectOnTargetChange).map((t) => t.key),
    linkTypeKeys: ({ active = false } = {}) => lts.filter((t) => !active || t.isActive).map((t) => t.key),
    upperEndOf,
    rulesFor,
    allowedFromTypes,
    allowedToTypes,
    ruleFor,
    primaryParentTypesOf,
    isPrimaryParentType: (parentType, childType) => primaryParentTypesOf(childType).includes(parentType),
    validateLink,
    validateParentType,
    /** Ilk (rutbe sirasiyla) verilen gereksinim tipini dogrulayabilen test tipi. */
    verifyingTestTypeFor: (reqType, { active = true } = {}) => {
      for (const vt of lts.filter((t) => t.countsAsVerification)) {
        const tests = typesOf('test', { active }).filter((tt) => ruleFor(vt.key, reqType, tt));
        if (tests.length) return tests[0];
      }
      return null;
    },
    pairsText,
  };
  return Object.freeze(model);
}

/**
 * Atlamanin yonu (Faz 3): x ucundan karsi uca, bag tipinin ust ucuna gore.
 * @param {'from'|'to'|'none'} upperEnd
 * @param {boolean} xIsFrom  x bagin kaynak (fromId) ucu mu
 * @returns {'up'|'down'|'side'}
 */
export function hopDirection(upperEnd, xIsFrom) {
  if (upperEnd === 'none') return 'side';
  if (upperEnd === 'from') return xIsFrom ? 'down' : 'up';
  return xIsFrom ? 'up' : 'down';
}

export const BUILTIN_MODEL = buildModel({
  itemTypes: BUILTIN_ITEM_TYPES,
  linkTypes: BUILTIN_LINK_TYPES,
  rules: BUILTIN_LINK_RULES,
});

// ---------------------------------------------------------------------------
//  Yukleme + onbellek + istek kapsami
// ---------------------------------------------------------------------------
const cache = new Map();
const CACHE_MAX = 500;

/** Projenin model surumu (0 = model satiri yok -> yerlesik). */
export async function modelVersionOf(db, pid) {
  const rows = await db.$queryRaw`SELECT "dataModelVersion" AS v, "profile" AS p FROM "Project" WHERE "id" = ${pid}`;
  return { version: rows[0]?.v ?? 0, profile: rows[0]?.p ?? null, exists: rows.length > 0 };
}

/** Projenin veri modeli (onbellekli). pid yoksa ya da model satiri yoksa yerlesik. */
export async function getModel(db, pid) {
  if (!pid || typeof pid !== 'string') return BUILTIN_MODEL;
  // Bellek ici sahte istemci (orn. baseline restore onizlemesindeki planlanan durum):
  // modeli tasiyorsa o, yoksa istek kapsamindaki model.
  if (typeof db?.$queryRaw !== 'function') return db?.dataModel ?? currentModel();
  const { version, profile } = await modelVersionOf(db, pid);
  if (!version) return BUILTIN_MODEL;
  const hit = cache.get(pid);
  if (hit && hit.version === version) return hit;
  const [itemTypes, linkTypes, rules] = await Promise.all([
    db.itemType.findMany({ where: { projectId: pid } }),
    db.linkType.findMany({ where: { projectId: pid } }),
    db.linkRule.findMany({ where: { projectId: pid } }),
  ]);
  const m = buildModel({ itemTypes, linkTypes, rules, version, projectId: pid, profile });
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(pid, m);
  return m;
}

export const invalidateModel = (pid) => cache.delete(pid);

/** Istek kapsamindaki model (yoksa yerlesik). */
export const currentModel = () => getScopeValue('dataModel') ?? BUILTIN_MODEL;
export const setCurrentModel = (m) => setScopeValue('dataModel', m);

/** Express ara katmani: /api/projects/:pid altinda modeli istek kapsamina koyar. */
export function dataModelScope(prisma) {
  return (req, res, next) => {
    getModel(prisma, req.params.pid).then(
      (m) => {
        setCurrentModel(m);
        req.dataModel = m;
        next();
      },
      (e) => next(e),
    );
  };
}

// --- Senkron kisayollar (model verilmezse istek kapsami) -----------------------
export const componentKeyOf = (entityType, type, model = currentModel()) => model.componentKeyOf(entityType, type);
export const prefixFor = (codePrefix, type, model = currentModel()) => model.prefixFor(codePrefix, type);
export const treeLinkTypeOf = (model = currentModel()) => model.treeLinkType;

/**
 * Agaci tanimlayan bag tipi. Bu adimda (1b) definesTree profil tohumunda
 * yerlesik Satisfies'a verilir ve API ile degistirilemez; anahtar her projede
 * 'Satisfies'tir. Kod yine de modelden okur.
 */
export const TREE_LINK_TYPE = LINK_TYPE.SATISFIES;
/** Dogrulama sayilan yerlesik bag tipi (countsAsVerification). */
export const VERIFICATION_LINK_TYPE = LINK_TYPE.VERIFIES;
/** Sozluk bag tipi (glossary kategorisi). */
export const GLOSSARY_LINK_TYPE = LINK_TYPE.ASSIGNED_TO;
