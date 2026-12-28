// ============================================================================
//  bulkEdit.js — 2b-2: TOPLU ALAN DEGISTIRME (K-3) ve Excel'den guncellemenin
//  uygulama yolu.
//
//  POST /api/projects/:pid/bulk/update
//    { entityType: 'requirement'|'testcase', ids: [...],
//      change: { field, value?, mode?, ids? },     // tek alan, tum ogelere ayni
//      dryRun?: bool, changeNote?: string, versions?: { [id]: surum } }
//    field: plannedVerificationMethod | verificationMethod (test) | field (konu alani)
//           | componentId | attribute:<anahtar> | assignees (mode add|replace|remove, ids)
//           | clearanceLevel (yalniz YUKSELTME; yalniz proje lideri)
//
//  Kurallar (tek tek duzenlemeyle AYNI):
//   - Her oge, kayitli NORMAL guncelleme yolundan (itemUpdaters.js: updateRequirementItem /
//     updateTestCaseItem) gecer: dogrulama, onay kilidi, duzenleme kilidi (423), iyimser surum,
//     izin + gizlilik, gecmis, oy sifirlama (APPROVAL_RESET), supheli isaretleme, denetim.
//   - Her oge KENDI transaction'inda ve proje kilidi altinda calisir; bir ogenin hatasi digerlerini
//     geri sarmaz.
//   - dryRun: ayni yol calisir ve transaction GERI ALINIR -> sunucu "degisecek / degismeyecek /
//     atlanacak (neden)" listesini gercek kurallarla uretir; hicbir sey yazilmaz.
//   - Tum denetim satirlari TEK batch kimligi tasir (batchContext.js) + ozet BULK_UPDATE satiri.
//   - En fazla BULK_UPDATE_MAX oge; istege bagli degisiklik notu her satira uygulanir.
//   - Seçilenlerden biri gözden geçirmeye gönderilmiş dokümandaysa ve gerekçe yoksa hiçbir öğe
//     yazılmadan tek 400 CHANGE_NOTE_REQUIRED döner. Ön izleme gerekçe istemez, yanıtta
//     `reasonRequired: true` olur.
// ============================================================================
import express from 'express';
import { randomUUID } from 'node:crypto';
import {
  prisma,
  bad,
  wrap,
  projectTx,
  actorOf,
  audit,
  auditValue,
  isProjectLead,
  normalizePlannedMethod,
  UUID_RE,
} from './chainCommon.js';
import { allowedTypes, userPermissions } from './permissions.js';
import { itemUpdater } from './itemUpdaters.js';
import { bulkBatchStore, batchTag } from './batchContext.js';
import { applyAssignMode, sameAssignees, getAssigneeIds } from './assignees.js';
import { assertEditable } from './editLocks.js';
import { listDefs, validateAndMergeAttributes } from './attributes.js';
import { currentClearance, setScopeValue, withAccessScope } from './access.js';
import { isValidClearanceLevel, VERIFICATION_METHODS } from './constants.js';
import { optionalChangeNote, scopeReason } from './reason.js';
import { assertItemReviewReasonTx } from './placementHistory.js';
import { logger } from './logger.js';
import { tadMarks, tadVisibleText } from './tadRich.js';

export const BULK_UPDATE_MAX = 500;
export const BULK_ENTITY_TYPES = ['requirement', 'testcase'];
const ENTITY_LABEL = { requirement: 'Gereksinim', testcase: 'Test' };

class DryRunRollback extends Error {
  constructor(result) {
    super('dry-run');
    this.result = result;
  }
}

const sameJson = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const display = (v) =>
  v === undefined || v === null || v === '' ? null : typeof v === 'string' ? v : JSON.stringify(v);

/** Hata -> tek ogenin "atlandi" nedeni (makine-okur kod + insan metni). */
export function skipReasonOf(e) {
  const code = typeof e?.code === 'string' && /^[A-Z][A-Z0-9_]+$/.test(e.code) ? e.code : null;
  if (code === 'APPROVAL_LOCKED') return { code, message: e.message };
  if (code === 'ITEM_LOCKED') return { code, message: e.message, holder: e.holder ?? null };
  if (code === 'VERSION_CONFLICT') return { code, message: e.message, currentVersion: e.currentVersion ?? null };
  if (code === 'PERMISSION_DENIED' || e?.status === 403)
    return { code: code || 'PERMISSION_DENIED', message: e.message };
  if (e?.status === 404) return { code: 'NOT_FOUND', message: e.message };
  if (e?.status === 423) return { code: 'ITEM_LOCKED', message: e.message, holder: e.holder ?? null };
  if (e?.status && e.status < 500) return { code: code || 'INVALID_VALUE', message: e.message };
  logger.error('bulk.update_item_failed', { err: e });
  return { code: 'ERROR', message: 'Beklenmeyen hata.' };
}

/** Alan adlarindan (set / assignees / clearance) ogenin degisen alanlarini cikarir. */
function diffOf(entityType, before, after, set) {
  const out = [];
  const marks = tadMarks();
  const keys = Object.keys(set || {}).filter((k) => !['attributes', 'changeNote', 'expectedVersion'].includes(k));
  for (const k of keys) {
    const o = before[k];
    const n = after[k];
    if (!sameJson(o, n)) out.push({ field: k, oldValue: display(o), newValue: display(n) });
  }
  for (const k of Object.keys(set?.attributes || {})) {
    const o = (before.attributes || {})[k];
    const n = (after.attributes || {})[k];
    if (!sameJson(o, n)) {
      const [oldValue, newValue] = [o, n].map((v) => display(tadVisibleText(v, marks)));
      out.push({ field: `attributes.${k}`, oldValue, newValue });
    }
  }
  return out;
}

/** Geri alma icin: degisen alanlarin onceki ham degerleri (uygulandiginda ayni yoldan eski duruma doner). */
function undoOf(before, set) {
  const out = {};
  for (const k of Object.keys(set)) {
    if (['attributes', 'changeNote', 'expectedVersion'].includes(k)) continue;
    out[k] = before[k] ?? null;
  }
  if (set.attributes) {
    out.attributes = {};
    for (const k of Object.keys(set.attributes)) out.attributes[k] = (before.attributes || {})[k] ?? null;
  }
  return Object.keys(out).length ? out : undefined;
}

/** Gizlilik YUKSELTME (tek ogeye, cagiranin transaction'inda). */
async function raiseClearanceTx(tx, req, pid, entityType, id, level) {
  const model = entityType === 'requirement' ? tx.requirement : tx.testCase;
  const table = entityType === 'requirement' ? 'Requirement' : 'TestCase';
  const seen = currentClearance() ?? 5;
  const locked = await tx.$queryRawUnsafe(
    `SELECT id FROM "${table}" WHERE id = $1 AND "projectId" = $2 AND "clearanceLevel" <= $3 AND "deletedAt" IS NULL FOR UPDATE`,
    id,
    pid,
    seen,
  );
  if (!locked.length) throw bad(`${ENTITY_LABEL[entityType]} bulunamadı.`, 404, 'NOT_FOUND');
  const cur = await model.findFirst({ where: { id, projectId: pid } });
  if (!cur) throw bad(`${ENTITY_LABEL[entityType]} bulunamadı.`, 404, 'NOT_FOUND');
  if (cur.locked)
    throw bad(
      'Onaylanarak kilitlenen kaydı düzenlemek için önce Proje Yürütücüsü kilidi açmalıdır.',
      403,
      'APPROVAL_LOCKED',
    );
  await assertEditable(tx, entityType, cur.id, req.auth.userId);
  if (level < cur.clearanceLevel) throw bad('Gizlilik seviyesi düşürülemez.', 400, 'CLEARANCE_DOWNGRADE');
  if (level === cur.clearanceLevel) return { before: cur, after: cur, changed: false };
  await assertItemReviewReasonTx(tx, [cur.id]);
  const after = await model.update({
    where: { id: cur.id },
    data: { clearanceLevel: level, version: { increment: 1 } },
  });
  await audit(tx, pid, {
    action: 'UPDATE',
    entityType,
    entityId: after.id,
    textId: after.text_id,
    actor: actorOf(req),
    field: 'clearanceLevel',
    oldValue: String(cur.clearanceLevel),
    newValue: String(level),
    message: `${ENTITY_LABEL[entityType]} gizlilik seviyesi yükseltildi (${cur.clearanceLevel} -> ${level}): "${after.text_id}". ${batchTag(
      bulkBatchStore.getStore()?.batchId,
    )}`,
  });
  return { before: cur, after, changed: true };
}

/**
 * Cekirdek: ogeleri tek tek guncelleme yolundan gecirir.
 * @param items [{ id, version?, set?: { title|field|plannedVerificationMethod|verificationMethod|
 *                componentId|attributes:{} }, assignees?: {mode, ids}, clearanceLevel? }]
 * @returns { batchId, dryRun, counts, results }
 */
export async function runBulkUpdate(
  req,
  pid,
  {
    entityType,
    items,
    dryRun = false,
    changeNote,
    label,
    batchId,
    max = BULK_UPDATE_MAX,
    changeRequestId = null,
    extendScope = false,
    autoLink,
  },
) {
  if (!BULK_ENTITY_TYPES.includes(entityType))
    throw bad('entityType değeri requirement veya testcase olmalıdır.', 400, 'INVALID_FIELD');
  if (!Array.isArray(items) || items.length === 0) throw bad('En az bir öğe seçin.', 400, 'INVALID_FIELD');
  if (items.length > max) throw bad(`Tek istekte en fazla ${max} öğe güncellenebilir.`, 400, 'BULK_TOO_LARGE');
  const bid = batchId && UUID_RE.test(batchId) ? batchId : randomUUID();
  const updater = itemUpdater(entityType);
  const note = optionalChangeNote({ changeNote }) || undefined;
  // Dosyayla gelen not istek gövdesinde değildir. İşlemler açılmadan önce kapsama yazılır.
  if (note && !scopeReason()) setScopeValue('changeReason', note);
  if (!dryRun && !scopeReason())
    await projectTx(pid, async (tx) => {
      // Okunamayan ya da başka projedeki maddenin varlığı gerekçe iletisinden anlaşılmamalı. O satır aşağıda atlanır.
      const type = { in: allowedTypes(await userPermissions(tx, req), 'read', entityType) };
      const model = entityType === 'requirement' ? tx.requirement : tx.testCase;
      const seen = await model.findMany({
        where: { projectId: pid, id: { in: items.map((it) => it.id) }, type },
        select: { id: true },
      });
      await assertItemReviewReasonTx(
        tx,
        seen.map((row) => row.id),
      );
    });
  let reasonRequired = false;
  const crId = typeof changeRequestId === 'string' && changeRequestId.trim() ? changeRequestId.trim() : null;
  const results = [];
  const posts = [];
  const isLead = isProjectLead(req);

  for (const it of items) {
    const id = it.id;
    const res = { id, status: 'skipped' };
    const apply = () =>
      projectTx(pid, (tx) =>
        bulkBatchStore.run({ batchId: bid }, async () => {
          const model = entityType === 'requirement' ? tx.requirement : tx.testCase;
          const cur = await model.findFirst({ where: { id, projectId: pid } });
          if (!cur) throw bad(`${ENTITY_LABEL[entityType]} bulunamadı.`, 404, 'NOT_FOUND');
          const base = { textId: cur.text_id, title: cur.title || '', version: cur.version };
          let result;
          if (it.clearanceLevel !== undefined) {
            if (!isLead)
              throw bad('Gizlilik seviyesini yalnızca Proje Yürütücüsü yükseltebilir.', 403, 'PERMISSION_DENIED');
            if (it.version != null && it.version !== cur.version) {
              throw Object.assign(bad('Kayıt başka biri tarafından değiştirildi.', 409, 'VERSION_CONFLICT'), {
                currentVersion: cur.version,
              });
            }
            const r = await raiseClearanceTx(tx, req, pid, entityType, id, it.clearanceLevel);
            result = {
              ...base,
              changed: r.changed,
              changes: r.changed
                ? [
                    {
                      field: 'clearanceLevel',
                      oldValue: String(r.before.clearanceLevel),
                      newValue: String(it.clearanceLevel),
                    },
                  ]
                : [],
            };
          } else {
            const body = { ...(it.set || {}) };
            if (it.version != null) body.expectedVersion = it.version;
            if (note) body.changeNote = note;
            // Faz 3 kapisi: tum ogeler ayni (onayli / uygulamadaki) degisiklik talebine baglanabilir;
            // normal guncelleme yolu changeRequestGateTx ile dogrular (kapsam, durum, extendScope).
            if (crId) body.changeRequestId = crId;
            if (crId && extendScope === true) body.extendScope = true;
            let nextAssignees;
            let prevAssignees;
            if (it.assignees) {
              prevAssignees = await getAssigneeIds(tx, entityType, id);
              nextAssignees = applyAssignMode(prevAssignees, it.assignees.ids, it.assignees.mode);
              if (!sameAssignees(prevAssignees, nextAssignees)) body.assigneeIds = nextAssignees;
            }
            const hasBody = Object.keys(body).some(
              (k) => !['expectedVersion', 'changeNote', 'changeRequestId', 'extendScope'].includes(k),
            );
            let changes = [];
            let changed = false;
            let undo;
            let newVersion;
            if (hasBody) {
              const r = await updater(req, pid, id, body, { tx, autoLink });
              changes = diffOf(entityType, r.before, r.row, it.set || {});
              // Geri alma: degisen alanlarin ESKI ham degerleri (bkz. POST /bulk/update { items }).
              undo = undoOf(r.before, it.set || {});
              newVersion = r.row.version;
              if (body.assigneeIds) {
                changes.push({
                  field: 'assignees',
                  oldValue: display(prevAssignees),
                  newValue: display(nextAssignees),
                });
                undo = { ...(undo || {}), assignees: { mode: 'replace', ids: prevAssignees } };
              }
              changed = changes.length > 0;
              if (changed && !dryRun)
                posts.push({ post: r.post, contentChanged: r.contentChanged, changed: r.changed });
            } else if (it.version != null && it.version !== cur.version) {
              // Degisiklik yok ama surum oynamis: onizlemede yine de "oynamis" bilgisi verilir.
              changes = [];
            }
            result = { ...base, changed, changes, ...(changed && !dryRun && undo ? { undo, newVersion } : {}) };
          }
          if (dryRun) throw new DryRunRollback(result);
          return result;
        }),
      );
    try {
      const outcome = await apply().catch((e) => {
        if (!dryRun || e?.code !== 'CHANGE_NOTE_REQUIRED' || e.extra?.policy !== 'review') throw e;
        // Ön izleme hep geri alınır. Asıl denetimler geçici bir gerekçeyle sürer ki öteki engeller görünsün.
        reasonRequired = true;
        return withAccessScope(currentClearance(), () => {
          setScopeValue('changeReason', 'Ön izleme');
          return apply();
        });
      });
      Object.assign(res, outcome, { status: outcome.changed ? 'changed' : 'unchanged' });
    } catch (e) {
      if (e instanceof DryRunRollback) {
        Object.assign(res, e.result, { status: e.result.changed ? 'will_change' : 'unchanged' });
      } else {
        const r = skipReasonOf(e);
        Object.assign(res, { status: 'skipped', ...r });
        // Metin kimligi atlanan satirda da gorunsun (liste okunabilir olsun).
        if (!res.textId) {
          const row = await (entityType === 'requirement' ? prisma.requirement : prisma.testCase)
            .findFirst({ where: { id, projectId: pid }, select: { text_id: true, title: true, version: true } })
            .catch(() => null);
          if (row) Object.assign(res, { textId: row.text_id, title: row.title || '', version: row.version });
        }
      }
    }
    delete res.changed;
    results.push(res);
  }

  // Kaskad (durum / dogrulama / onay yeniden hesabi) tum guncellemelerden SONRA bir kez.
  if (!dryRun) {
    const pick = posts.find((p) => (entityType === 'requirement' ? p.changed : p.contentChanged));
    if (pick) await pick.post();
  }

  const counts = {
    total: results.length,
    [dryRun ? 'willChange' : 'changed']: results.filter((r) => r.status === 'will_change' || r.status === 'changed')
      .length,
    unchanged: results.filter((r) => r.status === 'unchanged').length,
    skipped: results.filter((r) => r.status === 'skipped').length,
  };

  if (!dryRun) {
    const fields = [...new Set(results.flatMap((r) => (r.changes || []).map((c) => c.field)))];
    await projectTx(pid, (tx) =>
      audit(tx, pid, {
        action: 'BULK_UPDATE',
        entityType,
        entityId: bid,
        textId: null,
        actor: actorOf(req),
        field: fields.join(',') || null,
        newValue: auditValue({
          batchId: bid,
          source: label || 'bulk',
          counts,
          skipped: results
            .filter((r) => r.status === 'skipped')
            .slice(0, 50)
            .map((r) => ({ textId: r.textId, code: r.code })),
        }),
        message: `Toplu güncelleme${label ? ` (${label})` : ''}: ${counts.total} öğe — ${counts.changed} değişti, ${counts.unchanged} değişmedi, ${counts.skipped} atlandı. ${batchTag(bid)}`,
        ...(note ? { reason: note } : {}),
      }),
    );
  }
  return { batchId: bid, dryRun: Boolean(dryRun), ...(reasonRequired ? { reasonRequired } : {}), counts, results };
}

/** `change` nesnesini ogelere ayni uygulanacak { set | assignees | clearanceLevel } parcasina cevirir. */
export async function buildChange(pid, entityType, change) {
  if (!change || typeof change !== 'object') throw bad('change zorunlu.', 400, 'INVALID_FIELD');
  const field = String(change.field || '');
  const value = change.value;
  if (field === 'plannedVerificationMethod') {
    if (entityType !== 'requirement')
      throw bad('Planlanan doğrulama yöntemi yalnızca gereksinimlerde kullanılabilir.', 400, 'INVALID_FOR_TYPE');
    return { set: { plannedVerificationMethod: normalizePlannedMethod(value === undefined ? null : value) } };
  }
  if (field === 'verificationMethod') {
    if (entityType !== 'testcase')
      throw bad('Doğrulama yöntemi yalnızca testlerde değiştirilebilir.', 400, 'INVALID_FOR_TYPE');
    if (!VERIFICATION_METHODS.includes(value))
      throw bad(`Geçersiz doğrulama yöntemi (${VERIFICATION_METHODS.join(' | ')}).`, 400, 'INVALID_VALUE');
    return { set: { verificationMethod: value } };
  }
  if (field === 'field') {
    if (value != null && typeof value !== 'string') throw bad('Konu alanı metin olmalıdır.', 400, 'INVALID_VALUE');
    return { set: { field: value == null || String(value).trim() === '' ? null : String(value).trim() } };
  }
  if (field === 'componentId') {
    if (entityType !== 'requirement') throw bad('Bileşen yalnızca gereksinimlere atanabilir.', 400, 'INVALID_FOR_TYPE');
    return { set: { componentId: value == null || value === '' ? null : String(value) } };
  }
  if (field.startsWith('attribute:')) {
    const key = field.slice('attribute:'.length);
    const defs = (await listDefs(prisma, pid, entityType)).filter((d) => d.key === key);
    if (!defs.length) throw bad(`Bilinmeyen öznitelik: "${key}".`, 400, 'INVALID_FIELD');
    // Deger tur/secenek dogrulamasi (tek oge uzerinde gerceklesen kontrolle ayni kural, erken ve toplu).
    validateAndMergeAttributes(
      defs.map((d) => ({ ...d, required: false })),
      { [key]: value === undefined ? null : value },
      {},
    );
    return { set: { attributes: { [key]: value === undefined ? null : value } } };
  }
  if (field === 'assignees') {
    const mode = change.mode;
    if (!['add', 'replace', 'remove'].includes(mode))
      throw bad('mode değeri add, replace veya remove olmalıdır.', 400, 'INVALID_FIELD');
    const ids = Array.isArray(change.ids) ? change.ids.filter((x) => typeof x === 'string') : [];
    if (mode !== 'replace' && ids.length === 0) throw bad('En az bir kişi seçin.', 400, 'INVALID_FIELD');
    return { assignees: { mode, ids } };
  }
  if (field === 'clearanceLevel') {
    const level = Number(value);
    if (!isValidClearanceLevel(level))
      throw bad('Gizlilik seviyesi (clearanceLevel) 1 ile 5 arasında olmalıdır.', 400, 'INVALID_VALUE');
    if (level > (currentClearance() ?? 1))
      throw bad('Seçilen derece bu işlem için izin verilen sınırı aşıyor.', 403, 'PERMISSION_DENIED');
    return { clearanceLevel: level };
  }
  throw bad(`Bilinmeyen alan: "${field.slice(0, 40)}".`, 400, 'INVALID_FIELD');
}

export function bulkEditRouter() {
  const r = express.Router({ mergeParams: true });

  r.post(
    '/bulk/update',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const b = req.body || {};
      // Geri alma / Excel: oge basina ayri `set` (items) — yalniz izinli alanlar, ayni guncelleme yolu.
      if (Array.isArray(b.items)) {
        const SET_KEYS = [
          'title',
          'field',
          'plannedVerificationMethod',
          'verificationMethod',
          'componentId',
          'attributes',
        ];
        const items = b.items.slice(0, BULK_UPDATE_MAX + 1).map((x) => {
          const set = {};
          for (const k of SET_KEYS) if (x?.set && x.set[k] !== undefined) set[k] = x.set[k];
          const a = x?.assignees;
          return {
            id: String(x?.id || ''),
            version: Number.isInteger(x?.version) ? x.version : undefined,
            set,
            ...(a && ['add', 'replace', 'remove'].includes(a.mode)
              ? {
                  assignees: {
                    mode: a.mode,
                    ids: Array.isArray(a.ids) ? a.ids.filter((v) => typeof v === 'string') : [],
                  },
                }
              : {}),
          };
        });
        res.json(
          await runBulkUpdate(req, pid, {
            entityType: b.entityType,
            items,
            dryRun: b.dryRun === true,
            changeNote: b.changeNote,
            label: b.label === 'undo' ? 'undo' : 'items',
            changeRequestId: b.changeRequestId,
            extendScope: b.extendScope === true,
          }),
        );
        return;
      }

      const ids = Array.isArray(b.ids) ? [...new Set(b.ids.filter((x) => typeof x === 'string' && x))] : [];
      if (ids.length === 0) throw bad('En az bir öğe seçin.', 400, 'INVALID_FIELD');
      if (ids.length > BULK_UPDATE_MAX)
        throw bad(`Tek istekte en fazla ${BULK_UPDATE_MAX} öğe güncellenebilir.`, 400, 'BULK_TOO_LARGE');
      const part = await buildChange(pid, b.entityType, b.change);
      const versions = b.versions && typeof b.versions === 'object' ? b.versions : {};
      const items = ids.map((id) => ({
        id,
        version: Number.isInteger(versions[id]) ? versions[id] : undefined,
        ...part,
      }));
      const out = await runBulkUpdate(req, pid, {
        entityType: b.entityType,
        items,
        dryRun: b.dryRun === true,
        changeNote: b.changeNote,
        batchId: b.batchId,
        label: `${b.change.field}`,
        changeRequestId: b.changeRequestId,
        extendScope: b.extendScope === true,
      });
      res.json(out);
    }),
  );

  return r;
}
