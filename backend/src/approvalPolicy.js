// ============================================================================
//  approvalPolicy.js — Proje bazli ONAY POLITIKASI (TRC-04/05/06).
//    GET /api/projects/:pid/approval-policy  -> { requireFourEyes, requireSignature, minApprovers }
//         (proje uyesi + `read` izni)
//    PUT /api/projects/:pid/approval-policy  -> yalniz PM, ZORUNLU gerekce,
//         audit APPROVAL_POLICY_UPDATE (eski/yeni deger). Politika degisince
//         projedeki onay durumlari yeniden hesaplanir.
//  Router :pid altinda mount edilir (app.param('pid', projectAccessGuard)).
// ============================================================================
import { sendServerError } from './httpErrors.js';
import express from 'express';
import { prisma, projectTx } from './chainCommon.js';
import { currentClearance, withAccessScope } from './access.js';
import { isValidClearanceLevel } from './constants.js';
import { projectArchiveRefusal } from './adminPlus.js';
import { normalizeReason, isMeaningfulReason } from './reason.js';
import { resolveRequestRole, permits } from './permissions.js';
import { CHANGE_NOTE_POLICIES } from './changeNotePolicy.js';
import { getApprovalPolicy, recomputeProjectApprovals, MAX_MIN_APPROVERS } from './approvals.js';

const router = express.Router({ mergeParams: true });
const bad = (msg, status = 400, code = 'INVALID_FIELD') => Object.assign(new Error(msg), { status, code });
const publicCodes = new Set([
  'INVALID_FIELD',
  'REASON_REQUIRED',
  'REASON_TOO_LONG',
  'PERMISSION_DENIED',
  'PROJECT_LEAD_REQUIRED',
  'PROJECT_ARCHIVED',
  'NOT_FOUND',
]);

const wrap = (fn) => (req, res) =>
  Promise.resolve(fn(req, res)).catch((e) => {
    const status = Number.isInteger(e?.status) && e.status >= 400 && e.status < 600 ? e.status : 500;
    if (status < 500) {
      const body = { error: e.message };
      if (publicCodes.has(e?.code)) body.code = e.code;
      return res.status(status).json(body);
    }
    sendServerError(res, 'approvalPolicy', e, { status });
  });

function requirePolicyReason(req) {
  const reason = normalizeReason(req.body?.reason);
  if (!isMeaningfulReason(reason))
    throw bad(
      'Politika değişikliği için en az 3 harf veya rakam içeren bir gerekçe zorunludur.',
      400,
      'REASON_REQUIRED',
    );
  if (reason.length > 500) throw bad('Gerekçe en fazla 500 karakter olabilir.', 400, 'REASON_TOO_LONG');
  return reason;
}

// Faz 2: onay politikasi + gozden gecirme kapisi (approvalRequiresClosedReview).
async function fullPolicy(pid, db = prisma) {
  const [policy, project] = await Promise.all([
    getApprovalPolicy(db, pid),
    db.project.findUnique({
      where: { id: pid },
      select: {
        approvalRequiresClosedReview: true,
        baselineRequiresApproved: true,
        approvalRequiresQuality: true,
        changeNoteRequired: true,
      },
    }),
  ]);
  return {
    ...policy,
    approvalRequiresClosedReview: Boolean(project?.approvalRequiresClosedReview),
    // 5a: belge baseline'i on kosullari (onaysiz madde / acik engelleyici bulgu) engelleyici mi?
    baselineRequiresApproved: Boolean(project?.baselineRequiresApproved),
    // Asama 6: acik engelleyici kalite bulgusu varken onay oyu yok (409 QUALITY_REQUIRED).
    approvalRequiresQuality: Boolean(project?.approvalRequiresQuality),
    // Asama 6: icerik degisikliginde degisiklik notu ('never' | 'approved_documents' | 'always').
    changeNoteRequired: project?.changeNoteRequired || 'never',
  };
}

export async function lockedLeadScope(tx, req, pid) {
  // Recheck the live membership, user and role after waiting for the project lock.
  const [lead] = await tx.$queryRaw`
    SELECT m.id
      FROM "ProjectMember" m
      JOIN "User" u ON u.id = m."userId"
      JOIN "SystemRole" r ON r.key = COALESCE(m."roleKey", u."roleKey") AND r.key = 'pm' AND r."isActive"
     WHERE m."projectId" = ${pid} AND m."userId" = ${req.auth.userId} AND u."isActive"
       AND u."roleKey" IS DISTINCT FROM 'admin'
     FOR SHARE OF m, u, r`;
  if (!lead) throw bad('Bu ayarı yalnızca Proje Yürütücüsü değiştirebilir.', 403, 'PROJECT_LEAD_REQUIRED');
  const levels = [req.auth.clearanceLevel, currentClearance()].filter(isValidClearanceLevel);
  return levels.length ? Math.min(...levels) : 1;
}

router.get(
  '/',
  wrap(async (req, res) => {
    const role = await resolveRequestRole(prisma, req);
    if (role.key !== 'pm' && !permits(role.permissions, 'read'))
      throw bad('Bu işlem için yetkiniz yok.', 403, 'PERMISSION_DENIED');
    res.json(await fullPolicy(req.params.pid));
  }),
);

router.put(
  '/',
  wrap(async (req, res) => {
    const pid = req.params.pid;
    const role = await resolveRequestRole(prisma, req);
    if (role.key !== 'pm')
      throw bad('Bu ayarı yalnızca Proje Yürütücüsü değiştirebilir.', 403, 'PROJECT_LEAD_REQUIRED');
    const body = req.body || {};
    const next = {};
    for (const k of [
      'requireFourEyes',
      'requireSignature',
      'approvalRequiresClosedReview',
      'baselineRequiresApproved',
      'approvalRequiresQuality',
    ]) {
      if (body[k] === undefined) continue;
      if (typeof body[k] !== 'boolean') throw bad(`${k} değeri true veya false olmalıdır.`);
      next[k] = body[k];
    }
    if (body.minApprovers !== undefined) {
      const n = body.minApprovers;
      if (!Number.isInteger(n) || n < 1 || n > MAX_MIN_APPROVERS)
        throw bad(`minApprovers 1 ile ${MAX_MIN_APPROVERS} arasında bir tam sayı olmalıdır.`);
      next.minApprovers = n;
    }
    if (body.changeNoteRequired !== undefined) {
      if (!CHANGE_NOTE_POLICIES.includes(body.changeNoteRequired))
        throw bad(`changeNoteRequired değeri şunlardan biri olmalıdır: ${CHANGE_NOTE_POLICIES.join(' | ')}.`);
      next.changeNoteRequired = body.changeNoteRequired;
    }
    if (!Object.keys(next).length) throw bad('Değiştirilecek politika alanı yok.');
    const reason = requirePolicyReason(req);
    const { before, after, level } = await projectTx(pid, async (tx) => {
      const project = await tx.project.findUnique({ where: { id: pid }, select: { archivedAt: true } });
      if (!project) throw bad('Proje bulunamadı.', 404, 'NOT_FOUND');
      const level = await lockedLeadScope(tx, req, pid);
      if (project.archivedAt) throw projectArchiveRefusal();
      const before = await fullPolicy(pid, tx);
      const after = { ...before, ...next };
      if (Object.keys(next).some((k) => after[k] !== before[k])) {
        await tx.project.update({ where: { id: pid }, data: next });
        await tx.auditLog.create({
          data: {
            projectId: pid,
            action: 'APPROVAL_POLICY_UPDATE',
            entityType: 'project',
            entityId: pid,
            oldValue: JSON.stringify(before),
            newValue: JSON.stringify(after),
            reason,
            actor: req.auth?.userId ?? null,
            message: 'Onay politikası güncellendi.',
          },
        });
      }
      return { before, after, level };
    });
    // Legacy item recalculation takes its own project lock and reads the committed policy.
    const consensusChanged = ['requireFourEyes', 'requireSignature', 'minApprovers'].some(
      (k) => after[k] !== before[k],
    );
    const recomputed = consensusChanged
      ? await withAccessScope(level, () => recomputeProjectApprovals(prisma, pid), req.auth.userId)
      : { changed: 0, testStatusChanged: 0 };
    res.json({ ...after, recomputed });
  }),
);

export default router;
