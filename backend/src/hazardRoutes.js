// ============================================================================
//  hazardRoutes.js — Adim 10 (IP-9.7, 09 SK-5: "Emniyet kritik projelerimiz de
//  oluyor"): tehlike / risk modulu API'si (sozlesme 17).
//
//    Ayar       GET/PUT /hazard-settings, POST /hazard-settings/enable|disable,
//               GET /hazard-settings/check
//    Tehlike    GET/POST /hazards, GET/PATCH/DELETE /hazards/:id, POST /hazards/:id/restore
//    Degerlend. GET/POST /hazards/:id/assessments
//    Bag        POST /hazards/:id/links, POST /hazards/:id/links/remove
//    Kabul      POST /hazards/:id/accept
//    Etki       GET /hazards/:id/impact
//    Rapor      GET /hazard-reports/matrix, GET /hazard-reports/coverage,
//               GET /hazard-log/export?format=xlsx|docx
//
//  Ilkeler: modul proje bazinda acilir (varsayilan KAPALI; kapaliyken bu uclar
//  409 HAZARDS_DISABLED doner ve baska hicbir yol davranis degistirmez). Tehlike
//  kodu HZ-NNN degismez, yeniden kullanilmaz (UsedIdentifier kind `hazardCode`).
//  Degerlendirme ve kabul kayitlari append-only (DB tetikleyicisi). Onlemin
//  dogrulanmasi bagli gereksinimin dogrulama hukmunden TURETILIR. Tehlikenin etiketi
//  baglarinin en yuksegine cikar ve dusmez (DB). Her yazma denetim satiriyla ayni
//  transaction'da, proje kilidi altinda.
//  Izin: okuma = herhangi bir gereksinim bileseninde `read`; yazma = `manage_hazards`
//  (bir kez turetilir, systemRoles.js) ya da proje lideri; ayar = proje lideri ya da
//  `manage_data_model`; kabul = risk sinifinin `acceptanceRoles` proje rolleri (bos ise
//  `manage_hazards`).
// ============================================================================
import express from 'express';
import {
  prisma,
  bad,
  wrap,
  projectTx,
  actorOf,
  audit,
  auditValue,
  authorNameOf,
  reasonOf,
  isProjectLead,
  safeFileName,
} from './chainCommon.js';
import { userPermissions, permits, allowedTypes } from './permissions.js';
import { HAZARD_PERMISSION_KEY } from './systemRoles.js';
import { nextSeq, projectMembers } from './reviewCommon.js';
import { insertUsedIdentifiers } from './idGen.js';
import { assertClearance } from './access.js';
import { isValidClearanceLevel } from './constants.js';
import { notify } from './notifications.js';
import { verifySignature } from './signature.js';
import { createLdapSettingsService } from './ldapSettings.js';
import { normalizeReason, isMeaningfulReason } from './reason.js';
import { cleanRichText } from './sanitize.js';
import { prepareRichText } from './richRefs.js';
import { computeImpact } from './impactEngine.js';
import { parseOpts, writeImpactExport } from './impactRoutes.js';
import { buildTablesDocx } from './docxTables.js';
import { XlsxStreamWriter, XLSX_STYLE } from './xlsxStream.js';
import { localDay } from './localTime.js';
import { defaultHazardSettings, RECOMMENDED_PROFILES } from './hazardProfiles.js';
import { hazardProjectOf } from './hazardQueries.js';
import { hazardEndpointAuditValue } from './hazardAuditScope.js';
import { mountHazardEvidence } from './hazardEvidence.js';
import { mountHazardFmea } from './hazardFmea.js';
import {
  canReadHazards,
  findReadableHazardEndpoint,
  hazardLevel,
  hazardLinkFilter,
  hazardTrashPage,
  visibleHazardEndpoints,
  visibleHazardLinks,
  withHazardManager,
} from './hazardScope.js';
import {
  HAZARD_STATUSES,
  HAZARD_TRANSITIONS,
  HAZARD_LOCKED_STATUSES,
  HAZARD_LINK_KINDS,
  HAZARD_LINK_ENTITY_TYPES,
  ASSESSMENT_KINDS,
  HAZARD_LIMITS,
  normalizeHazardSettings,
  effectiveHazardSettings,
  riskOf,
  classOf,
  linkVerification,
  mitigationVerification,
  isSafetyRequirement,
  safetyCriteriaConfigured,
  removedInUse,
  hazardCode,
  normTextList,
} from './hazards.js';
import { MARKS, markText } from './markLabels.js';

const ldapSettings = createLdapSettingsService(prisma);
const CODE_KIND = 'hazardCode';
const REQ_STATUS_SELECT = { id: true, text_id: true, title: true, type: true, status: true, attributes: true };

// ---------------------------------------------------------------------------
//  Yardimcilar
// ---------------------------------------------------------------------------
async function nextHazardCode(tx, pid) {
  for (let i = 0; i < 1000; i++) {
    const code = hazardCode(await nextSeq(tx, pid, 'hazard'));
    const used =
      await tx.$queryRaw`SELECT 1 FROM "UsedIdentifier" WHERE "projectId" = ${pid} AND kind = ${CODE_KIND} AND value = ${code}`;
    if (used.length) continue;
    await insertUsedIdentifiers(tx, pid, CODE_KIND, [code]);
    return code;
  }
  throw bad('Tehlike kodu üretilemedi.', 500);
}

async function projectOf(pid) {
  const p = await hazardProjectOf(prisma, pid);
  if (!p) throw bad('Proje bulunamadı.', 404, 'NOT_FOUND');
  return p;
}
async function enabledProject(pid) {
  const p = await projectOf(pid);
  if (!p.hazardsEnabled)
    throw bad('Tehlike / risk modülü bu projede kapalı.', 409, 'HAZARDS_DISABLED', { enabled: false });
  return p;
}
async function assertRead(req) {
  const perms = await userPermissions(prisma, req);
  if (!canReadHazards(perms, isProjectLead(req)))
    throw bad('Tehlike kayıtlarını okuma yetkiniz yok.', 403, 'PERMISSION_DENIED');
  return perms;
}
async function canManage(req) {
  if (isProjectLead(req)) return true;
  return permits(await userPermissions(prisma, req), HAZARD_PERMISSION_KEY);
}
async function assertManage(req) {
  if (!(await canManage(req)))
    throw bad('Tehlike kaydı oluşturma / değiştirme yetkiniz yok (manage_hazards).', 403, 'PERMISSION_DENIED');
}
async function canConfigure(req) {
  if (isProjectLead(req)) return true;
  return permits(await userPermissions(prisma, req), 'manage_data_model');
}
async function assertConfigure(req) {
  if (!(await canConfigure(req)))
    throw bad('Tehlike modülü ayarlarını yalnız Proje Yürütücüsü değiştirebilir.', 403, 'PERMISSION_DENIED');
}

function optText(v, label, max) {
  if (v === undefined) return undefined;
  if (v === null) return '';
  if (typeof v !== 'string') throw bad(`${label} metin olmalı.`, 400, 'INVALID_FIELD', { field: label });
  const t = v.trim();
  if (t.length > max) throw bad(`${label} en fazla ${max} karakter.`, 400, 'INVALID_FIELD', { field: label });
  return t;
}
function optClearance(v, { min = 1 } = {}) {
  if (v === undefined) return undefined;
  const lvl = Number(v);
  if (!isValidClearanceLevel(lvl)) throw bad('clearanceLevel 1-5 arasında olmalı.', 400, 'INVALID_CLEARANCE');
  if (lvl < min) throw bad('Gizlilik seviyesi düşürülemez.', 400, 'CLEARANCE_DOWNGRADE');
  assertClearance(lvl);
  return lvl;
}
const versionConflict = (cur) =>
  Object.assign(bad('Kayıt başka biri tarafından değiştirildi.', 409, 'VERSION_CONFLICT'), { currentVersion: cur });
const optReason = (b) =>
  typeof b?.reason === 'string' && b.reason.trim() ? { reason: b.reason.trim().slice(0, 500) } : {};

async function memberId(pid, id, code = 'INVALID_OWNER') {
  const m = await prisma.projectMember.findFirst({ where: { projectId: pid, userId: String(id) } });
  if (!m) throw bad('Kişi projenin üyesi olmalı.', 400, code);
  return m.userId;
}
function safetyLevelOf(settings, v) {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  if (!settings.safetyLevels.some((s) => s.key === v))
    throw bad('Emniyet seviyesi tanımlı listede yok.', 400, 'INVALID_SAFETY_LEVEL', {
      allowed: settings.safetyLevels.map((s) => s.key),
    });
  return v;
}

async function richDescription(req, pid, html, { previous = '', clearanceLevel = 1 } = {}) {
  return prepareRichText(prisma, pid, cleanRichText(String(html ?? '').trim()), {
    previousHtml: previous,
    perms: await userPermissions(prisma, req),
    clearanceLevel,
  });
}

async function loadHazard(db, pid, id) {
  const h = await db.hazard.findFirst({ where: { id: String(id), projectId: pid }, include: { links: true } });
  if (!h) throw bad('Tehlike kaydı bulunamadı.', 404, 'NOT_FOUND');
  return h;
}

const riskView = (settings, sev, prob, cls) => {
  if (!sev || !prob) return null;
  const s = settings.matrix.severities.find((x) => x.key === sev);
  const p = settings.matrix.probabilities.find((x) => x.key === prob);
  const c = classOf(settings, cls);
  const current = s && p ? riskOf(settings, sev, prob).riskClass.key : null;
  return {
    severity: sev,
    severityLabel: s?.label ?? sev,
    probability: prob,
    probabilityLabel: p?.label ?? prob,
    riskClass: cls,
    riskClassLabel: c?.label ?? cls,
    acceptability: c?.acceptability ?? null,
    // Matris degistiyse saklanan sinif guncel matrisle tutmayabilir (yeniden degerlendirme onerilir).
    matrixStale: current !== cls,
  };
};

/** Uses actual mitigation verdicts for the write gate, including those outside a viewer's component scope. */
async function verificationOfHazard(db, pid, h) {
  const ids = h.links
    .filter((l) => l.projectId === pid && l.kind === 'mitigation' && l.entityType === 'requirement')
    .map((l) => l.entityId);
  const reqs = ids.length
    ? await db.requirement.findMany({ where: { projectId: pid, id: { in: ids } }, select: { id: true, status: true } })
    : [];
  const byId = new Map(reqs.map((r) => [r.id, r]));
  const states = ids.map((id) => linkVerification(byId.get(id) || null));
  return { state: mitigationVerification(states), mitigations: states.filter((s) => s !== 'missing').length };
}

function visibleVerification({ visible, partial }) {
  const states = visible
    .filter(({ link }) => link.kind === 'mitigation' && link.entityType === 'requirement')
    .map(({ row }) => linkVerification(row.deletedAt ? null : row));
  return {
    state: partial ? 'restricted' : mitigationVerification(states),
    mitigations: states.filter((state) => state !== 'missing').length,
  };
}

function summaryView(h, settings, verification, names) {
  return {
    id: h.id,
    code: h.code,
    title: h.title,
    status: h.status,
    phase: h.phase,
    category: h.category,
    safetyLevel: h.safetyLevel,
    ownerId: h.ownerId,
    ownerName: h.ownerId ? (names.get(h.ownerId) ?? null) : null,
    initial: riskView(settings, h.initialSeverity, h.initialProbability, h.initialRiskClass),
    residual: riskView(settings, h.residualSeverity, h.residualProbability, h.residualRiskClass),
    acceptanceId: h.acceptanceId,
    mitigations: verification.mitigations,
    mitigationVerification: verification.state,
    clearanceLevel: h.clearanceLevel,
    version: h.version,
    createdBy: h.createdBy,
    createdByName: h.createdByName,
    closedAt: h.closedAt,
    createdAt: h.createdAt,
    updatedAt: h.updatedAt,
  };
}

async function userNames(ids, db = prisma) {
  const list = [...new Set(ids.filter(Boolean))];
  if (!list.length) return new Map();
  const rows = await db.user.findMany({
    where: { id: { in: list } },
    select: { id: true, name: true, username: true },
  });
  return new Map(rows.map((u) => [u.id, (u.name || '').trim() || u.username]));
}

const assessmentView = (a) => ({
  id: a.id,
  seq: a.seq,
  kind: a.kind,
  severity: a.severity,
  severityLabel: a.severityLabel,
  probability: a.probability,
  probabilityLabel: a.probabilityLabel,
  riskClass: a.riskClass,
  riskClassLabel: a.riskClassLabel,
  acceptability: a.acceptability,
  settingsVersion: a.settingsVersion,
  rationale: a.rationale,
  assessedBy: a.assessedBy,
  assessedByName: a.assessedByName,
  clearanceLevel: a.clearanceLevel,
  createdAt: a.createdAt,
});
const acceptanceView = (a, currentId) => ({
  id: a.id,
  assessmentId: a.assessmentId,
  riskClass: a.riskClass,
  riskClassLabel: a.riskClassLabel,
  rationale: a.rationale,
  acceptedBy: a.acceptedBy,
  acceptedByName: a.acceptedByName,
  roleKey: a.roleKey,
  signed: a.signed,
  signedAt: a.signedAt,
  current: a.id === currentId,
  createdAt: a.createdAt,
});

/** Kabul yetkisi (saf): sinifin rolleri ya da manage_hazards; dort goz. */
function acceptanceCheck(req, project, h, cls, residual, manage) {
  const settings = project.settings;
  const role = req.projectAccess?.roleKey ?? null;
  const me = actorOf(req);
  const unmet = [];
  if (h.status !== 'controlled') unmet.push('status');
  if (!residual) unmet.push('residualAssessment');
  if (!cls) unmet.push('matrixStale');
  else if (cls.acceptability === 'unacceptable') unmet.push('unacceptable');
  const authorized = cls ? (cls.acceptanceRoles.length ? cls.acceptanceRoles.includes(role) : manage) : false;
  const fourEyes = project.requireFourEyes || settings.acceptance.fourEyes;
  const conflicted = fourEyes && (h.ownerId === me || residual?.assessedBy === me);
  return { unmet, authorized, fourEyes, conflicted, roles: cls?.acceptanceRoles ?? [] };
}

/** Elle gecis kosullari. */
function transitionUnmet(h, to, ctx) {
  const unmet = [];
  if (to === 'controlled') {
    if (!h.residualAssessmentId) unmet.push('residualAssessment');
    if (!ctx.verification.mitigations) unmet.push('mitigation');
  }
  if (to === 'closed') {
    if (ctx.verification.state !== 'verified') unmet.push('mitigationsVerified');
    if (h.status === 'controlled') {
      const cls = classOf(ctx.settings, h.residualRiskClass);
      if (!cls || cls.acceptability !== 'acceptable') unmet.push('acceptance');
    }
  }
  return unmet;
}

async function detailView(req, pid, project, h, { db = prisma, perms, manage } = {}) {
  perms ??= await userPermissions(db, req);
  const [assessments, acceptances, items] = await Promise.all([
    db.hazardAssessment.findMany({ where: { hazardId: h.id, projectId: pid }, orderBy: { seq: 'asc' } }),
    db.hazardAcceptance.findMany({ where: { hazardId: h.id, projectId: pid }, orderBy: { createdAt: 'asc' } }),
    visibleHazardEndpoints(db, pid, perms, h.links),
  ]);
  const names = await userNames([h.ownerId], db);
  const settings = project.settings;
  const scoped = visibleHazardLinks(pid, h.links, items);
  const links = scoped.visible
    .sort((a, b) => a.link.createdAt - b.link.createdAt)
    .map(({ link: l, row }) => {
      const base = { id: l.id, entityType: l.entityType, entityId: l.entityId, kind: l.kind, rationale: l.rationale };
      if (row.deletedAt) return { ...base, missing: true, verification: 'missing' };
      const verification = l.entityType === 'requirement' ? linkVerification(row) : null;
      return {
        ...base,
        code: row.text_id,
        title: row.title,
        type: row.type,
        ...(l.entityType === 'requirement'
          ? { status: row.status, verification, safetyRequirement: isSafetyRequirement(settings, row) }
          : { verificationStatus: row.verificationStatus }),
      };
    });
  const residual = assessments.find((a) => a.id === h.residualAssessmentId) || null;
  const cls = residual ? classOf(settings, h.residualRiskClass) : null;
  manage ??= await canManage(req);
  const acc = acceptanceCheck(req, project, h, cls, residual, manage);
  const verification = visibleVerification(scoped);
  const allowed = (HAZARD_TRANSITIONS[h.status] || []).map((to) => ({
    to,
    requiresReason: to === 'obsolete' || (to === 'open' && h.status !== 'draft'),
    unmet: transitionUnmet(h, to, { settings, verification }).filter(
      (reason) => !scoped.partial || !['mitigation', 'mitigationsVerified'].includes(reason),
    ),
    ...(scoped.partial && ['controlled', 'closed'].includes(to) ? { conditionsLimited: true } : {}),
  }));
  return {
    ...summaryView(h, settings, verification, names),
    description: h.description,
    causes: h.causes,
    effects: h.effects,
    locked: HAZARD_LOCKED_STATUSES.has(h.status),
    links,
    ...(scoped.partial ? { linksPartial: true } : {}),
    assessments: assessments.map(assessmentView),
    acceptances: acceptances.map((a) => acceptanceView(a, h.acceptanceId)),
    transitions: allowed,
    acceptance: {
      required: Boolean(cls && cls.acceptability === 'requires_acceptance'),
      possible: !acc.unmet.length,
      unmet: acc.unmet,
      roles: acc.roles,
      canAccept: !acc.unmet.length && acc.authorized && !acc.conflicted,
      fourEyes: acc.fourEyes,
      requiresSignature: project.settings.acceptance.requireSignature || project.requireSignature,
    },
    canEdit: manage,
  };
}

/** Kullanimdaki matris / seviye anahtarlari (ayar degisikligi denetimi). */
async function usedKeys(db, pid) {
  const [hz, as] = await Promise.all([
    db.$queryRaw`SELECT DISTINCT "safetyLevel" AS sl FROM "Hazard" WHERE "projectId" = ${pid} AND "deletedAt" IS NULL AND "safetyLevel" IS NOT NULL`,
    db.$queryRaw`SELECT DISTINCT h.s, h.p, h.c FROM (
        SELECT "initialSeverity" AS s, "initialProbability" AS p, "initialRiskClass" AS c FROM "Hazard"
         WHERE "projectId" = ${pid} AND "deletedAt" IS NULL AND "initialSeverity" IS NOT NULL
        UNION SELECT "residualSeverity", "residualProbability", "residualRiskClass" FROM "Hazard"
         WHERE "projectId" = ${pid} AND "deletedAt" IS NULL AND "residualSeverity" IS NOT NULL) h`,
  ]);
  return {
    severities: new Set(as.map((x) => x.s)),
    probabilities: new Set(as.map((x) => x.p)),
    classes: new Set(as.map((x) => x.c)),
    safetyLevels: new Set(hz.map((x) => x.sl)),
  };
}

function settingsResponse(p, extra = {}) {
  return {
    enabled: p.hazardsEnabled,
    isDefault: !p.hazardSettings,
    version: p.hazardSettingsVersion,
    profile: p.profile,
    recommended: RECOMMENDED_PROFILES.includes(p.profile),
    settings: p.settings,
    defaults: defaultHazardSettings(p.profile),
    statuses: HAZARD_STATUSES,
    transitions: HAZARD_TRANSITIONS,
    linkKinds: HAZARD_LINK_KINDS,
    ...extra,
  };
}

/** Rapor/disa aktarma icin tum (gorunur) tehlikeler + bagli ogeler. */
async function loadAll(pid, perms, where = {}) {
  const rows = await prisma.hazard.findMany({
    where: { projectId: pid, ...where },
    orderBy: { code: 'asc' },
    take: 5000,
    include: { links: true },
  });
  const items = await visibleHazardEndpoints(
    prisma,
    pid,
    perms,
    rows.flatMap((h) => h.links),
  );
  return { rows, items };
}

function matrixCounts(settings, rows) {
  const blank = () => Object.fromEntries(Object.keys(settings.matrix.cells).map((k) => [k, 0]));
  const out = {
    initial: { cells: blank(), byClass: {}, unassessed: 0, offMatrix: 0 },
    residual: { cells: blank(), byClass: {}, unassessed: 0, offMatrix: 0 },
  };
  for (const c of settings.matrix.classes) {
    out.initial.byClass[c.key] = 0;
    out.residual.byClass[c.key] = 0;
  }
  for (const h of rows) {
    const w = h.n ?? 1;
    for (const [kind, s, p, c] of [
      ['initial', h.initialSeverity, h.initialProbability, h.initialRiskClass],
      ['residual', h.residualSeverity, h.residualProbability, h.residualRiskClass],
    ]) {
      const t = out[kind];
      if (!s || !p) {
        t.unassessed += w;
        continue;
      }
      const k = `${s}|${p}`;
      if (k in t.cells) t.cells[k] += w;
      else t.offMatrix += w;
      if (c in t.byClass) t.byClass[c] += w;
    }
  }
  return out;
}

async function coverageReport(req, pid, project) {
  const perms = await userPermissions(prisma, req);
  const settings = project.settings;
  const { rows, items } = await loadAll(pid, perms, { status: { not: 'obsolete' } });
  const withoutMitigation = [];
  const unverified = [];
  const incomplete = [];
  const mitigated = new Set();
  for (const h of rows) {
    const scoped = visibleHazardLinks(pid, h.links, items);
    const mit = scoped.visible.filter(({ link }) => link.kind === 'mitigation' && link.entityType === 'requirement');
    for (const { row } of mit) if (!row.deletedAt) mitigated.add(row.id);
    const v = visibleVerification(scoped);
    const head = {
      hazardId: h.id,
      code: h.code,
      title: h.title,
      status: h.status,
      residualRiskClass: h.residualRiskClass,
    };
    if (scoped.partial) incomplete.push(head);
    else if (!v.mitigations) withoutMitigation.push(head);
    else if (v.state !== 'verified')
      unverified.push({
        ...head,
        mitigationVerification: v.state,
        mitigations: mit.map(({ row }) =>
          row.deletedAt
            ? { entityId: row.id, verification: 'missing' }
            : {
                entityId: row.id,
                code: row.text_id,
                title: row.title,
                status: row.status,
                verification: linkVerification(row),
              },
        ),
      });
  }
  const configured = safetyCriteriaConfigured(settings);
  const orphanSafety = [];
  const notSafety = [];
  if (configured) {
    const reqs = await prisma.requirement.findMany({
      where: { projectId: pid, type: { in: allowedTypes(perms, 'read', 'requirement') } },
      select: REQ_STATUS_SELECT,
      orderBy: { text_id: 'asc' },
      take: 50000,
    });
    for (const r of reqs) {
      const safety = isSafetyRequirement(settings, r);
      if (safety && !mitigated.has(r.id))
        orphanSafety.push({ id: r.id, code: r.text_id, title: r.title, type: r.type, status: r.status });
      if (!safety && mitigated.has(r.id))
        notSafety.push({ id: r.id, code: r.text_id, title: r.title, type: r.type, status: r.status });
    }
  }
  return {
    safetyCriteria: {
      configured,
      types: settings.safetyRequirementTypes,
      attribute: settings.safetyRequirementAttribute,
    },
    totals: {
      hazards: rows.length,
      withoutMitigation: withoutMitigation.length,
      unverifiedMitigations: unverified.length,
      safetyRequirementsWithoutHazard: orphanSafety.length,
      mitigationsNotSafetyRequirement: notSafety.length,
    },
    hazardsWithoutMitigation: withoutMitigation,
    unverifiedMitigations: unverified,
    ...(incomplete.length ? { incompleteHazards: incomplete } : {}),
    safetyRequirementsWithoutHazard: orphanSafety,
    mitigationsNotSafetyRequirement: notSafety,
  };
}

// ---------------------------------------------------------------------------
//  Tehlike kutugu disa aktarma
// ---------------------------------------------------------------------------
const fmtDate = (d) => (d ? localDay(d) : '');
const riskText = (r) => (r ? `${r.severityLabel} / ${r.probabilityLabel} → ${r.riskClassLabel}` : '');
const STATUS_TR = {
  draft: 'Taslak',
  open: 'Açık',
  controlled: 'Kontrol altında',
  accepted: 'Kalıntı risk kabul edildi',
  closed: 'Kapalı',
  obsolete: 'Geçersiz',
};
const VERIF_TR = {
  none: 'Önlem yok',
  pending: 'Doğrulanmadı',
  partial: 'Kısmen doğrulandı',
  verified: 'Doğrulandı',
  failed: 'Başarısız',
  missing: 'Çöp kutusunda',
  restricted: 'Sınırlı görünüm',
};

async function hazardLogData(req, pid, project) {
  const perms = await userPermissions(prisma, req);
  const settings = project.settings;
  const { rows, items } = await loadAll(pid, perms);
  const accIds = rows.map((h) => h.acceptanceId).filter(Boolean);
  const accs = accIds.length ? await prisma.hazardAcceptance.findMany({ where: { id: { in: accIds } } }) : [];
  const accOf = new Map(accs.map((a) => [a.id, a]));
  const names = await userNames(rows.map((h) => h.ownerId));
  const list = rows.map((h) => {
    const scoped = visibleHazardLinks(pid, h.links, items);
    const s = summaryView(h, settings, visibleVerification(scoped), names);
    const mit = scoped.visible
      .filter(({ link }) => link.kind === 'mitigation' && link.entityType === 'requirement')
      .map(({ row }) =>
        row.deletedAt
          ? { code: '(çöp kutusunda)', title: '', verification: 'missing' }
          : { code: row.text_id, title: row.title, verification: linkVerification(row) },
      );
    return { ...s, causes: h.causes, effects: h.effects, mitigationList: mit, accepted: accOf.get(h.acceptanceId) };
  });
  const clearance = rows.reduce((m, h) => Math.max(m, h.clearanceLevel ?? 1), 1);
  return { list, clearance, counts: matrixCounts(settings, rows), settings };
}

function matrixGrid(settings, cells) {
  const header = ['Şiddet \\ Olasılık', ...settings.matrix.probabilities.map((p) => p.label)];
  const body = settings.matrix.severities.map((s) => [
    s.label,
    ...settings.matrix.probabilities.map((p) => {
      const k = `${s.key}|${p.key}`;
      const c = classOf(settings, settings.matrix.cells[k]);
      return `${cells[k] || 0} (${c?.label ?? ''})`;
    }),
  ]);
  return { header, body };
}

async function writeXlsx(res, data) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="Tehlike_Kutugu.xlsx"');
  const x = new XlsxStreamWriter(res, ['Tehlike Kütüğü', 'Önlemler', 'Risk Matrisi']);
  await x.start();
  await x.addSheet(
    'Tehlike Kütüğü',
    { widths: [10, 40, 18, 16, 16, 18, 40, 40, 12, 34, 34, 28, 18, 10], freezeHeader: true },
    async (s) => {
      await s.addRow(
        [
          'Kod',
          'Başlık',
          'Durum',
          'Aşama',
          'Kategori',
          'Sahip',
          'Nedenler',
          'Etkiler',
          'Emniyet seviyesi',
          'Başlangıç riski',
          'Kalıntı risk',
          'Kabul',
          'Önlem doğrulaması',
          'Gizlilik',
        ],
        XLSX_STYLE.HEADER_BLUE,
      );
      for (const h of data.list)
        await s.addRow([
          h.code,
          h.title,
          STATUS_TR[h.status] || h.status,
          h.phase,
          h.category,
          h.ownerName || '',
          (h.causes || []).join('\n'),
          (h.effects || []).join('\n'),
          h.safetyLevel || '',
          riskText(h.initial),
          riskText(h.residual),
          h.accepted
            ? `${h.accepted.acceptedByName} (${fmtDate(h.accepted.createdAt)})${h.accepted.signed ? ' — imzalı' : ''}`
            : '',
          VERIF_TR[h.mitigationVerification] || h.mitigationVerification,
          h.clearanceLevel,
        ]);
    },
  );
  await x.addSheet('Önlemler', { widths: [10, 16, 50, 20], freezeHeader: true }, async (s) => {
    await s.addRow(['Tehlike', 'Gereksinim', 'Başlık', 'Doğrulama'], XLSX_STYLE.HEADER_BLUE);
    for (const h of data.list)
      for (const m of h.mitigationList) await s.addRow([h.code, m.code, m.title, VERIF_TR[m.verification]]);
  });
  await x.addSheet('Risk Matrisi', { widths: [22, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18] }, async (s) => {
    for (const [title, kind] of [
      ['Başlangıç riski', 'initial'],
      ['Kalıntı risk', 'residual'],
    ]) {
      await s.addRow([title], XLSX_STYLE.TITLE);
      const g = matrixGrid(data.settings, data.counts[kind].cells);
      await s.addRow(g.header, XLSX_STYLE.HEADER_BLUE);
      for (const row of g.body) await s.addRow(row);
      await s.addRow([`Değerlendirilmemiş: ${data.counts[kind].unassessed}`]);
      await s.addRow([]);
    }
  });
  await x.finish();
}

function docxBuffer(data, projectName) {
  const grid = (kind) => {
    const g = matrixGrid(data.settings, data.counts[kind].cells);
    return {
      columns: g.header.map((h, i) => ({ head: h, width: i ? 2200 : 2800 })),
      rows: g.body,
    };
  };
  return buildTablesDocx({
    title: 'Tehlike Kütüğü',
    subtitle: projectName,
    info: [
      ['Tarih', localDay()],
      ['Tehlike sayısı', String(data.list.length)],
    ],
    tables: [
      {
        heading: 'Tehlikeler',
        columns: [
          { head: 'Kod', width: 1000 },
          { head: 'Başlık', width: 3000 },
          { head: 'Durum', width: 1600 },
          { head: 'Nedenler / Etkiler', width: 3200 },
          { head: 'Başlangıç riski', width: 2200 },
          { head: 'Kalıntı risk', width: 2200 },
          { head: 'Kabul', width: 1800 },
        ],
        rows: data.list.map((h) => [
          h.code,
          h.title,
          STATUS_TR[h.status] || h.status,
          [...(h.causes || []).map((c) => `Neden: ${c}`), ...(h.effects || []).map((e) => `Etki: ${e}`)].join('\n'),
          riskText(h.initial),
          riskText(h.residual),
          h.accepted ? `${h.accepted.acceptedByName} ${fmtDate(h.accepted.createdAt)}` : '',
        ]),
        emptyText: 'Tehlike kaydı yok.',
      },
      {
        heading: 'Önlemler ve doğrulama',
        columns: [
          { head: 'Tehlike', width: 1400 },
          { head: 'Gereksinim', width: 2400 },
          { head: 'Başlık', width: 8000 },
          { head: 'Doğrulama', width: 2600 },
        ],
        rows: data.list.flatMap((h) =>
          h.mitigationList.map((m) => [h.code, m.code, m.title, VERIF_TR[m.verification]]),
        ),
        emptyText: 'Önlem bağlantısı yok.',
      },
      { heading: 'Risk matrisi — başlangıç', ...grid('initial') },
      { heading: 'Risk matrisi — kalıntı', ...grid('residual') },
    ],
    marking: markText(MARKS.tr, data.clearance),
  });
}

// ===========================================================================
//  Rotalar
// ===========================================================================
export function hazardRouter() {
  const r = express.Router({ mergeParams: true });

  // ---- Ayarlar ---------------------------------------------------------------
  r.get(
    '/hazard-settings',
    wrap(async (req, res) => {
      await assertRead(req);
      const p = await projectOf(req.params.pid);
      res.set('Cache-Control', 'no-store').json(
        settingsResponse(p, {
          permissions: { canManage: await canManage(req), canConfigure: await canConfigure(req) },
        }),
      );
    }),
  );

  const toggle = (enable) =>
    wrap(async (req, res) => {
      await assertConfigure(req);
      const pid = req.params.pid;
      const reason = enable ? optReason(req.body).reason || null : reasonOf(req, 'Modülü kapatma gerekçesi');
      const out = await projectTx(pid, async (tx) => {
        const cur = await tx.project.findUnique({ where: { id: pid }, select: { hazardsEnabled: true } });
        if (cur.hazardsEnabled === enable)
          throw bad(enable ? 'Modül zaten açık.' : 'Modül zaten kapalı.', 409, 'HAZARDS_STATE', { enabled: enable });
        await tx.project.update({
          where: { id: pid },
          data: { hazardsEnabled: enable, hazardSettingsVersion: { increment: 1 } },
        });
        await audit(tx, pid, {
          action: enable ? 'HAZARDS_ENABLE' : 'HAZARDS_DISABLE',
          entityType: 'project',
          entityId: pid,
          actor: actorOf(req),
          ...(reason ? { reason } : {}),
          message: enable
            ? 'Tehlike / risk modülü açıldı.'
            : 'Tehlike / risk modülü kapatıldı (kayıtlar korunur, salt saklanır).',
        });
        return hazardProjectOf(tx, pid);
      });
      res.json(settingsResponse(out));
    });
  r.post('/hazard-settings/enable', toggle(true));
  r.post('/hazard-settings/disable', toggle(false));

  r.put(
    '/hazard-settings',
    wrap(async (req, res) => {
      await assertConfigure(req);
      const pid = req.params.pid;
      const b = req.body || {};
      const reason = reasonOf(req, 'Ayar değişikliği gerekçesi');
      const out = await projectTx(pid, async (tx) => {
        const p = await hazardProjectOf(tx, pid);
        if (Number.isInteger(b.expectedVersion) && b.expectedVersion !== p.hazardSettingsVersion)
          throw versionConflict(p.hazardSettingsVersion);
        let next;
        if (b.reset === true) next = normalizeHazardSettings(null, defaultHazardSettings(p.profile));
        else {
          if (!b.settings || typeof b.settings !== 'object' || Array.isArray(b.settings))
            throw bad('settings nesnesi ya da reset: true gerekli.', 400, 'INVALID_HAZARD_SETTINGS', {
              field: 'settings',
            });
          next = normalizeHazardSettings(b.settings, p.settings);
        }
        const removed = removedInUse(next, await usedKeys(tx, pid));
        const inUse = Object.values(removed).some((a) => a.length);
        if (inUse && b.force !== true)
          throw bad(
            'Kullanımdaki ölçek / sınıf / seviye anahtarları kaldırılıyor; force: true ile onaylayın (kayıtlar değişmez, yeniden değerlendirme gerekir).',
            409,
            'HAZARD_SETTINGS_IN_USE',
            { removed },
          );
        await tx.project.update({
          where: { id: pid },
          data: { hazardSettings: next, hazardSettingsVersion: { increment: 1 } },
        });
        await audit(tx, pid, {
          action: 'HAZARD_SETTINGS_UPDATE',
          entityType: 'project',
          entityId: pid,
          actor: actorOf(req),
          field: 'hazardSettings',
          oldValue: auditValue(p.settings),
          newValue: auditValue(next),
          reason,
          message: `Tehlike modülü ayarları güncellendi${inUse ? ' (kullanımdaki anahtarlar kaldırıldı — force)' : ''}.`,
        });
        return hazardProjectOf(tx, pid);
      });
      res.json(settingsResponse(out));
    }),
  );

  r.get(
    '/hazard-settings/check',
    wrap(async (req, res) => {
      await assertRead(req);
      const pid = req.params.pid;
      const p = await enabledProject(pid);
      const rows = await prisma.hazard.findMany({ where: { projectId: pid }, orderBy: { code: 'asc' }, take: 5000 });
      const issues = [];
      for (const h of rows) {
        for (const [kind, s, pr, c] of [
          ['initial', h.initialSeverity, h.initialProbability, h.initialRiskClass],
          ['residual', h.residualSeverity, h.residualProbability, h.residualRiskClass],
        ]) {
          if (!s) continue;
          const v = riskView(p.settings, s, pr, c);
          if (v.matrixStale) issues.push({ hazardId: h.id, code: h.code, kind, problem: 'MATRIX_STALE', stored: c });
        }
        if (h.safetyLevel && !p.settings.safetyLevels.some((x) => x.key === h.safetyLevel))
          issues.push({ hazardId: h.id, code: h.code, kind: 'safetyLevel', problem: 'UNKNOWN_SAFETY_LEVEL' });
      }
      res.set('Cache-Control', 'no-store').json({ version: p.hazardSettingsVersion, ok: !issues.length, issues });
    }),
  );

  // ---- Raporlar (/:id rotalarindan once) -------------------------------------
  r.get(
    '/hazard-reports/metrics',
    wrap(async (req, res) => {
      await assertRead(req);
      const pid = req.params.pid;
      await enabledProject(pid);
      const groups = await prisma.hazard.groupBy({
        by: ['status', 'residualRiskClass'],
        where: {
          projectId: pid,
          project: { hazardsEnabled: true },
          deletedAt: null,
          clearanceLevel: { lte: hazardLevel() },
        },
        _count: { _all: true },
      });
      const byStatus = Object.fromEntries(HAZARD_STATUSES.map((status) => [status, 0]));
      let total = 0;
      let residualAssessed = 0;
      for (const group of groups) {
        const count = group._count._all;
        total += count;
        if (Object.hasOwn(byStatus, group.status)) byStatus[group.status] += count;
        if (group.residualRiskClass) residualAssessed += count;
      }
      res.set('Cache-Control', 'no-store').json({ total, byStatus, residualAssessed });
    }),
  );
  r.get(
    '/hazard-reports/matrix',
    wrap(async (req, res) => {
      await assertRead(req);
      const pid = req.params.pid;
      const p = await enabledProject(pid);
      const where = { projectId: pid };
      if (req.query.includeObsolete !== '1') where.status = { not: 'obsolete' };
      // Sayimlar yalniz grup sayilari: kisa bir satir kumesi (hucre / sinif kombinasyonlari), tehlike
      // sayisindan bagimsiz; `take` kullanilsaydi sayimlar yanlis olurdu (T2-E, belge 25 aday 3).
      const rows = (
        await prisma.hazard.groupBy({
          by: [
            'initialSeverity',
            'initialProbability',
            'initialRiskClass',
            'residualSeverity',
            'residualProbability',
            'residualRiskClass',
          ],
          where,
          _count: { _all: true },
        })
      ).map(({ _count, ...g }) => ({ ...g, n: _count._all }));
      const counts = matrixCounts(p.settings, rows);
      res.set('Cache-Control', 'no-store').json({
        severities: p.settings.matrix.severities,
        probabilities: p.settings.matrix.probabilities,
        classes: p.settings.matrix.classes,
        cellClasses: p.settings.matrix.cells,
        total: rows.reduce((m, h) => m + h.n, 0),
        ...counts,
      });
    }),
  );
  r.get(
    '/hazard-reports/coverage',
    wrap(async (req, res) => {
      await assertRead(req);
      const pid = req.params.pid;
      const p = await enabledProject(pid);
      res.set('Cache-Control', 'no-store').json(await coverageReport(req, pid, p));
    }),
  );
  r.get(
    '/hazard-log/export',
    wrap(async (req, res) => {
      await assertRead(req);
      const pid = req.params.pid;
      const p = await enabledProject(pid);
      const format = String(req.query.format || 'xlsx');
      if (!['xlsx', 'docx'].includes(format)) throw bad('format xlsx | docx olmalı.', 400, 'INVALID_FORMAT');
      const data = await hazardLogData(req, pid, p);
      const project = await prisma.project.findUnique({ where: { id: pid }, select: { name: true } });
      await prisma.$transaction(async (tx) =>
        audit(tx, pid, {
          action: 'EXPORT',
          entityType: 'hazard-log',
          entityId: pid,
          actor: actorOf(req),
          field: `hazard-log-${format}`,
          clearanceLevel: data.clearance,
          newValue: auditValue({ format }),
          message: `Tehlike kütüğü dışa aktarıldı (${format.toUpperCase()}).`,
        }),
      );
      if (format === 'xlsx') return writeXlsx(res, data);
      const buf = docxBuffer(data, project?.name || '');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFileName('Tehlike_Kutugu')}.docx"`);
      res.send(buf);
    }),
  );

  // ---- Tehlikeler -------------------------------------------------------------
  r.get(
    '/hazards',
    wrap(async (req, res) => {
      const perms = await assertRead(req);
      const pid = req.params.pid;
      const p = await enabledProject(pid);
      const q = req.query || {};
      const matching = hazardLinkFilter(q);
      const matched = matching ? { projectId: pid, ...matching, clearanceLevel: { lte: hazardLevel() } } : null;
      const where = { projectId: pid };
      if (q.status === 'open') where.status = { in: ['draft', 'open', 'controlled', 'accepted'] };
      else if (HAZARD_STATUSES.includes(String(q.status))) where.status = String(q.status);
      if (q.ownerId) where.ownerId = String(q.ownerId);
      if (q.riskClass) where.initialRiskClass = String(q.riskClass);
      if (q.residualRiskClass) where.residualRiskClass = String(q.residualRiskClass);
      if (q.safetyLevel) where.safetyLevel = String(q.safetyLevel);
      if (matched) where.links = { some: matched };
      if (typeof q.q === 'string' && q.q.trim())
        where.OR = [
          { code: { contains: q.q.trim(), mode: 'insensitive' } },
          { title: { contains: q.q.trim(), mode: 'insensitive' } },
        ];
      const load = async (db) => {
        if (matching && !(await findReadableHazardEndpoint(db, pid, perms, matching))) return [];
        const rows = await db.hazard.findMany({
          where,
          orderBy: { code: 'asc' },
          take: HAZARD_LIMITS.list,
          include: { links: true },
        });
        const items = await visibleHazardEndpoints(
          db,
          pid,
          perms,
          rows.flatMap((h) => h.links),
        );
        const names = await userNames(
          rows.map((h) => h.ownerId),
          db,
        );
        return rows.map((h) => ({
          ...summaryView(h, p.settings, visibleVerification(visibleHazardLinks(pid, h.links, items)), names),
          ...(matching
            ? {
                locked: HAZARD_LOCKED_STATUSES.has(h.status),
                matchingLinks: h.links
                  .filter(
                    (link) =>
                      link.projectId === pid &&
                      link.entityType === matching.entityType &&
                      link.entityId === matching.entityId &&
                      link.clearanceLevel <= hazardLevel(),
                  )
                  .map(({ id, kind }) => ({ id, kind }))
                  .sort((a, b) => a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id)),
              }
            : {}),
        }));
      };
      let data = matching ? await prisma.$transaction(load, { isolationLevel: 'RepeatableRead' }) : await load(prisma);
      if (q.verification) data = data.filter((h) => h.mitigationVerification === String(q.verification));
      if (q.unverified === '1')
        data = data.filter(
          (h) => h.status !== 'obsolete' && !['verified', 'restricted'].includes(h.mitigationVerification),
        );
      res.set('Cache-Control', 'no-store').json({ data, total: data.length });
    }),
  );

  r.get(
    '/hazards/trash',
    wrap(async (req, res) => {
      await assertRead(req);
      await assertManage(req);
      const pid = req.params.pid;
      await enabledProject(pid);
      const { offset, limit } = hazardTrashPage(req.query || {});
      const where = {
        projectId: pid,
        status: 'draft',
        deletedAt: { not: null },
        clearanceLevel: { lte: hazardLevel() },
      };
      const [data, total] = await prisma.$transaction(
        [
          prisma.hazard.findMany({
            where,
            orderBy: [{ deletedAt: 'desc' }, { id: 'asc' }],
            skip: offset,
            take: limit,
            select: { id: true, code: true, title: true, deletedAt: true, version: true },
          }),
          prisma.hazard.count({ where }),
        ],
        { isolationLevel: 'RepeatableRead' },
      );
      res.set('Cache-Control', 'no-store').json({ data, total, offset, limit });
    }),
  );

  r.post(
    '/hazards',
    wrap(async (req, res) => {
      await assertRead(req);
      await assertManage(req);
      const pid = req.params.pid;
      const p = await enabledProject(pid);
      const b = req.body || {};
      const title = optText(b.title, 'title', 300);
      if (!title) throw bad('title zorunlu.', 400, 'INVALID_FIELD', { field: 'title' });
      const clearanceLevel = optClearance(b.clearanceLevel) ?? 1;
      const description = await richDescription(req, pid, b.description ?? '', { clearanceLevel });
      const causes = normTextList(b.causes, 'causes') ?? [];
      const effects = normTextList(b.effects, 'effects') ?? [];
      const ownerId = b.ownerId ? await memberId(pid, b.ownerId) : actorOf(req);
      const safetyLevel = safetyLevelOf(p.settings, b.safetyLevel) ?? null;
      const initial = b.initial
        ? riskOf(p.settings, String(b.initial.severity || ''), String(b.initial.probability || ''))
        : null;
      const actor = actorOf(req);
      const actorName = await authorNameOf(req);
      const created = await projectTx(pid, async (tx) => {
        const code = await nextHazardCode(tx, pid);
        const h = await tx.hazard.create({
          data: {
            projectId: pid,
            code,
            title,
            description,
            causes,
            effects,
            phase: optText(b.phase, 'phase', 200) ?? '',
            category: optText(b.category, 'category', 200) ?? '',
            safetyLevel,
            ownerId,
            clearanceLevel,
            createdBy: actor,
            createdByName: actorName,
          },
        });
        if (initial) await writeAssessment(tx, pid, h, p, 'initial', initial, b.initial.rationale, actor, actorName);
        await audit(tx, pid, {
          action: 'HAZARD_CREATE',
          entityType: 'hazard',
          entityId: h.id,
          textId: code,
          actor,
          clearanceLevel: h.clearanceLevel,
          newValue: auditValue({ title, ownerId, safetyLevel, initial: initial?.riskClass.key ?? null }),
          message: `Tehlike kaydı oluşturuldu: ${code} ${title}.`,
        });
        if (ownerId && ownerId !== actor) await notifyOwner(tx, pid, h, actor, actorName);
        return h;
      });
      const h = await loadHazard(prisma, pid, created.id);
      res.status(201).json(await detailView(req, pid, p, h));
    }),
  );

  r.get(
    '/hazards/:id',
    wrap(async (req, res) => {
      await assertRead(req);
      const pid = req.params.pid;
      const p = await enabledProject(pid);
      const h = await loadHazard(prisma, pid, req.params.id);
      res.set('Cache-Control', 'no-store').json(await detailView(req, pid, p, h));
    }),
  );

  r.patch(
    '/hazards/:id',
    wrap(async (req, res) => {
      const perms = await assertRead(req);
      await assertManage(req);
      const pid = req.params.pid;
      const p = await enabledProject(pid);
      const b = req.body || {};
      const h0 = await loadHazard(prisma, pid, req.params.id);
      const ownerId =
        b.ownerId === undefined
          ? undefined
          : b.ownerId === null || b.ownerId === ''
            ? null
            : await memberId(pid, b.ownerId);
      const description =
        b.description === undefined
          ? undefined
          : await richDescription(req, pid, b.description, {
              previous: h0.description,
              clearanceLevel: h0.clearanceLevel,
            });
      const actor = actorOf(req);
      const actorName = await authorNameOf(req);
      const out = await projectTx(pid, async (tx) => {
        const cur = await loadHazard(tx, pid, h0.id);
        if (Number.isInteger(b.expectedVersion) && b.expectedVersion !== cur.version)
          throw versionConflict(cur.version);
        const data = {};
        const t = optText(b.title, 'title', 300);
        if (t !== undefined) {
          if (!t) throw bad('title boş olamaz.', 400, 'INVALID_FIELD');
          data.title = t;
        }
        if (description !== undefined) data.description = description;
        const causes = normTextList(b.causes, 'causes');
        if (causes !== undefined) data.causes = causes;
        const effects = normTextList(b.effects, 'effects');
        if (effects !== undefined) data.effects = effects;
        const ph = optText(b.phase, 'phase', 200);
        if (ph !== undefined) data.phase = ph;
        const cat = optText(b.category, 'category', 200);
        if (cat !== undefined) data.category = cat;
        const sl = safetyLevelOf(p.settings, b.safetyLevel);
        if (sl !== undefined) data.safetyLevel = sl;
        const contentKeys = Object.keys(data);
        if (contentKeys.length && HAZARD_LOCKED_STATUSES.has(cur.status))
          throw bad('Bu durumdaki tehlikenin içeriği değiştirilemez; önce yeniden açın.', 409, 'HAZARD_LOCKED', {
            status: cur.status,
          });
        if (ownerId !== undefined) data.ownerId = ownerId;
        const lvl = optClearance(b.clearanceLevel, { min: cur.clearanceLevel });
        if (lvl !== undefined) data.clearanceLevel = lvl;
        let reason = null;
        if (b.status !== undefined && b.status !== cur.status) {
          if (!HAZARD_STATUSES.includes(b.status))
            throw bad(`status ${HAZARD_STATUSES.join(' | ')} olmalı.`, 400, 'INVALID_FIELD');
          if (b.status === 'accepted')
            throw bad('Kalıntı risk kabulü yalnız kabul ucundan yapılır.', 409, 'HAZARD_TRANSITION', {
              from: cur.status,
              to: b.status,
              allowed: HAZARD_TRANSITIONS[cur.status],
            });
          if (!HAZARD_TRANSITIONS[cur.status].includes(b.status))
            throw bad(`Tehlike "${cur.status}" durumundan "${b.status}" durumuna geçemez.`, 409, 'HAZARD_TRANSITION', {
              from: cur.status,
              to: b.status,
              allowed: HAZARD_TRANSITIONS[cur.status],
            });
          if (b.status === 'obsolete') reason = reasonOf(req, 'Geçersiz sayma gerekçesi');
          if (b.status === 'open' && cur.status !== 'draft') reason = reasonOf(req, 'Yeniden açma gerekçesi');
          const verification = await verificationOfHazard(tx, pid, cur);
          const unmet = transitionUnmet(cur, b.status, { settings: p.settings, verification });
          if (unmet.length) {
            const waivable = b.status === 'closed' && b.force === true && isProjectLead(req);
            if (!waivable) {
              const endpoints = await visibleHazardEndpoints(tx, pid, perms, cur.links);
              const { partial } = visibleHazardLinks(pid, cur.links, endpoints);
              const detail = partial && ['controlled', 'closed'].includes(b.status) ? ['conditionsLimited'] : unmet;
              throw bad('Geçiş koşulları sağlanmıyor.', 409, 'HAZARD_CONDITIONS', { unmet: detail, to: b.status });
            }
            reason = reasonOf(req, 'Koşul muafiyeti gerekçesi');
          }
          data.status = b.status;
          data.closedAt = ['closed', 'obsolete'].includes(b.status) ? new Date() : null;
          // Yeniden acma gecerli kabulu dusurur (kabul kaydi kalir, "guncel" degildir).
          if (b.status === 'open') data.acceptanceId = null;
        }
        if (!Object.keys(data).length) throw bad('Güncellenecek alan yok.', 400, 'INVALID_FIELD');
        await tx.hazard.update({ where: { id: cur.id }, data: { ...data, version: { increment: 1 } } });
        const next = await loadHazard(tx, pid, cur.id);
        await audit(tx, pid, {
          action: data.status ? 'HAZARD_STATUS' : 'HAZARD_UPDATE',
          entityType: 'hazard',
          entityId: cur.id,
          textId: cur.code,
          actor,
          field: Object.keys(data).join(','),
          oldValue: auditValue(Object.fromEntries(Object.keys(data).map((k) => [k, cur[k]]))),
          newValue: auditValue(data),
          clearanceLevel: next.clearanceLevel,
          ...(reason ? { reason } : {}),
          message: `Tehlike güncellendi: ${cur.code}${data.status ? ` (${cur.status} → ${data.status})` : ''}.`,
        });
        if (ownerId && ownerId !== cur.ownerId && ownerId !== actor) await notifyOwner(tx, pid, next, actor, actorName);
        if (data.status === 'controlled') await notifyAcceptors(tx, pid, p, next, actor, actorName);
        return next;
      });
      res.json(await detailView(req, pid, p, out));
    }),
  );

  r.delete(
    '/hazards/:id',
    wrap(async (req, res) => {
      await assertRead(req);
      await assertManage(req);
      const pid = req.params.pid;
      await enabledProject(pid);
      const reason = reasonOf(req);
      await projectTx(pid, async (tx) => {
        const cur = await loadHazard(tx, pid, req.params.id);
        if (cur.status !== 'draft')
          throw bad('Yalnız taslak tehlike silinebilir; diğerleri "Geçersiz" sayılır.', 409, 'HAZARD_NOT_DRAFT', {
            status: cur.status,
          });
        await tx.hazard.update({
          where: { id: cur.id },
          data: { deletedAt: new Date(), deletedBy: actorOf(req), deleteReason: reason, version: { increment: 1 } },
        });
        await audit(tx, pid, {
          action: 'HAZARD_DELETE',
          entityType: 'hazard',
          entityId: cur.id,
          textId: cur.code,
          actor: actorOf(req),
          clearanceLevel: cur.clearanceLevel,
          reason,
          message: `Taslak tehlike çöp kutusuna taşındı: ${cur.code} (kod yeniden kullanılmaz).`,
        });
      });
      res.json({ ok: true });
    }),
  );

  r.post(
    '/hazards/:id/restore',
    wrap(async (req, res) => {
      await assertRead(req);
      await assertManage(req);
      const pid = req.params.pid;
      const out = await projectTx(pid, (tx) =>
        withHazardManager(tx, req, async ({ project, perms }) => {
          const cur = await tx.hazard.findFirst({
            where: { id: String(req.params.id), projectId: pid, status: 'draft', deletedAt: { not: null } },
          });
          if (!cur) throw bad('Çöp kutusunda böyle bir tehlike yok.', 404, 'NOT_FOUND');
          await tx.hazard.update({
            where: { id: cur.id, deletedAt: { not: null } },
            data: { deletedAt: null, deletedBy: null, deleteReason: null, version: { increment: 1 } },
          });
          await audit(tx, pid, {
            action: 'HAZARD_RESTORE',
            entityType: 'hazard',
            entityId: cur.id,
            textId: cur.code,
            actor: actorOf(req),
            clearanceLevel: cur.clearanceLevel,
            message: `Tehlike çöp kutusundan geri alındı: ${cur.code}.`,
          });
          return detailView(req, pid, project, await loadHazard(tx, pid, cur.id), { db: tx, perms, manage: true });
        }),
      );
      res.json(out);
    }),
  );

  // ---- Degerlendirme -----------------------------------------------------------
  r.get(
    '/hazards/:id/assessments',
    wrap(async (req, res) => {
      await assertRead(req);
      const pid = req.params.pid;
      await enabledProject(pid);
      const h = await loadHazard(prisma, pid, req.params.id);
      const rows = await prisma.hazardAssessment.findMany({ where: { hazardId: h.id }, orderBy: { seq: 'asc' } });
      res.set('Cache-Control', 'no-store').json({ data: rows.map(assessmentView) });
    }),
  );
  r.post(
    '/hazards/:id/assessments',
    wrap(async (req, res) => {
      await assertRead(req);
      await assertManage(req);
      const pid = req.params.pid;
      const p = await enabledProject(pid);
      const b = req.body || {};
      if (!ASSESSMENT_KINDS.includes(b.kind))
        throw bad(`kind ${ASSESSMENT_KINDS.join(' | ')} olmalı.`, 400, 'INVALID_FIELD', { field: 'kind' });
      const risk = riskOf(p.settings, String(b.severity || ''), String(b.probability || ''));
      const rationale = optText(b.rationale, 'rationale', 5000) ?? '';
      const actor = actorOf(req);
      const actorName = await authorNameOf(req);
      const out = await projectTx(pid, async (tx) => {
        const cur = await loadHazard(tx, pid, req.params.id);
        if (Number.isInteger(b.expectedVersion) && b.expectedVersion !== cur.version)
          throw versionConflict(cur.version);
        if (HAZARD_LOCKED_STATUSES.has(cur.status))
          throw bad('Bu durumdaki tehlike yeniden değerlendirilemez; önce yeniden açın.', 409, 'HAZARD_LOCKED', {
            status: cur.status,
          });
        const a = await writeAssessment(tx, pid, cur, p, b.kind, risk, rationale, actor, actorName);
        return a;
      });
      res.status(201).json(assessmentView(out));
    }),
  );

  // ---- Baglar -------------------------------------------------------------------
  r.post(
    '/hazards/:id/links',
    wrap(async (req, res) => {
      await assertRead(req);
      await assertManage(req);
      const pid = req.params.pid;
      await enabledProject(pid);
      const b = req.body || {};
      const entityType = String(b.entityType || 'requirement');
      if (!HAZARD_LINK_ENTITY_TYPES.includes(entityType))
        throw bad(`entityType ${HAZARD_LINK_ENTITY_TYPES.join(' | ')} olmalı.`, 400, 'INVALID_ENTITY_TYPE');
      const kind = b.kind === undefined ? (entityType === 'requirement' ? 'mitigation' : 'related') : String(b.kind);
      if (!HAZARD_LINK_KINDS.includes(kind))
        throw bad(`kind ${HAZARD_LINK_KINDS.join(' | ')} olmalı.`, 400, 'INVALID_FIELD');
      if (kind === 'mitigation' && entityType !== 'requirement')
        throw bad('Önlem bağlantısı yalnız gereksinime kurulur.', 400, 'INVALID_LINK_KIND');
      const source = { entityType, entityId: String(b.entityId || '') };
      const rationale = optText(b.rationale, 'rationale', 2000) ?? '';
      const out = await projectTx(pid, (tx) =>
        withHazardManager(tx, req, async ({ perms }) => {
          const cur = await loadHazard(tx, pid, req.params.id);
          const target = await findReadableHazardEndpoint(tx, pid, perms, source);
          if (!target) throw bad('Bağlanacak öğe bulunamadı.', 404, 'NOT_FOUND');
          if (HAZARD_LOCKED_STATUSES.has(cur.status))
            throw bad('Bu durumdaki tehlikenin bağlantıları değiştirilemez; önce yeniden açın.', 409, 'HAZARD_LOCKED', {
              status: cur.status,
            });
          if (cur.links.some((l) => l.entityType === entityType && l.entityId === target.id && l.kind === kind))
            throw bad('Bu bağlantı zaten var.', 409, 'LINK_EXISTS');
          const l = await tx.hazardLink.create({
            data: {
              projectId: pid,
              hazardId: cur.id,
              entityType,
              entityId: target.id,
              kind,
              rationale,
              createdBy: actorOf(req),
            },
          });
          await tx.hazard.update({ where: { id: cur.id }, data: { version: { increment: 1 } } });
          const next = await tx.hazard.findFirst({ where: { id: cur.id }, select: { clearanceLevel: true } });
          await audit(tx, pid, {
            action: 'HAZARD_LINK',
            entityType: 'hazard',
            entityId: cur.id,
            textId: cur.code,
            actor: actorOf(req),
            clearanceLevel: next.clearanceLevel,
            newValue: auditValue(hazardEndpointAuditValue(l, target)),
            message: `Tehlike bağlantısı eklendi: ${cur.code} ${kind === 'mitigation' ? '← önlem' : '↔'} ${target.text_id}.`,
          });
          return l;
        }),
      );
      res.status(201).json({
        id: out.id,
        entityType: out.entityType,
        entityId: out.entityId,
        kind: out.kind,
        rationale: out.rationale,
      });
    }),
  );
  r.post(
    '/hazards/:id/links/remove',
    wrap(async (req, res) => {
      await assertRead(req);
      await assertManage(req);
      const pid = req.params.pid;
      await enabledProject(pid);
      const reason = reasonOf(req, 'Bağlantı kaldırma gerekçesi');
      const linkId = String(req.body?.linkId || '');
      await projectTx(pid, (tx) =>
        withHazardManager(tx, req, async ({ perms }) => {
          const cur = await loadHazard(tx, pid, req.params.id);
          if (HAZARD_LOCKED_STATUSES.has(cur.status))
            throw bad('Bu durumdaki tehlikenin bağlantıları değiştirilemez; önce yeniden açın.', 409, 'HAZARD_LOCKED', {
              status: cur.status,
            });
          const l = cur.links.find((x) => x.id === linkId && x.projectId === pid && x.clearanceLevel <= hazardLevel());
          const endpoint = l && (await findReadableHazardEndpoint(tx, pid, perms, l, { deleted: true }));
          if (!endpoint) throw bad('Bağlantı bulunamadı.', 404, 'NOT_FOUND');
          await tx.hazardLink.delete({ where: { id: l.id } });
          await tx.hazard.update({ where: { id: cur.id }, data: { version: { increment: 1 } } });
          await audit(tx, pid, {
            action: 'HAZARD_UNLINK',
            entityType: 'hazard',
            entityId: cur.id,
            textId: cur.code,
            actor: actorOf(req),
            clearanceLevel: cur.clearanceLevel,
            oldValue: auditValue(hazardEndpointAuditValue(l, endpoint)),
            reason,
            message: `Tehlike bağlantısı kaldırıldı: ${cur.code}.`,
          });
        }),
      );
      res.json({ ok: true });
    }),
  );

  // ---- Kalinti risk kabulu ------------------------------------------------------
  r.post(
    '/hazards/:id/accept',
    wrap(async (req, res) => {
      await assertRead(req);
      const pid = req.params.pid;
      const p = await enabledProject(pid);
      const b = req.body || {};
      const rationale = normalizeReason(b.rationale);
      if (!isMeaningfulReason(rationale) || rationale.length > 2000)
        throw bad('Kabul gerekçesi zorunludur (en az 3 harf/rakam, en fazla 2000).', 400, 'REASON_REQUIRED');
      const h0 = await loadHazard(prisma, pid, req.params.id);
      const residual0 = h0.residualAssessmentId
        ? await prisma.hazardAssessment.findFirst({ where: { id: h0.residualAssessmentId } })
        : null;
      const cls0 = residual0 ? classOf(p.settings, h0.residualRiskClass) : null;
      const manage = await canManage(req);
      const chk = acceptanceCheck(req, p, h0, cls0, residual0, manage);
      if (chk.unmet.includes('unacceptable'))
        throw bad('Bu risk sınıfı kabul edilemez; ek önlemle azaltılmalı.', 409, 'RISK_UNACCEPTABLE', {
          riskClass: h0.residualRiskClass,
        });
      if (chk.unmet.length) throw bad('Kabul koşulları sağlanmıyor.', 409, 'HAZARD_CONDITIONS', { unmet: chk.unmet });
      if (!chk.authorized)
        throw bad('Bu risk sınıfını kabul etme yetkiniz yok.', 403, 'ACCEPTANCE_ROLE', { roles: chk.roles });
      if (chk.conflicted)
        throw bad(
          'Dört göz ilkesi: tehlikenin sahibi ya da kalıntı riski değerlendiren kişi kabul edemez.',
          403,
          'FOUR_EYES',
        );
      const wantSign = b.password !== undefined || p.settings.acceptance.requireSignature || p.requireSignature;
      if (wantSign)
        await verifySignature(prisma, {
          userId: actorOf(req),
          password: b.password,
          pid,
          getDirectory: () => ldapSettings.current(),
        });
      const actor = actorOf(req);
      const actorName = await authorNameOf(req);
      const out = await projectTx(pid, async (tx) => {
        const cur = await loadHazard(tx, pid, h0.id);
        if (cur.version !== h0.version || (Number.isInteger(b.expectedVersion) && b.expectedVersion !== cur.version))
          throw versionConflict(cur.version);
        const a = await tx.hazardAcceptance.create({
          data: {
            projectId: pid,
            hazardId: cur.id,
            assessmentId: residual0.id,
            riskClass: cls0.key,
            riskClassLabel: cls0.label,
            rationale,
            acceptedBy: actor,
            acceptedByName: actorName,
            roleKey: req.projectAccess?.roleKey ?? '',
            signed: wantSign,
            signedAt: wantSign ? new Date() : null,
            clearanceLevel: cur.clearanceLevel,
          },
        });
        await tx.hazard.update({
          where: { id: cur.id },
          data: { status: 'accepted', acceptanceId: a.id, version: { increment: 1 } },
        });
        await audit(tx, pid, {
          action: 'HAZARD_RISK_ACCEPT',
          entityType: 'hazard',
          entityId: cur.id,
          textId: cur.code,
          actor,
          clearanceLevel: cur.clearanceLevel,
          newValue: auditValue({
            acceptanceId: a.id,
            assessmentId: residual0.id,
            riskClass: cls0.key,
            signed: wantSign,
            roleKey: a.roleKey,
          }),
          reason: rationale,
          message: `Kalıntı risk kabul edildi: ${cur.code} (${cls0.label})${wantSign ? ' — e-imzalı' : ''}.`,
        });
        if (cur.ownerId)
          await notify(tx, {
            projectId: pid,
            type: 'hazard_accepted',
            recipients: [cur.ownerId],
            actorId: actor,
            actorName,
            clearanceLevel: cur.clearanceLevel,
            title: `${cur.code}: ${cur.title}`.slice(0, 300),
            body: `Kalıntı risk kabul edildi (${cls0.label}).`,
            mailLine: `${cur.code} tehlikesinin kalıntı riski kabul edildi.`,
            target: { page: 'hazard', projectId: pid, hazardId: cur.id },
            groupKey: `hazard:${cur.id}`,
          });
        return loadHazard(tx, pid, cur.id);
      });
      res.json(await detailView(req, pid, p, out));
    }),
  );

  // ---- Etki: tehlike -> onlem gereksinimleri -> zincir --------------------------
  r.get(
    '/hazards/:id/impact',
    wrap(async (req, res) => {
      const perms = await assertRead(req);
      const pid = req.params.pid;
      await enabledProject(pid);
      const q = req.query || {};
      const opts = parseOpts(q);
      const format = q.format === undefined ? 'json' : String(q.format);
      if (!['json', 'xlsx', 'docx'].includes(format))
        throw bad('format json | xlsx | docx olmalı.', 400, 'INVALID_FORMAT');
      const { h, result, partial } = await prisma.$transaction(
        async (db) => {
          const h = await loadHazard(db, pid, req.params.id);
          const endpoints = await visibleHazardEndpoints(db, pid, perms, h.links);
          const { partial } = visibleHazardLinks(pid, h.links, endpoints);
          const origins = [...endpoints.reqs.values()]
            .filter((row) => !row.deletedAt)
            .map((row) => ({ kind: 'requirement', id: row.id }));
          const result =
            origins.length || format !== 'json' ? await computeImpact(db, pid, origins, { ...opts, perms }) : null;
          return { h, result, partial };
        },
        { isolationLevel: 'RepeatableRead', timeout: 120000 },
      );
      res.set('Cache-Control', 'no-store');
      if (format !== 'json')
        return writeImpactExport(req, res, pid, result, format, h.code, { hazard: h, scopePartial: partial });
      const base = {
        hazard: { id: h.id, code: h.code, title: h.title, status: h.status },
        ...(partial ? { scopePartial: true } : {}),
      };
      if (!result) return res.json({ ...base, origins: [], nodes: [], total: 0, empty: true });
      const { _all, ...json } = result;
      res.json({ ...base, ...json });
    }),
  );

  mountHazardEvidence(r, { assertRead, enabledProject });
  mountHazardFmea(r, { assertRead, enabledProject });
  return r;
}

// ---------------------------------------------------------------------------
//  Yazma yardimcilari (transaction icinde)
// ---------------------------------------------------------------------------
async function writeAssessment(tx, pid, h, project, kind, risk, rationale, actor, actorName) {
  const last = await tx.hazardAssessment.findFirst({
    where: { hazardId: h.id },
    orderBy: { seq: 'desc' },
    select: { seq: true },
  });
  const a = await tx.hazardAssessment.create({
    data: {
      projectId: pid,
      hazardId: h.id,
      seq: (last?.seq ?? 0) + 1,
      kind,
      severity: risk.severity.key,
      severityLabel: risk.severity.label,
      probability: risk.probability.key,
      probabilityLabel: risk.probability.label,
      riskClass: risk.riskClass.key,
      riskClassLabel: risk.riskClass.label,
      acceptability: risk.riskClass.acceptability,
      settingsVersion: project.hazardSettingsVersion,
      rationale: String(rationale ?? '').slice(0, 5000),
      assessedBy: actor,
      assessedByName: actorName,
      clearanceLevel: h.clearanceLevel,
    },
  });
  const prefix = kind === 'initial' ? 'initial' : 'residual';
  const data = {
    [`${prefix}AssessmentId`]: a.id,
    [`${prefix}Severity`]: a.severity,
    [`${prefix}Probability`]: a.probability,
    [`${prefix}RiskClass`]: a.riskClass,
    version: { increment: 1 },
  };
  // Yeni kalinti degerlendirmesi gecerli kabulu dusurur (kabul kaydi kalir).
  if (kind === 'residual' && h.acceptanceId) data.acceptanceId = null;
  await tx.hazard.update({ where: { id: h.id }, data });
  await audit(tx, pid, {
    action: 'HAZARD_ASSESS',
    entityType: 'hazard',
    entityId: h.id,
    textId: h.code,
    actor,
    clearanceLevel: h.clearanceLevel,
    field: kind,
    newValue: auditValue({ seq: a.seq, severity: a.severity, probability: a.probability, riskClass: a.riskClass }),
    message: `${kind === 'initial' ? 'Başlangıç' : 'Kalıntı'} risk değerlendirildi: ${h.code} → ${a.riskClassLabel}.`,
  });
  return a;
}

async function notifyOwner(tx, pid, h, actor, actorName) {
  await notify(tx, {
    projectId: pid,
    type: 'hazard_assigned',
    recipients: [h.ownerId],
    actorId: actor,
    actorName,
    clearanceLevel: h.clearanceLevel,
    title: `${h.code}: ${h.title}`.slice(0, 300),
    body: '',
    mailLine: `${h.code} tehlike kaydının sahibi olarak atandınız.`,
    target: { page: 'hazard', projectId: pid, hazardId: h.id },
    groupKey: `hazard:${h.id}`,
  });
}

/** "Kontrol altinda" olan tehlikenin kalinti riskini kabul edebilecek uyeler. */
async function notifyAcceptors(tx, pid, project, h, actor, actorName) {
  const cls = classOf(project.settings, h.residualRiskClass);
  if (!cls || cls.acceptability !== 'requires_acceptance') return;
  const members = await projectMembers(tx, pid);
  const fourEyes = project.requireFourEyes || project.settings.acceptance.fourEyes;
  const recipients = [...members.values()]
    .filter((m) =>
      cls.acceptanceRoles.length
        ? cls.acceptanceRoles.includes(m.roleKey)
        : m.roleKey === 'pm' || permits(m.permissions, HAZARD_PERMISSION_KEY),
    )
    .filter((m) => !(fourEyes && m.userId === h.ownerId))
    .map((m) => m.userId);
  if (!recipients.length) return;
  await notify(tx, {
    projectId: pid,
    type: 'hazard_acceptance_requested',
    recipients,
    actorId: actor,
    actorName,
    clearanceLevel: h.clearanceLevel,
    title: `${h.code}: ${h.title}`.slice(0, 300),
    body: `Kalıntı risk kabulü bekliyor (${cls.label}).`,
    mailLine: `${h.code} tehlikesinin kalıntı riski kabulünüzü bekliyor.`,
    target: { page: 'hazard', projectId: pid, hazardId: h.id },
    groupKey: `hazard:${h.id}:accept`,
  });
}

export { effectiveHazardSettings };
