import { createHash } from 'node:crypto';
import { purposeCatalog } from './purposeCatalog.js';
import { cleanRichText } from './sanitize.js';
import { systemInfoTopic } from './systemInfoTopics.js';

const keys = ['kimlik', 'sistem', 'ozet'];
const limits = {
  name: 200,
  code: 100,
  abbreviation: 80,
  version: 80,
  generalDescription: 4000,
  purpose: 2000,
  environment: 1000,
  users: 1000,
  organizations: 1000,
  history: 1000,
  distribution: 1000,
};
const record = (value) => value && typeof value === 'object' && !Array.isArray(value);
const invalid = () =>
  Object.assign(new Error('Sistem bilgilerini ve alan uzunluklarını kontrol edin.'), {
    status: 400,
    code: 'SYSTEM_INFO_INVALID',
  });

export const fingerprint = (data) => createHash('sha256').update(JSON.stringify(data)).digest('base64url');

// Content versions are stable across unrelated changes and contain no component identifiers.
export function descriptionSource(defaults, override, language) {
  const own = override?.[language]?.generalDescription;
  const value = own || defaults?.[language]?.generalDescription;
  if (!value) return null;
  const scope = own ? 'component' : 'project';
  return { scope, version: fingerprint([language, scope, value]).slice(0, 12) };
}

// A save replaces one scope in both languages. Blank overrides inherit the project field.
export function systemInfoValues(input) {
  if (!record(input) || Object.keys(input).some((k) => !['tr', 'en'].includes(k))) throw invalid();
  const out = {};
  for (const lang of ['tr', 'en']) {
    if (!Object.hasOwn(input, lang)) continue;
    const fields = input[lang];
    if (!record(fields) || Object.keys(fields).some((k) => !Object.hasOwn(limits, k))) throw invalid();
    const values = {};
    for (const [key, max] of Object.entries(limits)) {
      if (!Object.hasOwn(fields, key)) continue;
      const v = fields[key];
      if (
        typeof v !== 'string' ||
        v.length > max ||
        /[\p{Cc}\p{Cs}]/u.test(max <= 200 ? v : v.replace(/[\t\r\n]/g, ''))
      )
        throw invalid();
      if (v.trim()) values[key] = v.trim().replace(/\r\n?/g, '\n');
    }
    if (Object.keys(values).length) out[lang] = values;
  }
  return out;
}

// Project list, detail and mutation responses must not expose component IDs or private overrides.
export function publicProject(row) {
  const project = { ...row };
  delete project.systemInfo;
  return project;
}

// Use the actual outline contract, never editable titles, section numbers or a manually selected Word format.
export function hasCommonSections(cover) {
  const mode = cover?.purposeKey;
  if (!mode || !Object.hasOwn(purposeCatalog, mode) || !['tr', 'en'].includes(cover.language)) return false;
  const sections = purposeCatalog[mode].sections;
  return (
    sections[0]?.key === 'kapsam' && keys.every((key, i) => sections[i + 1]?.key === key && sections[i + 1].depth === 2)
  );
}

const escape = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const paragraph = (s) => '<p>' + escape(s).replace(/\r\n?|\n/g, '<br>') + '</p>';

function compose(doc, cover, project, component, info) {
  const en = cover.language === 'en';
  const l = (tr, eng) => (en ? eng : tr);
  const topic = systemInfoTopic(cover);
  const projectName = (en && cover.projectName) || project.name;
  const field = (tr, eng, value) => value && l(tr, eng) + ' — ' + value;
  const system = [
    field('Sistem', 'System', info.name),
    info.code !== info.name && field('Sistem kodu', 'System ID', info.code),
    ![info.name, info.code].includes(info.abbreviation) && field('Kısaltma', 'Abbreviation', info.abbreviation),
    field('Sistem sürümü', 'System version', info.version),
  ];
  const part = [
    field('Bileşen', 'Component', component?.name),
    field('Parça numarası', 'Part number', component?.partNo),
  ];
  const identification = [
    l('Proje', 'Project') + ' — ' + projectName + (project.codePrefix ? ' (' + project.codePrefix + ')' : ''),
    system.filter(Boolean).join(' · '),
    part.filter(Boolean).join(' · '),
    field('Stok numarası', 'Stock number', doc.stockNumber),
    ...(topic?.identification ?? []),
  ];
  const overview = [
    info.generalDescription,
    info.purpose !== info.generalDescription && info.purpose,
    info.environment && l('Çalışma ortamı', 'Operating environment') + ' — ' + info.environment,
    info.users && l('Kullanıcılar', 'Users') + ' — ' + info.users,
    info.organizations && l('Geliştirme ve bakım', 'Development and maintenance') + ' — ' + info.organizations,
    info.history && l('Sistem geçmişi', 'System history') + ' — ' + info.history,
  ];
  const title = (en && cover.documentTitle) || doc.title;
  const number = (cover.purposeKey === 'tdk22' && cover.reportNumber) || doc.documentNumber || doc.code;
  const summary = [
    [...new Set([title, number].filter(Boolean))].join(' · '),
    ...(topic?.summary ?? []),
    info.distribution && l('Dağıtım ve kullanım', 'Distribution and use') + ' — ' + info.distribution,
  ];
  return { kimlik: identification, sistem: overview, ozet: summary };
}

// Template content is real sanitized text. Keep only a digest in the marker so manual edits,
// including markup-only edits and deliberate clearing, cannot be overwritten by a refresh.
export async function commonSectionSource(tx, doc, cover) {
  const project = await tx.project.findUniqueOrThrow({
    where: { id: doc.projectId },
    select: { name: true, codePrefix: true, systemInfo: true },
  });
  const component = doc.componentId
    ? await tx.component.findFirst({
        where: { projectId: doc.projectId, id: doc.componentId, clearanceLevel: { lte: doc.clearanceLevel ?? 1 } },
        select: { id: true, name: true, partNo: true, clearanceLevel: true },
      })
    : null;
  const stored = project.systemInfo || {};
  const candidate = component && stored.components?.[component.id];
  const override = candidate?.clearanceLevel <= (doc.clearanceLevel ?? 1) ? candidate : null;
  const lang = cover.language;
  const info = {
    ...stored[lang],
    ...override?.[lang],
  };
  const missing = [
    'name',
    'code',
    'version',
    'purpose',
    'environment',
    'users',
    'organizations',
    'distribution',
  ].filter((k) => !info[k]);
  const bodies = new Map();
  // Even a new project has a name and a document title. Never invent an operating environment or version.
  const lines = compose(doc, cover, project, component, info);
  for (const key of keys) {
    const text = lines[key].filter(Boolean).map(paragraph).join('');
    if (!text || cover.details?.[key]?.trim()) continue;
    const body = cleanRichText(text);
    const commonSection = { key, purposeKey: cover.purposeKey, language: lang, bodyHash: fingerprint(body) };
    if (key === 'sistem' && info.generalDescription)
      commonSection.descriptionSource = descriptionSource(stored, override, lang);
    bodies.set(key, { body, attributes: { commonSection } });
  }
  return { bodies, missing };
}

export async function commonSectionBodies(tx, doc, cover, plan) {
  if (!hasCommonSections(cover)) return new Map();
  const { bodies } = await commonSectionSource(tx, doc, cover);
  const empty = new Set(plan.filter((s) => s.parent === 'kapsam' && !s.body).map((s) => s.key));
  return new Map([...bodies].filter(([key]) => empty.has(key)));
}

// Only claim the matching, empty Word field. An old authored detail remains
// editable even if a legacy document also contains other text in this section.
export async function commonBodyFields(db, doc, cover) {
  if (!hasCommonSections(cover)) return [];
  const fields = purposeCatalog[cover.purposeKey].sections.filter(
    (s) => keys.includes(s.field) && cover.purposeNodes?.[s.key] && !cover.details?.[s.field]?.trim(),
  );
  if (!fields.length) return [];
  const rows = await db.documentNode.findMany({
    where: {
      projectId: doc.projectId,
      documentId: doc.id,
      parentNodeId: { in: fields.map((s) => cover.purposeNodes[s.key]) },
      kind: { in: ['text', 'clause'] },
    },
    select: { parentNodeId: true },
  });
  const filled = new Set(rows.map((n) => n.parentNodeId));
  return fields.filter((s) => filled.has(cover.purposeNodes[s.key])).map((s) => s.field);
}

// Only persisted purpose bindings count. A moved or duplicated marker is ambiguous, as is
// an untagged child on an old document. Never infer ownership from matching prose.
export function commonSectionPlan(cover, nodes, bodies) {
  return keys.map((key) => {
    const parentNodeId = cover.purposeNodes?.[key];
    const heading = nodes.find((n) => n.id === parentNodeId && n.kind === 'heading');
    const marked = nodes.filter((n) => n.attributes?.commonSection?.key === key);
    const node = marked[0];
    const marker = node?.attributes.commonSection;
    const next = bodies.get(key);
    const bound = Boolean(
      heading &&
      !cover.details?.[key]?.trim() &&
      marked.length === 1 &&
      node.kind === 'text' &&
      node.parentNodeId === parentNodeId &&
      marker.purposeKey === cover.purposeKey &&
      marker.language === cover.language &&
      (marker.mode === undefined || marker.mode === 'manual') &&
      typeof marker.bodyHash === 'string' &&
      /^[A-Za-z0-9_-]{43}$/.test(marker.bodyHash),
    );
    let status;
    if (!heading) status = 'unavailable';
    else if (cover.details?.[key]?.trim()) status = 'cover';
    else if (!node) {
      if (nodes.some((n) => n.parentNodeId === parentNodeId)) status = 'manual';
      else status = next ? 'new' : 'missing';
    } else if (!bound || marker.mode === 'manual' || marker.bodyHash !== fingerprint(node.body)) status = 'manual';
    else if (!next) status = 'missing';
    else
      status =
        node.body === next.body &&
        marker.descriptionSource?.scope === next.attributes.commonSection.descriptionSource?.scope &&
        marker.descriptionSource?.version === next.attributes.commonSection.descriptionSource?.version
          ? 'current'
          : 'update';
    return { key, status, parentNodeId, node, next, bound };
  });
}
