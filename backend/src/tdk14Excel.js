// EH-TDK-14, EK B §4. Only the already authorized collectTdkData projection.
import { Writable } from 'node:stream';
import { XlsxStreamWriter, XLSX_STYLE } from './xlsxStream.js';
import { tadVisibleText } from './tadRich.js';

// Table 1 uses D/I/U even in Turkish. C is the stored conformance key.
const methods = [
  ['A', 'A', 'Analiz', 'Analysis'],
  ['D', 'D', 'Gösterim', 'Demonstration'],
  ['I', 'I', 'Muayene', 'Inspection'],
  ['T', 'T', 'Test', 'Test'],
  ['C', 'U', 'Uygunluk Belgesi/Taahhütü', 'Certificate of Conformance / Declaration'],
];

// XlsxStreamWriter encodes strings as inlineStr, never formulas or hyperlinks.
// Neutralize formula prefixes as well for values later pasted into another sheet.
function cell(value) {
  if (value == null || value === '') return '—';
  const str = String(value);
  return /^[\s\p{Cc}\p{Cf}]*[=+@-]/u.test(str) ? "'" + str : str;
}

export async function planWorkbook(data, language = 'tr') {
  const l = (tr, en) => (language === 'en' ? en : tr);
  const draft = l('TASLAK', 'DRAFT');
  const names = [
    l('EK A - Doğrulama Matrisi', 'Appendix A - Verification'),
    l('Testten Gereksinime', 'Test to Requirement'),
    l('EK B - Test Faaliyetleri', 'Appendix B - Test Activities'),
    l('Doğrulama Yöntemleri', 'Verification Methods'),
  ];
  const reqs = new Map((data.requirements || []).map((r) => [r.code, r]));
  const tests = new Map((data.tests || []).map((t) => [t.code, t]));
  const byReq = new Map();
  const byTest = new Map();
  const suspect = new Set((data.suspect || []).map((pair) => JSON.stringify(pair)));
  function link(req, test) {
    if (!reqs.has(req) || !tests.has(test)) return;
    if (!byReq.has(req)) byReq.set(req, new Set());
    if (!byTest.has(test)) byTest.set(test, new Set());
    byReq.get(req).add(test);
    byTest.get(test).add(req);
  }
  for (const r of reqs.values()) for (const t of r.tests || []) link(r.code, t);
  for (const t of tests.values()) for (const r of t.requirements || []) link(r, t.code);
  const codes = new Map(methods.map(([key, code]) => [key, code]));
  const method = (r) =>
    String(r?.method || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((k) => codes.get(k) || k)
      .join(', ');
  const review = (t, r) => (suspect.has(JSON.stringify([t?.code, r?.code])) ? l('İncelenmeli', 'Review required') : '');
  const chunks = [];
  const output = new Writable({
    write(chunk, encoding, done) {
      chunks.push(chunk);
      done();
    },
  });
  const book = new XlsxStreamWriter(output, names);
  await book.start();
  async function sheet(index, widths, headers, fill) {
    await book.addSheet(
      names[index],
      {
        widths,
        freezeHeader: true,
        freezeFirstColumn: true,
        autoFilter: true,
      },
      async (ws) => {
        await ws.addRow(headers, XLSX_STYLE.HEADER_NAVY);
        await fill((values) => ws.addRow(values.map(cell), XLSX_STYLE.WRAPPED));
      },
    );
  }
  const reqNo = l('Gereksinim numarası', 'Requirement ID');
  const testNo = l('Test numarası', 'Test ID');
  const verification = l('Doğrulama yöntemi', 'Verification method');
  const flag = l('Bağlantı incelemesi', 'Link review');
  const issue = l('Yayın durumu', 'Issue status');
  await sheet(
    0,
    [26, 48, 26, 25, 44, 35, 25, 23, 18],
    [
      reqNo,
      l('Gereksinim adı', 'Requirement title'),
      verification,
      testNo,
      l('Test adı', 'Test title'),
      l('İzlenebilirlik karşılığı (üst)', 'Traceability (parents)'),
      l('Birim', 'Unit'),
      flag,
      issue,
    ],
    async (row) => {
      for (const r of reqs.values()) {
        const parents = (r.parents || []).join('\n');
        for (const id of byReq.get(r.code) || [null]) {
          const t = tests.get(id);
          await row([r.code, r.title, method(r), id, t?.title, parents, r.component, review(t, r), draft]);
        }
      }
    },
  );
  await sheet(
    1,
    [25, 44, 48, 26, 48, 26, 23, 18],
    [
      testNo,
      l('Test adı', 'Test title'),
      l('Önkoşullar', 'Preconditions'),
      reqNo,
      l('Gereksinim adı', 'Requirement title'),
      verification,
      flag,
      issue,
    ],
    async (row) => {
      for (const t of tests.values()) {
        for (const id of byTest.get(t.code) || [null]) {
          const r = reqs.get(id);
          await row([t.code, t.title, tadVisibleText(t.preconditions), id, r?.title, method(r), review(t, r), draft]);
        }
      }
    },
  );
  await sheet(
    2,
    [26, 44, 32, 36, 26, 30, 40, 32, 15],
    l(
      [
        'Faaliyet',
        'Faaliyet Tanımı',
        'Faaliyet Kapsamı',
        'Faaliyet Kapsamındaki Birim',
        'Faaliyet Sorumlusu',
        'Faaliyetin Yapılacağı Yer',
        'Faaliyete Katılacak Organizasyon',
        'Planlanan Başlama Tarihi',
        'Süre',
      ],
      [
        'Activity',
        'Activity description',
        'Activity scope',
        'Unit under test',
        'Activity owner',
        'Site',
        'Participating organization',
        'Planned start date',
        'Duration',
      ],
    ),
    async (row) => {
      for (const t of tests.values()) {
        const ids = [...(byTest.get(t.code) || [])];
        const units = new Set(ids.map((id) => reqs.get(id).component).filter(Boolean));
        await row([t.code, t.title, ids.join('\n'), [...units].join('\n'), null, null, null, null, null]);
      }
    },
  );
  await book.addSheet(names[3], { widths: [46, 72] }, async (ws) => {
    await ws.addRow(['TDK14B · ' + draft, cell(data.projectName)], XLSX_STYLE.HEADER_NAVY);
    await ws.addRow(
      [l('EK A', 'APPENDIX A'), l('GEREKSİNİM DOĞRULAMA MATRİSİ', 'REQUIREMENTS VERIFICATION MATRIX')],
      XLSX_STYLE.TITLE,
    );
    await ws.addRow([l('EK B', 'APPENDIX B'), l('TEST FAALİYETLERİ', 'TEST ACTIVITIES')], XLSX_STYLE.TITLE);
    await ws.addRow([verification, l('Kısaltma', 'Abbreviation')], XLSX_STYLE.HEADER_BLUE);
    for (const [, code, tr, en] of methods) await ws.addRow([l(tr, en), code]);
    await ws.addRow(['*', l('Üst gereksinim bağlantısı incelenmeli.', 'Review the parent requirement link.')]);
    await ws.addRow(['—', l('Kayıtlı bilgi yok.', 'No recorded value.')]);
  });
  await book.finish();
  return Buffer.concat(chunks);
}
