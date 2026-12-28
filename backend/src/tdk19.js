// EH-TDK-19 Ek A. The shared renderer writes the complete source once, in document order.
import { plannedMethodsLabel } from './plannedMethods.js';
import { repeatForm } from './tdkForms.js';

export const fields = [
  {
    key: 'numbering',
    tr: '3 · KE numaralandırma yöntemi ve istisnalar',
    en: '3 · CI numbering scheme and exceptions',
    max: 2000,
  },
  {
    key: 'modes',
    tr: '3.1 · Durumlar, modlar ve ilgili madde kodları',
    en: '3.1 · States, modes and applicable requirement IDs',
    max: 2000,
  },
  {
    key: 'capabilities',
    tr: '3.2 · Yetenekler ve çalışma koşulları',
    en: '3.2 · Capabilities and operating conditions',
    max: 2000,
  },
  {
    key: 'interfaces',
    tr: '3.3.1 · Dış arayüzler, uçlar ve şema atıfları',
    en: '3.3.1 · External interfaces, endpoints and diagrams',
    max: 2000,
  },
  {
    key: 'dictionary',
    tr: '3.3.2 · Arayüz kodları, veri sözlüğü ve protokoller',
    en: '3.3.2 · Interface IDs, data dictionary and protocols',
    max: 2000,
  },
  {
    key: 'internal',
    tr: '3.4 · İç arayüzler ve tasarım atıfları',
    en: '3.4 · Internal interfaces and design references',
    max: 2000,
  },
  { key: 'safety', tr: '3.7 · Emniyet koşulları', en: '3.7 · Safety conditions', max: 2000 },
  {
    key: 'security',
    tr: '3.8 · Güvenlik ve gizlilik koşulları',
    en: '3.8 · Security and privacy conditions',
    max: 2000,
  },
  {
    key: 'limits',
    tr: '3.10.2 · Kaynak sınırları, birimler ve ölçüm koşulları',
    en: '3.10.2 · Resource limits, units and measurement conditions',
    max: 2000,
  },
  {
    key: 'constraints',
    tr: '3.12 · Tasarım ve gerçekleştirme kısıtlamaları',
    en: '3.12 · Design and implementation constraints',
    max: 2000,
  },
  {
    key: 'criticality',
    tr: '3.19 · Öncelik ve kritiklik ölçütleri',
    en: '3.19 · Priority and criticality criteria',
    max: 2000,
  },
  {
    key: 'special',
    tr: '4 · Özel vasıflandırma yöntemleri ve ilgili maddeler',
    en: '4 · Special qualification methods and applicable requirements',
    max: 2000,
  },
  {
    key: 'rationale',
    tr: '5 · Tasarımdan türeyen madde kodları ve dayanakları',
    en: '5 · Design-derived requirement IDs and rationale',
    max: 2000,
  },
  { key: 'notes', tr: '6 · Açıklamalar ve ek kısaltmalar', en: '6 · Notes and additional abbreviations', max: 2000 },
  {
    key: 'appendices',
    tr: '6.2 · Ekler ve doküman atıfları',
    en: '6.2 · Appendices and document references',
    max: 2000,
  },
];

// EH-TDK-28 §6.3, Table 2. 02xx can identify any project-defined capability.
const groups = [
  ['modlar', '0100', 'modes'],
  ['yetenek', '02', 'capabilities'],
  ['arayuz', null, 'interfaces'],
  ['dis', '0300', 'dictionary'],
  ['ic', '0400', 'internal'],
  ['veri', '0500'],
  ['uyarlama', '0600'],
  ['emniyet', '0700', 'safety'],
  ['guvenlik', '0800', 'security'],
  ['ortam', '0900'],
  ['kaynak', '1000'],
  ['donanim', '1001'],
  ['kullanim', '1002', 'limits'],
  ['yazilim', '1003'],
  ['iletisim', '1004'],
  ['kalite', '1100'],
  ['kisit', '1200', 'constraints'],
  ['personel', '1300'],
  ['egitim', '1400'],
  ['mevzuat', '1500'],
  ['lojistik', '1600'],
  ['diger', '1700'],
  ['paket', '1800'],
];

export const markers = [
  'tdk19.ozet',
  ...groups.map(([name]) => 'tdk19.' + name),
  'tdk19.oncelik',
  'tdk19.yontem',
  'tdk19.ileri',
  'tdk19.geri',
  'tdk19.notlar',
  'tdk19.ekler',
];

const dash = '—';
const value = (s) => String(s ?? '').trim() || dash;

function linked(source, projected = []) {
  const result = new Map();
  for (const link of [...source, ...(projected || [])]) {
    const code = typeof link === 'string' ? link : link?.code;
    if (code) result.set(code, !!(result.get(code) || link.suspect));
  }
  return result;
}

// A hyphen may be part of either code. Use the recorded project prefix or
// assignment to locate the boundary. Do not guess a split for ambiguous IDs.
function identification(code, projectCode, assigned) {
  const match = /^EH-(.+)-(\d{4})-(\d{3})$/u.exec(code);
  if (!match || match[3] === '000' || !groups.some(([, id]) => id && match[2].startsWith(id))) return {};
  const stem = match[1];
  const project = projectCode?.trim().replace(/^EH-/i, '');
  if (project && stem === project) return {}; // System-level requirement
  let component;
  if (project && stem.startsWith(project + '-')) component = stem.slice(project.length + 1);
  else if (assigned && stem.endsWith('-' + assigned)) component = assigned;
  else if (stem.split('-').length === 2) component = stem.split('-')[1];
  if (!component || !/^[\p{L}\p{N}][\p{L}\p{N}._-]*$/u.test(component)) return {};
  return { component, group: match[2] };
}

function collect(reqs, data, lang, projectCode) {
  const index = new Map();
  for (const r of data.requirements || []) {
    if (!index.has(r.code)) index.set(r.code, []);
    index.get(r.code).push(r);
  }
  const testCodes = new Map();
  for (const test of data.tests || []) {
    for (const code of test.requirements || []) {
      if (!testCodes.has(code)) testCodes.set(code, []);
      testCodes.get(code).push(test.code);
    }
  }
  // Do not turn a component hierarchy, a test ID or an unallocated system item into a requirement link.
  return reqs.map((r) => {
    const info = index.get(r.code) || [];
    const assigned = [...new Set(info.map((item) => value(item.component)).filter((code) => code !== dash))];
    const { component, group } = identification(r.code, projectCode, assigned[0]);
    if (!assigned.length && component) assigned.push(component);
    const methods = value(r.method) !== dash ? [r.method] : info.map((item) => item.method).filter(Boolean);
    const labels = methods
      .flatMap((s) => String(s).split(','))
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => plannedMethodsLabel(s, lang) || s);
    return {
      code: r.code,
      assigned,
      component: assigned.length ? assigned.join(', ') : dash,
      group,
      heading: r.group,
      sectionKey: r.sectionKey,
      priority: r.priority,
      method: [...new Set(labels)].join(', ') || dash,
      parents: linked(
        (r.links || []).filter((x) => x.dir === 'up'),
        info.flatMap((item) => item.parents || []),
      ),
      children: linked((r.links || []).filter((x) => x.dir === 'down')),
      tests: linked(r.tests || [], [...info.flatMap((item) => item.tests || []), ...(testCodes.get(r.code) || [])]),
    };
  });
}

export function blocks(ctx, { reqs = [], l, paragraph, section, table, join, remap, purpose }) {
  const data = ctx.tdkData || {};
  const details = ctx.wordCover?.details || {};
  const block = (fn) => async (w) => w(fn());
  const empty = () => (purpose ? '' : paragraph(dash));
  const note = (key) => {
    const text = key && details[key]?.trim();
    return text
      ? text
          .split(/\r\n?|\n/)
          .map((s) => paragraph(s || ' '))
          .join('')
      : '';
  };
  const form = (key, widths, headers, rows) => {
    if (purpose && !rows.length) return '';
    const records = rows.length ? rows : [headers.map(() => dash)];
    // Native grids already use the Ek A body width. Only generated fallback tables need scaling.
    return ctx.forms?.[key] ? repeatForm(ctx.forms[key], 1, records) : remap(table(widths, headers, records));
  };
  // reqs is populated only when {{icerik}} has finished streaming.
  let items;
  const records = () => (items ??= collect(reqs, data, ctx.lang, ctx.project?.codePrefix));
  const display = (code, suspect) => code + (suspect ? ' *' : '');
  const codes = (links) => join(Array.from(links, ([code, suspect]) => display(code, suspect)));
  const review = (names) =>
    records().some((r) => names.some((name) => [...r[name].values()].includes(true)))
      ? paragraph(l('* İşaretli bağlantılar yeniden incelenmelidir.', '* Marked links require review.'))
      : '';
  const result = {
    'tdk.referanslar': block(() =>
      form(
        'refs',
        [18, 22, 34, 12, 14],
        l(
          ['Kod', 'Doküman no', 'Doküman adı', 'Sürüm', 'Tarih'],
          ['Code', 'Document no.', 'Title', 'Revision', 'Date'],
        ),
        (data.references || []).map((x) =>
          [x.code, x.documentNumber, x.title, x.versionLabel, x.date?.slice(0, 10)].map(value),
        ),
      ),
    ),
    'tdk19.ozet': block(() => {
      const components = new Map((data.components || []).map((c) => [c.code, c]));
      const scope = new Set(records().flatMap((r) => r.assigned));
      const rows = Array.from(scope, (code) => {
        const c = components.get(code);
        return [code, c?.name, c?.level, c?.parent, c?.version].map(value);
      });
      let xml = form(
        'items',
        [20, 32, 13, 20, 15],
        l(['KE kodu', 'KE adı', 'Seviye', 'Üst KE', 'Sürüm'], ['CI code', 'CI name', 'Level', 'Parent CI', 'Version']),
        rows,
      );
      const numbering = note('numbering');
      if (numbering) xml += numbering;
      else if (records().some((r) => r.group))
        xml += paragraph(
          l(
            'EH-TDK-28 Tablo 2 kapsamındaki EH-aaa-bbb-cccc-ddd kodlarında aaa projeyi, bbb alt sistemi veya KE’yi, cccc gereksinim grubunu, ddd sıra numarasını gösterir.',
            'In EH-aaa-bbb-cccc-ddd identifiers under EH-TDK-28 Table 2, aaa identifies the project, bbb the subsystem or CI, cccc the requirement group and ddd the sequence number.',
          ),
        );
      return xml;
    }),
    'tdk19.oncelik': block(
      () =>
        form(
          'priorities',
          [55, 45],
          l(['Gereksinim', 'Öncelik'], ['Requirement', 'Priority']),
          records()
            .filter((r) => r.priority)
            .map((r) => [r.code, r.priority]),
        ) + note('criticality'),
    ),
    'tdk19.yontem': block(
      () =>
        form(
          'methods',
          [30, 16, 27, 27],
          l(
            ['KE gereksinimi', 'KE kodu', 'Planlı yöntem', 'Bağlı testler'],
            ['CI requirement', 'CI code', 'Planned method', 'Linked tests'],
          ),
          records().map((r) => [r.code, r.component, r.method, codes(r.tests)]),
        ) +
        review(['tests']) +
        note('special'),
    ),
    'tdk19.ileri': block(() => {
      const reverse = new Map();
      for (const r of records()) {
        for (const [parent, suspect] of r.parents) {
          if (!reverse.has(parent)) reverse.set(parent, []);
          reverse.get(parent).push([display(r.code, suspect), r.component]);
        }
      }
      return (
        form(
          'forward',
          [40, 40, 20],
          l(['Üst gereksinim', 'KE gereksinimi', 'KE kodu'], ['Parent requirement', 'CI requirement', 'CI code']),
          Array.from(reverse, ([parent, pairs]) => pairs.map((pair) => [parent, ...pair])).flat(),
        ) + review(['parents'])
      );
    }),
    'tdk19.geri': block(
      () =>
        form(
          'backward',
          [29, 15, 28, 28],
          l(
            ['KE gereksinimi', 'KE kodu', 'Üst gereksinim', 'Alt gereksinim'],
            ['CI requirement', 'CI code', 'Parent requirement', 'Child requirement'],
          ),
          records().map((r) => [r.code, r.component, codes(r.parents), codes(r.children)]),
        ) +
        review(['parents', 'children']) +
        note('rationale'),
    ),
    'tdk19.notlar': block(() => note('notes') || empty()),
    'tdk19.ekler': block(() => note('appendices') || empty()),
  };
  for (const [name, prefix, field] of groups) {
    result['tdk19.' + name] = block(() => {
      let xml = note(field);
      const buckets = new Map();
      for (const r of records()) {
        if (!prefix || !r.group?.startsWith(prefix)) continue;
        if (purpose && r.sectionKey && r.sectionKey === purpose.markers.get('tdk19.' + name)) continue;
        const label = purpose ? r.group : [r.group, r.heading].filter(Boolean).join(' · ');
        if (!buckets.has(label)) buckets.set(label, []);
        buckets.get(label).push(r.code);
      }
      for (const [label, ids] of buckets) xml += section(label) + paragraph(join(ids));
      return xml || empty();
    });
  }
  return result;
}
