import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { finished, pipeline } from 'node:stream/promises';
import { decodeEntities, parseRichText, UNAVAILABLE_LABEL } from './richText.js';
import { xmlEscape } from './xlsxStream.js';

const notices = {
  appendices: ['Dosyası eklenemeyen bağlantı (Ekler.txt)', 'Linked file not included (Ekler.txt)'],
  images: ['Eklenemeyen görsel', 'Images not embedded'],
  tables: ['Eksik tablo yapısı', 'Incomplete table structures'],
  flattened: ['Hücre sırasıyla gösterilen tablo', 'Tables shown by cell'],
  text: ['Kısaltılan metin', 'Truncated text fields'],
  references: ['Çözülemeyen atıf', 'Unresolved references'],
  fields: ['Şablonda doldurulamayan alan', 'Unfilled template fields'],
  columns: ['Seçilen sütunlarda yer almayan ana alan', 'Core fields excluded by column selection'],
  layout: ['Düzende gösterilemeyen ek bilgi içeren madde', 'Items with extra details omitted by the layout'],
  history: ['Kısaltılan geçmiş listesi', 'Shortened history lists'],
  discussions: ['Özetlenen tartışma', 'Summarised discussions'],
  missing: ['Aktarım sırasında kullanılamayan öğe', 'Items unavailable during export'],
  frozen: ['Dondurulmamış ek bölüm', 'Additional sections unavailable in this snapshot'],
};

// ZIP tamamlanmadan kayıp sayıları bilinmez. Tek üretim, sınırlı bellek,
// istek başına özel dizin. HTTP yanıtını denetim kaydından sonra çağıran kapatır.
export async function sendReviewedWord(res, ctx, fileBase, render, plan) {
  const dir = await mkdtemp(join(tmpdir(), 'gitsis-word-'));
  const path = join(dir, 'output.docx');
  const out = createWriteStream(path, { flags: 'wx', mode: 0o600 });
  const closed = finished(out);
  const abort = () => out.destroy();
  res.once('close', abort);
  try {
    await Promise.race([render(out), closed]);
    out.end();
    await closed;
    if (res.destroyed) throw new Error('Çıkış akışı kapandı.');
    const losses = ctx.losses || {};
    const prefix = Object.keys(losses).length ? (ctx.lang === 'en' ? 'INCOMPLETE_' : 'EKSIK_') : '';
    res.setHeader('Content-Disposition', `attachment; filename="${prefix}${fileBase}.docx"`);
    // Use the same resolved template as the renderer and audit, even if the active version changed.
    const version = plan?.source === 'uploaded' && plan.template?.version;
    const exposed = ['Content-Disposition', 'X-Template-Source', 'X-Word-Losses'];
    if (ctx.appendixBundle) {
      exposed.push('X-Document-Bundle');
      res.setHeader('X-Document-Bundle', 'appendices');
    }
    if (Number.isSafeInteger(version) && version > 0) {
      res.setHeader('X-Template-Version', String(version));
      exposed.push('X-Template-Version');
    }
    res.setHeader('Access-Control-Expose-Headers', exposed.join(', '));
    res.setHeader('X-Word-Losses', JSON.stringify(losses));
    if (ctx.appendixBundle) {
      const { writeAppendixBundle } = await import('./appendixExport.js');
      await writeAppendixBundle(res, ctx.appendixBundle, path, prefix + fileBase);
    } else await pipeline(createReadStream(path), res, { end: false });
  } finally {
    res.off('close', abort);
    out.destroy();
    await closed.catch(() => {});
    await rm(dir, { recursive: true, force: true });
  }
}

export function recordLoss(ctx, key, count = 1) {
  if (!count) return;
  const losses = (ctx.losses ??= {});
  losses[key] = (losses[key] || 0) + count;
  if (ctx.qdms) {
    const message =
      ctx.lang === 'en'
        ? 'The approval file is incomplete. Review the document content and template.'
        : 'Onay dosyası eksik. Belge içeriğini ve şablonu inceleyin.';
    throw Object.assign(new Error(message), { status: 409, code: 'QDMS_INCOMPLETE' });
  }
}

export function lossText(ctx) {
  const entries = Object.entries(ctx.losses || {});
  if (!entries.length) return '';
  const en = ctx.lang === 'en';
  const intro = en ? 'Export incomplete. Review the following.' : 'Çıktı eksik. Şu alanları inceleyin.';
  return intro + ' ' + entries.map(([k, n]) => notices[k][en ? 1 : 0] + ' (' + n + ')').join(' · ');
}

export function lossParagraph(ctx) {
  const text = lossText(ctx);
  if (!text) return '';
  return '<w:p><w:r><w:rPr><w:b/><w:color w:val="9C3000"/></w:rPr><w:t>' + xmlEscape(text) + '</w:t></w:r></w:p>';
}

export function wordMedia(ctx) {
  const page = ctx.fmt?.page;
  return {
    list: [],
    byKey: new Map(),
    widthScale: page ? page.contentWidth / 9638 : 1,
    height: page ? Math.max(1, page.height - page.margins.top - page.margins.bottom - 960) : 13000,
    tableFallback: ctx.roundTrip ? null : () => recordLoss(ctx, 'flattened'),
  };
}

// Count the runs that survived parsing (including captions and nested cells), not just bytes read.
export function exportRichText(html, ctx) {
  const source = String(html ?? '');
  const desc = parseRichText(source, { images: ctx.imageBudget, ...(ctx.richChunk || {}) });
  if (desc.truncated) recordLoss(ctx, 'text');
  const pictures = [];
  let tables = 0;
  let cells = 0;
  const runs = (list) => {
    for (const run of list || []) {
      if (run.image) {
        if (![run.image.cx, run.image.cy].every((n) => Number.isFinite(n) && n > 0)) {
          delete run.image;
          run.text = ctx.lang === 'en' ? '[Invalid image size]' : '[Geçersiz görsel boyutu]';
        } else pictures.push(run.image);
      }
      if (run.link?.available === false) {
        if (ctx.lang === 'en' && run.text) run.text = run.text.replace(UNAVAILABLE_LABEL, 'unavailable item');
        recordLoss(ctx, 'references');
      }
    }
  };
  const visit = (blocks) => {
    for (const b of blocks) {
      runs(b.runs);
      if (b.kind !== 'table') continue;
      tables++;
      runs(b.table.caption);
      for (const row of b.table.rows) {
        cells += row.cells.length;
        for (const cell of row.cells) visit(cell.blocks);
      }
    }
  };
  visit(desc.blocks);
  const count = (pattern) => source.match(pattern)?.length || 0;
  const expected = count(/<img(?=[\s/>])/gi);
  if (expected !== pictures.length) recordLoss(ctx, 'images', Math.abs(expected - pictures.length));
  else if (expected && /\salt\s*=/i.test(source)) {
    // Only pair alt text with the source when no image was dropped.
    let i = 0;
    for (const m of source.matchAll(/<img\b[^>]*>/gi)) {
      const alt = /\salt\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(m[0]);
      if (alt && pictures[i]) pictures[i].alt = decodeEntities(alt[1] ?? alt[2]).slice(0, 300);
      i++;
    }
  }
  if (tables !== count(/<table(?=[\s/>])/gi) || cells !== count(/<t[hd](?=[\s/>])/gi)) recordLoss(ctx, 'tables');
  return desc;
}
