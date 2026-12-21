import { extensions, formatsForKinds } from './tdkExtensions.js';
// TDK Ek A: controlled, language-specific Word outputs. Only uses the readable export stream.
// A report describes the test document. It is not a new approved revision of it.
import { readFile } from 'node:fs/promises';
import { TDK_MARKERS } from './docxTemplate.js';
import { xmlEscape } from './xlsxStream.js';
import { plannedMethodsLabel } from './chainCommon.js';
import { repeatForm, valueForm } from './tdkForms.js';
import { contentHashSql, legacyContentHashSql } from './testRuns.js';

const modes = Object.keys(TDK_MARKERS);
export const isTdk = (mode) => modes.includes(mode);
export function readTdk(mode, language = 'tr') {
  if (!isTdk(mode)) throw new Error('Bilinmeyen Word biçimi.');
  return readFile(
    new URL('./wordFormats/' + mode.toUpperCase() + (language === 'en' ? '.en' : '') + '.docx', import.meta.url),
  );
}
export function tdkOf(pkg) {
  const fields = new Set(pkg.report?.placeholders?.map((p) => p.name));
  return modes.find((mode) => fields.has(TDK_MARKERS[mode]));
}
const dash = '—';
const join = (items) => items?.filter(Boolean).join(', ') || dash;
const day = (date) =>
  new Date(date).toLocaleDateString('tr-TR', {
    timeZone: 'Europe/Istanbul',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
const time = (date) =>
  new Date(date).toLocaleString('tr-TR', {
    timeZone: 'Europe/Istanbul',
    hour12: false,
    dateStyle: 'short',
    timeStyle: 'medium',
  });
const turkish = { Passed: 'Geçti', Failed: 'Kaldı', Blocked: 'Engelli', Stale: 'Eski tanım', 'Not Run': 'Koşulmadı' };
const paragraph = (s, bold = false, keep = false) =>
  '<w:p><w:pPr><w:pStyle w:val="TDKBody"/>' +
  (keep ? '<w:keepNext/>' : '') +
  '</w:pPr><w:r>' +
  (bold ? '<w:rPr><w:b/></w:rPr>' : '') +
  '<w:t xml:space="preserve">' +
  xmlEscape(String(s || dash)) +
  '</w:t></w:r></w:p>';
function reject(message) {
  throw Object.assign(new Error(message), { status: 422, code: 'TDK_SOURCE' });
}
export function checkTdk(mode, ordered, q, testTypes, purposeKey) {
  if (!mode) return;
  if (q.baselineId) reject('Bu şablon güncel doküman çıktısı içindir.');
  const req = ordered.some((e) => e.kind === 'requirement');
  const test = ordered.some((e) => e.kind === 'testItem');
  if ((test || ['tdk21', 'tdk22'].includes(mode)) && !testTypes.length)
    reject('Test kayıtlarını görme izni gerekiyor.');
  // Only live drafts pass a binding. A new outline may not have any placed items yet.
  if (!req && !test && purposeKey === mode && ['tdk04', 'tdk15', 'tdk17', 'tdk19', 'tdk21', 'tdk22'].includes(mode))
    return;
  if (!formatsForKinds(req, test).includes(mode))
    reject('Şablon bu dokümanın içeriğine uygun değil. Kapak Bilgileri bölümünden uygun bir şablon seçin.');
}

async function references(db, ctx, table) {
  const id = ctx.docRow.id,
    projectId = ctx.projectId,
    en = ctx.lang === 'en';
  let docs = ctx.wordPublication ? ctx.docRow.wordReferences || [] : [];
  if (!ctx.preview && !ctx.source.snapshot && !ctx.qdms) {
    const links = await db.documentLink.findMany({
      where: { projectId, OR: [{ fromDocumentId: id }, { toDocumentId: id }] },
      select: { fromDocumentId: true, toDocumentId: true },
    });
    const ids = [...new Set(links.flatMap((x) => [x.fromDocumentId, x.toDocumentId]))].filter((x) => x !== id);
    if (ids.length)
      docs = await db.document.findMany({
        where: { projectId, id: { in: ids }, clearanceLevel: { lte: ctx.marking } },
        select: { code: true, documentNumber: true, title: true },
        orderBy: { code: 'asc' },
      });
  }
  const rows = docs.map((x) => [x.code, x.documentNumber || dash, x.title]);
  if (ctx.tdk === 'tdk22')
    rows.unshift([ctx.docRow.code, ctx.docRow.documentNumber || dash, ctx.docRow.title + ' (' + ctx.wordVersion + ')']);
  return table(
    [15, 25, 60],
    en ? ['Code', 'Document no', 'Document name'] : ['Kod', 'Doküman no', 'Doküman adı'],
    rows,
  );
}
// Scope is limited to test items actually emitted after document, role and classification filters.
// Never use a frozen export to query current runs. One result per test; retries stay in the log.
async function results(db, ctx, tests) {
  const ids = tests.map((x) => x.id);
  if (!ids.length || ctx.preview || (ctx.qdms && !ctx.wordPublication) || ctx.source.snapshot) return [];
  const rows = ctx.wordPublication
    ? await ctx.source.lastRuns(ids, true)
    : await db.$queryRaw`
    SELECT r."testCaseId", r."testVersion", r."result", r."executedAt", r."executedByName",
      r."environment", r."build", r."notes", r."seq", r."stepResults",
      (r."contentHash" IN (${contentHashSql('t')},${legacyContentHashSql('t')})) AS current
    FROM "TestRun" r
    JOIN "TestCase" t ON t."id" = r."testCaseId" AND r."projectId" = t."projectId"
    WHERE t."projectId"=${ctx.projectId} AND t."id"=ANY(${ids}::text[])
      AND t."deletedAt" IS NULL AND t."clearanceLevel"<=${ctx.marking}
    ORDER BY r."seq" ASC LIMIT 10001`;
  if (rows.length > 10000) reject('Günlük 10.000 koşumu aşıyor. Daha küçük bir test dokümanı seçin.');
  const byId = new Map(tests.map((x) => [x.id, x]));
  for (const r of rows) {
    const t = byId.get(r.testCaseId);
    t.attempts++;
    r.code = t.code;
    if (r.current) t.last = r;
  }
  for (const t of tests) t.status = t.last?.result || (t.attempts ? 'Stale' : 'Not Run');
  return rows;
}

export function tdkRevisions(ctx, _rows, docxTable) {
  // Fallback for saved, older copies that predate the native Ek A tables.
  const en = ctx.lang === 'en';
  return docxTable(
    [840, 1450, 1900, 760, 600, 4088],
    [
      en
        ? ['Issue', 'Date', 'By', 'S/P', 'Type', 'Description']
        : ['Yayın', 'Tarih', 'Yapan', 'B/S', 'Tür', 'Açıklama'],
      ...ctx.history.revisions.map((r) => [r.version, r.date, r.name, r.section, r.type, r.description]),
    ],
    { headerRow: true, style: 'TDKCell' },
  );
}

export function tdkFields(ctx) {
  const c = ctx.wordCover,
    d = ctx.docRow,
    en = ctx.lang === 'en',
    published = ctx.wordPublication?.publishedAt;
  const num = (ctx.tdk === 'tdk22' ? c.reportNumber : d.documentNumber) || dash;
  const version = (ctx.wordVersion || dash) + ' / ' + (published ? day(published) : en ? 'DRAFT' : 'TASLAK');
  const project = (en && c.projectName) || ctx.project.name;
  return {
    'belge.baslik': (en && c.documentTitle) || d.title,
    'proje.ad': project,
    'belge.surum': ctx.wordVersion,
    'tdk.sozlesme': c.contractName || dash,
    'tdk.sozlesmeno': c.contractNumber || dash,
    'tdk.sdil': c.cdrl || dash,
    'tdk.yayin': version,
    'tdk.numara': num,
    'tdk.kaynak': d.code,
    'tdk.antet': num + ' / ' + version,
    'tdk.hazirlayan': ctx.history.preparedBy.name || '',
    'tdk.kontrol': ctx.history.controllers
      .map((x) => x.name)
      .filter(Boolean)
      .join(', '),
    'tdk.onay': ctx.history.approver.name || '',
    'tdk.sahip': ctx.wordOwner || dash,
    'tdk.aciklama':
      d.description ||
      project +
        (ctx.project.codePrefix ? ' (' + ctx.project.codePrefix + ')' : '') +
        '.' +
        (d.stockNumber ? (en ? ' Stock no ' : ' Stok no ') + d.stockNumber + '.' : ''),
  };
}

export function tdkBlocks(ctx, { db, remap, docxTable, docxDescription, forEachBlock, purpose }) {
  const { tdk, media, t, forms = {} } = ctx;
  const en = ctx.lang === 'en',
    l = (tr, eng) => (en ? eng : tr);
  const label = en
    ? { Passed: 'Passed', Failed: 'Failed', Blocked: 'Blocked', Stale: 'Outdated', 'Not Run': 'Not run' }
    : turkish;
  const table = (widths, heading, rows) => {
    if (!rows.length) return purpose ? '' : paragraph(dash);
    return docxTable(
      widths.map((w) => Math.floor(w * 96.38)),
      [heading, ...rows],
      { headerRow: true, style: 'TDKCell' },
    )
      .replaceAll('w:fill="D9E2F3"', 'w:fill="D9D9D9"')
      .replaceAll('<w:tr><w:tc>', '<w:tr><w:trPr><w:cantSplit/></w:trPr><w:tc>');
  };
  const tests = [],
    reqs = [],
    headings = [];
  const priorityText = (v) => (en ? v : { High: 'Yüksek', Medium: 'Orta', Low: 'Düşük', Critical: 'Kritik' }[v] || v);
  const titleForTest = (x) => x.code + (x.suspect ? ' *' : '');
  const linkNote = l(
    '* İşaretli bağlantılar yeniden incelenmelidir.',
    '* Review the marked links before relying on them.',
  );
  let log = [],
    group = '';
  const section = (s) => paragraph(s, true, true);
  const status = (x) => label[x.status] || dash;
  const issues = () => tests.filter((x) => ['Blocked', 'Failed'].includes(x.status));
  const itemLines = (b) => docxDescription(b.description, media, t, { style: 'TDKBody' });
  const numbered = (name, headings, widths, rows) => {
    if (purpose && !rows.length) return '';
    return forms[name] ? repeatForm(forms[name], 1, rows) : table(widths, headings, rows);
  };
  const render = async (b, w, purposePath, sectionKey) => {
    if (b.kind === 'testItem') {
      if (tdk !== 'tdk22' && group) {
        await w(section(group));
        group = '';
      }
      const n = tests.length + 1;
      tests.push({ id: b.testCaseId, code: b.code, title: b.title, attempts: 0, addressed: b.addressed || [] });
      if (tdk === 'tdk22') {
        if (purpose && b.description?.blocks?.length) await w(remap(section(b.code + '   ' + b.title) + itemLines(b)));
        return;
      }
      const steps = b.steps || [],
        unmapped = new Map(b.attributes || []);
      function attribute(tr, eng) {
        const v = unmapped.get(tr) || unmapped.get(eng) || dash;
        unmapped.delete(tr);
        unmapped.delete(eng);
        return v;
      }
      const title = (tdk === 'tdk21' ? '4.1.' + n + '.   ' : '') + b.code + '   ' + b.title;
      const info = [
        b.preconditions || dash,
        attribute('Test Girdileri', 'Test Inputs'),
        attribute('Varsayım ve Kısıtlar', 'Assumptions and Constraints'),
        attribute('Değerlendirme Kriteri', 'Evaluation Criteria'),
      ];
      const actionRows = steps.map((s, i) => [
        i + 1,
        s.action || dash,
        s.expected || dash,
        dash,
        label[s.lastResult] || '',
      ]);
      const procedure = l('Test Prosedürleri', 'Test Procedures');
      // Addressed links are test-level only. Do not invent a per-step assignment.
      const head =
        (forms.case
          ? valueForm(forms.case, info, 1, title)
          : section(title) +
            table(
              [34, 66],
              l(['Bilgi', 'Değer'], ['Property', 'Value']),
              info.map((v, i) => [
                l(
                  ['Önkoşullar', 'Girdiler', 'Kısıtlar', 'Kriter'],
                  ['Preconditions', 'Inputs', 'Constraints', 'Criterion'],
                )[i],
                v,
              ]),
            )) +
        itemLines(b) +
        paragraph(l('Adreslenen gereksinimler    ', 'Requirements covered    ') + join(b.addressed), false, true) +
        (unmapped.size ? table([32, 68], l(['Test bilgisi', 'Değer'], ['Property', 'Value']), [...unmapped]) : '');
      const actions =
        forms.steps && (!purpose || actionRows.length)
          ? repeatForm(forms.steps, 2, actionRows, [b.code + '   ' + procedure])
          : table(
              [10, 30, 30, 18, 12],
              l(
                ['No', 'Test adımı', 'Beklenen sonuç', 'Gereksinim', 'Sonuç'],
                ['No', 'Test step', 'Expected', 'Requirement', 'Result'],
              ),
              actionRows,
            );
      // Short test cases should not leave the step table alone on the next page.
      let groupXml = head + actions;
      if (steps.length <= 4 && groupXml.length < 70000) {
        groupXml = groupXml
          .replace(/<w:p(?: [^>]*)?>(?!<w:pPr[ />])/g, (tag) => (tag.endsWith('/>') ? tag : tag + '<w:pPr></w:pPr>'))
          .replace(/<w:pPr>([\s\S]*?)<\/w:pPr>/g, (all, props) =>
            props.includes('<w:keepNext')
              ? all
              : all.replace(/^<w:pPr>(?:<w:pStyle\b[^>]*\/>)?/, (tag) => tag + '<w:keepNext/>'),
          );
      }
      await w(remap(groupXml + paragraph(' ')));
      return;
    }
    if (tdk === 'tdk22' && !purpose) return;
    if (b.kind === 'heading') {
      if (group && b.depth < headings.length) await w(section(group) + paragraph(dash));
      headings.length = b.depth;
      headings.push(b.title);
      group = headings.filter(Boolean).join(' / ');
      return;
    }
    const path = purposePath ?? headings.slice(0, b.depth).filter(Boolean).join(' / ');
    if (group) {
      await w(section(group) + (path === group ? '' : paragraph(dash)));
      group = '';
    }
    if (b.kind === 'text') {
      await w(remap((b.clauseNo ? section(b.clauseNo) : '') + itemLines(b)));
      return;
    }
    reqs.push({
      code: b.code,
      sectionKey,
      group: path,
      links: b.links || [],
      tests: b.tests || [],
      method: plannedMethodsLabel(b.row?.plannedVerificationMethod, ctx.lang) || dash,
      priority: priorityText(b.attributes?.find(([name]) => /öncelik|priority/i.test(name))?.[1]),
    });
    await w(remap(section(b.code + '   ' + b.title) + itemLines(b)));
  };

  const formatted = (fn) => async (w) => w(remap(await fn()));
  const codes = (xs) => join(xs.map(titleForTest));
  const totals = () => {
    const count = (s) => tests.filter((x) => x.status === s).length;
    const all = tests.length,
      pass = count('Passed'),
      fail = count('Failed'),
      done = pass + fail;
    const pct = (x, n) => {
      if (!n) return dash;
      const val = ((100 * x) / n).toLocaleString(en ? 'en-GB' : 'tr-TR', { maximumFractionDigits: 1 });
      return (en ? val + '%' : '%' + val) + ' (' + x + '/' + n + ')';
    };
    const rows = [
      all,
      done,
      all - done,
      pass,
      fail,
      dash,
      pct(done, all),
      pct(all - done, all),
      pct(pass, done),
      pct(fail, done),
    ];
    const names = l(
      [
        'Toplam',
        'Gerçekleştirilen',
        'Tamamlanmayan',
        'Başarılı',
        'Başarısız',
        'Hata sayısı',
        'Gerçekleştirilen (%)',
        'Tamamlanmayan (%)',
        'Başarılı (%)',
        'Başarısız (%)',
      ],
      [
        'Total',
        'Executed',
        'Incomplete',
        'Passed',
        'Failed',
        'Defects',
        'Executed (%)',
        'Incomplete (%)',
        'Passed (%)',
        'Failed (%)',
      ],
    );
    return (
      (forms.totals
        ? valueForm(forms.totals, rows, 1)
        : table(
            [68, 32],
            l(['Ölçüt', 'Sonuç'], ['Criterion', 'Result']),
            names.map((v, i) => [v, rows[i]]),
          )) +
      paragraph(
        l(
          'Her test için güncel tanıma uyan son koşum esas alınır. Başarı oranı, geçti veya kaldı sonucu olan testler üzerinden hesaplanır.',
          'Only the latest run matching the current test definition counts. The pass rate includes only tests with a pass or fail result.',
        ),
      ) +
      paragraph(
        l('Tamamlanmayan testler', 'Incomplete tests') +
          '   ' +
          ['Blocked', 'Stale', 'Not Run'].map((k) => label[k] + ' (' + count(k) + ')').join(', '),
      )
    );
  };
  const logTable = () => {
    const dates = log.map((r) => +r.executedAt);
    const info = [
      join([...new Set(log.map((r) => r.executedByName))]),
      dash,
      dash,
      log.length ? time(new Date(Math.min(...dates))) : dash,
      log.length ? time(new Date(Math.max(...dates))) : dash,
      dash,
      dash,
      dash,
      dash,
      join([...new Set(log.map((r) => r.build))]),
      log.length + l(' koşum kaydı', ' run records'),
    ];
    return (
      (forms.log ? valueForm(forms.log, info) : paragraph(info.at(-1))) +
      paragraph(
        l(
          'Koşumlar Türkiye saatiyle listelenir. Eski tanıma ait koşumlar özete katılmaz.',
          'Times are shown in Türkiye local time. Runs based on outdated definitions are excluded from the summary.',
        ),
      ) +
      table(
        [24, 24, 17, 18, 17],
        l(
          ['Test / tanım', 'Kayıt zamanı', 'Uygulayan', 'Ortam / ürün', 'Sonuç'],
          ['Test / version', 'Time', 'Operator', 'Environment / build', 'Result'],
        ),
        [...log]
          .sort((a, b) => a.executedAt - b.executedAt || a.seq - b.seq)
          .map((r) => [
            [r.code, 'v' + r.testVersion],
            time(r.executedAt),
            r.executedByName || dash,
            [r.environment || dash, r.build || dash],
            [label[r.result] || dash, ...(r.current ? [] : [label.Stale])],
          ]),
      )
    );
  };
  return {
    icerik: async (w) => {
      const emit = purpose ? (b) => purpose.emit(b, render, section, w) : (b) => render(b, w);
      if (ctx.preview) {
        for (const b of ctx.preview) await emit(b);
      } else await forEachBlock({ source: ctx.source, ordered: ctx.ordered, ctx, emit });
      if (group && tdk !== 'tdk22') await w(section(group) + paragraph(dash));
      if (ctx.tdkData?.retired?.length) {
        await w(section(l('Silinen Gereksinimler', 'Deleted Requirements')));
        for (const code of ctx.tdkData.retired) await w(paragraph(code + l('   Silindi', '   Deleted')));
      }
      if (tdk === 'tdk22' && (!purpose || tests.length)) {
        log = await results(db, ctx, tests);
        await w(remap(totals()));
      }
    },
    'tdk.referanslar': formatted(() => references(db, ctx, table)),
    'tdk04.muayene': formatted(
      () =>
        table(
          [23, 21, 32, 24],
          l(['Madde', 'Yöntem', 'Bağlı alt madde', 'Doğrudan test'], ['Item', 'Method', 'Child item', 'Direct test']),
          reqs.map((x) => [x.code, x.method, codes(x.links.filter((y) => y.dir === 'down')), codes(x.tests)]),
        ) + (reqs.some((x) => [...x.links, ...x.tests].some((y) => y.suspect)) ? paragraph(linkNote) : ''),
    ),
    'tdk15.yontem': formatted(
      () =>
        table(
          [24, 24, 30, 22],
          l(
            ['Madde', 'Planlı yöntem', 'Doğrulayan test', 'Son durum'],
            ['Item', 'Planned method', 'Verifying test', 'Status'],
          ),
          reqs.map((x) => [x.code, x.method, codes(x.tests), join(x.tests.map((y) => y.verification))]),
        ) + (reqs.some((x) => x.tests.some((y) => y.suspect)) ? paragraph(linkNote) : ''),
    ),
    'tdk.emniyet': formatted(() => {
      const ids = reqs
        .filter((x) => /emniyet|safety/i.test(x.group))
        .filter((x) => !purpose || x.sectionKey !== purpose.markers.get('tdk.emniyet'))
        .map((x) => x.code);
      // Only cross-reference records that are not already printed here.
      if (purpose) return ids.length ? paragraph(join(ids)) : '';
      return paragraph(ids.length ? l('Bkz. 3.2, ', 'See 3.2, ') + join(ids) + '.' : dash);
    }),
    'tdk.oncelik': formatted(() =>
      table(
        [42, 58],
        l(['Madde', 'Kayıtlı öncelik'], ['Item', 'Priority']),
        reqs.filter((x) => x.priority).map((x) => [x.code, x.priority]),
      ),
    ),
    izlenebilirlik: formatted(
      () =>
        table(
          [25, 25, 25, 25],
          l(
            ['Madde', 'Üst madde', 'Alt madde', 'Doğrulayan test'],
            ['Item', 'Parent item', 'Child item', 'Verifying test'],
          ),
          reqs.map((x) => [
            x.code,
            codes(x.links.filter((y) => y.dir === 'up')),
            codes(x.links.filter((y) => y.dir === 'down')),
            codes(x.tests),
          ]),
        ) + (reqs.some((x) => [...x.links, ...x.tests].some((y) => y.suspect)) ? paragraph(linkNote) : ''),
    ),
    'tdk21.izler': formatted(() => {
      if (purpose && !tests.length) return '';
      return (
        table(
          [28, 44, 28],
          l(['Test no', 'Test adı', 'Gereksinim'], ['Test no', 'Test name', 'Requirement']),
          tests.map((x) => [x.code, x.title, join(x.addressed)]),
        ) +
        paragraph(
          l(
            'Bağlantılar test durumu düzeyindedir. Tek tek adımlara gereksinim ataması yapılmamıştır.',
            'Links apply to test cases. Individual steps have no assigned requirements.',
          ),
        )
      );
    }),
    'tdk22.sonuclar': formatted(() =>
      numbered(
        'outcomes',
        l(['Test no', 'Sonuç', 'Açıklama'], ['Test no', 'Result', 'Description']),
        [30, 25, 45],
        tests.map((x) => [
          x.code,
          status(x),
          [
            x.title,
            x.last?.notes ||
              (x.status === 'Stale'
                ? l('Yeniden koşulmalı', 'Rerun required')
                : x.last
                  ? 'Test v' + x.last.testVersion
                  : dash),
          ],
        ]),
      ),
    ),
    'tdk.sorunlar': formatted(() =>
      numbered(
        'problems',
        l(['Test adımı', 'Sorun', 'Uygunsuzluk no'], ['Test step', 'Problem', 'Nonconformance no']),
        [30, 50, 20],
        issues().map((x) => {
          const steps = Array.isArray(x.last.stepResults)
            ? x.last.stepResults.filter((s) => ['Failed', 'Blocked'].includes(s?.result))
            : [];
          return [
            [x.code, join(steps.map((s) => (Number.isInteger(s.index) ? String(s.index + 1) : null)))],
            [status(x), ...steps.map((s) => s.actual).filter(Boolean), x.last.notes || dash],
            dash,
          ];
        }),
      ),
    ),
    'tdk.sapmalar': formatted(() => {
      if (purpose) return '';
      return numbered(
        'deviations',
        l(['Test adımı', 'Sapma'], ['Test step', 'Deviation']),
        [36, 64],
        [[dash, l('Ayrı bir sapma kaydı aktarılmadı.', 'No separate deviation record was supplied.')]],
      );
    }),
    'tdk.iyilestirme': formatted(() =>
      table(
        [30, 24, 46],
        l(['Test no', 'Durum', 'Önerilen işlem'], ['Test no', 'Status', 'Recommended action']),
        tests
          .filter((x) => x.status !== 'Passed' && (!purpose || x.status))
          .map((x) => [
            x.code,
            status(x),
            {
              Failed: l('Bulguyu inceleyin ve testi tekrarlayın.', 'Review the finding and repeat the test.'),
              Blocked: l('Engeli kaldırıp testi uygulayın.', 'Remove the obstacle and execute the test.'),
              Stale: l('Güncel tanımla tekrar koşun.', 'Repeat with the current definition.'),
              'Not Run': l('İlk koşumu planlayın.', 'Plan the first run.'),
            }[x.status] || dash,
          ]),
      ),
    ),
    'tdk.gunluk': formatted(() => (purpose && !log.length ? '' : logTable())),
    ...(extensions[tdk]?.blocks(ctx, {
      remap,
      docxTable,
      docxDescription,
      forEachBlock,
      table,
      paragraph,
      section,
      itemLines,
      reqs,
      tests,
      join,
      l,
      purpose,
    }) || {}),
  };
}
