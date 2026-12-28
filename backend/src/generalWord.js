import { PassThrough } from 'node:stream';
import { planFormat, readPackage, renderTemplate } from './docxTemplate.js';
import { readTdk } from './tdkWord.js';
import { wordCoverState } from './wordCover.js';
import { ZipStreamWriter } from './zipUtil.js';

// The common GİTSİS stationery is part of the packaged bilingual TDK forms.
// Take only the cover before the first form and the three page layouts. Never
// copy a TAD table, heading, cached contents entry or test placeholder.
const sectionBreak = (section) => '<w:p><w:pPr>' + section + '</w:pPr></w:p>';
const content = '<w:p><w:r><w:t>{{icerik}}</w:t></w:r></w:p>';

// Boş sözleşme alanı kapakta çizgi olarak durmasın. Alanın paragrafı ile hemen üstündeki etiket
// (SÖZLEŞME) birlikte çıkar. Yer tutucu bulunamazsa kapak olduğu gibi kalır.
function withoutEmptyFields(cover, values) {
  let out = cover;
  for (const [name, value, label] of [
    ['tdk.sozlesme', values.contractName, true],
    ['tdk.sozlesmeno', values.contractNumber],
    ['tdk.sdil', values.cdrl],
  ]) {
    if (value) continue;
    const paragraphs = [...out.matchAll(/<w:p\b(?:[^>]*\/>|[^>]*>[\s\S]*?<\/w:p>)/g)];
    const at = paragraphs.findIndex(([xml]) => xml.includes('{{' + name + '}}'));
    if (at < 0) continue;
    const above = label && at > 0 && /<w:t[ >]/.test(paragraphs[at - 1][0]) ? at - 1 : at;
    const end = paragraphs[at].index + paragraphs[at][0].length;
    out = out.slice(0, paragraphs[above].index) + out.slice(end);
  }
  return out;
}

/**
 * @param {{ front?: string, after?: string, editor?: boolean, cover?: boolean, values?: object }} options
 *   cover: false ise kapak sayfası yazılmaz. values: kapak bilgileri, boş sözleşme satırları basılmaz.
 */
export async function generalWordPlan(
  lang,
  { front = '', after = '', editor = false, cover: withCover = true, values = null } = {},
) {
  const source = readPackage(await readTdk('tdk21', lang));
  const xml = source.text('word/document.xml');
  const sections = xml.match(/<w:sectPr\b[^>]*>[\s\S]*?<\/w:sectPr>/g);
  const title = lang === 'en' ? 'SOFTWARE TEST DESCRIPTION' : 'TEST AÇIKLAMA DOKÜMANI';
  const firstForm = xml.search(/<w:tbl\b/);
  const cover = firstForm > 0 ? xml.slice(0, firstForm) : '';
  const header = sections?.[1]?.match(/<w:headerReference\b[^>]*\/>/)?.[0];
  if (
    sections?.length !== 3 ||
    !header ||
    !cover.includes('{{tdk.sdil}}') ||
    !cover.includes('>' + title + '<') ||
    cover.includes('<w:sectPr')
  ) {
    const message = lang === 'en' ? 'The GİTSİS cover is unavailable.' : 'GİTSİS kapağı kullanılamıyor.';
    throw Object.assign(new Error(message), { status: 422, code: 'TDK_SOURCE' });
  }
  // A writing copy has no report pages. Explicitly carry the running header
  // onto its first editable page instead of inheriting the cover header.
  const last = front ? sections[2] : sections[2].replace(/<w:sectPr\b[^>]*>/, (open) => open + header);
  const body = firstForm > 0 ? cover.indexOf('<w:body>') + '<w:body>'.length : 0;
  const printed = values ? cover.slice(0, body) + withoutEmptyFields(cover.slice(body), values) : cover;
  const documentXml =
    (withCover
      ? printed.replace('>' + title + '<', editor ? '>{{belge.baslik}}<' : '>{{belge.kod}} — {{belge.baslik}}<') +
        sectionBreak(sections[0])
      : cover.slice(0, body)) +
    (front ? front + sectionBreak(sections[1]) : '') +
    content +
    after +
    last +
    '</w:body></w:document>';

  const parts = new Map([['word/document.xml', Buffer.from(documentXml)]]);
  // Exported outline numbers are the numbers shown in GİTSİS. Keep native
  // multilevel numbering for a new Word document where the user writes them.
  if (!editor) {
    for (const name of ['word/styles.xml', 'word/stylesWithEffects.xml']) {
      if (!source.has(name)) continue;
      const styles = source
        .text(name)
        .replace(/<w:style\b[^>]*w:styleId="Heading[1-9]"[^>]*>[\s\S]*?<\/w:style>/g, (style) =>
          style.replace(/<w:numPr>[\s\S]*?<\/w:numPr>/, '<w:numPr><w:numId w:val="0"/></w:numPr>'),
        );
      parts.set(name, Buffer.from(styles));
    }
  }
  const pkg = {
    ...source,
    get: (name) => parts.get(name) ?? source.get(name),
    text: (name) => parts.get(name)?.toString('utf8') ?? source.text(name),
  };
  const fmt = planFormat(pkg);
  fmt.st.body = 'TDKBody';
  fmt.st.cell = 'TDKCell';
  fmt.st.tocHeading = 'TOCHeader';
  return { pkg, fmt };
}

// A filtered document can be readable even when its complete cover is not.
// Use the same access gate as the cover editor for optional user-entered data.
export async function visibleGeneralCover(db, req, doc, cover, types) {
  if (cover.language !== 'en' && !cover.contractName && !cover.contractNumber && !cover.cdrl) return {};
  try {
    const { view } = await wordCoverState(db, req, doc, types);
    return view.wordCover;
  } catch (error) {
    if (error.status === 403) return {};
    throw error;
  }
}

export function generalWordFields(doc, project, cover, lang) {
  const en = lang === 'en' && cover.language === 'en';
  const number = doc.documentNumber || doc.code || '—';
  const version = doc.versionLabel || '—';
  return {
    'proje.ad': (en && cover.projectName) || project.name,
    'belge.baslik': (en && cover.documentTitle) || doc.title,
    'belge.kod': doc.code,
    'tdk.numara': number,
    'tdk.yayin': version,
    'tdk.antet': number + ' / ' + version,
    'tdk.sozlesme': cover.contractName || '—',
    'tdk.sozlesmeno': cover.contractNumber || '—',
    'tdk.sdil': cover.cdrl || '—',
  };
}

export async function blankGeneralWord(doc, project, cover, lang, marking) {
  const { pkg, fmt } = await generalWordPlan(lang, { editor: true });
  const stream = new PassThrough();
  const chunks = [];
  stream.on('data', (chunk) => chunks.push(chunk));
  const zip = new ZipStreamWriter(stream);
  await renderTemplate(pkg, zip, {
    fmt,
    values: { ...generalWordFields(doc, project, cover, lang), 'gizlilik.bant': marking },
    blocks: { icerik: (write) => write('<w:p><w:pPr><w:pStyle w:val="Normal"/></w:pPr></w:p>') },
    banner: { text: marking, position: 'both' },
    omitPrintedCopyNotice: true,
  });
  await zip.finish();
  return Buffer.concat(chunks);
}
