// ============================================================================
//  itemCreate.js — 2b-2: test olusturma yardimcilari (tek yol) + "kopyalandi"
//  izi. Kullananlar: itemOps.js (cogaltma, dogrulayan test), specDocuments.js
//  (test belgesinde yeni test maddesi). Gereksinim icin createRequirementTx
//  (chainCommon.js) zaten var; test icin POST /testcases ile AYNI kurallar:
//  tip + izin (add_test), gizlilik, oznitelik dogrulamasi, test tanimi
//  (adimlar), benzersiz kod (IdCounter + UsedIdentifier), CREATE denetimi.
// ============================================================================
import { prisma, bad, audit, assertPerm, labelOf } from './chainCommon.js';
import { STATUS, isValidClearanceLevel } from './constants.js';
import { componentKeyOf, currentModel } from './dataModel.js';
import { cleanRichText } from './sanitize.js';
import { prepareRichText } from './richRefs.js';
import { listDefs, validateAndMergeAttributes, extractAttributeInput } from './attributes.js';
import { assertClearance } from './access.js';
import { nextTextIdBatch } from './idGen.js';
import { normalizeTestDefinition } from './testRuns.js';
import { withTadDefs } from './tadFields.js';
import { prepareTadText } from './tadText.js';
import { userPermissions } from './permissions.js';

/** "Kopyalandigi madde" izi: tek metin oznitelik (yoksa tanim otomatik acilir). */
export const COPIED_FROM_KEY = 'copied_from';
const COPIED_FROM_DEF = {
  key: COPIED_FROM_KEY,
  label: 'Kopyalandığı madde',
  entityType: 'both',
  dataType: 'text',
  required: false,
};

/** Izin oznitelik tanimi yoksa ayni transaction'da olusturur (ATTRIBUTE_CREATE denetimli). */
export async function ensureCopiedFromDef(tx, pid, actor) {
  const existing = await tx.attributeDefinition.findFirst({ where: { projectId: pid, key: COPIED_FROM_KEY } });
  if (existing) return existing;
  const count = await tx.attributeDefinition.count({ where: { projectId: pid } });
  const created = await tx.attributeDefinition.create({
    data: { projectId: pid, ...COPIED_FROM_DEF, order: count },
  });
  await audit(tx, pid, {
    action: 'ATTRIBUTE_CREATE',
    entityType: 'attribute',
    entityId: created.id,
    actor,
    message: `Öznitelik oluşturuldu: ${COPIED_FROM_DEF.label} (çoğaltma izi).`,
  });
  return created;
}

/**
 * Yeni test istegini dogrular (izin, tip, gizlilik, oznitelik, test tanimi).
 * @returns {Promise<object>} createTestCaseTx spec'i
 */
export async function prepareNewTestCase(req, pid, docType, input, { defaultType } = {}) {
  const b = input && typeof input === 'object' ? input : {};
  const type = b.type || defaultType || docType?.testTypes?.[0];
  if (!currentModel().isCreatableType('test', type)) throw bad('Geçersiz test türü.', 400, 'INVALID_TYPE');
  if (docType?.testTypes?.length && !docType.testTypes.includes(type))
    throw bad(`Bu doküman türünde “${type}” testi oluşturulamaz.`, 400, 'INVALID_TYPE');
  await assertPerm(req, 'add_test', componentKeyOf('testcase', type));
  for (const k of ['title', 'description', 'field']) {
    if (b[k] != null && typeof b[k] !== 'string') throw bad(`${k} metin olmalı.`, 400, 'INVALID_FIELD');
  }
  const title = (b.title || '').trim();
  if (title.length > 500) throw bad('Başlık en fazla 500 karakter olabilir.', 400, 'INVALID_FIELD');
  const clearanceLevel = b.clearanceLevel != null ? Number(b.clearanceLevel) : 1;
  if (!isValidClearanceLevel(clearanceLevel))
    throw bad('Gizlilik seviyesi (clearanceLevel) 1 ile 5 arasında olmalıdır.', 400, 'INVALID_CLEARANCE');
  assertClearance(clearanceLevel);
  const defs = (await listDefs(prisma, pid, 'testcase')).map((d) => ({ ...d, required: false }));
  const inputAttrs = extractAttributeInput(b);
  const attributes = validateAndMergeAttributes(withTadDefs(defs, inputAttrs), inputAttrs, {}, { isCreate: false });
  const definition = { ...normalizeTestDefinition(b), attributes };
  await prepareTadText(prisma, req, pid, definition, clearanceLevel);
  const description = cleanRichText((b.description || '').trim());
  return {
    type,
    title,
    description: await prepareRichText(prisma, pid, description, {
      clearanceLevel,
      perms: description.includes('data-') ? await userPermissions(prisma, req) : null,
    }),
    field: b.field ? String(b.field).trim() || null : null,
    clearanceLevel,
    ...definition,
  };
}

/** Test olusturur (dogrulama CAGIRANDA). Ayni transaction'da CREATE denetimi. */
export async function createTestCaseTx(tx, pid, spec) {
  const textId = spec.textId || (await nextTextIdBatch(tx, pid, spec.type, true, 1))[0];
  const created = await tx.testCase.create({
    data: {
      projectId: pid,
      clearanceLevel: spec.clearanceLevel ?? 1,
      text_id: textId,
      title: spec.title || '',
      description: spec.description || '',
      type: spec.type,
      field: spec.field || null,
      attributes: spec.attributes || {},
      verificationMethod: spec.verificationMethod ?? undefined,
      preconditions: spec.preconditions ?? undefined,
      steps: spec.steps ?? undefined,
      status: STATUS.IN_REVIEW,
      verificationStatus: 'Not Run',
      author: spec.author || null,
    },
  });
  await audit(tx, pid, {
    action: 'CREATE',
    entityType: 'testcase',
    entityId: created.id,
    textId: created.text_id,
    actor: spec.actor,
    message: spec.message || `Yeni test senaryosu: "${labelOf(created)}" (${created.type}).`,
  });
  return created;
}
