import { audit } from './chainCommon.js';
import { AUTOMATION_EVENTS, ITEM_ENTITY_TYPES, effectiveState, loadWorkflowModel, stateOf } from './workflow.js';

export const AUTOMATIC_TRANSITION_KEY = { review_closed: '__auto_review_closed', consensus: '__auto_consensus' };

// ---------------------------------------------------------------------------
//  Adim 10: otomatik gecisler (gozden gecirme kapanisi, oy birligi)
// ---------------------------------------------------------------------------
/**
 * Olay sonrasi otomatik gecisleri uygular (cagiranin transaction'inda). Tanimlarda bu
 * olay icin kural yoksa SORGU YOK (yerlesik tanimda hic kural yoktur = bugun).
 * @param items [{ entityType, entityId, version?, before? }] — review_closed: versionAtClose
 *   ogenin guncel surumuyle ayniysa; consensus: `before` = onaydan ONCEKI satir.
 * @returns yazilan gecis kayitlari
 */
export async function applyAutomationsTx(
  tx,
  pid,
  event,
  items,
  { actor = null, actorName = null, reason = null } = {},
) {
  if (!AUTOMATION_EVENTS.includes(event) || !items?.length) return [];
  const wfm = await loadWorkflowModel(tx, pid);
  if (wfm.isBuiltin || !wfm.workflows.some((w) => w.isActive && (w.automations || []).some((a) => a.event === event)))
    return [];
  const out = [];
  for (const it of items) {
    if (!ITEM_ENTITY_TYPES.includes(it.entityType)) continue;
    const model = it.entityType === 'requirement' ? tx.requirement : tx.testCase;
    const row = await model.findFirst({ where: { id: it.entityId, projectId: pid } });
    if (!row) continue;
    const wf = wfm.workflowFor(row.type);
    const rules = (wf?.automations || []).filter((a) => a.event === event);
    if (!rules.length) continue;
    let from;
    if (event === 'review_closed') {
      if (it.version !== undefined && it.version !== row.version) continue;
      from = effectiveState(wf, row);
    } else {
      if (row.approvalStatus !== 'Approved') continue;
      from = effectiveState(wf, { ...row, ...(it.before || {}), approvalStatus: 'Pending' });
    }
    const rule = rules.find((a) => a.from.includes(from.key));
    if (!rule) continue;
    const to = stateOf(wf, rule.to);
    if (!to) continue;
    // Onay durumu turetilir: yalniz gecmis kaydi. Diger hedefler saklanir.
    if (!to.approval) await model.updateMany({ where: { id: row.id }, data: { workflowState: to.key } });
    const rec = await tx.workflowTransition.create({
      data: {
        projectId: pid,
        entityType: it.entityType,
        entityId: row.id,
        itemCode: row.text_id || '',
        itemVersion: row.version,
        workflowKey: wf.key,
        transitionKey: AUTOMATIC_TRANSITION_KEY[event],
        fromState: from.key,
        toState: to.key,
        automatic: true,
        reason: reason ? String(reason).slice(0, 2000) : null,
        actorId: actor,
        actorName,
        clearanceLevel: row.clearanceLevel ?? 1,
      },
    });
    await audit(tx, pid, {
      action: 'WORKFLOW_TRANSITION',
      entityType: it.entityType,
      entityId: row.id,
      textId: row.text_id,
      actor,
      field: 'workflowState',
      oldValue: from.key,
      newValue: to.key,
      clearanceLevel: row.clearanceLevel ?? 1,
      message: `${it.entityType === 'requirement' ? 'Gereksinim' : 'Test'} ${row.text_id}: ${from.name} → ${to.name} (otomatik: ${
        event === 'review_closed' ? 'gözden geçirme kapandı' : 'oy birliği'
      }).`,
    });
    out.push(rec);
  }
  return out;
}

// The caller holds the project lock and passes only actual approval-status transitions.
// L18: the same single hook writes the "approval_completed" notification (no duplicates:
// each Pending -> Approved transition reaches here exactly once).
export async function applyConsensusAutomationsTx(tx, pid, items) {
  const out = await applyAutomationsTx(tx, pid, 'consensus', items, { reason: 'Oy birliğiyle onaylandı.' });
  if (items?.length) {
    const { markCompletedDocumentsTx, notifyApprovalCompletedTx } = await import('./approvalFlow.js');
    // Dongu 2: belgenin onayi tamamlandiysa saklanan kilit bilgisi (bildirimden once, ayni transaction).
    await markCompletedDocumentsTx(tx, pid, items);
    await notifyApprovalCompletedTx(tx, pid, items);
  }
  return out;
}
