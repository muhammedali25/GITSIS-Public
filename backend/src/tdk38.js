import { repeatForm } from './tdkForms.js';

export const markers = [
  'tdk38.ozet',
  'tdk38.elemanlar',
  'tdk38.anahat',
  'tdk38.degisiklikler',
  'tdk38.sapmalar',
  'tdk38.surumler',
  'tdk38.yayinlar',
  'tdk38.olcumler',
  'tdk38.tetkikler',
  'tdk38.notlar',
  'tdk38.kisaltmalar',
  'tdk38.tanimlar',
  'tdk38.ekler',
];

export const fields = [
  {
    key: 'scope',
    tr: 'Ürün, proje aşaması ve sözleşme kapsamı',
    en: 'Product, project phase and contract scope',
    max: 2000,
  },
  {
    key: 'plan',
    tr: 'Konfigürasyon Yönetim Planı ve sürümü',
    en: 'Configuration management plan and version',
    max: 500,
  },
  { key: 'additionalItems', tr: 'Ek konfigürasyon elemanları ve kodları', en: 'Additional items and codes', max: 2000 },
  {
    key: 'baselines',
    tr: 'Dönemde oluşturulan anahatlar, kapsam ve tarihler',
    en: 'Baselines established, scope and dates',
    max: 4000,
  },
  { key: 'waivers', tr: 'Sapma ve feragat izinleri ve durumları', en: 'Deviations, waivers and status', max: 2000 },
  {
    key: 'indicators',
    tr: 'Plana göre performans göstergeleri ve hesaplama yöntemi',
    en: 'Plan indicators and calculation method',
    max: 2000,
  },
  {
    key: 'functionalAudits',
    tr: 'Fonksiyonel konfigürasyon tetkikleri, tarihler ve tutanaklar',
    en: 'Functional configuration audits, dates and records',
    max: 2000,
  },
  {
    key: 'physicalAudits',
    tr: 'Fiziksel konfigürasyon tetkikleri, tarihler ve tutanaklar',
    en: 'Physical configuration audits, dates and records',
    max: 2000,
  },
  { key: 'notes', tr: 'Değerlendirme notları', en: 'Assessment notes', max: 2000 },
  { key: 'abbreviations', tr: 'Kısaltmalar ve açılımları', en: 'Abbreviations and meanings', max: 2000 },
  { key: 'definitions', tr: 'Terimler ve tanımlar', en: 'Terms and definitions', max: 2000 },
  { key: 'annexes', tr: 'Ekler ve doküman numaraları', en: 'Annexes and document numbers', max: 2000 },
];

const dash = '—';
const value = (s) => String(s ?? '').trim() || dash;
const lines = (...items) =>
  items
    .map(value)
    .filter((s) => s !== dash)
    .join('\n') || dash;
const dateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Istanbul' });
function isoDay(s) {
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const date = new Date(s);
  return Number.isFinite(+date) ? dateFormat.format(date) : '';
}

export function blocks(ctx, { l, paragraph, section, remap, purpose }) {
  const details = ctx.wordCover?.details || {};
  const { components = [], references = [], changes = [], releases = [], issues = [], projectName } = ctx.tdkData || {};
  const start = isoDay(details.periodStart);
  const end = isoDay(details.periodEnd);
  const inPeriod = (date) => {
    const day = isoDay(date);
    return Boolean(start && end && start <= day && day <= end);
  };
  const display = (date) => {
    const day = isoDay(date);
    return day ? l(day.split('-').reverse().join('.'), day) : dash;
  };
  const statuses = new Map([
    ['draft', l('Taslak', 'Draft')],
    ['submitted', l('İletildi', 'Submitted')],
    ['in_analysis', l('Analizde', 'In analysis')],
    ['approved', l('Onaylandı', 'Approved')],
    ['rejected', l('Reddedildi', 'Rejected')],
    ['deferred', l('Ertelendi', 'Deferred')],
    ['in_implementation', l('Uygulanıyor', 'In implementation')],
    ['implemented', l('Uygulandı', 'Implemented')],
    ['verified', l('Doğrulandı', 'Verified')],
    ['closed', l('Kapandı', 'Closed')],
  ]);

  // Only paragraph/section and repeatForm write text nodes. All three escape their input.
  const block = (render) => async (w) => w(remap(render()));
  const text = (s) => {
    if (purpose && !String(s ?? '').trim()) return '';
    return value(s)
      .split(/\r\n?|\n/)
      .map((line) => paragraph(line))
      .join('');
  };
  const labeled = (name, content) => (purpose && !content?.trim() ? '' : section(name) + text(content));
  const form = (key, rows) => {
    if (purpose && !rows.length) return '';
    const template = ctx.forms?.[key];
    if (!template?.rows?.[1]) {
      throw Object.assign(new Error(l('Eksik TDK 38 tablosu', 'Missing TDK 38 table') + ' gitsis.' + key), {
        status: 422,
        code: 'TDK_SOURCE',
      });
    }
    return repeatForm(template, 1, rows.length ? rows : [[dash]]);
  };
  const releaseRow = (r) => [lines(r.code, r.documentNumber), value(r.title), value(r.versionLabel), display(r.date)];
  const label = (name, v) => (value(v) === dash ? '' : name + '  ' + v);
  const project = (ctx.lang === 'en' && ctx.wordCover?.projectName) || projectName || ctx.project?.name;

  return {
    'tdk38.ozet': block(
      () =>
        paragraph(l('Proje', 'Project') + '    ' + value(project)) +
        paragraph(l('Rapor dönemi', 'Reporting period') + '    ' + display(start) + ' – ' + display(end), true) +
        (purpose && !details.plan?.trim()
          ? ''
          : paragraph(
              l('Konfigürasyon Yönetim Planı', 'Configuration management plan') + '    ' + value(details.plan),
            )) +
        text(details.scope || (purpose?.hasFieldBody('scope') ? '' : ctx.docRow?.description)),
    ),
    // Use the authorized report snapshot for section 1.2, including in previews and reprints.
    'tdk.referanslar': block(() => form('references', references.map(releaseRow))),
    'tdk38.elemanlar': block(() => {
      // Undated items rely on the export projection. An older item can still have a valid version in 2.4.
      const items = components.filter((c) => !c.identifiedAt || inPeriod(c.identifiedAt));
      return (
        form(
          'items',
          items.map((c, i) => [
            i + 1,
            value(c.code),
            lines(c.name, label(l('Kademe', 'Level'), c.level), label(l('Üst eleman', 'Parent'), c.parent)),
          ]),
        ) + (details.additionalItems ? text(details.additionalItems) : '')
      );
    }),
    // A publication alone does not establish a baseline.
    'tdk38.anahat': block(() => text(details.baselines)),
    'tdk38.degisiklikler': block(() =>
      form(
        'requests',
        changes.map((c) => [
          value(c.code),
          value(c.title),
          statuses.get(c.status) || value(c.status),
          display(c.openedAt),
          end && isoDay(c.closedAt) > end ? dash : display(c.closedAt),
        ]),
      ),
    ),
    'tdk38.sapmalar': block(() => labeled(l('Sapma ve feragat izinleri', 'Deviations and waivers'), details.waivers)),
    'tdk38.surumler': block(() =>
      form('current', [
        ...components
          .filter((c) => value(c.version) !== dash && (!end || isoDay(c.identifiedAt) <= end))
          .map((c) => [value(c.code), value(c.name), value(c.version), dash]),
        ...releases.map(releaseRow),
      ]),
    ),
    'tdk38.yayinlar': block(() =>
      form(
        'issues',
        issues.map((r) => [...releaseRow(r), value(r.previousVersion), value(r.description)]),
      ),
    ),
    'tdk38.olcumler': block(() => {
      // Count events separately, never infer a project-wide zero from a missing or restricted source.
      const counts = [
        [
          l('Dönemde açılan değişiklik talepleri', 'Change requests opened during the period'),
          changes.filter((c) => inPeriod(c.openedAt)).length,
        ],
        [
          l('Dönemde kapanan değişiklik talepleri', 'Change requests closed during the period'),
          changes.filter((c) => inPeriod(c.closedAt)).length,
        ],
        [
          l('Önceki dönemden devreden talepler', 'Requests carried forward'),
          changes.filter((c) => {
            const opened = isoDay(c.openedAt);
            return opened && opened < start && (!c.closedAt || isoDay(c.closedAt) >= start);
          }).length,
        ],
        [l('Dönemde yapılan yayınlar', 'Issues during the period'), issues.length],
      ];
      if (purpose && !counts.some(([, n]) => n)) return text(details.indicators);
      return (
        form(
          'metrics',
          counts.map(([name, n]) => [name, n || dash]),
        ) + (details.indicators ? text(details.indicators) : '')
      );
    }),
    'tdk38.tetkikler': block(
      () =>
        labeled(
          l('Fonksiyonel konfigürasyon tetkikleri', 'Functional configuration audits'),
          details.functionalAudits,
        ) + labeled(l('Fiziksel konfigürasyon tetkikleri', 'Physical configuration audits'), details.physicalAudits),
    ),
    'tdk38.notlar': block(() => text(details.notes)),
    'tdk38.kisaltmalar': block(() => text(details.abbreviations)),
    'tdk38.tanimlar': block(() => text(details.definitions)),
    'tdk38.ekler': block(() => text(details.annexes)),
  };
}
