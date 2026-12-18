// Belge profilleri madde sınıfları eklemez. Proje ve göç için tek başlangıç modeli.
import { BUILTIN_ITEM_TYPES, BUILTIN_LINK_TYPES, BUILTIN_LINK_RULES, REQUIREMENT_TYPE_KEY } from './dataModel.js';

const profile = Object.freeze({
  itemTypes: Object.freeze([]),
  linkTypes: Object.freeze([]),
  decomposition: Object.freeze([REQUIREMENT_TYPE_KEY]),
  decompositionOnForNew: true,
});
export const PROFILE_MODELS = Object.freeze({ general: profile, do178c: profile, empty: profile });

export function profileModelRows() {
  return {
    itemTypes: BUILTIN_ITEM_TYPES.map((t) => ({ ...t, defaultAttributes: { ...t.defaultAttributes } })),
    linkTypes: BUILTIN_LINK_TYPES.map((t) => ({ ...t, cardinality: { ...t.cardinality } })),
    rules: BUILTIN_LINK_RULES.map((r) => ({ ...r })),
  };
}

export function profileModelSummary() {
  return profile;
}

/**
 * Projeye profil modelini tohumlar (EKSIK satirlari ekler; mevcutlara
 * dokunmaz) ve dataModelVersion'u artirir. Cagiranin istemcisi/transaction'i ile.
 * @returns {Promise<{itemTypes:string[], linkTypes:string[], rules:number, version:number}>}
 */
export async function seedDataModel(db, projectId, profileKey) {
  const rows = profileModelRows(profileKey);
  const [haveTypes, haveLinks, haveRules] = await Promise.all([
    db.itemType.findMany({ where: { projectId }, select: { key: true } }),
    db.linkType.findMany({ where: { projectId }, select: { key: true } }),
    db.linkRule.findMany({ where: { projectId }, select: { linkTypeKey: true, fromItemType: true, toItemType: true } }),
  ]);
  const ht = new Set(haveTypes.map((t) => t.key));
  const hl = new Set(haveLinks.map((t) => t.key));
  const hr = new Set(haveRules.map((r) => `${r.linkTypeKey}|${r.fromItemType}|${r.toItemType}`));
  const addTypes = rows.itemTypes.filter((t) => !ht.has(t.key));
  const addLinks = rows.linkTypes.filter((t) => !hl.has(t.key));
  const addRules = rows.rules.filter((r) => !hr.has(`${r.linkTypeKey}|${r.fromItemType}|${r.toItemType}`));
  if (addTypes.length) await db.itemType.createMany({ data: addTypes.map((t) => ({ projectId, ...t })) });
  if (addLinks.length) await db.linkType.createMany({ data: addLinks.map((t) => ({ projectId, ...t })) });
  if (addRules.length) await db.linkRule.createMany({ data: addRules.map((r) => ({ projectId, ...r })) });
  let version = null;
  if (addTypes.length || addLinks.length || addRules.length) {
    const p = await db.project.update({
      where: { id: projectId },
      data: { dataModelVersion: { increment: 1 } },
      select: { dataModelVersion: true },
    });
    version = p.dataModelVersion;
  }
  return {
    itemTypes: addTypes.map((t) => t.key),
    linkTypes: addLinks.map((t) => t.key),
    rules: addRules.length,
    version,
  };
}
