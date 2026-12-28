// ============================================================================
//  integrationSync.js — Adim 11 (sozlesme 18 §6): giden is kuyrugu (IntegrationJob)
//  ve arka plan esitlemesi. Kullanici islemi ile dis cagri AYRIKTIR: uclar is yazar
//  (202), bu dongu isleri isler (mailer.js deseni):
//   - sahiplenme `FOR UPDATE SKIP LOCKED` (coklu ornek guvenli), suresi dolan 'running'
//     isler yeniden alinir; yalniz ETKIN uc + ETKIN baglama isleri alinir;
//   - hata: artan bekleme (mailer.backoffMs), kalici hata (bulunamadi / reddedildi /
//     gizlilik tavani) ya da INTEGRATION_MAX_ATTEMPTS (varsayilan 8) asiminda 'dead';
//   - gizlilik tavani ISLEME aninda yeniden denetlenir (etiket sonradan yukselmis
//     olabilir): tavanin ustundeki oge icin cagri YAPILMAZ (INTEGRATION_CLEARANCE).
//  Zamanlanan isler: baglama basina periyodik durum cekme (pull_status) ve esleme
//  bayragi `commentOnChange` aciksa icerigi degisen gereksinimler icin yorum (post_comment).
//  Dis durum degisimi kusura NOT olarak duser (denetim satiri + bildirim, oneri); kusurun
//  durumu OTOMATIK degismez.
// ============================================================================
import { createPrismaClient } from './db.js';
import { backoffMs } from './mailer.js';
import { logger } from './logger.js';
import { audit, plainText } from './chainCommon.js';
import { notify, deepLinkUrl } from './notifications.js';
import { effectiveCeiling, openCredential } from './integrationEndpoints.js';
import { INTEGRATION_ADAPTERS } from './integrationOpenProject.js';
import { integrationsDisabled } from './integrationHttp.js';
import { activeProjectIds, activeProjectSql, isProjectActive } from './activeProjects.js';

export const JOB_KINDS = ['create_work_package', 'verify_link', 'pull_status', 'post_comment'];

export function maxAttempts(env = process.env) {
  const n = Number(env.INTEGRATION_MAX_ATTEMPTS);
  return Number.isInteger(n) && n >= 1 && n <= 50 ? n : 8;
}
const pullIntervalMs = (binding, env = process.env) => {
  const m = Number(binding?.mapping?.pullIntervalMinutes);
  if (Number.isInteger(m) && m >= 1 && m <= 1440) return m * 60_000;
  const n = Number(env.INTEGRATION_PULL_INTERVAL_MS);
  return Number.isInteger(n) && n >= 10_000 ? n : 15 * 60_000;
};
const pushes = (b) => b.direction === 'push' || b.direction === 'both';
const pulls = (b) => b.direction === 'pull' || b.direction === 'both';

const pullLinkWhere = (projectId, bindingId, payload, ceiling) => ({
  projectId,
  bindingId,
  externalId: { not: '' },
  state: { in: ['linked', 'missing'] },
  clearanceLevel: { lte: ceiling },
  ...(Array.isArray(payload?.linkIds) ? { id: { in: payload.linkIds.map(String) } } : {}),
});
const PULL_ORDER = [{ createdAt: 'asc' }, { id: 'asc' }];
const itemRefsOf = (links) => [
  ...new Map(
    links.map((l) => [`${l.entityType}:${l.entityId}`, { entityType: l.entityType, entityId: l.entityId }]),
  ).values(),
];

/** Çok öğeli çekme işinin gerçek kapsamı; tekil entityId üretilmez. */
export async function pullJobPayload(db, projectId, bindingId, payload = {}) {
  const binding = await db.integrationBinding.findFirst({
    where: { id: bindingId, projectId },
    include: { endpoint: true },
  });
  const links = binding
    ? await db.externalLink.findMany({
        where: pullLinkWhere(projectId, bindingId, payload, effectiveCeiling(binding.endpoint)),
        select: { id: true, entityType: true, entityId: true },
        orderBy: PULL_ORDER,
        take: 5000,
      })
    : [];
  return { ...payload, itemRefs: itemRefsOf(links), selectedLinkIds: links.map((l) => l.id) };
}

/** Is kuyruguna yazar (cagiranin transaction'inda). */
export async function enqueueJobTx(tx, job) {
  const payload =
    job.kind === 'pull_status'
      ? await pullJobPayload(tx, job.projectId, job.bindingId, job.payload || {})
      : job.payload || {};
  return tx.integrationJob.create({
    data: {
      projectId: job.projectId,
      endpointId: job.endpointId,
      bindingId: job.bindingId,
      linkId: job.linkId ?? null,
      kind: job.kind,
      entityType: job.entityType || '',
      entityId: job.entityId || '',
      payload,
      clearanceLevel: job.clearanceLevel ?? 1,
      createdBy: job.createdBy ?? null,
      nextAttemptAt: job.nextAttemptAt || new Date(),
    },
  });
}

// --- Oge icerigi (HTTP kapsami disi; gizlilik tavani ayrica denetlenir) ---------------
async function loadEntity(db, pid, entityType, entityId) {
  if (entityType === 'requirement') return db.requirement.findFirst({ where: { id: entityId, projectId: pid } });
  if (entityType === 'defect') return db.defect.findFirst({ where: { id: entityId, projectId: pid } });
  return null;
}
const codeOf = (entityType, row) => (entityType === 'defect' ? row.code : row.text_id);
const versionOf = (row) => row.version ?? 1;
const linkFor = (pid, entityType, id) =>
  deepLinkUrl(
    entityType === 'defect'
      ? { projectId: pid, page: 'defect', defectId: id }
      : { projectId: pid, page: 'hierarchy', entityType: 'requirement', entityId: id },
  );
const markerLine = (entityType, code) =>
  entityType === 'defect' ? `GITSIS kusur kaydı: ${code}` : `GITSIS gereksinimi: ${code}`;
/** Belirsiz hatadan sonra dis tarafta aranan isaretler (kod satiri + proje yolu). */
const markersFor = (pid, entityType, code) => [markerLine(entityType, code), `/p/${encodeURIComponent(pid)}/`];

// --- Disari giden metinde ic atiflar ----------------------------------------------------
// <a data-item-id> / <a data-doc-id [data-node-id]> metni hedefin koduna ya da notr "[atıf]"
// yazisina cevrilir: hedef gonderim tavaninin (min(INTEGRATION_MAX_CLEARANCE, uc tavani))
// ustundeyse, cop kutusundaysa ya da yoksa "[atıf]". Denetim SQL'de, oge basina sorgu yok.
// Gorseller ve tablolar plainText ile duz metne iner (gorsel kimligi / adi disari cikmaz).
export const NEUTRAL_REFERENCE = '[atıf]';
const ANCHOR_RE = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
const refAttr = (attrs, name) =>
  new RegExp(`\\b${name}\\s*=\\s*"([0-9a-fA-F-]{36})"`).exec(attrs)?.[1]?.toLowerCase() || null;
const escHtml = (t) =>
  String(t ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

export async function neutralizeReferences(db, pid, html, ceiling) {
  const s = String(html ?? '');
  if (!/data-(?:item|doc|node)-id\s*=/i.test(s)) return s;
  const items = new Set();
  const docs = new Set();
  const nodes = new Set();
  for (const m of s.matchAll(ANCHOR_RE)) {
    const it = refAttr(m[1], 'data-item-id');
    const dc = refAttr(m[1], 'data-doc-id');
    const nd = refAttr(m[1], 'data-node-id');
    if (it) items.add(it);
    if (dc) docs.add(dc);
    if (nd) nodes.add(nd);
  }
  const codes = new Map();
  const docCodes = new Map();
  const nodeDoc = new Map();
  if (items.size) {
    const list = [...items];
    const rows = await db.$queryRaw`
      SELECT "id", "text_id" AS code FROM "Requirement"
        WHERE "projectId" = ${pid} AND "id" = ANY(${list}) AND "deletedAt" IS NULL AND "clearanceLevel" <= ${ceiling}
      UNION ALL
      SELECT "id", "text_id" AS code FROM "TestCase"
        WHERE "projectId" = ${pid} AND "id" = ANY(${list}) AND "deletedAt" IS NULL AND "clearanceLevel" <= ${ceiling}`;
    for (const r of rows) codes.set(r.id.toLowerCase(), r.code);
  }
  if (docs.size) {
    const rows = await db.$queryRaw`SELECT "id", "code" FROM "Document"
      WHERE "projectId" = ${pid} AND "id" = ANY(${[...docs]}) AND "clearanceLevel" <= ${ceiling}`;
    for (const r of rows) docCodes.set(r.id.toLowerCase(), r.code);
  }
  if (nodes.size) {
    const rows = await db.$queryRaw`SELECT "id", "documentId" FROM "DocumentNode"
      WHERE "projectId" = ${pid} AND "id" = ANY(${[...nodes]}) AND "clearanceLevel" <= ${ceiling}`;
    for (const r of rows) nodeDoc.set(r.id.toLowerCase(), r.documentId.toLowerCase());
  }
  return s.replace(ANCHOR_RE, (whole, attrs) => {
    const it = refAttr(attrs, 'data-item-id');
    if (it) return escHtml(codes.get(it) || NEUTRAL_REFERENCE);
    const dc = refAttr(attrs, 'data-doc-id');
    const nd = refAttr(attrs, 'data-node-id');
    if (dc || nd) {
      const ok = dc && docCodes.has(dc) && (!nd || nodeDoc.get(nd) === dc);
      return escHtml(ok ? docCodes.get(dc) : NEUTRAL_REFERENCE);
    }
    return whole;
  });
}
/** Disari giden duz metin: atiflar cozulur, sonra etiketler atilir. */
export async function outboundText(db, pid, html, ceiling, max) {
  return plainText(await neutralizeReferences(db, pid, html, ceiling), max);
}

const clip = (t, max) => (t.length > max ? `${t.slice(0, max - 1)}…` : t);

export async function workPackageContent(db, pid, entityType, row, ceiling) {
  const code = codeOf(entityType, row);
  const link = linkFor(pid, entityType, row.id);
  const text = await outboundText(db, pid, row.description || '', ceiling, 15000);
  if (entityType === 'defect') {
    const body = [text, '', `Önem: ${row.severity}`, '', '---', `${markerLine(entityType, code)} — ${link}`].join('\n');
    return { subject: `[${code}] ${row.title}`.slice(0, 255), description: body };
  }
  const body = [text, '', '---', `${markerLine(entityType, code)} (sürüm ${versionOf(row)}) — ${link}`].join('\n');
  return {
    // Basliksiz gereksinimde konu, atiflari cozulmus metinden (ham aciklama asla disari cikmaz).
    subject: `[${code}] ${row.title || clip(text.replace(/\s+/g, ' ').trim(), 120) || code}`.slice(0, 255),
    description: body,
  };
}

function typeIdFor(binding, entityType, row) {
  const m = binding.mapping || {};
  if (entityType === 'defect') return m.defectTypeId || m.defaultTypeId || null;
  return m.requirementTypes?.[row.type] || m.defaultTypeId || null;
}

const blocked = (code, message) => Object.assign(new Error(message), { code, permanent: true, status: 403 });
const rejected = (message) => Object.assign(new Error(message), { code: 'INTEGRATION_REJECTED', permanent: true });
/** Kira (lease) kaybedildi: is baska bir surece gecti; sonuc YAZILMAZ. */
const leaseLost = () => Object.assign(new Error('İş kirası başka bir sürece geçti.'), { code: 'LEASE_LOST' });
/** Tur 3 (B3-7): is sahiplenildikten sonra proje arsivlendi; is beklemeye doner (arsivden cikinca islenir). */
const PROJECT_ARCHIVED = 'PROJECT_ARCHIVED';
/**
 * Yazma transaction'i icinde proje hala etkin mi? Proje satiri FOR SHARE kilitlenir: esanli
 * arsivleme bu yazma bitene kadar bekler; arsivlenmisse hicbir sey yazilmaz.
 */
async function assertProjectActiveTx(tx, projectId) {
  await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId} FOR SHARE`;
  if (!(await isProjectActive(tx, projectId)))
    throw Object.assign(new Error('Proje arşivlendi; iş arşivden çıkınca işlenecek.'), { code: PROJECT_ARCHIVED });
}
/** Onbellege yazilacak alanlar (dis proje kimligi yazilmaz). */
const cacheFields = (wp) => {
  const { projectRef: _projectRef, ...view } = wp;
  return view;
};
const WRONG_PROJECT = 'Dış iş paketi bağlamanın dış projesine ait değil.';
/** Is paketinin dis projesi baglamanin dis projesi mi? (dogrudan eslesmede dis cagri yok) */
async function projectMatcher(ctx) {
  const { binding, ep, adapter, credential } = ctx;
  let refs = null;
  return async (projectRef) => {
    if (!projectRef) return false;
    if (projectRef === binding.externalProjectId) return true;
    if (!refs)
      refs = adapter.projectRefs ? await adapter.projectRefs(ep, credential, binding.externalProjectId) : new Set();
    return refs.has(projectRef);
  };
}

// --- Is isleyicileri -------------------------------------------------------------------
async function handleCreate(db, ctx) {
  const { job, link, binding, ep, adapter, credential } = ctx;
  const row = await loadEntity(db, job.projectId, link.entityType, link.entityId);
  if (!row) throw Object.assign(new Error('Öğe bulunamadı.'), { code: 'NOT_FOUND', permanent: true });
  const ceiling = effectiveCeiling(ep);
  if ((row.clearanceLevel ?? 1) > ceiling)
    throw blocked('INTEGRATION_CLEARANCE', 'Öğenin gizlilik seviyesi dış sisteme gönderim sınırını aşıyor.');
  if (link.externalId) return { skipped: 'already_linked' };
  const code = codeOf(link.entityType, row);
  let wp = null;
  // Yeniden deneme (onceki deneme belirsiz bitmis olabilir: zaman asimi, baglanti koptu, 5xx)
  // ya da kirasi dolmus is: once bu ogenin isaretiyle acilmis is paketi aranir, varsa benimsenir.
  if ((job.attempts > 0 || job.prevStatus === 'running') && adapter.findByMarker)
    wp = await adapter.findByMarker(ep, credential, binding.externalProjectId, {
      code,
      markers: markersFor(job.projectId, link.entityType, code),
    });
  const adopted = Boolean(wp);
  if (!wp) {
    const content = await workPackageContent(db, job.projectId, link.entityType, row, ceiling);
    const priorityId = link.entityType === 'defect' ? binding.mapping?.severityPriority?.[row.severity] || null : null;
    await ctx.renew();
    wp = await adapter.createWorkPackage(ep, credential, binding.externalProjectId, {
      ...content,
      typeId: typeIdFor(binding, link.entityType, row),
      priorityId,
    });
  }
  const view = cacheFields(wp);
  const outcome = await db
    .$transaction(async (tx) => {
      await assertProjectActiveTx(tx, job.projectId);
      const leased = await ctx.holdsLease(tx);
      // Bag dis cagri sirasinda kaldirildiysa (elle kaldirma, kalici silme tetikleyicisi, proje
      // silme) olusan dis kayit HER DURUMDA iz birakir (yetim is paketi) — is satiri da silinmis
      // ya da kirasi kaybedilmis olsa bile. Bag hala varsa ve kira baskasindaysa yazilmaz:
      // o surec isareti bulup benimser.
      if (!(await tx.externalLink.count({ where: { id: link.id } }))) {
        await audit(tx, job.projectId, {
          action: 'INTEGRATION_WP_ORPHANED',
          entityType: link.entityType,
          entityId: link.entityId,
          textId: code,
          actor: job.createdBy,
          clearanceLevel: row.clearanceLevel ?? 1,
          newValue: JSON.stringify({
            endpointId: ep.id,
            externalId: view.externalId,
            externalUrl: view.externalUrl,
            ...(adopted ? { adopted: true } : {}),
          }),
          message: `Dış bağlantı kaldırılmışken dış sistemde iş paketi oluştu: ${code} → #${view.externalId} (${ep.name}); GITSIS'te bağlantı yok.`,
        });
        return { orphaned: view.externalId, leased };
      }
      if (!leased) throw leaseLost();
      await tx.externalLink.update({
        where: { id: link.id },
        data: {
          ...view,
          state: 'linked',
          lastError: '',
          lastErrorCode: '',
          syncedVersion: versionOf(row),
          lastSyncedAt: new Date(),
        },
      });
      await audit(tx, job.projectId, {
        action: 'INTEGRATION_WP_CREATED',
        entityType: link.entityType,
        entityId: link.entityId,
        textId: code,
        actor: job.createdBy,
        clearanceLevel: row.clearanceLevel ?? 1,
        newValue: JSON.stringify({
          endpointId: ep.id,
          externalId: view.externalId,
          externalUrl: view.externalUrl,
          ...(adopted ? { adopted: true } : {}),
        }),
        message: adopted
          ? `Dış sistemde önceki denemede oluşmuş iş paketi benimsendi: ${code} → #${view.externalId} (${ep.name}).`
          : `Dış sistemde iş paketi oluşturuldu: ${code} → #${view.externalId} (${ep.name}).`,
      });
      return { externalId: view.externalId, ...(adopted ? { adopted: true } : {}) };
    })
    .catch((e) => {
      // Sonuc yazilamadi (or. proje bu arada silindi): dis kimlik en azindan gunlukte kalir.
      if (e?.code !== 'LEASE_LOST')
        logger.warn('integration.work_package_result_unsaved', {
          projectId: job.projectId,
          endpointId: ep.id,
          externalId: view.externalId,
          code: e?.code || 'ERROR',
        });
      throw e;
    });
  if (outcome.orphaned !== undefined) {
    logger.warn('integration.work_package_orphaned', {
      projectId: job.projectId,
      endpointId: ep.id,
      externalId: view.externalId,
    });
    // Iz yazildi; is satiri artik bu surecin degilse (silindi / kira kaybi) sonucu yazilmaz.
    if (!outcome.leased) throw leaseLost();
    return { orphaned: outcome.orphaned };
  }
  return outcome;
}

async function handleVerify(db, ctx) {
  const { job, link, ep, adapter, credential } = ctx;
  const row = await loadEntity(db, job.projectId, link.entityType, link.entityId);
  if (!row) throw Object.assign(new Error('Öğe bulunamadı.'), { code: 'NOT_FOUND', permanent: true });
  if ((row.clearanceLevel ?? 1) > effectiveCeiling(ep))
    throw blocked('INTEGRATION_CLEARANCE', 'Öğenin gizlilik seviyesi dış sisteme gönderim sınırını aşıyor.');
  const wp = await adapter.getWorkPackage(ep, credential, link.externalId);
  // Baska bir dis projenin is paketine bag kurulmaz (botun okuyabildigi baska projeler sizmaz).
  if (!(await (await projectMatcher(ctx))(wp.projectRef))) throw rejected(WRONG_PROJECT);
  const view = cacheFields(wp);
  await db.$transaction(async (tx) => {
    await assertProjectActiveTx(tx, job.projectId);
    if (!(await ctx.holdsLease(tx))) throw leaseLost();
    await tx.externalLink.update({
      where: { id: link.id },
      data: {
        ...view,
        state: 'linked',
        lastError: '',
        lastErrorCode: '',
        syncedVersion: versionOf(row),
        lastSyncedAt: new Date(),
      },
    });
    await audit(tx, job.projectId, {
      action: 'INTEGRATION_LINKED',
      entityType: link.entityType,
      entityId: link.entityId,
      textId: codeOf(link.entityType, row),
      actor: job.createdBy,
      clearanceLevel: row.clearanceLevel ?? 1,
      newValue: JSON.stringify({ endpointId: ep.id, externalId: view.externalId }),
      message: `Dış iş paketine bağlandı: ${codeOf(link.entityType, row)} ↔ #${view.externalId} (${ep.name}).`,
    });
  });
  return { externalId: view.externalId };
}

async function handleComment(db, ctx) {
  const { job, link, ep, adapter, credential } = ctx;
  const row = await loadEntity(db, job.projectId, link.entityType, link.entityId);
  if (!row || link.state !== 'linked') return { skipped: 'not_linked' };
  const to = versionOf(row);
  const ceiling = effectiveCeiling(ep);
  if ((row.clearanceLevel ?? 1) > ceiling) {
    // Cagri yapilmaz; tekrar tekrar kuyruga girmesin diye surum isaretlenir.
    await db.externalLink.update({
      where: { id: link.id },
      data: {
        syncedVersion: to,
        lastErrorCode: 'INTEGRATION_CLEARANCE',
        lastError: 'Gizlilik tavanı: yorum gönderilmedi.',
      },
    });
    throw blocked('INTEGRATION_CLEARANCE', 'Öğenin gizlilik seviyesi dış sisteme gönderim sınırını aşıyor.');
  }
  const from = job.payload?.fromVersion ?? link.syncedVersion;
  const code = codeOf(link.entityType, row);
  const text = [
    `GITSIS: ${code} içeriği değişti (sürüm ${from} → ${to}).`,
    '',
    `**${row.title || ''}**`,
    '',
    await outboundText(db, job.projectId, row.description || '', ceiling, 8000),
    '',
    linkFor(job.projectId, link.entityType, row.id),
  ].join('\n');
  await ctx.renew();
  await adapter.addComment(ep, credential, link.externalId, text);
  await db.$transaction(async (tx) => {
    await assertProjectActiveTx(tx, job.projectId);
    await tx.externalLink.update({
      where: { id: link.id },
      data: { syncedVersion: to, lastSyncedAt: new Date(), lastError: '', lastErrorCode: '' },
    });
    // Icerik disari cikti: iceriksiz iz (uc, dis kimlik, surum araligi; etiket = ogenin etiketi).
    await audit(tx, job.projectId, {
      action: 'INTEGRATION_COMMENT_SENT',
      entityType: link.entityType,
      entityId: link.entityId,
      textId: code,
      actor: null,
      clearanceLevel: row.clearanceLevel ?? 1,
      newValue: JSON.stringify({ endpointId: ep.id, externalId: link.externalId, fromVersion: from, toVersion: to }),
      message: `Dış iş paketine değişiklik yorumu gönderildi: ${code} → #${link.externalId} (${ep.name}), sürüm ${from} → ${to}.`,
    });
  });
  return { version: to };
}

/** Dis durum -> kusur durum onerisi (esleme `statusSuggestions`). */
const suggestionFor = (binding, status) => {
  const m = binding.mapping?.statusSuggestions || {};
  const hit = Object.entries(m).find(([k]) => k.toLocaleLowerCase('tr') === String(status).toLocaleLowerCase('tr'));
  return hit ? String(hit[1]) : '';
};

async function handlePull(db, ctx) {
  const { job, binding, ep, adapter, credential } = ctx;
  const ceiling = effectiveCeiling(ep);
  const where = pullLinkWhere(job.projectId, binding.id, job.payload, ceiling);
  const links = await db.externalLink.findMany({ where, orderBy: PULL_ORDER, take: 5000 });
  await ctx.setPayload({
    ...(job.payload || {}),
    itemRefs: itemRefsOf(links),
    selectedLinkIds: links.map((l) => l.id),
  });
  const sameProject = await projectMatcher(ctx);
  let updated = 0;
  let changed = 0;
  let missing = 0;
  let rejectedCount = 0;
  for (let i = 0; i < links.length; i += 100) {
    const part = links.slice(i, i + 100);
    // Uzun cekmede kira her parcadan once yenilenir (kaybedildiyse sonuc yazilmaz).
    await ctx.renew();
    const found = await adapter.findWorkPackages(
      ep,
      credential,
      part.map((l) => l.externalId),
    );
    const byId = new Map(found.map((w) => [w.externalId, w]));
    for (const l of part) {
      const wp = byId.get(l.externalId);
      if (!wp) {
        if (l.state !== 'missing') {
          await db.externalLink.update({
            where: { id: l.id },
            data: {
              state: 'missing',
              lastErrorCode: 'EXTERNAL_NOT_FOUND',
              lastError: 'Dış kayıt bulunamadı.',
              lastSyncedAt: new Date(),
            },
          });
          missing += 1;
        }
        continue;
      }
      if (!(await sameProject(wp.projectRef))) {
        // Dis proje degismis / baska proje: baslik ve durum onbellege YAZILMAZ.
        await db.externalLink.update({
          where: { id: l.id },
          data: {
            state: 'error',
            lastErrorCode: 'INTEGRATION_REJECTED',
            lastError: WRONG_PROJECT,
            lastSyncedAt: new Date(),
          },
        });
        rejectedCount += 1;
        continue;
      }
      const view = cacheFields(wp);
      const statusChanged = l.externalStatus !== view.externalStatus;
      const sugg = l.entityType === 'defect' && statusChanged ? suggestionFor(binding, view.externalStatus) : null;
      await db.$transaction(async (tx) => {
        await assertProjectActiveTx(tx, job.projectId);
        await tx.externalLink.update({
          where: { id: l.id },
          data: {
            ...view,
            state: 'linked',
            lastError: '',
            lastErrorCode: '',
            lastSyncedAt: new Date(),
            ...(sugg !== null ? { suggestion: sugg } : {}),
          },
        });
        if (statusChanged && l.externalStatus && l.entityType === 'defect') {
          const d = await tx.defect.findFirst({ where: { id: l.entityId, projectId: l.projectId } });
          if (d) {
            const note = `Dış durum değişti (${ep.name} #${view.externalId}): ${l.externalStatus} → ${view.externalStatus}.${
              sugg ? ` Öneri: kusur durumu "${sugg}".` : ''
            } Kusurun durumu otomatik değiştirilmedi.`;
            // NOT: kusurun denetim izine (gecmisine) satir; kusur kaydi DEGISMEZ.
            await audit(tx, l.projectId, {
              action: 'INTEGRATION_EXTERNAL_STATUS',
              entityType: 'defect',
              entityId: d.id,
              textId: d.code,
              actor: null,
              clearanceLevel: d.clearanceLevel,
              field: 'externalStatus',
              oldValue: l.externalStatus,
              newValue: view.externalStatus,
              message: note,
            });
            await notify(tx, {
              projectId: l.projectId,
              type: 'defect_updated',
              recipients: [d.assigneeId, d.createdBy],
              actorId: null,
              actorName: ep.name,
              clearanceLevel: d.clearanceLevel,
              title: `${d.code}: ${d.title}`.slice(0, 300),
              body: note,
              mailLine: `${d.code} kusur kaydının dış durumu değişti.`,
              target: { page: 'defect', projectId: l.projectId, defectId: d.id },
              groupKey: `defect-ext:${d.id}`,
            });
          }
        }
      });
      updated += 1;
      if (statusChanged) changed += 1;
    }
  }
  if (!Array.isArray(job.payload?.linkIds))
    await db.integrationBinding.update({ where: { id: binding.id }, data: { lastPulledAt: new Date() } });
  return { links: links.length, updated, changed, missing, ...(rejectedCount ? { rejected: rejectedCount } : {}) };
}

const HANDLERS = {
  create_work_package: handleCreate,
  verify_link: handleVerify,
  post_comment: handleComment,
  pull_status: handlePull,
};

/** Kira suresi: is basina (her isten once ve uzun cekmede parca basina yenilenir). */
export const JOB_LEASE_MS = 5 * 60 * 1000;

/**
 * Kuyruktan bir parti isler. Parti `FOR UPDATE SKIP LOCKED` ile sahiplenilir; her isten once
 * kira (`lockedUntil`) yenilenir ve sonuc yalniz kira hala bu sureceyse yazilir
 * (`id + lockedUntil = sahiplenilen deger`). Kirasi baska surece gecen is `lost` sayilir.
 * @returns {Promise<{ done:number, failed:number, dead:number, lost?:number, skipped?:string }>}
 */
export async function processIntegrationJobs(
  db = createPrismaClient(),
  { limit = 20, now = new Date(), adapters = INTEGRATION_ADAPTERS } = {},
) {
  if (integrationsDisabled()) return { done: 0, failed: 0, dead: 0, skipped: 'disabled' };
  const t0 = Date.now();
  const clock = () => new Date(now.getTime() + (Date.now() - t0));
  const claimUntil = new Date(now.getTime() + JOB_LEASE_MS);
  const rows = await db.$queryRaw`
    WITH c AS (
      SELECT j.id, j.status AS prev FROM "IntegrationJob" j
      JOIN "IntegrationBinding" b ON b.id = j."bindingId"
      JOIN "IntegrationEndpoint" e ON e.id = j."endpointId"
      -- Arsivdeki proje salt okunur: isi beklemede kalir, arsivden cikinca islenir.
      WHERE b."isActive" AND e."isActive" AND ${activeProjectSql('j."projectId"')}
        AND ((j.status = 'pending' AND j."nextAttemptAt" <= ${now})
          OR (j.status = 'running' AND j."lockedUntil" < ${now}))
      ORDER BY j."nextAttemptAt" ASC
      LIMIT ${limit}
      FOR UPDATE OF j SKIP LOCKED)
    UPDATE "IntegrationJob" u SET status = 'running', "lockedUntil" = ${claimUntil}, "updatedAt" = ${now}
    FROM c WHERE u.id = c.id
    RETURNING u.id, u."projectId", u."endpointId", u."bindingId", u."linkId", u.kind, u."entityType", u."entityId",
      u.payload, u.attempts, u."createdBy", u."nextAttemptAt", c.prev AS "prevStatus"`;
  rows.sort((a, b) => a.nextAttemptAt - b.nextAttemptAt);
  const out = { done: 0, failed: 0, dead: 0 };
  const lost = () => {
    out.lost = (out.lost || 0) + 1;
  };
  const max = maxAttempts();
  for (const job of rows) {
    // Kira: is basina yenilenir; parti uzun surduyse ve is baska surece gectiyse atlanir.
    const lease = { until: claimUntil };
    const renew = async () => {
      const next = new Date(clock().getTime() + JOB_LEASE_MS);
      const n = await db.integrationJob.updateMany({
        where: { id: job.id, status: 'running', lockedUntil: lease.until },
        data: { lockedUntil: next },
      });
      if (n.count !== 1) throw leaseLost();
      lease.until = next;
    };
    const holdsLease = async (tx) =>
      (await tx.integrationJob.count({ where: { id: job.id, status: 'running', lockedUntil: lease.until } })) === 1;
    let link = null;
    try {
      await renew();
      // Sahiplenmeden sonra arsivlendiyse dis cagri da yapilmaz (yazma tx'leri ayrica denetler).
      await assertProjectActiveTx(db, job.projectId);
      const binding = await db.integrationBinding.findUnique({ where: { id: job.bindingId } });
      const ep = await db.integrationEndpoint.findUnique({ where: { id: job.endpointId } });
      const adapter = adapters[ep?.kind];
      if (!binding || !ep || !adapter)
        throw Object.assign(new Error('Bağlama ya da uç yok.'), { code: 'INTEGRATION_CONFIG', permanent: true });
      const credential = openCredential(ep);
      if (ep.secretEnc && !credential)
        throw Object.assign(new Error('Kimlik bilgisi bu uç için çözülemedi.'), {
          code: 'INTEGRATION_CREDENTIAL_UNREADABLE',
        });
      if (job.linkId) {
        link = await db.externalLink.findUnique({ where: { id: job.linkId } });
        if (!link) throw Object.assign(new Error('Dış bağlantı kaldırıldı.'), { code: 'NOT_FOUND', permanent: true });
      }
      if (job.kind !== 'pull_status' && !pushes(binding) && job.kind !== 'verify_link')
        throw Object.assign(new Error('Bağlama dışarı gönderime kapalı.'), {
          code: 'INTEGRATION_DIRECTION',
          permanent: true,
        });
      if (job.kind === 'pull_status' && !pulls(binding))
        throw Object.assign(new Error('Bağlama içeri çekmeye kapalı (yalnız gönderim).'), {
          code: 'INTEGRATION_DIRECTION',
          permanent: true,
        });
      const handler = HANDLERS[job.kind];
      if (!handler) throw Object.assign(new Error('Bilinmeyen iş.'), { code: 'INTEGRATION_CONFIG', permanent: true });
      const setPayload = async (payload) => {
        const updated = await db.integrationJob.updateMany({
          where: { id: job.id, status: 'running', lockedUntil: lease.until },
          data: { payload },
        });
        if (updated.count !== 1) throw leaseLost();
        job.payload = payload;
      };
      const result = await handler(db, { job, link, binding, ep, adapter, credential, renew, holdsLease, setPayload });
      const n = await db.integrationJob.updateMany({
        where: { id: job.id, status: 'running', lockedUntil: lease.until },
        data: {
          status: 'done',
          attempts: job.attempts + 1,
          lockedUntil: null,
          doneAt: new Date(),
          lastError: null,
          lastErrorCode: null,
          payload: { ...(job.payload || {}), result },
        },
      });
      if (n.count !== 1) lost();
      else out.done += 1;
    } catch (e) {
      if (e?.code === 'LEASE_LOST') {
        lost();
        logger.warn('integration.job_lease_lost', { id: job.id, kind: job.kind });
        continue;
      }
      const attempts = job.attempts + 1;
      // Arsivlenen projenin isi olmez: beklemeye doner (neden lastErrorCode'da), arsivden cikinca islenir.
      // Deneme sayisi yine artar: dis kayit olustuysa sonraki deneme isaretle benimser.
      const dead = e?.code !== PROJECT_ARCHIVED && (Boolean(e?.permanent) || attempts >= max);
      const code = typeof e?.code === 'string' ? e.code : 'ERROR';
      const message = `${String(e?.message || e).slice(0, 300)}${e?.remoteMessage ? ` (${e.remoteMessage})` : ''}`;
      const n = await db.integrationJob.updateMany({
        where: { id: job.id, status: 'running', lockedUntil: lease.until },
        data: {
          status: dead ? 'dead' : 'pending',
          attempts,
          lockedUntil: null,
          lastError: message,
          lastErrorCode: code,
          nextAttemptAt: new Date(now.getTime() + backoffMs(attempts)),
        },
      });
      if (n.count !== 1) {
        lost();
        continue;
      }
      if (link) {
        const data = { lastError: message, lastErrorCode: code };
        if (dead && ['create_work_package', 'verify_link'].includes(job.kind)) data.state = 'error';
        if (dead && job.kind === 'post_comment') {
          // Olu yorum isi ayni surum icin yeniden kuyruga girmez (yeniden deneme firtinasi yok):
          // surum bagda islenmis sayilir; dis kayit yoksa bag 'missing'.
          const tv = Number(job.payload?.toVersion);
          if (Number.isInteger(tv)) data.syncedVersion = Math.max(tv, link.syncedVersion ?? 0);
          if (code === 'EXTERNAL_NOT_FOUND') data.state = 'missing';
        }
        await db.externalLink.update({ where: { id: link.id }, data }).catch(() => {});
      }
      if (dead) out.dead += 1;
      else out.failed += 1;
      logger.warn('integration.job_failed', { id: job.id, kind: job.kind, attempts, dead, code });
    }
  }
  return out;
}

/** Periyodik cekme + "icerik degisti" yorum isleri (yinelenmez). */
export async function scheduleIntegrationWork(db = createPrismaClient(), { now = new Date() } = {}) {
  if (integrationsDisabled()) return { pulls: 0, comments: 0 };
  const bindings = await db.integrationBinding.findMany({
    where: { isActive: true, endpoint: { isActive: true } },
  });
  // Arsivdeki projede cekme / yorum isi kuyruga ALINMAZ (salt okunur; arsivden cikinca devam).
  const bindingProjects = bindings.map((b) => b.projectId);
  const active = new Set(await activeProjectIds(db, bindingProjects));
  let pullCount = 0;
  for (const b of bindings) {
    if (!pulls(b) || !active.has(b.projectId)) continue;
    if (b.lastPulledAt && now.getTime() - b.lastPulledAt.getTime() < pullIntervalMs(b)) continue;
    const hasLinks = await db.externalLink.count({ where: { bindingId: b.id, externalId: { not: '' } } });
    if (!hasLinks) continue;
    const pending = await db.integrationJob.count({
      where: { bindingId: b.id, kind: 'pull_status', status: { in: ['pending', 'running'] } },
    });
    if (pending) continue;
    await enqueueJobTx(db, { projectId: b.projectId, endpointId: b.endpointId, bindingId: b.id, kind: 'pull_status' });
    pullCount += 1;
  }
  const due = await db.$queryRaw`
    SELECT l.id, l."projectId", l."endpointId", l."bindingId", l."entityType", l."entityId", l."syncedVersion", r.version
    FROM "ExternalLink" l
    JOIN "IntegrationBinding" b ON b.id = l."bindingId"
    JOIN "IntegrationEndpoint" e ON e.id = l."endpointId"
    JOIN "Requirement" r ON r.id = l."entityId" AND r."projectId" = l."projectId"
    WHERE l."entityType" = 'requirement' AND l.state = 'linked' AND l."externalId" <> ''
      AND b."isActive" AND e."isActive" AND b.direction IN ('push', 'both')
      AND ${activeProjectSql('l."projectId"')}
      AND COALESCE((b.mapping ->> 'commentOnChange')::boolean, false)
      AND r."deletedAt" IS NULL AND l."syncedVersion" IS NOT NULL AND r.version > l."syncedVersion"
      AND NOT EXISTS (SELECT 1 FROM "IntegrationJob" j
        WHERE j."linkId" = l.id AND j.kind = 'post_comment' AND j.status IN ('pending', 'running'))
      -- Ayni (ya da daha yeni) surum icin olu yorum isi varsa yeniden kuyruga alinmaz.
      AND NOT EXISTS (SELECT 1 FROM "IntegrationJob" j
        WHERE j."linkId" = l.id AND j.kind = 'post_comment' AND j.status = 'dead'
          AND CASE WHEN (j.payload ->> 'toVersion') ~ '^[0-9]{1,9}$'
            THEN (j.payload ->> 'toVersion')::int END >= r.version)
    LIMIT 200`;
  for (const l of due)
    await enqueueJobTx(db, {
      projectId: l.projectId,
      endpointId: l.endpointId,
      bindingId: l.bindingId,
      linkId: l.id,
      kind: 'post_comment',
      entityType: l.entityType,
      entityId: l.entityId,
      payload: { fromVersion: l.syncedVersion, toVersion: l.version },
    });
  return { pulls: pullCount, comments: due.length };
}

/** Arka plan gorevi (mailer.startBackgroundLoop tasks). Uc yoksa hicbir sey yapmaz. */
export async function runIntegrationSync(db = createPrismaClient(), opts = {}) {
  if (integrationsDisabled()) return { skipped: 'disabled' };
  const any = await db.integrationEndpoint.count({ where: { isActive: true } });
  if (!any) return { skipped: 'no_endpoints' };
  const scheduled = await scheduleIntegrationWork(db, opts);
  const processed = await processIntegrationJobs(db, opts);
  return { scheduled, processed };
}
