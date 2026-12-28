import { parentPort, workerData } from 'node:worker_threads';
import { analyzeTemplate, readPackage } from './docxTemplate.js';
import { attribute, firstChild, elementText, readDocxXml } from './docxSafePackage.js';
import { outlineFormat } from './outlineFormat.js';
import { coverLineCount, maxCoverLines } from './importCover.js';

function reject(code) {
  throw Object.assign(new Error(code), { code });
}
const child = (n, tag) => firstChild(n, 'w:' + tag);
const value = (n, tag) => attribute(child(n, tag), 'w:val');
const root = (xml) => readDocxXml(xml).find((n) => n.name !== '#text');
const outline = (p) => {
  const v = value(child(p, 'pPr'), 'outlineLvl');
  return /^[0-9]$/.test(v) ? (v === '9' ? 0 : Number(v) + 1) : null;
};
function headingResolver(pkg) {
  const styles = new Map();
  if (pkg.has('word/styles.xml')) {
    for (const s of root(pkg.text('word/styles.xml')).children) {
      if (s.name === 'w:style' && attribute(s, 'w:type') === 'paragraph') styles.set(attribute(s, 'w:styleId'), s);
    }
  }
  return (para) => {
    const direct = outline(para);
    if (direct !== null) return direct;
    let id = value(child(para, 'pPr'), 'pStyle');
    for (let i = 0; id && i < 32; i++) {
      const style = styles.get(id);
      const level = outline(style);
      if (level !== null) return level;
      for (const name of [value(style, 'name'), id]) {
        const match = /^(?:heading|ba[şs]l[ıi]k)\s*([1-9])$/iu.exec(name?.trim() || '');
        if (match) return Number(match[1]);
      }
      id = value(style, 'basedOn');
    }
    return 0;
  };
}

// Only normal visible text runs. Do not import field codes, removed content,
// comments, images, references, bookmarks, drawing text or embedded objects.
function text(node) {
  if (node.name === 'w:t') return elementText(node);
  if (['w:br', 'w:tab', 'w:cr'].includes(node.name)) return ' ';
  if (!['w:p', 'w:r', 'w:hyperlink', 'w:smartTag', 'w:ins'].includes(node.name)) return '';
  if (child(child(node, 'rPr'), 'vanish')) return '';
  return node.children.map(text).join('');
}
const paragraph = (node) =>
  text(node)
    .replace(/\{\{[^{}]{1,120}\}\}/g, '')
    .trim();
function table(node) {
  const rows = node.children
    .filter((n) => n.name === 'w:tr')
    .map((tr) =>
      tr.children
        .filter((n) => n.name === 'w:tc')
        .map((cell) =>
          cell.children
            .filter((n) => n.name === 'w:p')
            .map(paragraph)
            .filter(Boolean)
            .join(' '),
        ),
    );
  if (rows.length > 100 || rows.some((row) => row.length > 32)) reject('OUTLINE_LIMIT');
  return rows.filter((row) => row.some(Boolean));
}

export function parseOutlineWord(buffer, dotx) {
  const report = analyzeTemplate(buffer);
  for (const error of report.errors) {
    if (error.code === 'NO_CONTENT_PLACEHOLDER') continue;
    if (error.code === 'TEMPLATE_MACRO') reject('OUTLINE_MACRO');
    reject(error.code === 'TEMPLATE_TOO_LARGE' ? 'OUTLINE_LIMIT' : 'OUTLINE_FILE');
  }
  if (dotx !== report.isTemplateFile) reject('OUTLINE_FILE');
  const pkg = readPackage(buffer);
  const heading = headingResolver(pkg);
  const body = child(root(pkg.text('word/document.xml')), 'body');
  const rows = [];
  const stack = [];
  let blocks = 0;
  const sequence = [];
  const visit = (node) => {
    if (node.name === 'w:sdt' || node.name === 'w:sdtContent') {
      node.children.forEach(visit);
      return;
    }
    if (node.name === 'w:p' || node.name === 'w:tbl') sequence.push(node);
  };
  body.children.forEach(visit);
  // A title given Heading 1 on a cover must not become an outline item.
  // Read only visible text, with the same field and hidden-run exclusions.
  const hints = [];
  const prefix = sequence.slice(0, maxCoverLines).map((node) => {
    if (node.name === 'w:tbl') {
      hints.push({ table: true });
      return node.children
        .filter((n) => n.name === 'w:tr')
        .flatMap((tr) => tr.children.filter((n) => n.name === 'w:tc'))
        .flatMap((cell) => cell.children.filter((n) => n.name === 'w:p').map(paragraph))
        .join('\t');
    }
    const props = child(node, 'pPr');
    const section = child(props, 'sectPr');
    const page = node.children.some(
      (n) => n.name === 'w:r' && n.children.some((r) => r.name === 'w:br' && attribute(r, 'w:type') === 'page'),
    );
    const title = paragraph(node);
    hints.push({
      styleId: value(props, 'pStyle'),
      headingLevel: heading(node),
      pageBefore: child(props, 'pageBreakBefore') && !/^(0|false|off)$/.test(value(props, 'pageBreakBefore')),
      pageAfter: (section && !['continuous', 'nextColumn'].includes(value(section, 'type'))) || (page && !title),
    });
    return title;
  });
  const start = coverLineCount(prefix, hints);
  for (let i = start; i < sequence.length; i++) {
    const node = sequence[i];
    const title = node.name === 'w:p' ? paragraph(node) : '';
    const depth = title && heading(node);
    if (depth) {
      if (title.length > 500 || rows.length >= 300) reject('OUTLINE_LIMIT');
      while (stack.length && stack.at(-1).depth >= depth) stack.pop();
      const row = { key: rows.length, parent: stack.at(-1)?.key ?? null, title, parts: [] };
      rows.push(row);
      stack.push({ key: row.key, depth });
    } else if (rows.length) {
      const part = node.name === 'w:tbl' ? table(node) : title;
      if (part.length) {
        if (++blocks > 3000) reject('OUTLINE_LIMIT');
        rows.at(-1).parts.push(part);
      }
    }
  }
  if (!rows.length) reject('OUTLINE_EMPTY');
  if (Buffer.byteLength(JSON.stringify(rows)) > 1024 * 1024) reject('OUTLINE_LIMIT');
  let format = null;
  if (dotx) {
    try {
      format = outlineFormat(pkg);
    } catch {
      // An unsupported layout can still be used for headings, never for export.
    }
  }
  return { rows, format };
}

if (workerData?.outlineStart) {
  try {
    parentPort.postMessage(parseOutlineWord(Buffer.from(workerData.buffer), workerData.dotx));
  } catch (error) {
    parentPort.postMessage({ error: error.code || 'OUTLINE_FILE' });
  }
}
