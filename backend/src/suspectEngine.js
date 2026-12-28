// ============================================================================
//  suspectEngine.js — Faz 3 (IP-3.1 / IP-3.4): bag tipi bazli, istege bagli
//  zincirleme supheli motoru + supheli NEDEN kaydi (SuspectCause) + temizleme.
//
//  Politika:
//    - Hangi bag supheli olur: bag tipinin suspectOnSourceChange (kaynak =
//      fromId degisti -> suspectFromSource) ve suspectOnTargetChange (hedef =
//      toId degisti -> suspectFromTarget) bayraklari (dataModel.js).
//    - Proje ayari `suspectPropagation`:
//        'direct'     (varsayilan) — bugunku davranisin BIREBIR aynisi: yalniz
//                     degisen ogenin kendi baglari, istek kapsamli istemcinin
//                     updateMany'si ile (ayni WHERE, ayni sayim).
//        'transitive' — yon tutarli zincirleme: degisen ogenin baglari
//                     isaretlenir; YUKARI (alt uctan ust uca) ya da ASAGI
//                     atlanan karsi uc "etkilenmis" sayilir ve ayni yonde,
//                     yine bag tipinin bayragina gore devam edilir (ust uc
//                     dataModel.js upperEndOf). Yonsuz bag (ilişkili/celisir)
//                     yalniz dogrudan isaretlenir. Dongu guvenli (her bag bir
//                     olayda en cok bir kez), `suspectMaxDepth` sinirli, cop
//                     kutusundaki ogeden devam edilmez. Gizlilik seviyesinin
//                     ustundeki ogelerin uzerinden de yayilir (veri butunlugu,
//                     IP-3.1 kabul 4); kullaniciya yalniz gorebildigi baglar
//                     ve nedenler gosterilir (SQL suzgeci, db.js).
//    - Her isaretleme bir NEDEN satiri yazar (kaynak oge, surum degisimi
//      from->to, kim, ne zaman, derinlik, yol). Bir baga birden cok neden;
//      bir nedeni temizlemek digerlerini temizlemez.
//    - "Anlami degistirmeyen duzeltme" (cosmetic) hic yayilim yapmaz.
//    - Geri alma: içerik, bağın son temiz olduğu andaki haline dönünce işaret
//      kalkar. Bunun kesin kanıtı kayıtlarda yoksa kalır (undoneLinksTx).
// ============================================================================
import { getModel, hopDirection } from './dataModel.js';

export const SUSPECT_PROPAGATION_MODES = ['direct', 'transitive'];
export const CLEAR_RESOLUTIONS = ['not_affected', 'updated'];
export const SUSPECT_MAX_DEPTH_LIMIT = 50;
const CHUNK = 5000;
const uniq = (a) => [...new Set(a)];

/** Projenin supheli ayarlari (ham SQL; istemci surumunden bagimsiz). */
export async function suspectSettings(db, pid) {
  const rows =
    await db.$queryRaw`SELECT "suspectPropagation" AS mode, "suspectMaxDepth" AS depth FROM "Project" WHERE id = ${pid}`;
  const mode = SUSPECT_PROPAGATION_MODES.includes(rows[0]?.mode) ? rows[0].mode : 'direct';
  const depth = Number.isInteger(rows[0]?.depth) ? Math.min(Math.max(rows[0].depth, 1), SUSPECT_MAX_DEPTH_LIMIT) : 10;
  return { suspectPropagation: mode, suspectMaxDepth: depth };
}

const normChanges = (changes, kind) =>
  (Array.isArray(changes) ? changes : [changes])
    .filter(Boolean)
    .map((c) => (typeof c === 'string' ? { id: c, kind } : { kind, ...c }))
    .filter((c) => typeof c.id === 'string' && c.id);

/**
 * Plan (yazmaz). direct: istek kapsamli istemci (bugunku updateMany ile ayni
 * kume); transitive: ham SQL ile seviye seviye.
 * @returns {Promise<Array<{linkId, fromId, toId, type, side, depth, originId, originType, viaLinkId, path, hop}>>}
 */
export async function planSuspect(db, pid, changes, { mode, maxDepth, model, overlay } = {}) {
  const list = normChanges(changes, 'requirement');
  if (!list.length) return [];
  const m = model ?? (await getModel(db, pid));
  const settings = mode
    ? { suspectPropagation: mode, suspectMaxDepth: maxDepth ?? 10 }
    : await suspectSettings(db, pid);
  const ids = uniq(list.map((c) => c.id));
  const originOf = new Map(list.map((c) => [c.id, c]));
  if (settings.suspectPropagation !== 'transitive') {
    const sel = { id: true, fromId: true, toId: true, type: true };
    const [asSource, asTarget] = await Promise.all([
      overlay
        ? overlay.linksAt(ids, m.suspectSourceTypes, 'from')
        : m.suspectSourceTypes.length
          ? db.traceabilityLink.findMany({
              where: { projectId: pid, fromId: { in: ids }, type: { in: m.suspectSourceTypes } },
              select: sel,
            })
          : [],
      overlay
        ? overlay.linksAt(ids, m.suspectTargetTypes, 'to')
        : m.suspectTargetTypes.length
          ? db.traceabilityLink.findMany({
              where: { projectId: pid, toId: { in: ids }, type: { in: m.suspectTargetTypes } },
              select: sel,
            })
          : [],
    ]);
    const out = [];
    for (const l of asSource) {
      const o = originOf.get(l.fromId);
      out.push({
        ...pick(l),
        side: 'source',
        depth: 1,
        originId: o.id,
        originType: o.kind,
        viaLinkId: null,
        path: [l.id],
        hop: hopDirection(m.upperEndOf(l.type), true),
      });
    }
    for (const l of asTarget) {
      const o = originOf.get(l.toId);
      out.push({
        ...pick(l),
        side: 'target',
        depth: 1,
        originId: o.id,
        originType: o.kind,
        viaLinkId: null,
        path: [l.id],
        hop: hopDirection(m.upperEndOf(l.type), false),
      });
    }
    return out;
  }
  return planTransitive(db, pid, list, m, settings.suspectMaxDepth, overlay);
}

const pick = (l) => ({ linkId: l.id, fromId: l.fromId, toId: l.toId, type: l.type });

async function planTransitive(db, pid, list, m, maxDepth, overlay) {
  const types = m.linkTypes.filter((t) => t.suspectOnSourceChange || t.suspectOnTargetChange).map((t) => t.key);
  if (!types.length) return [];
  const flags = new Map(m.linkTypes.map((t) => [t.key, t]));
  const out = [];
  const marked = list.map(() => new Set()); // origin basina: bir bag bir kez
  const seen = list.map((c) => new Set([`start:${c.id}`]));
  let frontier = list.map((c, r) => ({ r, id: c.id, dir: 'start', depth: 0, path: [], viaLinkId: null }));
  const alive = new Map();
  for (let depth = 1; depth <= maxDepth && frontier.length; depth++) {
    const ids = uniq(frontier.map((f) => f.id));
    const links = [];
    for (let i = 0; i < ids.length; i += CHUNK) {
      const part = ids.slice(i, i + CHUNK);
      links.push(
        ...(overlay
          ? overlay.linksAt(part, types)
          : await db.$queryRaw`
          SELECT id, "fromId", "toId", type FROM "TraceabilityLink"
           WHERE "projectId" = ${pid} AND type = ANY(${types}::text[])
             AND ("fromId" = ANY(${part}::text[]) OR "toId" = ANY(${part}::text[]))`),
      );
    }
    links.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const ends = uniq(links.flatMap((l) => [l.fromId, l.toId])).filter((id) => !alive.has(id));
    for (let i = 0; i < ends.length; i += CHUNK) {
      const part = ends.slice(i, i + CHUNK);
      const rows = overlay
        ? part.map((id) => ({ id, alive: overlay.alive(id) }))
        : await db.$queryRaw`
        SELECT id, ("deletedAt" IS NULL) AS alive FROM "Requirement" WHERE "projectId" = ${pid} AND id = ANY(${part}::text[])
        UNION ALL SELECT id, ("deletedAt" IS NULL) FROM "TestCase" WHERE "projectId" = ${pid} AND id = ANY(${part}::text[])
        UNION ALL SELECT id, ("deletedAt" IS NULL) FROM "GlossaryTerm" WHERE "projectId" = ${pid} AND id = ANY(${part}::text[])`;
      for (const r of rows) alive.set(r.id, r.alive);
    }
    const byEnd = new Map();
    for (const l of links)
      for (const e of [l.fromId, l.toId]) {
        if (!byEnd.has(e)) byEnd.set(e, []);
        byEnd.get(e).push(l);
      }
    const next = [];
    for (const f of frontier) {
      for (const l of byEnd.get(f.id) || []) {
        const xIsFrom = l.fromId === f.id;
        const t = flags.get(l.type);
        if (!t || !(xIsFrom ? t.suspectOnSourceChange : t.suspectOnTargetChange)) continue;
        const hop = hopDirection(m.upperEndOf(l.type), xIsFrom);
        // Yukari etkilenen ogenin dogrulama baglari (test tarafi) da isaretlenir:
        // ust gereksinimin "dogrulandi" durumu artik yeterli sayilmaz (02 §5.7).
        const verifyLeaf = f.dir === 'up' && hop === 'down' && t.countsAsVerification;
        if (f.dir !== 'start' && hop !== f.dir && !verifyLeaf) continue;
        const side = xIsFrom ? 'source' : 'target';
        const mk = `${l.id}|${side}`;
        if (marked[f.r].has(mk)) continue;
        marked[f.r].add(mk);
        const path = [...f.path, l.id];
        const o = list[f.r];
        out.push({ ...pick(l), side, depth, originId: o.id, originType: o.kind, viaLinkId: f.viaLinkId, path, hop });
        const other = xIsFrom ? l.toId : l.fromId;
        if (verifyLeaf || hop === 'side' || other === o.id || alive.get(other) === false) continue;
        const sk = `${hop}:${other}`;
        if (seen[f.r].has(sk)) continue;
        seen[f.r].add(sk);
        next.push({ r: f.r, id: other, dir: hop, depth, path, viaLinkId: l.id });
      }
    }
    frontier = next;
  }
  return out;
}

/**
 * Icerigi degisen ogeler icin supheli yayilimi + neden kaydi (ayni transaction).
 * @param {object} tx
 * @param {string} pid
 * @param {Array<string|{id, kind?, fromVersion?, toVersion?, code?}>} changes
 * @param {'requirement'|'testcase'} kind
 * @param {{ actor?:string|null, changeRequestId?:string|null, cosmetic?:boolean }} ctx
 * @returns {Promise<{down:number, up:number, links:number, causes:number, mode:string, cosmetic?:boolean}>}
 */
export async function propagateSuspect(tx, pid, changes, kind = 'requirement', ctx = {}) {
  const list = normChanges(changes, kind);
  if (!list.length) return { down: 0, up: 0, links: 0, causes: 0, mode: 'direct' };
  if (ctx.cosmetic) return { down: 0, up: 0, links: 0, causes: 0, mode: 'none', cosmetic: true };
  const model = await getModel(tx, pid);
  const settings = await suspectSettings(tx, pid);
  const ids = uniq(list.map((c) => c.id));
  let down;
  let up;
  let plan;
  if (settings.suspectPropagation !== 'transitive') {
    plan = await planSuspect(tx, pid, list, { mode: 'direct', model });
    // Bugunku yol: ayni WHERE ile updateMany (test icin once hedef, sonra kaynak).
    const updTarget = () =>
      model.suspectTargetTypes.length
        ? tx.traceabilityLink.updateMany({
            where: { projectId: pid, toId: { in: ids }, type: { in: model.suspectTargetTypes } },
            data: { isSuspect: true, suspectFromTarget: true },
          })
        : { count: 0 };
    const updSource = () =>
      model.suspectSourceTypes.length
        ? tx.traceabilityLink.updateMany({
            where: { projectId: pid, fromId: { in: ids }, type: { in: model.suspectSourceTypes } },
            data: { isSuspect: true, suspectFromSource: true },
          })
        : { count: 0 };
    if (kind === 'testcase') {
      up = (await updTarget()).count;
      down = (await updSource()).count;
    } else {
      down = (await updSource()).count;
      up = (await updTarget()).count;
    }
  } else {
    plan = await planSuspect(tx, pid, list, { mode: 'transitive', maxDepth: settings.suspectMaxDepth, model });
    const src = uniq(plan.filter((p) => p.side === 'source').map((p) => p.linkId));
    const tgt = uniq(plan.filter((p) => p.side === 'target').map((p) => p.linkId));
    for (let i = 0; i < src.length; i += CHUNK)
      await tx.$executeRaw`UPDATE "TraceabilityLink" SET "isSuspect" = true, "suspectFromSource" = true
        WHERE "projectId" = ${pid} AND id = ANY(${src.slice(i, i + CHUNK)}::text[])`;
    for (let i = 0; i < tgt.length; i += CHUNK)
      await tx.$executeRaw`UPDATE "TraceabilityLink" SET "isSuspect" = true, "suspectFromTarget" = true
        WHERE "projectId" = ${pid} AND id = ANY(${tgt.slice(i, i + CHUNK)}::text[])`;
    down = plan.filter((p) => p.depth === 1 && p.side === 'source').length;
    up = plan.filter((p) => p.depth === 1 && p.side === 'target').length;
  }
  const byId = new Map(list.map((c) => [c.id, c]));
  const data = plan.map((p) => {
    const o = byId.get(p.originId) || {};
    return {
      projectId: pid,
      linkId: p.linkId,
      side: p.side,
      originType: p.originType || kind,
      originId: p.originId,
      originCode: o.code ?? null,
      fromVersion: Number.isInteger(o.fromVersion) ? o.fromVersion : null,
      toVersion: Number.isInteger(o.toVersion) ? o.toVersion : null,
      depth: p.depth,
      viaLinkId: p.viaLinkId,
      path: p.path,
      mode: settings.suspectPropagation,
      changeRequestId: ctx.changeRequestId ?? null,
      changedBy: ctx.actor ?? null,
    };
  });
  for (let i = 0; i < data.length; i += 2000) await tx.suspectCause.createMany({ data: data.slice(i, i + 2000) });
  const undone = list.length === 1 ? await clearUndoneTx(tx, pid, list[0], plan, ctx) : new Set();
  const marked = plan.filter((p) => !undone.has(p.linkId));
  if (marked.length) await notifySuspectTx(tx, pid, marked, ids, ctx);
  return {
    down,
    up,
    links: uniq(plan.map((p) => p.linkId)).length,
    causes: data.length,
    mode: settings.suspectPropagation,
  };
}

const UNDONE_REASON = 'Değişiklik geri alındı, içerik eski haline döndü.';

/** Geri alınan değişikliğin bağlarını temizler ve izini bırakır. İşareti kalkan bağların kimliklerini döner. */
async function clearUndoneTx(tx, pid, change, plan, ctx) {
  const { linkIds, codes } = await undoneLinksTx(tx, pid, change, uniq(plan.map((p) => p.linkId)));
  if (!linkIds.length) return new Set();
  const actor = ctx.actor ?? null;
  const resolution = 'not_affected';
  const { links } = await clearSuspectTx(tx, pid, { linkIds, resolution, reason: UNDONE_REASON, actor });
  const { audit, auditValue } = await import('./chainCommon.js');
  const byId = new Map(plan.map((p) => [p.linkId, p]));
  for (const x of links) {
    const l = byId.get(x.linkId);
    const textId = `${codes.get(l.fromId)} -> ${codes.get(l.toId)}`;
    await audit(tx, pid, {
      action: 'SUSPECT_CLEAR',
      entityType: 'link',
      entityId: x.linkId,
      textId,
      actor,
      reason: UNDONE_REASON,
      field: 'suspectDirection',
      oldValue: auditValue({ ...x.before, resolution }),
      newValue: auditValue({ ...x.after, closedCauses: x.closedCauses }),
      message: `Şüpheli işareti kalktı, içerik eski haline döndü: ${textId} (${l.type}).`,
    });
  }
  return new Set(links.map((x) => x.linkId));
}

/**
 * Değişiklik geri alınınca işareti kalkabilecek bağlar. Kanıtın iki parçası vardır, biri eksikse işaret kalır:
 *  1. Bağ, ilk açık nedenden hemen önce temizdi. Nedenler kaydedilirken kurulmuş ya da bütünüyle temizlenmiştir
 *     ve ilk açık nedenden sonra kapatılan neden yoktur. Baseline geri yüklemesi ile birleştirme işareti
 *     nedensiz taşıyabilir. Onlardan sonra kanıt, ancak bağ yeniden bütünüyle temizlenince doğar.
 *  2. İki ucun ve her neden kaynağının o andaki içeriği bugünküyle aynıdır (K1 ölçütü). İlk nedenin kaynağında
 *     o andaki sürüm neden satırında yazar. Ötekilerde sürüm kaydının saatine bakılır. Bu saat işlemin başıdır
 *     ve en uzun yazım 3 dakika sürebilir, bu yüzden son 5 dakikanın bütün sürümleri aynı olmalıdır.
 * Görünmeyen nedenler de sayılır (ham SQL).
 */
async function undoneLinksTx(tx, pid, change, linkIds) {
  const codes = new Map();
  if (!linkIds.length || !Number.isInteger(change.fromVersion)) return { linkIds: [], codes };
  const rows = await tx.$queryRaw`
    WITH marked AS (
      SELECT l.id, l."fromId", l."toId", min(c."changedAt") AS since
        FROM "TraceabilityLink" l
        JOIN "SuspectCause" c ON c."projectId" = l."projectId" AND c."linkId" = l.id AND c.status = 'open'
       WHERE l."projectId" = ${pid} AND l.id = ANY(${linkIds}::text[])
       GROUP BY l.id
      HAVING bool_and(c."fromVersion" IS NOT NULL)
         AND min(c."fromVersion") FILTER (WHERE c."originId" = ${change.id}) < ${change.fromVersion}
    ), clean AS (
      SELECT k.* FROM marked k
       WHERE NOT EXISTS (SELECT 1 FROM "SuspectCause" c
                          WHERE c."projectId" = ${pid} AND c."linkId" = k.id AND c.status <> 'open'
                            AND c."clearedAt" >= k.since)
         AND EXISTS (SELECT 1 FROM "AuditLog" a JOIN "SystemMigration" m ON m.key = 'item-versions-v1'
                      WHERE a."projectId" = ${pid} AND a."entityId" = k.id AND a."createdAt" > m."appliedAt"
                        AND (a.action = 'LINK' OR (a.action = 'SUSPECT_CLEAR' AND a.field = 'suspectDirection'))
                        AND NOT EXISTS (SELECT 1 FROM "AuditLog" g
                                         WHERE g."projectId" = ${pid} AND g."createdAt" >= a."createdAt"
                                           AND g."entityId" IN (k.id, k."fromId", k."toId")
                                           AND CASE WHEN g."entityId" = k.id
                                                    THEN g.action NOT IN ('LINK', 'LINK_UPDATE', 'DOORS_LINK_IDENTITY', 'SUSPECT_CLEAR')
                                                    ELSE g.action = 'MERGE' END))
    ), item AS (
      SELECT k.id AS "linkId", k.since, e.id, min(c."fromVersion") AS known, bool_or(c."changedAt" = k.since) AS opened
        FROM clean k
       CROSS JOIN LATERAL (
             SELECT k."fromId" AS id UNION SELECT k."toId" UNION
             SELECT o."originId" FROM "SuspectCause" o
              WHERE o."projectId" = ${pid} AND o."linkId" = k.id AND o.status = 'open') e
        LEFT JOIN "SuspectCause" c
          ON c."projectId" = ${pid} AND c."linkId" = k.id AND c.status = 'open' AND c."originId" = e.id
       GROUP BY k.id, k.since, e.id
    )
    SELECT i."linkId", i.id, v."itemKind" AS kind, v.version
      FROM item i
      LEFT JOIN "ItemVersion" v
        ON v."itemKind" IN ('requirement', 'testcase') AND v."itemId" = i.id
       AND v.version <= COALESCE(i.known, v.version)
       AND v.version >= CASE WHEN i.opened THEN i.known ELSE COALESCE(
             (SELECT max(p.version) FROM "ItemVersion" p
               WHERE p."itemKind" = v."itemKind" AND p."itemId" = v."itemId" AND p.version <= COALESCE(i.known, p.version)
                 AND p."changedAt" < i.since - interval '5 minutes'), 0) END
     ORDER BY (i.id = ${change.id}) DESC, v.version`;
  const failed = new Set();
  const checked = new Map();
  for (const r of rows) {
    if (failed.has(r.linkId)) continue;
    const key = `${r.id}:${r.version}`;
    if (!checked.has(key)) checked.set(key, r.version === null ? null : await unchangedCodeTx(tx, r));
    const code = checked.get(key);
    if (code) codes.set(r.id, code);
    else failed.add(r.linkId);
  }
  return { linkIds: uniq(rows.map((r) => r.linkId)).filter((id) => !failed.has(id)), codes };
}

/** Öğenin içeriği verilen sürümdekiyle aynıysa bugünkü kodu, değilse null. */
async function unchangedCodeTx(tx, { kind, id, version }) {
  const { suspectContentChangedTx } = await import('./versioning.js');
  const [row] = await tx.$queryRaw`
    SELECT v.data AS was, COALESCE(
             (SELECT to_jsonb(r) FROM "Requirement" r WHERE r.id = v."itemId"),
             (SELECT to_jsonb(t) FROM "TestCase" t WHERE t.id = v."itemId")) AS now
      FROM "ItemVersion" v WHERE v."itemKind" = ${kind} AND v."itemId" = ${id} AND v.version = ${version}`;
  if (!row?.now) return null;
  // Kaldırılan alan tek yönde görünmez, bu yüzden iki yönlü bakılır.
  if (await suspectContentChangedTx(tx, kind, row.was, row.now)) return null;
  return (await suspectContentChangedTx(tx, kind, row.now, row.was)) ? null : row.now.text_id;
}

/** Tek degisiklikte "bag supheli" bildirimi yazilan en cok etkilenen oge. */
export const SUSPECT_NOTIFY_MAX = 500;

/**
 * D3: neden satirlari yazildiktan sonra (ayni transaction) etkilenen her oge icin TEK bildirim
 * (bag basina degil): incelenmesi gereken uc (kaynak degistiyse hedef, hedef degistiyse kaynak).
 * Alıcılar: öğenin sorumluları (assignee) ve izleyenleri (öğe ya da içinde bulunduğu doküman).
 * Sorumlusu olmayan öğede doküman sahibi haber alır, yoksa şüpheli bağ kimseye düşmezdi.
 * Degisikligi yapan bildirim almaz; icerik / gizlilik suzgeci ve tercihler notify() icindedir.
 */
async function notifySuspectTx(tx, pid, plan, originIds, ctx = {}) {
  const origins = new Set(originIds);
  const affected = new Map();
  for (const p of plan) {
    const id = p.side === 'source' ? p.toId : p.fromId;
    if (!id || origins.has(id)) continue;
    if (!affected.has(id)) affected.set(id, { links: new Set() });
    affected.get(id).links.add(p.linkId);
  }
  if (!affected.size) return;
  const [{ withAccessScope }, { loadItemsBulk }, { notify }, { logger }] = await Promise.all([
    import('./access.js'),
    import('./reviewCommon.js'),
    import('./notifications.js'),
    import('./logger.js'),
  ]);
  let ids = [...affected.keys()];
  if (ids.length > SUSPECT_NOTIFY_MAX) {
    logger.warn('link_suspect.capped', { projectId: pid, total: ids.length, max: SUSPECT_NOTIFY_MAX });
    ids = ids.slice(0, SUSPECT_NOTIFY_MAX);
  }
  await withAccessScope(5, async () => {
    const refs = ids.flatMap((entityId) => [
      { entityType: 'requirement', entityId },
      { entityType: 'testcase', entityId },
    ]);
    const items = await loadItemsBulk(tx, pid, refs);
    const byId = new Map([...items.values()].map((it) => [it.entityId, it]));
    const found = ids.filter((id) => byId.has(id));
    if (!found.length) return;
    const [reqAssignees, testAssignees, nodes, rows] = await Promise.all([
      tx.requirementAssignee.findMany({
        where: { requirementId: { in: found } },
        select: { requirementId: true, userId: true },
      }),
      tx.testCaseAssignee.findMany({
        where: { testCaseId: { in: found } },
        select: { testCaseId: true, userId: true },
      }),
      tx.documentNode.findMany({
        where: { projectId: pid, OR: [{ requirementId: { in: found } }, { testCaseId: { in: found } }] },
        select: { documentId: true, requirementId: true, testCaseId: true },
      }),
      Promise.all([
        tx.requirement.findMany({
          where: { projectId: pid, id: { in: found } },
          select: { id: true, assigneeId: true },
        }),
        tx.testCase.findMany({ where: { projectId: pid, id: { in: found } }, select: { id: true, assigneeId: true } }),
      ]),
    ]);
    const docOf = new Map(nodes.map((n) => [n.requirementId || n.testCaseId, n.documentId]));
    const watches = await tx.watch.findMany({
      where: {
        projectId: pid,
        OR: [
          { entityType: { in: ['requirement', 'testcase'] }, entityId: { in: found } },
          ...(nodes.length ? [{ entityType: 'document', entityId: { in: [...new Set(docOf.values())] } }] : []),
        ],
      },
      select: { userId: true, entityType: true, entityId: true },
    });
    const recipientsOf = new Map(found.map((id) => [id, new Set()]));
    const add = (id, userId) => userId && recipientsOf.get(id)?.add(userId);
    for (const r of [...rows[0], ...rows[1]]) add(r.id, r.assigneeId);
    for (const a of reqAssignees) add(a.requirementId, a.userId);
    for (const a of testAssignees) add(a.testCaseId, a.userId);
    const unassigned = found.filter((id) => !recipientsOf.get(id).size && docOf.has(id));
    if (unassigned.length) {
      const docs = await tx.document.findMany({
        where: { projectId: pid, id: { in: [...new Set(unassigned.map((id) => docOf.get(id)))] } },
        select: { id: true, ownerId: true },
      });
      const ownerOf = new Map(docs.map((d) => [d.id, d.ownerId]));
      for (const id of unassigned) add(id, ownerOf.get(docOf.get(id)));
    }
    const watchersOfDoc = new Map();
    for (const w of watches) {
      if (w.entityType === 'document') {
        if (!watchersOfDoc.has(w.entityId)) watchersOfDoc.set(w.entityId, []);
        watchersOfDoc.get(w.entityId).push(w.userId);
      } else add(w.entityId, w.userId);
    }
    for (const id of found) for (const u of watchersOfDoc.get(docOf.get(id)) ?? []) add(id, u);
    const actorName = ctx.actor
      ? ((await tx.user.findUnique({ where: { id: ctx.actor }, select: { name: true } }))?.name ?? null)
      : null;
    for (const id of found) {
      const recipients = [...recipientsOf.get(id)];
      if (!recipients.length) continue;
      const it = byId.get(id);
      const info = affected.get(id);
      const title = `${it.code}: bağlantısı şüpheli oldu`;
      await notify(tx, {
        projectId: pid,
        type: 'link_suspect',
        recipients,
        actorId: ctx.actor ?? null,
        actorName,
        item: {
          entityType: it.entityType,
          entityId: it.entityId,
          code: it.code,
          clearanceLevel: it.clearanceLevel ?? 1,
          component: it.component,
        },
        title,
        // Degisen ogenin kodu yazilmaz: alici o ogeyi goremeyebilir (gizlilik / bilesen izni).
        body: `${info.links.size} bağlantı şüpheli; bağlı bir öğe değişti.`,
        mailLine: `${it.code} öğesinin ${info.links.size} bağlantısı şüpheli oldu.`,
        target: { page: 'item', projectId: pid, entityType: it.entityType, entityId: it.entityId },
        groupKey: `suspect:${it.entityType}:${it.entityId}`,
      });
    }
  });
}

/** Bagin incelemesi gereken uc(lar)i: kaynak degistiyse hedef, hedef degistiyse kaynak. */
export function reviewEnds(link) {
  const out = [];
  if (link.suspectFromTarget) out.push('from');
  if (link.suspectFromSource || (link.isSuspect && !link.suspectFromSource && !link.suspectFromTarget)) out.push('to');
  return out;
}

/**
 * Supheli temizleme (ayni transaction). Bag basina tamami (`linkIds`) ya da
 * secili nedenler (`causeIds`). Secili neden temizlenince bayrak yalniz o
 * yonde ACIK neden kalmamissa duser; diger yonler/nedenler korunur.
 * @returns {Promise<{ links: Array<{linkId, before, after, closedCauses}>, causes:number }>}
 */
export async function clearSuspectTx(tx, pid, { linkIds = [], causeIds = [], resolution, reason, actor }) {
  const now = new Date();
  const closeData = {
    status: 'cleared',
    clearedAt: now,
    clearedBy: actor ?? null,
    clearResolution: resolution,
    clearReason: reason,
  };
  const result = [];
  let closed = 0;
  // 1) Bagin tamami.
  const whole = uniq(linkIds);
  if (whole.length) {
    const links = await tx.traceabilityLink.findMany({
      where: { projectId: pid, id: { in: whole } },
      select: { id: true, isSuspect: true, suspectFromSource: true, suspectFromTarget: true },
    });
    const open = await tx.suspectCause.findMany({
      where: { projectId: pid, linkId: { in: links.map((l) => l.id) }, status: 'open' },
      select: { id: true, linkId: true },
    });
    // Gorunmeyen (gizlilik) nedenler de kapanir: bag temizlenince hepsi gecersizdir.
    await tx.$executeRaw`UPDATE "SuspectCause" SET status = 'cleared', "clearedAt" = ${now}, "clearedBy" = ${actor ?? null},
        "clearResolution" = ${resolution}, "clearReason" = ${reason}
      WHERE "projectId" = ${pid} AND status = 'open' AND "linkId" = ANY(${links.map((l) => l.id)}::text[])`;
    await tx.traceabilityLink.updateMany({
      where: { projectId: pid, id: { in: links.map((l) => l.id) } },
      data: { isSuspect: false, suspectFromSource: false, suspectFromTarget: false },
    });
    for (const l of links) {
      const n = open.filter((c) => c.linkId === l.id).length;
      closed += n;
      result.push({
        linkId: l.id,
        before: {
          isSuspect: l.isSuspect,
          suspectFromSource: l.suspectFromSource,
          suspectFromTarget: l.suspectFromTarget,
        },
        after: { isSuspect: false, suspectFromSource: false, suspectFromTarget: false },
        closedCauses: n,
      });
    }
  }
  // 2) Secili nedenler.
  const sel = uniq(causeIds);
  if (sel.length) {
    const causes = await tx.suspectCause.findMany({
      where: { projectId: pid, id: { in: sel }, status: 'open', linkId: { notIn: whole } },
      select: { id: true, linkId: true, side: true },
    });
    if (causes.length) {
      await tx.suspectCause.updateMany({ where: { id: { in: causes.map((c) => c.id) } }, data: closeData });
      closed += causes.length;
      const linkIdsTouched = uniq(causes.map((c) => c.linkId));
      const [links, remaining] = await Promise.all([
        tx.traceabilityLink.findMany({
          where: { projectId: pid, id: { in: linkIdsTouched } },
          select: { id: true, isSuspect: true, suspectFromSource: true, suspectFromTarget: true },
        }),
        // Kalan ACIK nedenler (gorunmeyenler dahil: bayrak onlarin da sonucudur).
        tx.$queryRaw`SELECT "linkId", side FROM "SuspectCause"
          WHERE "projectId" = ${pid} AND status = 'open' AND "linkId" = ANY(${linkIdsTouched}::text[])`,
      ]);
      for (const l of links) {
        const mine = causes.filter((c) => c.linkId === l.id);
        const left = remaining.filter((r) => r.linkId === l.id);
        const next = { suspectFromSource: l.suspectFromSource, suspectFromTarget: l.suspectFromTarget };
        for (const side of ['source', 'target']) {
          const flag = side === 'source' ? 'suspectFromSource' : 'suspectFromTarget';
          if (mine.some((c) => c.side === side) && !left.some((r) => r.side === side)) next[flag] = false;
        }
        const legacyUnknown = l.isSuspect && !l.suspectFromSource && !l.suspectFromTarget;
        next.isSuspect = next.suspectFromSource || next.suspectFromTarget || (legacyUnknown && left.length > 0);
        if (
          next.isSuspect !== l.isSuspect ||
          next.suspectFromSource !== l.suspectFromSource ||
          next.suspectFromTarget !== l.suspectFromTarget
        )
          await tx.traceabilityLink.updateMany({ where: { id: l.id }, data: next });
        result.push({
          linkId: l.id,
          before: {
            isSuspect: l.isSuspect,
            suspectFromSource: l.suspectFromSource,
            suspectFromTarget: l.suspectFromTarget,
          },
          after: next,
          closedCauses: mine.length,
        });
      }
    }
  }
  return { links: result, causes: closed };
}

/** Eski temizleme yollari (bagin tamami) icin: acik nedenleri kapatir. */
export async function closeCausesForLinksTx(
  tx,
  pid,
  linkIds,
  { resolution = 'not_affected', reason = null, actor = null } = {},
) {
  const ids = uniq(linkIds);
  if (!ids.length) return 0;
  return tx.$executeRaw`UPDATE "SuspectCause" SET status = 'cleared', "clearedAt" = ${new Date()}, "clearedBy" = ${actor},
      "clearResolution" = ${resolution}, "clearReason" = ${reason}
    WHERE "projectId" = ${pid} AND status = 'open' AND "linkId" = ANY(${ids}::text[])`;
}
