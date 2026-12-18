// ============================================================================
//  dataModelCheck.js — 1b: veri modeli tutarlilik denetimi + model tanimi.
//
//  checkDataModel(client, pid) YAZMAZ. Istek kapsamindaki istemciyle (db.js)
//  cagrildiginda yalniz gorunen kayitlar degerlendirilir; listeler gizlilik
//  suzgecinden gecmis satirlardir. Bulgu kodlari:
//    UNKNOWN_ITEM_TYPE        tipi modelde olmayan gereksinim/test        (elle)
//    INACTIVE_ITEM_TYPE       tipi pasif kayit (gecerli; bilgi)           (elle)
//    UNKNOWN_LINK_TYPE        tipi modelde olmayan bag                     (elle)
//    INACTIVE_LINK_TYPE       tipi pasif bag (gecerli; bilgi)              (elle)
//    LINK_RULE_VIOLATION      bag, guncel kurallarda izinli degil          (elle; ASLA silinmez)
//    TREE_PARENT_RULE_VIOLATION agac ustu birincil ust kuralina aykiri     (tek gecerli aday varsa otomatik)
//  + hierarchy.js checkHierarchy bulgulari (hierarchy alaninda; INVALID_PARENT_TYPE
//    burada TREE_PARENT_RULE_VIOLATION olarak da sayilir).
// ============================================================================
import { getModel, endpointTypeKey } from './dataModel.js';
import { checkHierarchy, reconcileHierarchyTx, setParentTx } from './hierarchy.js';

const LIST_MAX = 200;
const brief = (r) => ({ id: r.id, text_id: r.text_id, title: r.title ?? '', type: r.type });

/** Proje icindeki bir id'yi gereksinim / test / sozluk terimi olarak cozer (gorunur satirlar). */
export async function resolveEndpoint(client, pid, id) {
  const req = await client.requirement.findFirst({ where: { id, projectId: pid } });
  if (req) return { kind: 'requirement', node: req };
  const test = await client.testCase.findFirst({ where: { id, projectId: pid } });
  if (test) return { kind: 'test', node: test };
  const glo = await client.glossaryTerm.findFirst({ where: { id, projectId: pid } });
  if (glo) return { kind: 'glossary', node: { ...glo, type: 'Glossary' } };
  return null;
}

/** GET /data-model yaniti: model + turetilmis grafik. */
export function describeModel(model) {
  const view = (t, fields) => Object.fromEntries(fields.map((f) => [f, t[f] ?? null]));
  const IT = [
    'key',
    'kind',
    'nameTr',
    'nameEn',
    'description',
    'level',
    'rank',
    'prefix',
    'icon',
    'color',
    'defaultAttributes',
    'permissionComponent',
    'isSystem',
    'isActive',
  ];
  const LT = [
    'key',
    'forwardNameTr',
    'forwardNameEn',
    'backwardNameTr',
    'backwardNameEn',
    'description',
    'category',
    'definesTree',
    'countsAsVerification',
    'suspectOnSourceChange',
    'suspectOnTargetChange',
    'permissionKey',
    'cardinality',
    'rank',
    'isSystem',
    'isActive',
  ];
  const rules = model.rules.map((r) => ({
    id: r.id ?? null,
    linkTypeKey: r.linkTypeKey,
    fromItemType: r.fromItemType,
    toItemType: r.toItemType,
    allowed: r.allowed !== false,
    isPrimaryParentRule: !!r.isPrimaryParentRule,
    rank: r.rank ?? 0,
    isSystem: !!r.isSystem,
  }));
  // Grafik: dugum = madde tipi, kenar = (bag tipi, kaynak, hedef) izinli kural.
  const edges = rules
    .filter((r) => r.allowed)
    .map((r) => {
      const lt = model.linkType(r.linkTypeKey);
      return {
        id: `${r.linkTypeKey}|${r.fromItemType}|${r.toItemType}`,
        ruleId: r.id,
        linkType: r.linkTypeKey,
        from: r.fromItemType,
        to: r.toItemType,
        category: lt?.category ?? null,
        definesTree: !!lt?.definesTree,
        isPrimaryParentRule: r.isPrimaryParentRule,
        active:
          !!lt?.isActive && !!model.itemType(r.fromItemType)?.isActive && !!model.itemType(r.toItemType)?.isActive,
        labelTr: lt?.forwardNameTr ?? r.linkTypeKey,
        labelEn: lt?.forwardNameEn ?? r.linkTypeKey,
      };
    });
  return {
    version: model.version,
    isBuiltin: model.isBuiltin,
    profile: model.profile ?? null,
    treeLinkType: model.treeLinkType,
    verificationLinkTypes: model.verificationLinkTypes,
    itemTypes: model.itemTypes.map((t) => view(t, IT)),
    linkTypes: model.linkTypes.map((t) => view(t, LT)),
    rules,
    graph: {
      nodes: model.itemTypes.map((t) => ({
        id: t.key,
        kind: t.kind,
        level: t.level,
        rank: t.rank,
        labelTr: t.nameTr,
        labelEn: t.nameEn,
        color: t.color ?? null,
        icon: t.icon ?? null,
        active: !!t.isActive,
      })),
      edges,
    },
  };
}

/** Tutarlilik raporu. */
export async function checkDataModel(client, pid) {
  const model = await getModel(client, pid);
  const [reqs, tests, glossary, links] = await Promise.all([
    client.requirement.findMany({
      where: { projectId: pid },
      select: { id: true, text_id: true, title: true, type: true, parentId: true },
      orderBy: { text_id: 'asc' },
    }),
    client.testCase.findMany({
      where: { projectId: pid },
      select: { id: true, text_id: true, title: true, type: true },
      orderBy: { text_id: 'asc' },
    }),
    client.glossaryTerm.findMany({ where: { projectId: pid }, select: { id: true, text_id: true } }),
    client.traceabilityLink.findMany({
      where: { projectId: pid },
      select: { id: true, fromId: true, toId: true, type: true },
      orderBy: { createdAt: 'asc' },
    }),
  ]);
  const node = new Map();
  for (const r of reqs) node.set(r.id, { kind: 'requirement', node: r });
  for (const t of tests) node.set(t.id, { kind: 'test', node: t });
  for (const g of glossary) node.set(g.id, { kind: 'glossary', node: { ...g, type: 'Glossary' } });

  const groups = new Map();
  const add = (code, entry) => {
    if (!groups.has(code)) groups.set(code, { code, count: 0, items: [] });
    const g = groups.get(code);
    g.count += 1;
    if (g.items.length < LIST_MAX) g.items.push(entry);
  };
  for (const [kind, rows] of [
    ['requirement', reqs],
    ['test', tests],
  ]) {
    for (const r of rows) {
      const t = model.itemType(r.type);
      if (!t || t.kind !== kind) add('UNKNOWN_ITEM_TYPE', { entityType: kind, ...brief(r) });
      else if (!t.isActive) add('INACTIVE_ITEM_TYPE', { entityType: kind, ...brief(r) });
    }
  }
  for (const l of links) {
    const f = node.get(l.fromId);
    const t = node.get(l.toId);
    if (!f || !t) continue; // gorunmeyen / cop kutusundaki uc: hiyerarsi ve cop kutusu kurallari
    const lt = model.linkType(l.type);
    const entry = {
      linkId: l.id,
      type: l.type,
      from: { ...brief(f.node), kind: f.kind },
      to: { ...brief(t.node), kind: t.kind },
    };
    if (!lt) {
      add('UNKNOWN_LINK_TYPE', entry);
      continue;
    }
    if (!lt.isActive) add('INACTIVE_LINK_TYPE', entry);
    const v = model.validateLink(f.node, t.node, l.type, t.kind, { fromKind: f.kind });
    if (!v.ok)
      add('LINK_RULE_VIOLATION', {
        ...entry,
        rule: `${l.type}: ${endpointTypeKey(f.node, f.kind)} → ${endpointTypeKey(t.node, t.kind)}`,
        error: v.error,
      });
  }
  const hierarchy = await checkHierarchy(client, pid);
  for (const i of hierarchy.issues.filter((x) => x.code === 'INVALID_PARENT_TYPE')) {
    add('TREE_PARENT_RULE_VIOLATION', {
      entityType: 'requirement',
      ...i.requirement,
      parent: i.parent,
      fixable: (i.candidates?.length ?? 0) === 1,
      candidates: i.candidates ?? [],
    });
  }
  const issues = [...groups.values()];
  const byCode = Object.fromEntries(issues.map((g) => [g.code, g.count]));
  return {
    projectId: pid,
    version: model.version,
    ok: issues.filter((g) => !g.code.startsWith('INACTIVE_')).length === 0 && hierarchy.ok,
    counts: {
      requirements: reqs.length,
      testCases: tests.length,
      links: links.length,
      itemTypes: model.itemTypes.length,
      linkTypes: model.linkTypes.length,
      rules: model.rules.length,
    },
    byCode,
    issues,
    hierarchy: { ok: hierarchy.ok, byCode: hierarchy.byCode, issues: hierarchy.issues.slice(0, LIST_MAX) },
  };
}

/**
 * Yalniz BELIRSIZ OLMAYAN onarimlar: hiyerarsi uzlastirmasi (reconcileHierarchyTx)
 * + agac ustu kurala aykiri olup TEK gecerli birincil aday Satisfies ustu olan
 * gereksinimin agaci o adaya tasinir (MOVE audit). Bag ve tip ihlallerine
 * dokunulmaz (kural veri silmez).
 */
export async function reconcileDataModelTx(tx, pid, { actor = null } = {}) {
  const before = await checkDataModel(tx, pid);
  let treeMoved = 0;
  for (const g of before.issues.filter((x) => x.code === 'TREE_PARENT_RULE_VIOLATION')) {
    for (const item of g.items) {
      if (!item.fixable || item.candidates?.length !== 1) continue;
      await setParentTx(tx, pid, item.id, item.candidates[0].id, {
        actor,
        allowLocked: false,
        message: `Veri modeli uzlastirma: agac ustu kurala uygun tek Satisfies ustune tasindi: "${item.text_id}" -> ${item.candidates[0].text_id}.`,
      }).then(
        () => (treeMoved += 1),
        () => null,
      );
    }
  }
  const h = await reconcileHierarchyTx(tx, pid, { actor });
  return {
    treeMoved,
    linksCreated: h.linksCreated,
    parentsSet: h.parentsSet,
    remaining: await checkDataModel(tx, pid),
  };
}
