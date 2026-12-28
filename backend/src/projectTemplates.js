// ============================================================================
//  projectTemplates.js — Adim 10 (IP-9.3; 00 §11 "Proje sablonu: proje yapisi
//  sablon olarak kaydedilebilir"; 09 SK-10 b, 3.3.10 / 3.3.11; sozlesme 16 §3).
//
//  Bir projenin YAPISI (oge ICERIGI YOK) kurum duzeyinde sablon olarak saklanir ve
//  proje acilirken yerlesik profillerin yaninda secilir:
//    ayarlar (onay politikasi, supheli yayilimi, talep politikalari, kalite ayarlari,
//    degisiklik notu, baseline imza anlamlari, parca no bicimi), belge tipleri ve cikti
//    profilleri, veri modeli (madde tipleri, bag tipleri, kurallar), yasam donguleri,
//    oznitelik tanimlari, alan (disiplin) listesi, kenar cubugu (gruplar + sayfalar),
//    yakalama kural setleri, bos belge kaplari (kod, baslik, tip, ust belge).
//  Asla kopyalanmayanlar: gereksinim / test / bag / sozluk / yorum / gozden gecirme /
//  baseline / kutuphane dosyalari (Word sablonlari, logo dahil) / uyeler / kod oneki.
//
//  Gizlilik: yalniz kaydedenin GORDUGU bos belge kaplari alinir; sablonun etiketi en
//  gizli kabin etiketidir ve listeleme / kullanma bu seviyeyle suzulur. Yetki: kaydetme
//  kaynak projenin lideri (ya da manage_projects); listeleme / kullanma create_project
//  yetenegi; guncelleme / silme sablonu kaydeden ya da yonetici. Her degisiklik
//  SystemAuditLog'a, kaydetme ayrica kaynak projenin AuditLog'una yazilir.
//  Sablon degisikligi o sablondan acilmis projeleri DEGISTIRMEZ (kopya, baglanti yok).
// ============================================================================
import { normalizeHazardSettings, effectiveHazardSettings } from './hazards.js';
import express from 'express';
import { createHash } from 'node:crypto';
import { clearanceWhere, currentClearance, MAX_DATA_LEVEL } from './access.js';
import {
  prisma,
  bad,
  wrap,
  actorOf,
  audit,
  authorNameOf,
  reasonOf,
  isProjectLead,
  DEFAULT_DOCUMENT_VERSION_LABEL,
} from './chainCommon.js';
import { permits, userPermissions } from './permissions.js';
import { normalizeWorkflow } from './workflow.js';
import { PROFILE_KEYS } from './docProfiles.js';
import { parentLinkKind } from './documentMap.js';

export const TEMPLATE_FORMAT = 'gitsis-project-template';
export const TEMPLATE_FORMAT_VERSION = 1;
export const TEMPLATE_KEY_RE = /^[a-z][a-z0-9_-]{1,59}$/;

/** Sablona giren proje ayarlari (Project kolonlari). */
export const SETTING_FIELDS = Object.freeze([
  'partNoFormat',
  'partNoBlockStep',
  'requireFourEyes',
  'requireSignature',
  'minApprovers',
  'approvalRequiresClosedReview',
  'baselineRequiresApproved',
  'baselineSignatureRoles',
  'suspectPropagation',
  'suspectMaxDepth',
  'changeRequiresRequest',
  'changeRequestCloseRequiresApproval',
  'qualitySettings',
  'approvalRequiresQuality',
  'changeNoteRequired',
]);
const OMIT = new Set(['id', 'projectId', 'createdAt', 'updatedAt']);
const strip = (row, extraOmit = []) =>
  Object.fromEntries(Object.entries(row).filter(([k]) => !OMIT.has(k) && !extraOmit.includes(k)));
// Kararli JSON (anahtarlar sirali): JSONB anahtar sirasini degistirdigi icin ozet bunun uzerinden.
const stable = (v) =>
  Array.isArray(v)
    ? `[${v.map(stable).join(',')}]`
    : v && typeof v === 'object'
      ? `{${Object.keys(v)
          .filter((k) => v[k] !== undefined)
          .sort()
          .map((k) => `${JSON.stringify(k)}:${stable(v[k])}`)
          .join(',')}}`
      : JSON.stringify(v ?? null);
export const hashOf = (content) => createHash('sha256').update(stable(content)).digest('hex');

/**
 * Eski sablonlarda belgeye ozel tip imi `exportProfile.dedicated` JSON anahtarindaydi; artik
 * DocumentType.dedicated sutunu. Uygularken im sutuna tasinir, profilden cikarilir.
 */
function legacyDedicated(t) {
  const p = t.exportProfile;
  if (!p || typeof p !== 'object' || Array.isArray(p) || !Object.hasOwn(p, 'dedicated')) return {};
  const { dedicated, ...rest } = p;
  return { dedicated: t.dedicated === true || dedicated === true, exportProfile: rest };
}

/** Cikti profilinden kutuphane dosyasi atiflari atilir (dosyalar sablona girmez). */
function cleanExportProfile(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return {};
  const out = {};
  for (const [k, v] of Object.entries(p)) if (!/fileid$/i.test(k)) out[k] = v;
  return out;
}

/**
 * Projenin yapisini okur (istek kapsamli istemciyle: belge kaplari gizlilik suzgecinden
 * gecer). Icerik YOK.
 */
export async function captureProjectStructure(db, pid) {
  const project = await db.project.findUnique({ where: { id: pid } });
  if (!project) throw bad('Proje bulunamadı.', 404, 'NOT_FOUND');
  const [docTypes, itemTypes, linkTypes, linkRules, workflows, attrDefs, fields, navGroups, navItems, ruleSets, docs] =
    await Promise.all([
      db.documentType.findMany({ where: { projectId: pid }, orderBy: [{ sortIndex: 'asc' }, { key: 'asc' }] }),
      db.itemType.findMany({ where: { projectId: pid }, orderBy: [{ rank: 'asc' }, { key: 'asc' }] }),
      db.linkType.findMany({ where: { projectId: pid }, orderBy: [{ rank: 'asc' }, { key: 'asc' }] }),
      db.linkRule.findMany({
        where: { projectId: pid },
        orderBy: [{ linkTypeKey: 'asc' }, { fromItemType: 'asc' }, { toItemType: 'asc' }],
      }),
      db.workflow.findMany({ where: { projectId: pid }, orderBy: [{ isDefault: 'desc' }, { key: 'asc' }] }),
      db.attributeDefinition.findMany({ where: { projectId: pid }, orderBy: [{ order: 'asc' }, { key: 'asc' }] }),
      db.projectField.findMany({ where: { projectId: pid }, orderBy: { name: 'asc' } }),
      db.navGroup.findMany({ where: { projectId: pid }, orderBy: { order: 'asc' } }),
      db.navItem.findMany({ where: { projectId: pid }, orderBy: { order: 'asc' } }),
      db.captureRuleSet.findMany({ where: { projectId: pid }, orderBy: { name: 'asc' } }),
      db.document.findMany({
        where: { projectId: pid },
        orderBy: [{ createdAt: 'asc' }, { code: 'asc' }],
        select: {
          id: true,
          typeKey: true,
          code: true,
          title: true,
          description: true,
          parentDocumentId: true,
          clearanceLevel: true,
        },
      }),
    ]);
  const docIndex = new Map(docs.map((d, i) => [d.id, i]));
  // Belgeye ozel (sablonsuz) tipin adi belgenin adidir: yalniz okunabilir belgesi olan tip sablona girer.
  const docTypeKeys = new Set(docs.map((d) => d.typeKey));
  const visibleTypes = docTypes.filter((t) => t.dedicated !== true || docTypeKeys.has(t.key));
  const groupName = new Map(navGroups.map((g) => [g.id, g.name]));
  const content = {
    format: TEMPLATE_FORMAT,
    formatVersion: TEMPLATE_FORMAT_VERSION,
    profile: project.profile,
    settings: Object.fromEntries(SETTING_FIELDS.map((k) => [k, project[k] ?? null])),
    documentTypes: visibleTypes.map((t) => ({ ...strip(t), exportProfile: cleanExportProfile(t.exportProfile) })),
    dataModel: itemTypes.length
      ? {
          itemTypes: itemTypes.map((t) => strip(t)),
          linkTypes: linkTypes.map((t) => strip(t)),
          linkRules: linkRules.map((r) => strip(r)),
        }
      : null,
    workflows: workflows.length ? workflows.map((w) => strip(w, ['version', 'createdBy', 'updatedBy'])) : null,
    attributeDefinitions: attrDefs.map((a) => strip(a)),
    fields: fields.map((f) => f.name),
    nav:
      navGroups.length || navItems.length
        ? {
            groups: navGroups.map((g) => ({ name: g.name, order: g.order })),
            items: navItems.map((i) => ({
              group: i.groupId ? (groupName.get(i.groupId) ?? null) : null,
              pageKey: i.pageKey,
              label: i.label,
              fieldFilter: i.fieldFilter,
              typeFilter: i.typeFilter,
              order: i.order,
            })),
          }
        : null,
    captureRuleSets: ruleSets.map((r) => ({
      name: r.name,
      description: r.description,
      customer: r.customer,
      rules: r.rules,
    })),
    documents: docs.map((d) => ({
      typeKey: d.typeKey,
      code: d.code,
      title: d.title,
      description: d.description,
      parentIndex:
        d.parentDocumentId != null && docIndex.has(d.parentDocumentId) ? docIndex.get(d.parentDocumentId) : null,
      clearanceLevel: d.clearanceLevel,
    })),
  };
  // Adim 10 (IP-9.7): tehlike modulu ACIKSA modul ayari (risk matrisi vb.) yapinin parcasidir;
  // kapaliyken anahtar hic yazilmaz (bugunku sablon icerigi ve ozeti aynen).
  if (project.hazardsEnabled)
    content.hazards = { enabled: true, settings: effectiveHazardSettings(project.hazardSettings, project.profile) };
  return content;
}

/** Ozet (liste ve onizleme icin; icerik yok). */
export function summarize(content) {
  return {
    profile: content.profile,
    documentTypes: content.documentTypes?.length ?? 0,
    itemTypes: content.dataModel?.itemTypes?.length ?? null,
    linkTypes: content.dataModel?.linkTypes?.length ?? null,
    linkRules: content.dataModel?.linkRules?.length ?? null,
    workflows: content.workflows?.length ?? null,
    attributeDefinitions: content.attributeDefinitions?.length ?? 0,
    fields: content.fields?.length ?? 0,
    navItems: content.nav?.items?.length ?? null,
    captureRuleSets: content.captureRuleSets?.length ?? 0,
    documents: content.documents?.length ?? 0,
  };
}

const maxLevel = (content) => Math.max(1, ...(content.documents || []).map((d) => Number(d.clearanceLevel) || 1));

/**
 * Ice aktarilan / saklanan icerigi dogrular (yapisal; bilinmeyen anahtar atilir).
 * @throws 400 INVALID_TEMPLATE
 */
export function validateTemplateContent(c) {
  const fail = (m, field) => {
    throw bad(m, 400, 'INVALID_TEMPLATE', field ? { field } : undefined);
  };
  if (!c || typeof c !== 'object') fail('Şablon içeriği bir nesne olmalı.');
  if (c.format !== TEMPLATE_FORMAT) fail(`format "${TEMPLATE_FORMAT}" olmalı.`, 'format');
  if (c.formatVersion !== TEMPLATE_FORMAT_VERSION)
    fail(`formatVersion ${TEMPLATE_FORMAT_VERSION} olmalı.`, 'formatVersion');
  if (!PROFILE_KEYS.includes(c.profile)) fail(`profile ${PROFILE_KEYS.join(' | ')} olmalı.`, 'profile');
  const arr = (k, max) => {
    if (c[k] === null || c[k] === undefined) return;
    if (!Array.isArray(c[k]) || c[k].length > max) fail(`${k} en fazla ${max} elemanlı dizi olmalı.`, k);
  };
  arr('documentTypes', 200);
  arr('attributeDefinitions', 500);
  arr('fields', 2000);
  arr('captureRuleSets', 200);
  arr('documents', 500);
  arr('workflows', 50);
  for (const [i, t] of (c.documentTypes || []).entries())
    if (!t || typeof t.key !== 'string' || typeof t.name !== 'string' || typeof t.shortCode !== 'string')
      fail(`documentTypes[${i}]: key, name, shortCode zorunlu.`, `documentTypes[${i}]`);
  if (c.dataModel) {
    for (const k of ['itemTypes', 'linkTypes', 'linkRules'])
      if (!Array.isArray(c.dataModel[k]) || c.dataModel[k].length > 2000)
        fail(`dataModel.${k} dizi olmalı.`, `dataModel.${k}`);
    if (!c.dataModel.linkTypes.some((l) => l.definesTree))
      fail('dataModel: ağacı tanımlayan bağlantı türü (definesTree) yok.', 'dataModel.linkTypes');
  }
  if (c.hazards !== undefined && c.hazards !== null) {
    if (typeof c.hazards !== 'object' || Array.isArray(c.hazards)) fail('hazards nesne olmalı.', 'hazards');
    try {
      normalizeHazardSettings(c.hazards.settings ?? null);
    } catch (e) {
      fail(`hazards.settings: ${e.message}`, 'hazards.settings');
    }
  }
  for (const [i, w] of (c.workflows || []).entries()) {
    try {
      normalizeWorkflow(w);
    } catch (e) {
      fail(`workflows[${i}]: ${e.message}`, `workflows[${i}]`);
    }
  }
  const docTypeKeys = new Set((c.documentTypes || []).map((t) => t.key));
  for (const [i, d] of (c.documents || []).entries()) {
    if (!d || typeof d.code !== 'string' || typeof d.title !== 'string' || !docTypeKeys.has(d.typeKey))
      fail(`documents[${i}]: code, title ve tanımlı typeKey zorunlu.`, `documents[${i}]`);
    if (
      d.parentIndex !== null &&
      d.parentIndex !== undefined &&
      !(Number.isInteger(d.parentIndex) && d.parentIndex < i)
    )
      fail(`documents[${i}].parentIndex önceki bir belgeyi göstermeli.`, `documents[${i}].parentIndex`);
  }
  return c;
}

/**
 * Sablonu yeni projeye uygular (proje olusturma transaction'inda, profil tohumundan SONRA).
 * Tohumlanan belge tipleri, veri modeli ve oznitelik tanimlari sablonunkilerle degistirilir.
 */
export async function applyProjectTemplateTx(tx, project, content, { actor = null } = {}) {
  const pid = project.id;
  const settings = {};
  for (const k of SETTING_FIELDS)
    if (content.settings && content.settings[k] !== undefined) settings[k] = content.settings[k];
  if (settings.qualitySettings === null) settings.qualitySettings = undefined;
  if (settings.baselineSignatureRoles === null) settings.baselineSignatureRoles = undefined;
  const data = { ...settings, createdFromTemplateId: content.__templateId ?? null };
  if (content.documentTypes) {
    await tx.documentType.deleteMany({ where: { projectId: pid } });
    if (content.documentTypes.length)
      await tx.documentType.createMany({
        data: content.documentTypes.map((t) => ({ ...strip(t), ...legacyDedicated(t), projectId: pid })),
      });
  }
  if (content.dataModel) {
    await tx.linkRule.deleteMany({ where: { projectId: pid } });
    await tx.linkType.deleteMany({ where: { projectId: pid } });
    await tx.itemType.deleteMany({ where: { projectId: pid } });
    await tx.itemType.createMany({ data: content.dataModel.itemTypes.map((t) => ({ ...strip(t), projectId: pid })) });
    await tx.linkType.createMany({ data: content.dataModel.linkTypes.map((t) => ({ ...strip(t), projectId: pid })) });
    if (content.dataModel.linkRules.length)
      await tx.linkRule.createMany({ data: content.dataModel.linkRules.map((r) => ({ ...strip(r), projectId: pid })) });
    data.dataModelVersion = { increment: 1 };
  }
  if (content.workflows?.length) {
    for (const w of content.workflows) {
      const n = normalizeWorkflow(w);
      await tx.workflow.create({
        data: {
          projectId: pid,
          key: n.key,
          name: n.name,
          description: n.description,
          appliesTo: n.appliesTo,
          isDefault: n.isDefault,
          isActive: n.isActive,
          states: n.states,
          transitions: n.transitions,
          resetState: n.resetState,
          automations: n.automations,
          createdBy: actor,
          updatedBy: actor,
        },
      });
    }
    data.workflowVersion = { increment: 1 };
  }
  if (content.attributeDefinitions) {
    await tx.attributeDefinition.deleteMany({ where: { projectId: pid } });
    if (content.attributeDefinitions.length)
      await tx.attributeDefinition.createMany({
        data: content.attributeDefinitions.map((a) => ({
          ...strip(a),
          projectId: pid,
          options: a.options ?? undefined,
        })),
      });
  }
  if (content.hazards?.enabled) {
    data.hazardsEnabled = true;
    data.hazardSettings = normalizeHazardSettings(content.hazards.settings ?? null);
    data.hazardSettingsVersion = { increment: 1 };
  }
  if (content.fields?.length)
    await tx.projectField.createMany({
      data: content.fields.map((name) => ({ projectId: pid, name })),
      skipDuplicates: true,
    });
  if (content.nav) {
    const gid = new Map();
    for (const g of content.nav.groups || []) {
      const row = await tx.navGroup.create({ data: { projectId: pid, name: g.name, order: g.order ?? 0 } });
      gid.set(g.name, row.id);
    }
    for (const i of content.nav.items || [])
      await tx.navItem.create({
        data: {
          projectId: pid,
          groupId: i.group ? (gid.get(i.group) ?? null) : null,
          pageKey: i.pageKey,
          label: i.label ?? null,
          fieldFilter: i.fieldFilter ?? null,
          typeFilter: i.typeFilter ?? null,
          order: i.order ?? 0,
        },
      });
  }
  for (const r of content.captureRuleSets || []) {
    const set = await tx.captureRuleSet.create({
      data: {
        projectId: pid,
        name: r.name,
        description: r.description || '',
        customer: r.customer || '',
        rules: r.rules || {},
        createdBy: actor,
        updatedBy: actor,
      },
    });
    await tx.captureRuleSetVersion.create({
      data: { ruleSetId: set.id, version: 1, rules: r.rules || {}, note: 'Proje şablonundan', createdBy: actor },
    });
  }
  const docIds = [];
  const typeNodeKinds = new Map(
    (await tx.documentType.findMany({ where: { projectId: pid }, select: { key: true, nodeKinds: true } })).map((t) => [
      t.key,
      t.nodeKinds,
    ]),
  );
  for (const d of content.documents || []) {
    const doc = await tx.document.create({
      data: {
        projectId: pid,
        typeKey: d.typeKey,
        code: d.code,
        title: d.title,
        versionLabel: DEFAULT_DOCUMENT_VERSION_LABEL,
        description: d.description || '',
        parentDocumentId: d.parentIndex != null ? (docIds[d.parentIndex] ?? null) : null,
        clearanceLevel: Number(d.clearanceLevel) || 1,
        createdBy: actor,
      },
    });
    await tx.$executeRaw`INSERT INTO "UsedIdentifier" ("projectId", kind, value) VALUES (${pid}, 'documentCode', ${d.code}) ON CONFLICT DO NOTHING`;
    docIds.push(doc.id);
    // Belge haritasi: ust belge bir DocumentLink olarak da yazilir (goc geri doldurmasiyla ayni tur
    // kurali: tip 'testItem' tasiyorsa verifies, degilse satisfies). Tek yapisal bag = birincil;
    // parentDocumentId bununla zaten esittir. parentIndex hep onceki belgeyi gosterir: dongu olamaz.
    if (doc.parentDocumentId && doc.parentDocumentId !== doc.id)
      await tx.documentLink.create({
        data: {
          projectId: pid,
          fromDocumentId: doc.id,
          toDocumentId: doc.parentDocumentId,
          kind: parentLinkKind(typeNodeKinds.get(d.typeKey)),
          createdBy: actor,
        },
      });
  }
  await tx.project.update({ where: { id: pid }, data });
  return summarize(content);
}

/** İşlem kapsamındaki etkin şablon. */
export async function loadUsableTemplate(db, id, ceiling) {
  const level = Math.min(ceiling ?? 1, currentClearance() ?? MAX_DATA_LEVEL);
  const t = await db.projectTemplate.findFirst({
    where: { id: String(id), isActive: true, ...clearanceWhere(level) },
  });
  if (!t) throw bad('Proje şablonu bulunamadı.', 404, 'TEMPLATE_NOT_FOUND');
  if (t.contentHash !== hashOf(t.content))
    throw bad('Proje şablonunun bütünlük özeti tutmuyor.', 409, 'TEMPLATE_INTEGRITY');
  return t;
}

const templateView = (t, { withContent = false } = {}) => ({
  id: t.id,
  key: t.key,
  name: t.name,
  description: t.description,
  profile: t.profile,
  summary: t.summary,
  contentHash: t.contentHash,
  clearanceLevel: t.clearanceLevel,
  sourceProjectId: t.sourceProjectId,
  sourceProjectName: t.sourceProjectName,
  isActive: t.isActive,
  version: t.version,
  createdBy: t.createdBy,
  createdByName: t.createdByName,
  createdAt: t.createdAt,
  updatedAt: t.updatedAt,
  ...(withContent ? { content: t.content } : {}),
});

async function auditSystem(action, userId, metadata) {
  await prisma.systemAuditLog.create({ data: { userId, action, metadata } });
}

async function callerOf(req) {
  const u = await prisma.user.findUnique({
    where: { id: req.auth.userId },
    select: { id: true, roleKey: true, isActive: true },
  });
  if (!u?.isActive) throw bad('Kullanıcı bulunamadı.', 401);
  return u;
}

/** Sablon listeleme / kullanma: create_project yetenegi ya da yonetici. */
async function assertCanUseTemplates(req) {
  const u = await callerOf(req);
  if (u.roleKey === 'admin') return u;
  const { capabilitiesOf } = await import('./projectRoles.js');
  const caps = await capabilitiesOf(prisma, u);
  if (!caps?.createProject)
    throw bad('Proje şablonlarını görme yetkiniz yok (create_project).', 403, 'PERMISSION_DENIED');
  return u;
}

async function assertOwnerOrAdmin(req, t) {
  const u = await callerOf(req);
  if (u.roleKey === 'admin' || t.createdBy === u.id) return u;
  throw bad('Şablonu yalnız kaydeden kişi ya da yönetici değiştirebilir.', 403, 'PERMISSION_DENIED');
}

function normalizeMeta(b, { requireKey = true } = {}) {
  const out = {};
  if (b.key !== undefined || requireKey) {
    if (typeof b.key !== 'string' || !TEMPLATE_KEY_RE.test(b.key))
      throw bad('key küçük harfle başlamalı; küçük harf, rakam, - ve _ (2-60).', 400, 'INVALID_FIELD', {
        field: 'key',
      });
    out.key = b.key;
  }
  if (b.name !== undefined || requireKey) {
    if (typeof b.name !== 'string' || !b.name.trim() || b.name.trim().length > 120)
      throw bad('name zorunlu (en fazla 120 karakter).', 400, 'INVALID_FIELD', { field: 'name' });
    out.name = b.name.trim();
  }
  if (b.description !== undefined) {
    if (typeof b.description !== 'string' || b.description.length > 2000)
      throw bad('description en fazla 2000 karakter.', 400, 'INVALID_FIELD', { field: 'description' });
    out.description = b.description.trim();
  }
  return out;
}

/** Proje kapsamli kaydetme ucu: POST /api/projects/:pid/project-template */
export function projectTemplateSaveRouter() {
  const r = express.Router({ mergeParams: true });
  r.post(
    '/project-template',
    wrap(async (req, res) => {
      const pid = req.params.pid;
      const perms = await userPermissions(prisma, req);
      if (!isProjectLead(req) && !permits(perms, 'manage_projects'))
        throw bad('Proje yapısını şablon olarak yalnız Proje Yürütücüsü kaydedebilir.', 403, 'PERMISSION_DENIED');
      const b = req.body || {};
      const meta = normalizeMeta(b);
      const content = validateTemplateContent(await captureProjectStructure(prisma, pid));
      const actor = actorOf(req);
      const actorName = await authorNameOf(req);
      const project = await prisma.project.findUnique({ where: { id: pid }, select: { name: true } });
      if (await prisma.projectTemplate.findUnique({ where: { key: meta.key } }))
        throw bad('Bu anahtarla bir proje şablonu zaten var.', 409, 'TEMPLATE_EXISTS');
      const t = await prisma.$transaction(async (tx) => {
        const row = await tx.projectTemplate.create({
          data: {
            ...meta,
            profile: content.profile,
            content,
            contentHash: hashOf(content),
            summary: summarize(content),
            sourceProjectId: pid,
            sourceProjectName: project?.name || '',
            clearanceLevel: maxLevel(content),
            createdBy: actor,
            createdByName: actorName,
            updatedBy: actor,
          },
        });
        await audit(tx, pid, {
          action: 'PROJECT_TEMPLATE_SAVE',
          entityType: 'project-template',
          entityId: row.id,
          actor,
          newValue: JSON.stringify({ key: row.key, contentHash: row.contentHash, summary: row.summary }).slice(0, 2000),
          message: `Proje yapısı şablon olarak kaydedildi: ${row.name} (${row.key}); öğe içeriği kopyalanmadı.`,
        });
        await tx.systemAuditLog.create({
          data: {
            userId: actor,
            action: 'project_template.create',
            metadata: { templateId: row.id, key: row.key, sourceProjectId: pid, contentHash: row.contentHash },
          },
        });
        return row;
      });
      res.status(201).json(templateView(t));
    }),
  );
  return r;
}

/** Kurum duzeyi uclar: /api/project-templates */
export function projectTemplateRouter() {
  const r = express.Router();
  r.get(
    '/',
    wrap(async (req, res) => {
      const u = await assertCanUseTemplates(req);
      const includeInactive = req.query.includeInactive === '1' && u.roleKey === 'admin';
      const rows = await prisma.projectTemplate.findMany({
        where: { ...clearanceWhere(), ...(includeInactive ? {} : { isActive: true }) },
        orderBy: { name: 'asc' },
      });
      res.set('Cache-Control', 'no-store').json({
        builtinProfiles: PROFILE_KEYS,
        data: rows.map((t) => templateView(t)),
      });
    }),
  );
  r.get(
    '/:id',
    wrap(async (req, res) => {
      await assertCanUseTemplates(req);
      const t = await prisma.projectTemplate.findFirst({
        where: { id: String(req.params.id), ...clearanceWhere() },
      });
      if (!t) throw bad('Proje şablonu bulunamadı.', 404, 'TEMPLATE_NOT_FOUND');
      res.set('Cache-Control', 'no-store').json(templateView(t, { withContent: true }));
    }),
  );
  r.get(
    '/:id/export',
    wrap(async (req, res) => {
      const u = await assertCanUseTemplates(req);
      const t = await prisma.projectTemplate.findFirst({
        where: { id: String(req.params.id), ...clearanceWhere() },
      });
      if (!t) throw bad('Proje şablonu bulunamadı.', 404, 'TEMPLATE_NOT_FOUND');
      await auditSystem('project_template.export', u.id, { templateId: t.id, key: t.key });
      res
        .set('Content-Type', 'application/json; charset=utf-8')
        .set('Content-Disposition', `attachment; filename="proje-sablonu-${t.key}.json"`)
        .send(JSON.stringify({ key: t.key, name: t.name, description: t.description, content: t.content }, null, 2));
    }),
  );
  r.post(
    '/import',
    wrap(async (req, res) => {
      const u = await assertCanUseTemplates(req);
      const b = req.body || {};
      const meta = normalizeMeta(b);
      const content = validateTemplateContent(b.content);
      const level = maxLevel(content);
      if (level > (currentClearance() ?? 1))
        throw bad('Şablondaki bir dokümanın gizlilik seviyesi işlem sınırını aşıyor.', 403, 'CLEARANCE');
      if (await prisma.projectTemplate.findUnique({ where: { key: meta.key } }))
        throw bad('Bu anahtarla bir proje şablonu zaten var.', 409, 'TEMPLATE_EXISTS');
      const name = await prisma.user.findUnique({ where: { id: u.id }, select: { name: true, username: true } });
      const t = await prisma.$transaction(async (tx) => {
        const row = await tx.projectTemplate.create({
          data: {
            ...meta,
            profile: content.profile,
            content,
            contentHash: hashOf(content),
            summary: summarize(content),
            clearanceLevel: level,
            createdBy: u.id,
            createdByName: name?.name || name?.username || '',
            updatedBy: u.id,
          },
        });
        await tx.systemAuditLog.create({
          data: { userId: u.id, action: 'project_template.import', metadata: { templateId: row.id, key: row.key } },
        });
        return row;
      });
      res.status(201).json(templateView(t));
    }),
  );
  r.patch(
    '/:id',
    wrap(async (req, res) => {
      const t0 = await prisma.projectTemplate.findUnique({ where: { id: String(req.params.id) } });
      if (!t0) throw bad('Proje şablonu bulunamadı.', 404, 'TEMPLATE_NOT_FOUND');
      const u = await assertOwnerOrAdmin(req, t0);
      const b = req.body || {};
      const meta = normalizeMeta({ ...b, key: undefined }, { requireKey: false });
      delete meta.key;
      if (b.isActive !== undefined) {
        if (typeof b.isActive !== 'boolean') throw bad('isActive true/false olmalı.', 400, 'INVALID_FIELD');
        meta.isActive = b.isActive;
      }
      if (!Object.keys(meta).length) throw bad('Güncellenecek alan yok.', 400, 'INVALID_FIELD');
      const t = await prisma.$transaction(async (tx) => {
        const row = await tx.projectTemplate.update({
          where: { id: t0.id },
          data: { ...meta, updatedBy: u.id, version: { increment: 1 } },
        });
        await tx.systemAuditLog.create({
          data: {
            userId: u.id,
            action: 'project_template.update',
            metadata: { templateId: row.id, fields: Object.keys(meta) },
          },
        });
        return row;
      });
      res.json(templateView(t));
    }),
  );
  r.delete(
    '/:id',
    wrap(async (req, res) => {
      const t0 = await prisma.projectTemplate.findUnique({ where: { id: String(req.params.id) } });
      if (!t0) throw bad('Proje şablonu bulunamadı.', 404, 'TEMPLATE_NOT_FOUND');
      const u = await assertOwnerOrAdmin(req, t0);
      const reason = reasonOf(req);
      await prisma.$transaction(async (tx) => {
        await tx.projectTemplate.delete({ where: { id: t0.id } });
        await tx.systemAuditLog.create({
          data: {
            userId: u.id,
            action: 'project_template.delete',
            metadata: { templateId: t0.id, key: t0.key, contentHash: t0.contentHash, reason },
          },
        });
      });
      res.json({ ok: true });
    }),
  );
  return r;
}
