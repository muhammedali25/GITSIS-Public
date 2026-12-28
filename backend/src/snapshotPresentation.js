import { currentClearance } from './access.js';
import { isValidClearanceLevel } from './constants.js';
import { componentKeyOf } from './dataModel.js';
import { permits } from './permissions.js';
import { richPlainText } from './richText.js';

// Project and module detail count all captured rows, including supporting records.
// Document versions have separate read gates and are not counted by this route.
export async function snapshotItemTotals(prisma, rows) {
  const ids = rows.filter((row) => !row.documentId && ['project', 'module'].includes(row.scope)).map((row) => row.id);
  const totals = new Map(ids.map((id) => [id, 0]));
  if (ids.length) {
    const counts = await prisma.snapshotItem.groupBy({
      by: ['snapshotId'],
      where: { snapshotId: { in: ids } },
      _count: { _all: true },
    });
    for (const row of counts) totals.set(row.snapshotId, row._count._all);
  }
  return totals;
}

// Only describe the side that actually exists. Never look up a current title for a frozen row.
export function snapshotIdentityFields(projectId, perms, entityType, row, status) {
  if (!permits(perms, 'read') || (row.projectId && row.projectId !== projectId)) return [];
  if (
    row.clearanceLevel != null &&
    (!isValidClearanceLevel(row.clearanceLevel) || row.clearanceLevel > (currentClearance() ?? 1))
  )
    return [];
  const text = (value) => (typeof value === 'string' ? value.trim() : '');
  let field, value;
  if (entityType === 'glossary') {
    field = 'term';
    value = text(row.term);
  } else if (entityType === 'requirement' || entityType === 'testcase') {
    const component = componentKeyOf(entityType, row.type);
    if (!component || component === 'unknown-item-type' || !permits(perms, 'read', component)) return [];
    field = 'title';
    value = text(row.title);
    if (!value && text(row.description)) {
      field = 'description';
      const plain = richPlainText(row.description).replace(/\s+/g, ' ').trim();
      value = plain.length > 120 ? plain.slice(0, 119) + '…' : plain;
    }
  } else if (entityType === 'attributeDef') {
    field = 'label';
    value = text(row.label);
  }
  if (!value || (status !== 'added' && status !== 'removed')) return [];
  return [{ field, from: status === 'removed' ? value : null, to: status === 'added' ? value : null }];
}
