import { createReadStream } from 'node:fs';
import { bad, prisma } from './chainCommon.js';
import { assertDocumentExport } from './documentExportAccess.js';
import { cloneRequestContext, jsonOf, runInternal } from './internalExport.js';
import { ZipStreamWriter } from './zipUtil.js';
import { recordLoss } from './wordExportQuality.js';

// Include direct children only. A reciprocal edge or a second relation to the
// same document is not an instruction to export another copy or recurse.
export function appendixRows(rows) {
  return rows.filter((d) => d.relations?.some((r) => r.kind === 'appendix' && r.outgoing === false));
}

export const isAppendixHeading = (s) =>
  /^(?:\d+(?:\.\d+)*\.?\s+)?(?:ekler|ekler ve doküman atıfları|appendices|annexes|attachments|appendices and document references)$/iu.test(
    s?.trim(),
  );

export function appendixTable(rows, lang) {
  const en = lang === 'en';
  return [
    en ? ['Appendix', 'Document no. / code', 'Title', 'Version'] : ['Ek', 'Doküman no / kod', 'Doküman adı', 'Sürüm'],
    ...rows.map((d, i) => [String(i + 1), d.documentNumber || d.code, d.title, d.versionLabel || '—']),
  ];
}

const maxAppendices = 100;
const bundleTooLarge = (en) =>
  bad(en ? 'Appendix bundle is too large.' : 'Ek paketi boyut sınırını aşıyor.', 413, 'OUTPUT_TOO_LARGE');
const appendixFiles = (pid, rows) =>
  prisma.document.findMany({
    where: { projectId: pid, id: { in: rows.map((d) => d.id) } },
    select: { id: true, euroOfficeFormat: true, cloudUrl: true },
  });
const appendixQuery = (row, lang) => ({
  format: row.euroOfficeFormat === 'xlsx' ? 'xlsx' : 'docx',
  lang,
  documentId: row.id,
  include: 'tests,links,attributes',
});

// Highest level among the files that the bundle would hold, without producing them. An appendix whose
// production fails later still counts, so the preview can be higher than the package but never lower.
// Links left out of the bundle do not count and are not reported.
export async function appendixMarking(req, rows, render, lang) {
  const { pid } = req.params;
  if (rows.length > maxAppendices) throw bundleTooLarge(lang === 'en');
  let marking = 0;
  for (const row of rows.length ? await appendixFiles(pid, rows) : []) {
    if (row.cloudUrl) continue;
    try {
      await assertDocumentExport(prisma, req, row.id);
      const result = await runInternal(render, cloneRequestContext(req), {
        path: '/export/document',
        params: { pid },
        query: { ...appendixQuery(row, lang), inspect: 'marking' },
      });
      if (result.status !== 200) throw bad('Ek çıktısı hazırlanamadı.', result.status, 'APPENDIX_EXPORT');
      marking = Math.max(marking, jsonOf(result).marking);
    } catch (err) {
      if (![403, 404, 409, 422].includes(err.status)) throw err;
    }
  }
  return marking;
}

// Reuse the normal export path per document. No parent template, participant,
// profile or access override is inherited by an appendix. Include a receipt
// when a readable link is not a file or the user cannot export the target.
export async function prepareAppendixBundle(req, ctx, render, safeName) {
  const pid = ctx.projectId;
  const en = ctx.lang === 'en';
  const tooLarge = () => bundleTooLarge(en);
  if (ctx.appendices.length > maxAppendices) throw tooLarge();
  const docs = await appendixFiles(pid, ctx.appendices);
  const details = new Map(docs.map((d) => [d.id, d]));
  const files = [];
  const receipt = [];
  let remaining = 128 * 1024 * 1024;
  let marking = ctx.marking;
  for (const [index, d] of ctx.appendices.entries()) {
    const row = details.get(d.id);
    const label = (d.documentNumber || d.code).replace(/[\r\n]/g, ' ');
    const format = row?.euroOfficeFormat === 'xlsx' ? 'xlsx' : 'docx';
    const name = 'Ekler/' + String(index + 1).padStart(3, '0') + '_' + safeName(label) + '.' + format;
    let reason;
    if (!row) throw bad('Ek listesi değişti. Yeniden deneyin.', 409, 'APPENDICES_CHANGED');
    if (row.cloudUrl) reason = en ? 'Cloud link only' : 'Yalnızca bulut bağlantısı';
    else {
      try {
        await assertDocumentExport(prisma, req, d.id);
        const result = await runInternal(render, cloneRequestContext(req), {
          path: '/export/document',
          params: { pid },
          query: appendixQuery(row, ctx.lang),
          maxBytes: remaining,
        });
        // Keep the inner status: only it tells a refused appendix from a server fault.
        if (result.status !== 200) throw bad('Ek çıktısı hazırlanamadı.', result.status, 'APPENDIX_EXPORT');
        if (!result.body.length || !result.contentType?.includes('officedocument'))
          throw bad('Ek çıktısı hazırlanamadı.', 409, 'APPENDIX_EXPORT');
        remaining -= result.body.length;
        if (remaining < 0) throw tooLarge();
        const level = Number(result.headers['x-classification-level']);
        if (!Number.isInteger(level) || level < 1 || level > 5) throw bad('Ek gizlilik düzeyi doğrulanamadı.', 409);
        marking = Math.max(marking, level);
        for (const [type, count] of Object.entries(JSON.parse(result.headers['x-word-losses'] || '{}')))
          recordLoss(ctx, type, count);
        files.push({ name, data: result.body, id: d.id });
      } catch (err) {
        if (err.status === 403) reason = en ? 'Export permission required' : 'Dışa aktarma yetkisi gerekiyor';
        // One appendix that cannot be produced must not withhold the main document.
        // Size limits, cancelled requests and server faults still stop the export.
        else if ([404, 409, 422].includes(err.status)) reason = en ? 'Could not be exported' : 'Dışa aktarılamadı';
        else throw err;
      }
    }
    if (reason) recordLoss(ctx, 'appendices');
    receipt.push([label, d.versionLabel || '—', reason || name].join(' · '));
  }
  await assertDocumentExport(prisma, req, [ctx.docRow.id, ...files.map((f) => f.id)]);
  return { files, receipt, marking };
}

export async function writeAppendixBundle(res, bundle, path, filename) {
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}.zip"`);
  res.setHeader('X-Classification-Level', String(bundle.marking));
  const zip = new ZipStreamWriter(res);
  await zip.addEntry(filename + '.docx', async (write) => {
    for await (const chunk of createReadStream(path)) await write(chunk);
  });
  for (const file of bundle.files) await zip.addFile(file.name, file.data);
  await zip.addFile('Ekler.txt', '\uFEFF' + bundle.receipt.join('\r\n') + '\r\n');
  await zip.finish({ endStream: false });
}
