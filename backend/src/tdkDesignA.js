import { repeatForm } from './tdkForms.js';

// Keys are persisted in purposeNodes. The headings follow each source's Ek A,
// including the third-level interface clauses in the software design description.
export function heading(key, depth, tr, en, helpTr, helpEn, options = {}) {
  return { key, depth, tr, en, helpTr, helpEn, ...options };
}

export function scope(software = false) {
  return [
    heading(
      'kapsam',
      1,
      'Kapsam',
      'Scope',
      software
        ? 'Tasarımı açıklanan KE’nin sınırlarını ve kapsanan sürümleri belirtin.'
        : 'Kapsanan sistemleri ve arayüzün her iki tarafını belirtin.',
      software
        ? 'Define the boundaries and versions of the configuration item covered here.'
        : 'Identify the systems in scope and both sides of each interface.',
    ),
    heading(
      'kimlik',
      2,
      'Tanım',
      'Identification',
      'Sistemi ve kapsanan öğeleri tam ad, kod, kısaltma, sürüm ve yayın numarasıyla tanımlayın.',
      'Identify the system and the items in scope by name, code, abbreviation, version and release number.',
      { field: 'kimlik', action: 'cover' },
    ),
    heading(
      'sistem',
      2,
      'Sisteme Genel Bakış',
      'System Overview',
      'Sistemin amacını, geçmişini, işletim yerlerini, kullanıcılarını ve bakımdan sorumlu ekipleri açıklayın.',
      'Describe the system purpose, history, operating sites, users and maintenance teams.',
      { field: 'sistem' },
    ),
    heading(
      'ozet',
      2,
      'Dokümana Genel Bakış',
      'Document Overview',
      'Dokümanın amacını, ele aldığı konuları ve kullanımına ilişkin gizlilik koşullarını açıklayın.',
      'Explain the document purpose, topics covered and restrictions on use or disclosure.',
      { field: 'ozet' },
    ),
    heading(
      'referanslar',
      1,
      'Referanslar',
      'Reference Documents',
      'Atıf yapılan şartname, çizim ve standartların numarasını, adını, sürümünü ve tarihini kaydedin.',
      'Record the number, title, revision and date of each cited specification, drawing and standard.',
      { action: 'references', auto: 'references' },
    ),
  ];
}

export function interfaceSections(number) {
  const depth = number === 20 ? 3 : 2;
  return [
    heading(
      'diyagramlar',
      depth,
      number === 17
        ? 'Arayüz Tanımlaması ve Diyagramları'
        : number === 18
          ? 'Arayüz Tanımlanması ve Diyagramlar'
          : 'Arayüz Tanımlayıcıları ve Diyagramları',
      'Interface Identification and Diagrams',
      'Diyagramda arayüz kodunu, kaynak ve hedefi, aktarım yönünü ve tarafların sürümlerini gösterin.',
      'Show interface IDs, sources, destinations, direction of transfer and endpoint versions on the diagram.',
      { field: 'diyagramlar', action: 'diagram' },
    ),
    heading(
      'protokoller',
      depth,
      number === 20 ? 'Arayüz Tanımı (Projeye Özel Arayüz Tanımlayıcısı)' : 'Projeye Özel Arayüz Tanımlayıcısı',
      'Project-Unique Identifier of Interface',
      number === 17
        ? 'Her arayüz için veri sınırlarını, zamanlamayı ve hata koşullarını ölçülebilir gereksinimler olarak yazın.'
        : 'Her arayüz kodu için fiziksel bağlantıları, veri biçimini, protokolü, önceliği ve hata işleme kararlarını açıklayın.',
      number === 17
        ? 'Write measurable requirements for the data limits, timing and failure conditions of each interface.'
        : 'For each interface ID, describe physical connections, data format, protocol, precedence and error handling.',
      { field: 'protokoller', action: 'interfaces', auto: 'interfaces' },
    ),
  ];
}

export function closing(helpTr, helpEn) {
  return [
    heading('izlenebilirlik', 1, 'Gereksinimlerin İzlenebilirliği', 'Requirements Traceability', helpTr, helpEn, {
      action: 'links',
      auto: 'traces',
    }),
    heading(
      'notlar',
      1,
      'Notlar',
      'Notes',
      'Gösterim kurallarını, varsayımları ve özel terimleri açıklayın.',
      'Explain notation, assumptions and specialized terms.',
      { field: 'notlar' },
    ),
    heading(
      'kisaltmalar',
      2,
      'Kısaltmalar',
      'Abbreviations',
      'Metinde ve çizimlerde kullanılan kısaltmaları alfabetik sırayla açın.',
      'Expand the abbreviations used in the text and drawings in alphabetical order.',
      { field: 'kisaltmalar' },
    ),
    heading(
      'ekler',
      2,
      'Ekler',
      'Appendices',
      'Her ekin numarasını, adını ve ana metinde atıf yapıldığı maddeyi belirtin.',
      'Give each appendix number, title and the clause that cites it.',
      { field: 'ekler', action: 'references' },
    ),
  ];
}

export const detailsFor = ({ sections }) =>
  sections.filter((s) => s.field).map(({ field, tr, en }) => ({ key: field, tr, en, max: 2000 }));

const commonTables = ['uclar', 'ozellikler', 'ileri', 'geri'];
export const markersFor = (prefix, fields, extra = []) =>
  ['ozet', ...fields.map((f) => f.key).filter((k) => k !== 'ozet'), ...commonTables, ...extra].map(
    (key) => prefix + '.' + key,
  );

const dash = '—';
const value = (v) => (['string', 'number'].includes(typeof v) && String(v).trim()) || dash;
const list = (rows) => (Array.isArray(rows) ? rows : []);
const codes = (rows) => [...new Set(list(rows).filter((x) => typeof x === 'string' && value(x) !== dash))];
const marked = (code, review) => value(code) + (review ? ' *' : '');

// Merge only explicit, readable links. A test on an interface does not verify
// all its requirements, and sharing an endpoint does not allocate a requirement.
function traceIndex(data, reqs, specification) {
  const byCode = new Map();
  const review = new Set(list(data.suspect).map((pair) => JSON.stringify(pair)));
  function record(code) {
    if (!byCode.has(code))
      byCode.set(code, {
        code,
        components: new Set(),
        interfaces: new Set(),
        tests: new Set(),
        parents: new Set(),
        children: new Set(),
      });
    return byCode.get(code);
  }
  function test(r, code, suspect) {
    if (suspect) review.add(JSON.stringify([code, r.code]));
    r.tests.add(code);
  }
  for (const row of reqs) {
    if (value(row?.code) === dash) continue;
    const r = record(row.code);
    r.priority = row.priority;
    r.method = row.method;
    r.title = row.title;
    for (const t of list(row.tests)) if (t?.code) test(r, t.code, t.suspect);
    for (const link of list(row.links)) {
      if (!link?.code) continue;
      if (link.dir === 'up') r.parents.add(marked(link.code, link.suspect));
      if (link.dir === 'down') r.children.add(marked(link.code, link.suspect));
    }
  }
  for (const row of list(data.requirements)) {
    if (value(row?.code) === dash || (specification && !byCode.has(row.code))) continue;
    const r = record(row.code);
    r.title ||= row.title;
    if (value(r.method) === dash) r.method = row.method;
    if (value(row.component) !== dash) r.components.add(row.component);
    for (const code of codes(row.tests)) test(r, code);
    for (const code of codes(row.parents)) r.parents.add(code);
  }
  for (const row of list(data.tests)) {
    if (value(row?.code) === dash) continue;
    for (const code of codes(row.requirements)) if (byCode.has(code)) test(byCode.get(code), row.code);
  }
  for (const x of list(data.interfaces)) {
    if (value(x?.code) === dash) continue;
    for (const code of codes(x.requirements)) {
      if (!specification || byCode.has(code)) record(code).interfaces.add(marked(x.code, x.needsReview));
    }
  }
  return Array.from(byCode.values(), (r) => {
    const tests = [...r.tests].map((code) => marked(code, review.has(JSON.stringify([code, r.code]))));
    return { ...r, tests };
  });
}

export function designBlocks(prefix, fields, ctx, { paragraph, join, l, reqs = [], purpose }) {
  const data = ctx.tdkData || {};
  const details = ctx.wordCover?.details || {};
  const result = {};
  const specification = prefix === 'tdk17';
  const software = prefix === 'tdk20';
  const interfaces = list(data.interfaces).filter((x) => value(x?.code) !== dash);
  const components = list(data.components).filter((x) => value(x?.code) !== dash);
  const kinds = new Map([
    ['mechanical', l('Mekanik', 'Mechanical')],
    ['electrical', l('Elektriksel', 'Electrical')],
    ['data', l('Veri', 'Data')],
  ]);
  let index;
  const traces = () => (index ??= traceIndex(data, reqs, specification));
  for (const { key } of fields) {
    result[prefix + '.' + key] = async (write) => {
      const fallback = key === 'sistem' && !purpose?.hasFieldBody?.(key) ? ctx.docRow?.description : '';
      const text = details[key]?.trim() || fallback?.trim();
      if (purpose && !text) return;
      for (const line of (text || dash).split(/\r\n?|\n/)) await write(paragraph(line || ' '));
    };
  }
  // Only inspect columns containing identifiers, never names or authored prose.
  const reviewColumns = { geri: [1, 3], agirlik: [1], vasif: [2], baglar: [1, 2] };
  function form(key, rows) {
    const marker = key === 'references' ? 'tdk.referanslar' : prefix + '.' + key;
    result[marker] = async (write) => {
      const records = rows();
      if (!records.length && purpose) return;
      await write(repeatForm(ctx.forms[key], 1, records));
      const flagged =
        key === 'uclar' || key === 'ileri'
          ? interfaces.some((x) => x.needsReview)
          : reviewColumns[key]?.some((i) => records.some((row) => / \*(?:, |$)/.test(row[i])));
      if (flagged)
        await write(
          paragraph(l('* İşaretli kayıt veya bağlantı yeniden incelenmelidir.', '* Review the marked record or link.')),
        );
    };
  }
  form('references', () =>
    list(data.references)
      .filter(Boolean)
      .map((r, i) => [
        ['[' + (i + 1) + '] ' + value(r.code), value(r.documentNumber)],
        value(r.title),
        [value(r.versionLabel), value(r.date?.slice(0, 10))],
      ]),
  );
  form('uclar', () =>
    interfaces.map((x) => [
      [marked(x.code, x.needsReview), value(x.name)],
      value(kinds.get(x.kind)),
      value(x.source),
      value(x.target),
      value(x.revision),
    ]),
  );
  form('ozellikler', () =>
    interfaces.map((x) => [
      value(x.code),
      [value(x.protocol), value(x.messageId)],
      [value(x.signal), value(x.unit)],
      value(x.periodMs),
      value(x.description),
    ]),
  );
  form('ileri', () =>
    interfaces.map((x) => [marked(x.code, x.needsReview), join(codes(x.requirements)), join(codes(x.tests))]),
  );
  form('geri', () =>
    traces().map((r) => [[r.code, value(r.title)], join([...r.interfaces]), join([...r.components]), join(r.tests)]),
  );
  if (specification) {
    form('agirlik', () => traces().map((r) => [r.code, join([...r.interfaces]), value(r.priority)]));
    form('vasif', () => traces().map((r) => [r.code, value(r.method), join(r.tests)]));
    form('baglar', () => traces().map((r) => [r.code, join([...r.parents]), join([...r.children])]));
  }
  if (software) {
    form('bilesenler', () =>
      components.map((c) => [[c.code, value(c.name)], value(c.parent), value(c.level), value(c.version)]),
    );
    form('tahsisler', () => {
      const allocations = new Map(components.map((c) => [c.code, { name: c.name, codes: [] }]));
      for (const r of traces())
        for (const code of r.components) {
          if (!allocations.has(code)) allocations.set(code, { codes: [] });
          allocations.get(code).codes.push(r.code);
        }
      return Array.from(allocations, ([code, c]) => [code, value(c.name), join(c.codes)]);
    });
  }
  return result;
}
