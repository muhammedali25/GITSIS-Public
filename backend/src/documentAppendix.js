import { notify } from './notifications.js';
import { memberCanSee, projectMembers } from './reviewCommon.js';

// Yalnızca kesinleşen revizyonlar. Okurken türetilen taslak etiketleri bildirim üretmez.
// Çağıran, proje kilidi altında güncellenen dokümanın önceki ve sonraki halini iletir.
export async function notifyAppendixRevisionTx(tx, pid, actorId, before, after) {
  if (before.versionLabel === after.versionLabel && before.sourceDocumentId === after.sourceDocumentId) return;
  const mains = await tx.document.findMany({
    where: {
      projectId: pid,
      ownerId: { not: null },
      linksTo: { some: { projectId: pid, kind: 'appendix', fromDocumentId: after.id } },
    },
    select: { id: true, code: true, ownerId: true, clearanceLevel: true },
  });
  if (!mains.length) return;
  const owners = [...new Set(mains.map((d) => d.ownerId))];
  const members = await projectMembers(tx, pid, owners);
  for (const main of mains) {
    const clearanceLevel = Math.max(main.clearanceLevel, after.clearanceLevel);
    if (!memberCanSee(members.get(main.ownerId), { clearanceLevel })) continue;
    await notify(tx, {
      type: 'document_appendix_revised',
      projectId: pid,
      recipients: [main.ownerId],
      actorId,
      allowSelf: true,
      clearanceLevel,
      title: `${main.code} dokümanının eki güncellendi`,
      body: `${after.code} · ${after.title}` + (after.versionLabel ? ` · ${after.versionLabel}` : ''),
      mailLine: 'Sahibi olduğunuz dokümanın eki güncellendi.',
      target: { page: 'document', projectId: pid, documentId: after.id, mainDocumentCode: main.code },
    });
  }
}
