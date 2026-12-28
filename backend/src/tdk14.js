// EH-TDK-14, Ek A (software) and Ek B (system/hardware).
// The regular icerik writer owns the complete, ordered document and its media.
import { repeatForm } from './tdkForms.js';
import { plannedMethodsLabel } from './plannedMethods.js';
import { tadVisibleText } from './tadRich.js';

export const fields = [
  { key: 'site', tr: 'Test yerleri ve tesisler', en: 'Test sites and facilities', max: 2000 },
  { key: 'software', tr: 'Yazılımlar, sürümler ve kalibrasyon', en: 'Software, versions and calibration', max: 2000 },
  {
    key: 'hardware',
    tr: 'Donanım, yerleşik yazılım ve kalibrasyon',
    en: 'Hardware, firmware and calibration',
    max: 2000,
  },
  { key: 'materials', tr: 'Diğer materyaller', en: 'Other materials', max: 2000 },
  {
    key: 'rights',
    tr: 'Mülkiyet, müşteri hakları ve lisanslar',
    en: 'Ownership, customer rights and licences',
    max: 2000,
  },
  {
    key: 'setup',
    tr: 'Kurulum, test, kontrol ve bakım',
    en: 'Installation, testing, control and maintenance',
    max: 2000,
  },
  {
    key: 'team',
    tr: 'Katılımcı kuruluşlar, personel ve görevler',
    en: 'Organizations, personnel and roles',
    max: 2000,
  },
  { key: 'training', tr: 'Eğitim ve oryantasyon', en: 'Training and orientation', max: 2000 },
  {
    key: 'levels',
    tr: 'Test seviyeleri, sınıfları ve grup kodları',
    en: 'Test levels, classes and group codes',
    max: 2000,
  },
  { key: 'conditions', tr: 'Test koşulları ve sınırlar', en: 'Test conditions and limitations', max: 2000 },
  { key: 'records', tr: 'Veri kaydı, azaltma ve analiz', en: 'Data recording, reduction and analysis', max: 2000 },
  {
    key: 'schedule',
    tr: 'Hazırlık, test sırası ve tekrar takvimi',
    en: 'Preparation, test sequence and retest schedule',
    max: 2000,
  },
  { key: 'risks', tr: 'Riskler ve önlemler', en: 'Risks and mitigation', max: 2000 },
  {
    key: 'criteria',
    tr: 'Değerlendirme kriterleri ve önkoşulların etkisi',
    en: 'Evaluation criteria and impact of preconditions',
    max: 2000,
  },
  { key: 'exceptions', tr: 'Uygunsuzluklar ve devam kararı', en: 'Nonconformities and decision to proceed', max: 2000 },
];

const common = [
  'site',
  'software',
  'hardware',
  'materials',
  'team',
  'training',
  'levels',
  'conditions',
  'records',
  'schedule',
  'ileri',
  'geri',
];
const software = [...common, 'rights', 'setup', 'ogeler', 'notlar'];
const system = [...common, 'risks', 'criteria', 'exceptions', 'faaliyet'];
export const markers = [
  'tdk14a.ozet',
  'tdk14b.ozet',
  ...software.map((name) => 'tdk14a.' + name),
  ...system.map((name) => 'tdk14b.' + name),
];

const dash = '—';
const codeOf = (v) => (typeof v === 'string' ? v : v?.code);

// Join the two permitted projections by code. Keep one-sided edges and
// unlinked records. Never turn a verification method or a parent into a test.
function indexPlan(data, bodyTests, bodyReqs) {
  const tests = new Map();
  const requirements = new Map();
  function entry(map, code) {
    if (!map.has(code)) map.set(code, { code, links: new Set() });
    return map.get(code);
  }
  function link(test, req) {
    if (!test || !req) return;
    entry(tests, test).links.add(req);
    entry(requirements, req).links.add(test);
  }
  for (const t of [...bodyTests, ...(data.tests || [])]) {
    if (!t.code) continue;
    const item = entry(tests, t.code);
    item.title = t.title || item.title;
    item.preconditions = tadVisibleText(t.preconditions) || item.preconditions;
    for (const id of t.requirements || t.addressed || []) link(t.code, codeOf(id));
  }
  for (const r of [...bodyReqs, ...(data.requirements || [])]) {
    if (!r.code) continue;
    const item = entry(requirements, r.code);
    item.title = r.title || item.title;
    item.method = r.method || item.method;
    item.component = r.component || item.component;
    item.parents = r.parents || item.parents;
    for (const id of r.tests || []) link(codeOf(id), r.code);
  }
  return { tests: [...tests.values()], requirements: [...requirements.values()], byCode: requirements };
}

export function blocks(ctx, helpers) {
  const { l, paragraph, section, join, tests = [], reqs = [], purpose } = helpers;
  const { tdk, forms } = ctx;
  const data = ctx.tdkData || {};
  const isA = tdk === 'tdk14a';
  const details = ctx.wordCover?.details || {};
  const lines = (value) =>
    String(value || dash)
      .split(/\r\n?|\n/)
      .map((s) => paragraph(s || ' '))
      .join('');
  const empty = () => (purpose ? '' : paragraph(dash));
  const detail = (key) => (purpose && !details[key]?.trim() ? '' : lines(details[key]));
  const additional = (keys) =>
    fields
      .filter((f) => keys.includes(f.key) && details[f.key])
      .map((f) => section(l(f.tr, f.en)) + detail(f.key))
      .join('');
  // Defer until icerik has populated the arrays, including in preview mode.
  let index;
  const plan = () => (index ??= indexPlan(data, tests, reqs));
  const references = () => {
    const docs = [...(data.references || [])];
    if (!isA) {
      const collator = new Intl.Collator(l('tr', 'en'), { numeric: true });
      docs.sort((a, b) => collator.compare(a.title || a.code, b.title || b.code));
    }
    return (
      docs
        .map((doc) => {
          const labels = [doc.code, doc.documentNumber, doc.title, doc.versionLabel].filter(Boolean);
          return paragraph([...new Set(labels)].join('   ')).replace(
            '<w:pStyle w:val="TDKBody"/>',
            '<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>',
          );
        })
        .join('') || empty()
    );
  };
  const method = (value) => {
    if (!value) return dash;
    // Keep source labels intact. Expand canonical keys without substituting
    // the application's display codes for the abbreviations in Ek B, Table 1.
    return String(value)
      .split(',')
      .map((part) => {
        const key = part.trim();
        return plannedMethodsLabel(key, ctx.lang) || key;
      })
      .join(', ');
  };
  const suspect = new Set((data.suspect || []).map((pair) => JSON.stringify(pair)));
  const linkedCode = (test, req, code) => code + (suspect.has(JSON.stringify([test, req])) ? ' *' : '');
  const linkedRequirements = (t) => join([...t.links].map((id) => linkedCode(t.code, id, id)));
  const summary = () => {
    const rows = plan().tests.map((t) => {
      const title = [t.code, t.title].filter(Boolean).join('   ');
      return (
        section(title) +
        lines(l('Önkoşullar', 'Preconditions') + '   ' + (t.preconditions || dash)) +
        paragraph(l('Gereksinimler', 'Requirements') + '   ' + linkedRequirements(t))
      );
    });
    return (
      (rows.join('') || empty()) +
      (suspect.size || plan().requirements.some((r) => r.parents?.some((p) => p.endsWith(' *')))
        ? paragraph(
            l('* İşaretli bağlantılar yeniden incelenmelidir.', '* Review marked links before relying on them.'),
          )
        : '')
    );
  };
  const items = () => {
    const codes = new Set(
      plan()
        .requirements.map((r) => r.component)
        .filter(Boolean),
    );
    const components = new Map((data.components || []).map((c) => [c.code, c]));
    return (
      [...codes]
        .map((code) => {
          const c = components.get(code);
          return paragraph([code, c?.name, c?.version].filter(Boolean).join('   '));
        })
        .join('') || empty()
    );
  };
  const form = (template, rows) => (purpose && !rows.length ? '' : repeatForm(template, 1, rows));
  const forward = () =>
    form(
      forms.forward,
      plan().tests.map((t) => [t.code, t.title || dash, linkedRequirements(t)]),
    );
  const reverse = () =>
    form(
      forms.reverse,
      plan().requirements.map((r) => {
        const name = [r.code, r.title].filter(Boolean);
        const parents = join(r.parents);
        const links = join([...r.links].map((id) => linkedCode(id, r.code, id)));
        return isA ? [name, [method(r.method), parents], links] : [name, method(r.method), links, parents];
      }),
    );
  const activities = () =>
    form(
      forms.activities,
      plan().tests.map((t) => {
        const units = new Set([...t.links].map((id) => plan().byCode.get(id)?.component).filter(Boolean));
        // A plan-wide site, team or date does not assign a specific activity.
        return [t.code, t.title || dash, linkedRequirements(t), join([...units]), dash, dash, dash, dash, dash];
      }),
    );
  const render = {
    ozet: summary,
    ileri: forward,
    geri: reverse,
    ogeler: items,
    faaliyet: activities,
    notlar: () => additional(['risks', 'criteria', 'exceptions']) || empty(),
    materials: () => detail('materials') + (isA ? '' : additional(['rights', 'setup'])),
  };
  // Native rows already have the template's sizing (including percentage
  // widths in the activity table). Do not rescale them as generic tables.
  const result = { 'tdk.referanslar': async (w) => w(references()) };
  for (const key of ['ozet', ...(isA ? software : system)]) {
    result[tdk + '.' + key] = async (w) => w(render[key] ? render[key]() : detail(key));
  }
  return result;
}
