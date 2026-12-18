import { assertClearance } from './access.js';
import { isValidClearanceLevel } from './constants.js';

// Allowed labels for new documents and explicit classification changes in one project.
// Unchanged records keep their original label, including the historical value 5.
const bad = (message, status, code) => Object.assign(new Error(message), { status, code });

export function normalizeDocumentClassification(value) {
  const levels = value?.levels;
  if (
    !Array.isArray(levels) ||
    !levels.length ||
    levels.length > 4 ||
    !levels.every((level) => Number.isInteger(level) && level >= 1 && level <= 4) ||
    new Set(levels).size !== levels.length ||
    !levels.includes(value.defaultLevel)
  ) {
    throw bad(
      'En az bir gizlilik derecesi seçin. Varsayılan derece bu listede olmalıdır.',
      400,
      'INVALID_DOCUMENT_CLASSIFICATION',
    );
  }
  return { defaultLevel: value.defaultLevel, levels: [...levels].sort((a, b) => a - b) };
}

export async function documentClassFor(db, projectId, requested, floor = 1) {
  const project = await db.project.findUnique({ where: { id: projectId }, select: { documentClassification: true } });
  if (!project) throw bad('Proje bulunamadı.', 404, 'NOT_FOUND');
  const policy =
    project.documentClassification == null ? null : normalizeDocumentClassification(project.documentClassification);
  const raw = requested ?? policy?.defaultLevel ?? 1;
  const choice = typeof raw === 'string' && /^[1-5]$/.test(raw) ? Number(raw) : raw;
  if (!isValidClearanceLevel(choice) || !isValidClearanceLevel(floor) || (choice === 5 && floor !== 5))
    throw bad('Geçersiz gizlilik derecesi.', 400, 'INVALID_CLEARANCE');
  // Imports may raise the document to the source label, never lower it to fit policy.
  const minimum = Math.max(choice, floor);
  const level = policy && requested == null ? policy.levels.find((v) => v >= minimum) : minimum;
  if (policy && !policy.levels.includes(level))
    throw bad(
      'Bu gizlilik derecesi proje ayarlarında açık değil. Doküman kaydedilmedi.',
      409,
      'DOCUMENT_CLASS_NOT_ALLOWED',
    );
  assertClearance(level);
  return level;
}
