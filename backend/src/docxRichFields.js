import { attribute, bytesDigest, elementText, firstChild, readDocxXml, openDocxPackage } from './docxSafePackage.js';
import { hiddenRun } from './docxSourceContent.js';

const transparent = new Set(['w:ins', 'w:moveTo', 'w:customXml', 'w:sdtContent', 'w:smartTag']);
const deleted = new Set(['w:del', 'w:moveFrom']);
const skipInline = new Set([
  '#text',
  'w:pPr',
  'w:rPr',
  'w:bookmarkStart',
  'w:bookmarkEnd',
  'w:commentRangeStart',
  'w:commentRangeEnd',
  'w:commentReference',
  'w:proofErr',
  'w:permStart',
  'w:permEnd',
  // 2.3: Word'ün sayfa düzeni önbelleği; içerik değildir (tablo satırını "desteklenmiyor" yapıyordu).
  'w:lastRenderedPageBreak',
]);
const skipBlock = new Set([
  '#text',
  'w:sectPr',
  'w:tblPr',
  'w:tblGrid',
  'w:tcPr',
  'w:trPr',
  'w:bookmarkStart',
  'w:bookmarkEnd',
]);
const atomPattern = /^gitsis:rich:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const fieldPattern = /^gitsis:(title|text|heading|body|test|begin|end):([^:]+)(?::(\d+))?$/;
const normalized = (value) => value.replace(/[\s\u00a0]+/g, ' ').trim();
const lengthGuard = () =>
  Object.assign(new Error('Word alanının yapısı çok büyük.'), { status: 413, code: 'EXTRACT_LIMIT' });

const childrenOf = (node, name) => node.children?.filter((child) => child.name === name) ?? [];
const controlTag = (node) => attribute(firstChild(firstChild(node, 'w:sdtPr'), 'w:tag'), 'w:val');
const controlContent = (node) => firstChild(node, 'w:sdtContent')?.children ?? [];

function allNodes(node, predicate, result = []) {
  if (deleted.has(node.name)) return result;
  if (predicate(node)) result.push(node);
  for (const child of node.children ?? []) allNodes(child, predicate, result);
  return result;
}

function expanded(nodes, ignored = new Set()) {
  return nodes.flatMap((node) =>
    deleted.has(node.name) || ignored.has(node.name)
      ? []
      : transparent.has(node.name)
        ? expanded(node.children, ignored)
        : [node],
  );
}

const flagOn = (p, property) => {
  const child = firstChild(p, property);
  return child && !['0', 'off', 'false', 'none'].includes(attribute(child, 'w:val'));
};

function inlineFormat(run) {
  const p = firstChild(run, 'w:rPr');
  const vertical = attribute(firstChild(p, 'w:vertAlign'), 'w:val');
  return ['w:b', 'w:i', 'w:u', 'w:strike']
    .filter((property) => flagOn(p, property))
    .map((property) => ({ 'w:b': 'strong', 'w:i': 'em', 'w:u': 'u', 'w:strike': 's' })[property])
    .concat(vertical === 'superscript' ? ['sup'] : vertical === 'subscript' ? ['sub'] : []);
}

function embeddedImage(node, pkg) {
  const [blip, extra] = allNodes(node, (child) => child.name === 'a:blip');
  if (!blip || extra || attribute(blip, 'r:link')) return null;
  const id = attribute(blip, 'r:embed');
  return id ? pkg.imageOf(id) : null;
}

function stateFor(pkg, allowImages, warnings) {
  return { pkg, allowImages, warnings, unsupported: false, tokens: 0, imageParts: new Map(), depth: 0, omitted: 0 };
}

// Only import direct, allowlisted properties. Never pass a Word style string
// to HTML or change the semantic representation of a round-trip field.
function runStyle(run, state) {
  const props = firstChild(run, 'w:rPr');
  const style = [];
  const color = attribute(firstChild(props, 'w:color'), 'w:val');
  const size = attribute(firstChild(props, 'w:sz'), 'w:val');
  const fonts = firstChild(props, 'w:rFonts');
  const face = attribute(fonts, 'w:ascii') || attribute(fonts, 'w:hAnsi');
  const partial = () => state.warnings?.add('DOCX_FORMAT_PARTIAL');
  if (/^[a-f0-9]{6}$/i.test(color ?? '')) style.push(`color:#${color}`);
  else if (color && color !== 'auto') partial();
  if (/^\d{1,2}$/.test(size ?? '') && size >= 12 && size <= 96 && size % 2 === 0) style.push(`font-size:${size / 2}pt`);
  else if (size) partial();
  if (/^[A-Za-z][A-Za-z0-9 _-]{0,79}$/.test(face ?? '')) style.push(`font-family:${face}`);
  else if (fonts) partial();
  return style.join(';');
}

function inlineRuns(nodes, state, tags = [], style = '') {
  const runs = [];
  for (const node of expanded(nodes, skipInline)) {
    if (++state.tokens > 50000) throw lengthGuard();
    if (node.name === 'w:r') {
      if (hiddenRun(node)) {
        state.warnings?.add('DOCX_HIDDEN_CONTENT');
        // Ham geri aktarım alanını eksik metinle değişiklik olarak kabul etme.
        state.unsupported = true;
        continue;
      }
      const style = state.allowImages ? runStyle(node, state) : '';
      runs.push(...inlineRuns(node.children, state, inlineFormat(node), style));
    } else if (node.name === 'w:t') {
      const value = elementText(node);
      if (value !== '') runs.push({ kind: 'text', value, tags, ...(style ? { style } : {}) });
    } else if (node.name === 'w:tab' || node.name === 'w:br' || node.name === 'w:cr') {
      runs.push({ kind: 'text', value: node.name === 'w:tab' ? '\t' : '\n', tags });
    } else if (node.name === 'w:sdt') {
      const key = controlTag(node);
      const atom = atomPattern.exec(key ?? '');
      if (!atom) {
        if (key?.startsWith('gitsis:')) state.unsupported = true;
        else runs.push(...inlineRuns(controlContent(node), state, tags, style));
        continue;
      }
      const body = firstChild(node, 'w:sdtContent');
      if (body && allNodes(body, hiddenRun).length) {
        state.warnings?.add('DOCX_HIDDEN_CONTENT');
        state.unsupported = true;
        continue;
      }
      const drawings = body ? allNodes(body, (child) => child.name === 'w:drawing') : [];
      const nested = body ? allNodes(body, (child) => child.name === 'w:sdt') : [];
      if (nested.length || drawings.length > 1 || !body) state.unsupported = true;
      const image = drawings.length === 1 ? embeddedImage(drawings[0], state.pkg) : null;
      if (drawings.length && !image) state.unsupported = true;
      if (
        !drawings.length &&
        allNodes(body ?? node, (child) => ['w:object', 'w:pict', 'w:hyperlink'].includes(child.name)).length
      )
        state.unsupported = true;
      const display = normalized(
        allNodes(body ?? node, (child) => child.name === 'w:t')
          .map(elementText)
          .join(''),
      );
      runs.push({
        kind: 'atom',
        token: atom[1].toLowerCase(),
        display,
        ...(image ? { image: { ext: image.ext, digest: image.digest } } : {}),
      });
    } else if (node.name === 'unsupported:drawing' && state.allowImages) {
      // Already counted and reported. Do not discard a second, verified
      // image in the same paragraph because this one could not be read.
      state.omitted++;
    } else if (node.name === 'w:drawing' && state.allowImages) {
      const { id, ...placement } = node.sourceImage || {};
      const image = id && state.pkg.imageOf(id);
      if (!image) state.unsupported = true;
      else {
        state.imageParts.set(image.digest, image);
        runs.push({ kind: 'image', digest: image.digest, ...placement });
      }
    } else if (node.name === 'w:hyperlink') {
      // Retain pasted text for diagnostics. The field cannot silently change
      // the originally retained hyperlink or import a new relationship.
      state.unsupported = true;
      runs.push(...inlineRuns(node.children, state, tags));
    } else state.unsupported = true;
  }
  return runs;
}

function countValue(node, property, fallback, max) {
  const raw = attribute(firstChild(node, property), 'w:val');
  if (raw === undefined) return fallback;
  return /^\d+$/.test(raw) && Number(raw) >= 1 && Number(raw) <= max ? Number(raw) : null;
}

const validWidths = (table) =>
  childrenOf(firstChild(table, 'w:tblGrid') ?? {}, 'w:gridCol')
    .map((column) => attribute(column, 'w:w'))
    .map((width) => (/^\d{1,6}$/.test(width ?? '') && Number(width) > 0 ? Math.round(Number(width) / 15) : null));

function tableStructure(table, state) {
  const rows = [];
  const merges = new Map();
  const widths = validWidths(table);
  const grid = firstChild(firstChild(table, 'w:tblPr'), 'w:tblBorders')?.docxGrid;
  if (state.allowImages && (++state.depth > 6 || widths.length > 128)) throw lengthGuard();
  const rowLimit = state.allowImages && state.depth === 1 ? 2000 : 500;
  const input = expanded(table.children, skipBlock);
  const invalidFrame = input.some((node) => node.name !== 'w:tr');
  for (const row of input) {
    if (row.name !== 'w:tr') {
      state.unsupported = true;
      continue;
    }
    if (++state.tokens > 50000 || rows.length >= rowLimit) throw lengthGuard();
    const previousUnsupported = state.unsupported;
    const omitted = state.omitted;
    if (state.allowImages) state.unsupported = invalidFrame;
    const cells = [];
    let col = 0;
    let sourceColumn = 0;
    const rowProps = firstChild(row, 'w:trPr');
    const header = Boolean(flagOn(rowProps, 'w:tblHeader'));
    if (firstChild(rowProps, 'w:gridBefore') || firstChild(rowProps, 'w:gridAfter')) {
      state.unsupported = true;
      state.warnings?.add('DOCX_TABLE_MERGE');
    }
    const prior = new Map(merges);
    merges.clear();
    for (const cell of expanded(row.children, skipBlock)) {
      if (cell.name !== 'w:tc') {
        state.unsupported = true;
        continue;
      }
      const properties = firstChild(cell, 'w:tcPr');
      const fill = firstChild(properties, 'w:shd')?.docxFill;
      sourceColumn++;
      const span = countValue(properties, 'w:gridSpan', 1, 64);
      if (span == null || col + span > 128) throw lengthGuard();
      if (firstChild(properties, 'w:hMerge')) {
        if (!state.allowImages) throw lengthGuard();
        state.unsupported = true;
        state.warnings?.add('DOCX_TABLE_MERGE');
      }
      const merge = firstChild(properties, 'w:vMerge');
      // For supported spans, the final candidate mapping determines whether
      // the whole grid survives. Invalid continuations are always reported below.
      const blocks = blockStructure(cell.children, state);
      if (merge && attribute(merge, 'w:val') !== 'restart') {
        const original = prior.get(col);
        const mode = attribute(merge, 'w:val');
        if (!original || original.span !== span || blocks.some(blockHasContent) || (mode && mode !== 'continue')) {
          state.unsupported = true;
          state.warnings?.add('DOCX_TABLE_MERGE');
        } else {
          if (fill && fill !== original.docxFill) state.warnings?.add('DOCX_FORMAT_PARTIAL');
          original.rowSpan += 1;
          // Yalnız kaynak ayıklamadaki dış tablo satırlara ayrılır. Geri
          // aktarımda her tablo HTML'deki 100 satırlık sınıra uymalıdır.
          if (original.rowSpan > 100 && (!state.allowImages || state.depth > 1)) {
            state.unsupported = true;
            state.warnings?.add('DOCX_TABLE_MERGE');
          }
          merges.set(col, original);
        }
      } else {
        const data = {
          col,
          span,
          rowSpan: 1,
          header: header || attribute(firstChild(properties, 'w:shd'), 'w:fill')?.toUpperCase() === 'D9E2F3',
          blocks,
        };
        if (state.allowImages) {
          data.sourceColumn = sourceColumn;
          if (fill) data.docxFill = fill;
          const align = attribute(firstChild(properties, 'w:vAlign'), 'w:val');
          if (['top', 'center', 'bottom'].includes(align)) data.valign = align === 'center' ? 'middle' : align;
          else if (align) state.warnings?.add('DOCX_FORMAT_PARTIAL');
        }
        cells.push(data);
        if (merge) merges.set(col, data);
      }
      col += span;
    }
    rows.push({
      header,
      cells,
      ...(state.allowImages
        ? { sourceColumnCount: sourceColumn, unsupported: state.unsupported, omitted: state.omitted - omitted }
        : {}),
    });
    state.unsupported ||= previousUnsupported;
  }
  if (state.allowImages) state.depth--;
  return { kind: 'table', widths, rows, ...(state.allowImages && grid && { docxGrid: grid }) };
}

const blockHasContent = (block) =>
  block.kind === 'table' || block.runs.some((run) => run.kind !== 'text' || normalized(run.value));

function blockStructure(nodes, state) {
  const blocks = [];
  for (const node of expanded(nodes, skipBlock)) {
    if (node.name === 'w:p') {
      if (firstChild(firstChild(node, 'w:pPr'), 'w:pBdr')) state.unsupported = true;
      const paragraph = { kind: 'paragraph', runs: inlineRuns(node.children, state) };
      if (state.allowImages) {
        const align = attribute(firstChild(firstChild(node, 'w:pPr'), 'w:jc'), 'w:val');
        if (['left', 'right', 'center', 'both'].includes(align)) paragraph.align = align === 'both' ? 'justify' : align;
        else if (align) state.warnings?.add('DOCX_FORMAT_PARTIAL');
      }
      if (blockHasContent(paragraph)) blocks.push(paragraph);
    } else if (node.name === 'w:tbl') blocks.push(tableStructure(node, state));
    else if (node.name === 'w:sdt' && !controlTag(node)?.startsWith('gitsis:'))
      blocks.push(...blockStructure(controlContent(node), state));
    else state.unsupported = true;
  }
  return blocks;
}

function semanticRuns(runs) {
  const out = [];
  let value = '';
  for (const run of runs) {
    if (run.kind === 'text') value += run.value;
    else {
      if (normalized(value)) out.push(normalized(value));
      value = '';
      out.push([run.kind, run.token ?? run.digest]);
    }
  }
  if (normalized(value)) out.push(normalized(value));
  return out;
}

const semanticBlocks = (blocks) =>
  blocks.map((b) =>
    b.kind === 'paragraph'
      ? ['p', semanticRuns(b.runs)]
      : [
          'table',
          b.rows.map((row) => [
            row.header,
            row.cells.map((c) => [c.col, c.span, c.rowSpan, c.header, semanticBlocks(c.blocks)]),
          ]),
        ],
  );

export const fieldDigest = (blocks) => bytesDigest(Buffer.from(JSON.stringify(semanticBlocks(blocks))));
const plainRuns = (runs) =>
  runs.map((r) => (r.kind === 'text' ? r.value : r.kind === 'atom' ? r.display : '')).join('');
export const plainWordBlocks = (blocks) =>
  blocks
    .map((b) =>
      b.kind === 'paragraph'
        ? plainRuns(b.runs).trim()
        : b.rows.map((row) => row.cells.map((cell) => plainWordBlocks(cell.blocks)).join(' | ')).join('\n'),
    )
    .filter(Boolean)
    .join('\n');

export const wordAtoms = (blocks) =>
  blocks.flatMap((block) =>
    block.kind === 'paragraph'
      ? block.runs.filter((r) => r.kind === 'atom')
      : block.rows.flatMap((row) => row.cells.flatMap((cell) => wordAtoms(cell.blocks))),
  );

const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (symbol) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[symbol],
  );

export function renderWordBlocks(blocks, renderAtom) {
  const renderRuns = (runs) =>
    runs
      .map((run) => {
        if (run.kind !== 'text') return renderAtom(run, escape);
        const text = escape(run.value).replaceAll('\n', '<br>');
        const value = run.tags.reduce((v, tag) => `<${tag}>${v}</${tag}>`, text);
        return run.style ? `<span style="${escape(run.style)}">${value}</span>` : value;
      })
      .join('');
  return blocks
    .map((block) => {
      if (block.kind === 'paragraph') {
        const align = block.align ? ` style="text-align:${escape(block.align)}"` : '';
        return `<p${align}>${renderRuns(block.runs)}</p>`;
      }
      const cols = block.widths.some(Boolean)
        ? `<colgroup>${block.widths.map((w) => `<col${w ? ` style="width:${w}px"` : ''}>`).join('')}</colgroup>`
        : '';
      const grid = block.docxGrid ? ` data-docx-grid="${escape(block.docxGrid)}"` : '';
      return `<table${grid}>${cols}${block.rows
        .map(
          (row) =>
            `<tr>${row.cells
              .map((c) => {
                const tag = c.header ? 'th' : 'td';
                const spans = `${c.span > 1 ? ` colspan="${c.span}"` : ''}${c.rowSpan > 1 ? ` rowspan="${c.rowSpan}"` : ''}`;
                const only = c.blocks.length === 1 && c.blocks[0].kind === 'paragraph' ? c.blocks[0] : null;
                const body = only && !only.align ? renderRuns(only.runs) : renderWordBlocks(c.blocks, renderAtom);
                const align = c.valign ? ` style="vertical-align:${escape(c.valign)}"` : '';
                const fill = c.docxFill ? ` data-docx-fill="${escape(c.docxFill)}"` : '';
                return `<${tag}${spans}${fill}${align}>${body}</${tag}>`;
              })
              .join('')}</tr>`,
        )
        .join('')}</table>`;
    })
    .join('');
}

export function wordBlocks(nodes, pkg, { allowImages = false, warnings } = {}) {
  const state = stateFor(pkg, allowImages, warnings);
  const blocks = blockStructure(nodes, state);
  return {
    blocks,
    unsupported: state.unsupported || (state.omitted > 0 && !state.imageParts.size),
    imageParts: state.imageParts,
  };
}

function inlineWordBlocks(nodes, pkg) {
  const state = stateFor(pkg, false);
  const block = { kind: 'paragraph', runs: inlineRuns(nodes, state) };
  const blocks = blockHasContent(block) ? [block] : [];
  return { blocks, unsupported: state.unsupported };
}

const generatedNamespace = [
  ['w', 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'],
  ['a', 'http://schemas.openxmlformats.org/drawingml/2006/main'],
  ['r', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'],
  ['wp', 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing'],
  ['pic', 'http://schemas.openxmlformats.org/drawingml/2006/picture'],
];

export function projectGeneratedWordField(xml, imageOf) {
  const [body] = readDocxXml(`<w:body>${xml}</w:body>`, generatedNamespace);
  return wordBlocks(body.children, { imageOf });
}

function reviewMetadata(node) {
  return {
    authors: [
      ...new Set(
        allNodes(node, (child) => ['w:ins', 'w:moveTo'].includes(child.name))
          .map((child) => attribute(child, 'w:author'))
          .filter(Boolean),
      ),
    ],
    commentIds: [
      ...new Set(
        allNodes(node, (child) => child.name === 'w:commentRangeStart')
          .map((child) => attribute(child, 'w:id'))
          .filter((id) => /^\d+$/.test(id ?? '')),
      ),
    ],
  };
}

function reviewComments(pkg) {
  const comments = Object.create(null);
  const xml = pkg.readXml('word/comments.xml');
  for (const comment of childrenOf(xml ?? {}, 'w:comment')) {
    const id = attribute(comment, 'w:id');
    if (!/^\d+$/.test(id ?? '')) continue;
    comments[id] = {
      author: attribute(comment, 'w:author') ?? '',
      text: plainWordBlocks(wordBlocks(comment.children, pkg).blocks),
    };
  }
  return comments;
}

// Keep Word bookmark names below 40 characters. The export record authenticates
// the field list. This checksum only associates a control with its indexed tag.
export const roundTripBookmark = (projectId, exportId, tag) =>
  'GitsisRT' + bytesDigest(Buffer.from(JSON.stringify([projectId, exportId, tag]))).slice(0, 30);

const invalidBookmarks = () =>
  Object.assign(new Error('Word dışa aktarım yer imleri doğrulanamadı.'), { status: 400, code: 'INVALID_FILE' });

// Writer 7.4 keeps the SDT wrappers but removes every tag. Accept only a
// complete sequence of distinct point bookmarks inside those inline controls.
// Never fill gaps in a tagged file or infer a field from neighboring text.
function bookmarkControls(body, props) {
  const { GitsisBookmarkTags: index, GitsisProjectId: project, GitsisRoundTripId: id } = props;
  const isPoint = (node) => node.name === 'w:bookmarkStart' && attribute(node, 'w:name')?.startsWith('GitsisRT');
  if (allNodes(body, (node) => node.name === 'w:tag' && attribute(node, 'w:val')?.startsWith('gitsis:')).length) {
    // A partially stripped control must not become an added paragraph.
    for (const node of allNodes(body, (child) => child.name === 'w:sdt')) {
      if (controlTag(node)?.startsWith('gitsis:')) continue;
      if (
        controlContent(node).some((child) => isPoint(child) || (child.name === 'w:p' && child.children.some(isPoint)))
      )
        throw invalidBookmarks();
    }
    return null;
  }
  const count = allNodes(body, isPoint).length;
  if (index === undefined && !count) return null;
  if (!index || !project || !id || project.length > 64 || id.length > 64 || props.GitsisRichVersion !== '1')
    throw invalidBookmarks();
  const tags = index.split(' ', count + 1);
  if (
    tags[0] !== `gitsis:begin:${id}` ||
    tags.at(-1) !== `gitsis:end:${id}` ||
    tags.length !== count ||
    new Set(tags).size !== count ||
    tags.slice(1, -1).some((tag) => !/^gitsis:(title|text|heading|body|test):[\da-f-]{36}:\d{1,10}$/i.test(tag))
  )
    throw invalidBookmarks();
  const controls = new Map();
  const ids = new Set();
  for (const paragraph of childrenOf(body, 'w:p')) {
    const sdts = childrenOf(paragraph, 'w:sdt');
    for (const node of sdts) {
      const content = controlContent(node).filter((child) => child.name !== '#text');
      const start = content.findIndex(isPoint);
      if (start < 0) continue;
      const tag = tags[controls.size];
      const end = content[start + 1];
      const key = attribute(content[start], 'w:id');
      if (
        sdts.length !== 1 ||
        childrenOf(node, 'w:sdtContent').length !== 1 ||
        childrenOf(node, 'w:sdtPr').length !== 1 ||
        firstChild(firstChild(node, 'w:sdtPr'), 'w:tag') ||
        !/^\d+$/.test(key ?? '') ||
        ids.has(key) ||
        end?.name !== 'w:bookmarkEnd' ||
        attribute(end, 'w:id') !== key ||
        attribute(content[start], 'w:name') !== roundTripBookmark(project, id, tag)
      )
        throw invalidBookmarks();
      ids.add(key);
      controls.set(node, tag);
    }
  }
  if (controls.size !== tags.length) throw invalidBookmarks();
  return controls;
}

export function richRoundTripOf(pkg) {
  const props = Object.create(null);
  const custom = pkg.readXml('docProps/custom.xml');
  for (const node of childrenOf(custom ?? {}, 'custom:property')) {
    const name = attribute(node, 'name');
    if (!['GitsisRoundTripId', 'GitsisProjectId', 'GitsisRichVersion', 'GitsisBookmarkTags'].includes(name)) continue;
    if (Object.hasOwn(props, name))
      throw Object.assign(new Error('Word paketinin dış aktarım bilgisi yineleniyor.'), {
        status: 400,
        code: 'INVALID_FILE',
      });
    props[name] = elementText(firstChild(node, 'vt:lpwstr'));
  }
  const bookmarks = bookmarkControls(pkg.body, props);
  const tagOf = (node) => bookmarks?.get(node) ?? controlTag(node);
  const entries = [];
  const markers = [];
  let before = null;
  let begin = null;
  let serial = 0;
  const capture = (node, inline = false, parent = node) => {
    const checked = fieldPattern.exec(tagOf(node) ?? '');
    if (!checked) return false;
    const [, kind, id, versionText] = checked;
    if (kind === 'begin' || kind === 'end') {
      markers.push({ kind, id });
      begin = kind === 'begin' ? id : null;
      return true;
    }
    const version = versionText == null ? null : Number(versionText);
    const result = inline ? inlineWordBlocks(controlContent(node), pkg) : wordBlocks(controlContent(node), pkg);
    const metadata = reviewMetadata(parent);
    const previous = entries.at(-1);
    if (
      inline &&
      previous?.inline &&
      previous.serial === serial - 1 &&
      previous.kind === kind &&
      previous.id === id &&
      previous.version === version &&
      previous.regionId === begin
    ) {
      previous.blocks.push(...result.blocks);
      previous.serial = serial;
      previous.unsupported ||= result.unsupported;
      previous.authors = [...new Set([...previous.authors, ...metadata.authors])];
      previous.commentIds = [...new Set([...previous.commentIds, ...metadata.commentIds])];
    } else entries.push({ kind, id, version, inline, serial, regionId: begin, ...result, ...metadata });
    if (kind === 'title' || kind === 'text') before = `requirement:${id}`;
    if (kind === 'heading' || kind === 'body') before = `documentNode:${id}`;
    if (kind === 'test') before = `testcase:${id}`;
    return true;
  };

  const walk = (nodes) => {
    for (const node of expanded(nodes, skipBlock)) {
      serial += 1;
      if (node.name === 'w:sdt') {
        if (!capture(node)) walk(controlContent(node));
        continue;
      }
      if (node.name === 'w:p') {
        const inline = allNodes(node, (child) => child.name === 'w:sdt' && fieldPattern.test(tagOf(child) ?? ''));
        if (inline.length) {
          for (const control of inline) capture(control, true, node);
          continue;
        }
      }
      if (!begin || node.name !== 'w:p') continue;
      const projection = wordBlocks([node], pkg);
      if (projection.blocks.length || projection.unsupported)
        entries.push({ kind: 'added', after: before, regionId: begin, ...projection, ...reviewMetadata(node) });
    }
  };
  walk(pkg.body.children);
  for (const row of entries) {
    row.text = plainWordBlocks(row.blocks);
    row.atoms = wordAtoms(row.blocks);
    row.digest = fieldDigest(row.blocks);
    delete row.imageParts;
    delete row.inline;
    delete row.serial;
  }
  return { entries, markers, props, bookmarkFallback: Boolean(bookmarks), comments: reviewComments(pkg) };
}

export function parseRichRoundTripDocx(buffer) {
  return richRoundTripOf(openDocxPackage(buffer));
}
