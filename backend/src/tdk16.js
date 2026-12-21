import { repeatForm } from './tdkForms.js';

export const fields = [
  {
    key: 'kimlik',
    tr: 'Sistem adı, tanımlayıcısı, kısaltması ve sürümü',
    en: 'System name, identifier, abbreviation and version',
    max: 2000,
  },
  { key: 'sistem', tr: 'Sistemin amacı, yapısı ve geçmişi', en: 'System purpose, structure and history', max: 2000 },
  {
    key: 'ozet',
    tr: 'Dokümanın amacı, kapsamı ve gizlilik koşulları',
    en: 'Document purpose, scope and privacy considerations',
    max: 2000,
  },
  {
    key: 'kararlar',
    tr: 'Tasarım kararları, dayanak gereksinimler, gerekçeler ve çalışma modları',
    en: 'Design decisions, driving requirements, rationale and operating modes',
    max: 2000,
  },
  {
    key: 'gorevler',
    tr: 'Bileşenlerin görevleri, geliştirme türleri ve elle yürütülen işlemler',
    en: 'Component responsibilities, development types and manual operations',
    max: 2000,
  },
  {
    key: 'kaynaklar',
    tr: 'Donanım kaynakları, kapasite, yazılım payları ve ölçüm koşulları',
    en: 'Hardware resources, capacity, software allocations and measurement conditions',
    max: 2000,
  },
  {
    key: 'sartnameler',
    tr: 'Şartname ağacı ve bileşenlere ait dokümanlar',
    en: 'Specification tree and component documents',
    max: 2000,
  },
  {
    key: 'senaryolar',
    tr: 'İşleyiş senaryoları, veri ve kontrol akışı, istisnalar',
    en: 'Execution scenarios, data and control flow, exceptions',
    max: 2000,
  },
  {
    key: 'arayuzler',
    tr: 'İç ve dış arayüzlerin tasarım kararları',
    en: 'Internal and external interface design decisions',
    max: 2000,
  },
  {
    key: 'diyagramlar',
    tr: 'Arayüz tarafları, yönleri ve diyagram atıfları',
    en: 'Interfacing entities, directions and diagram references',
    max: 2000,
  },
  {
    key: 'protokoller',
    tr: 'Arayüz kimlikleri, veri, protokol ve sürümlü tasarım atıfları',
    en: 'Interface identifiers, data, protocols and versioned design references',
    max: 2000,
  },
  { key: 'notlar', tr: 'Açıklayıcı notlar', en: 'Explanatory notes', max: 2000 },
  { key: 'kisaltmalar', tr: 'Kısaltmalar ve açıklamaları', en: 'Abbreviations and definitions', max: 2000 },
  { key: 'ekler', tr: 'Eklerin numaraları ve adları', en: 'Appendix numbers and titles', max: 2000 },
];

export const markers = [
  'tdk16.ozet',
  'tdk16.kimlik',
  'tdk16.sistem',
  'tdk16.kararlar',
  'tdk16.bilesenler',
  'tdk16.yapi',
  'tdk16.gorevler',
  'tdk16.kaynaklar',
  'tdk16.sartnameler',
  'tdk16.senaryolar',
  'tdk16.arayuzler',
  'tdk16.diyagramlar',
  'tdk16.protokoller',
  'tdk16.tahsisler',
  'tdk16.gereksinimler',
  'tdk16.notlar',
  'tdk16.kisaltmalar',
  'tdk16.ekler',
];

const dash = '—';
const value = (v) => String(v ?? '').trim() || dash;

// Only display the supplied parent edges. A product relationship does not imply
// a specification link or an allocation to any descendant.
function hierarchy(components, paragraph, purpose) {
  const children = new Map();
  for (const c of components) {
    if (!c.parent || !c.code) continue;
    if (!children.has(c.parent)) children.set(c.parent, new Set());
    children.get(c.parent).add(c.code);
  }
  if (!children.size) return purpose ? '' : paragraph(dash);
  return Array.from(
    children,
    ([parent, codes]) =>
      paragraph(parent, true, true) +
      Array.from(codes, (code, i) => paragraph((i === codes.size - 1 ? '└─ ' : '├─ ') + code)).join(''),
  ).join('');
}

// Merge by exact identifier, never by title. Include unassigned records in
// both directions and retain separate assignments supplied for the same code.
function traceability(components, requirements, reqs, tests) {
  const byComponent = new Map();
  const byRequirement = new Map();
  for (const c of components) {
    if (c.code) byComponent.set(c.code, { name: c.name, codes: new Set() });
  }
  function record(code) {
    if (!byRequirement.has(code)) byRequirement.set(code, { components: new Set(), tests: new Set() });
    return byRequirement.get(code);
  }
  for (const r of requirements) {
    const item = record(r.code);
    item.title ||= r.title;
    for (const code of r.tests || []) item.tests.add(code);
    if (!r.component || r.component === dash) continue;
    item.components.add(r.component);
    if (!byComponent.has(r.component)) byComponent.set(r.component, { codes: new Set() });
    if (r.code) byComponent.get(r.component).codes.add(r.code);
  }
  for (const r of reqs) {
    const item = record(r.code);
    item.title ||= r.title;
    for (const test of r.tests || []) if (test.code) item.tests.add(test.code);
  }
  for (const test of tests) {
    for (const code of test.addressed || []) byRequirement.get(code)?.tests.add(test.code);
  }
  return { byComponent, byRequirement };
}

export function blocks(ctx, { paragraph, section, l, join, reqs = [], tests = [], purpose }) {
  const { components = [], references = [], requirements = [] } = ctx.tdkData ?? {};
  const details = ctx.wordCover?.details ?? {};
  const suspect = new Set((ctx.tdkData?.suspect || []).map((pair) => JSON.stringify(pair)));
  let index;
  const traces = () => (index ??= traceability(components, requirements, reqs, tests));
  const form = (key, records) => async (w) => {
    const rows = records();
    if (purpose && !rows.length) return;
    await w(repeatForm(ctx.forms[key], 1, rows.length ? rows : [[dash, dash, dash]]));
    if (key === 'requirements' && suspect.size)
      await w(
        paragraph(l('* İşaretli bağlantılar yeniden incelenmelidir.', '* Review marked links before relying on them.')),
      );
  };
  const result = {};
  for (const { key } of fields) {
    result['tdk16.' + key] = async (w) => {
      const fallback = key === 'sistem' && !purpose?.hasFieldBody(key) ? ctx.docRow?.description : '';
      if (purpose && !details[key]?.trim() && !fallback?.trim()) return;
      const text = value(details[key]?.trim() || fallback);
      for (const line of text.split(/\r\n?|\n/)) await w(paragraph(line || ' '));
    };
  }
  // The standard icerik stream owns the complete source, including drawings.
  return {
    ...result,
    'tdk.referanslar': form('references', () =>
      references.map((r, i) => [
        ['[' + (i + 1) + '] ' + value(r.code), value(r.documentNumber)],
        value(r.title),
        [value(r.versionLabel), value(r.date?.slice(0, 10))],
      ]),
    ),
    'tdk16.bilesenler': form('components', () =>
      components.map((c) => [[value(c.code), value(c.name)], value(c.level), value(c.version)]),
    ),
    'tdk16.yapi': async (w) => w(hierarchy(components, paragraph, purpose)),
    'tdk16.kaynaklar': async (w) => {
      if (purpose && !details.kaynaklar?.trim()) return;
      await w(section(l('Donanım kaynakları ve paylaşımı', 'Hardware resources and allocation')));
      await result['tdk16.kaynaklar'](w);
    },
    'tdk16.sartnameler': async (w) => {
      if (purpose && !details.sartnameler?.trim()) return;
      await w(section(l('Şartname ağacı', 'Specification tree')));
      await result['tdk16.sartnameler'](w);
    },
    'tdk16.tahsisler': form('allocations', () =>
      Array.from(traces().byComponent, ([code, c]) => [code, value(c.name), join([...c.codes])]),
    ),
    'tdk16.gereksinimler': form('requirements', () =>
      Array.from(traces().byRequirement, ([code, r]) => [
        [value(code), value(r.title)],
        join([...r.components]),
        join([...r.tests].map((t) => t + (suspect.has(JSON.stringify([t, code])) ? ' *' : ''))),
      ]),
    ),
  };
}
