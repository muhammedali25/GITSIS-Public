// Kaynak içe alma için görünür gövdeyi tara. Geri aktarımın imzalı alanları
// ve ilişki çözümü farklıdır. Bu katman hiçbir dosya veya URL açmaz.
import { attribute, elementText, firstChild, readDocxXml } from './docxSafePackage.js';
import { validDocxFill, validDocxGrid } from './richText.js';

// Word stores the visible result separately. Import only that cached text,
// never evaluate fields or resolve links. Leave unknown/empty fields flagged.
function cachedReferences(paragraph, warn) {
  const parts = [];
  function collect(node) {
    if (hiddenRun(node) || omitted.has(node.name)) return;
    if (node.name === 'w:fldChar' || node.name === 'w:instrText' || node.name === 'w:t') parts.push(node);
    else if (['w:p', 'w:hyperlink', 'w:r'].includes(node.name)) node.children.forEach(collect);
  }
  collect(paragraph);
  if (!parts.some((n) => n.name === 'w:instrText')) return null;
  const skip = new Set();
  const stack = [];
  const flattened = new Set();
  for (const node of parts) {
    const frame = stack.at(-1);
    if (node.name === 'w:t') {
      if (frame?.result && elementText(node).trim()) frame.visible = true;
    } else if (node.name === 'w:instrText') {
      if (!frame || frame.result) return null;
      frame.instruction += elementText(node);
      skip.add(node);
    } else {
      const type = attribute(node, 'w:fldCharType');
      if (type === 'begin') stack.push({ instruction: '' });
      else if (type === 'separate' && frame && !frame.result) {
        const field = frame.instruction.trim();
        frame.list = /^TOC\s+(?:\\[hz]\s+)*\\c\s+"(?:Tablo|Table|Şekil|Figure)"$/iu.test(field);
        if (!frame.list) {
          if (/^(?:PAGE)?REF\s+[\w.-]+(?:\s+\\(?:h|\*\s+MERGEFORMAT))*$/i.test(field))
            flattened.add('DOCX_LINK_FLATTENED');
          else if (/^SEQ\s+(?:Tablo|Table|Şekil|Figure)(?:\s+\\\*\s+(?:ARABIC|MERGEFORMAT))*$/iu.test(field))
            flattened.add('DOCX_NUMBERING_PARTIAL');
          else return null;
        }
        frame.result = true;
      } else if (type === 'end' && frame?.visible) stack.pop();
      else return null;
      skip.add(node);
    }
  }
  // A list of tables or figures may close in a different paragraph.
  if (stack.length && !(stack.length === 1 && stack[0].list && stack[0].visible)) return null;
  for (const code of flattened) warn(code);
  return skip;
}

// Yalnız çalışır durumdaki doğrudan özellikler. rPrChange içindeki eski
// değerler veya paragraf sonu işareti komşu metni gizlememeli.
export function hiddenRun(node) {
  return (
    node.name === 'w:r' &&
    node.children.some(
      (props) =>
        props.name === 'w:rPr' &&
        props.children.some(
          (flag) =>
            (flag.name === 'w:vanish' || flag.name === 'w:webHidden') &&
            !/^(?:0|false|off)$/i.test(attribute(flag, 'w:val')?.trim() ?? ''),
        ),
    )
  );
}

// Eski düz okuyucunun satır, tablo ve numara kurallarını koru. Gizleme
// varsa ad alanlarını çözen sınırlı XML okuyucusundan güvenli bir izdüşüm
// oluştur. Bu çıktı yalnız iç ayrıştırma içindir, belgeye geri yazılmaz.
export function visibleSourceXml(xml, warnings) {
  if (!/(?:vanish|webHidden)(?=[\s/>])/.test(xml)) return xml;
  const roots = readDocxXml(xml, [], true);
  const containsHidden = (node) => hiddenRun(node) || node.children?.some(containsHidden);
  if (!roots.some(containsHidden)) return xml;
  warnings.add('DOCX_HIDDEN_CONTENT');
  const parts = [];
  const escape = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  function append(node) {
    if (hiddenRun(node)) return;
    if (node.name === '#text') {
      parts.push(escape(node.text));
      return;
    }
    parts.push('<', node.name);
    for (const [name, value] of node.attrs) {
      if (name === 'w:val' || name === 'r:embed' || name === 'r:id')
        parts.push(' ', name, '="', escape(value).replaceAll('"', '&quot;'), '"');
    }
    if (!node.children.length) {
      parts.push('/>');
      return;
    }
    parts.push('>');
    for (const child of node.children) append(child);
    parts.push('</', node.name, '>');
  }
  for (const root of roots) append(root);
  return parts.join('');
}

const omitted = new Set(['w:del', 'w:moveFrom']);
const pictureNamespaces = new Set([
  'http://schemas.openxmlformats.org/drawingml/2006/picture',
  'http://purl.oclc.org/ooxml/drawingml/picture',
]);
const review = new Set(['w:ins', 'w:moveTo', 'w:commentRangeStart', 'w:commentReference']);
const containers = new Set([
  'w:body',
  'w:sdt',
  'w:sdtContent',
  'w:customXml',
  'w:smartTag',
  'w:ins',
  'w:moveTo',
  'w:p',
  'w:tbl',
  'w:tr',
  'w:tc',
  'w:r',
  'w:hyperlink',
]);
const otherContent = new Set([
  'w:altChunk',
  'w:footnoteReference',
  'w:endnoteReference',
  'w:headerReference',
  'w:footerReference',
  'w:sym',
  'w:fldSimple',
  'w:instrText',
  'foreign:oMath',
  'foreign:oMathPara',
]);
const formatting = new Set([
  'w:highlight',
  'w:shd',
  'w:spacing',
  'w:ind',
  'w:tblBorders',
  'w:tcBorders',
  'w:trHeight',
  'w:pBdr',
  'w:rStyle',
  'w:dstrike',
  'w:caps',
  'w:smallCaps',
]);
const single = (node, ...names) => {
  const found = node?.children?.filter((child) => names.includes(child.name));
  return found?.length === 1 ? found[0] : null;
};

function hasDescendant(node, names) {
  return Boolean(node.children?.some((child) => names.includes(child.name) || hasDescendant(child, names)));
}

// Bir gruptaki bağımsız resimleri say, grafik dolgusu veya OLE önizlemesini
// resim sayma. Aynı nesnenin alternatif gösterimlerini birbirine ekleme.
function unsupportedPictures(node) {
  if (omitted.has(node.name) || node.name === 'w:object' || !node.children) return 0;
  if (node.name === 'pic:pic' || node.name === 'v:imagedata') return 1;
  const alternate = node.name === 'mc:AlternateContent';
  return node.children.reduce((count, child) => {
    const n = unsupportedPictures(child);
    return alternate ? Math.max(count, n) : count + n;
  }, 0);
}

// Yalnız belirli resim kapsayıcılarını aç. Örneğin grafik dolgusundaki veya
// metin kutusunun içindeki ilk a:blip hiçbir zaman bağımsız bir resim değildir.
function picture(node) {
  if (node.name === 'w:pict') {
    const shape = single(node, 'v:shape');
    const data = single(shape, 'v:imagedata');
    if (!data || firstChild(shape, 'v:textbox') || firstChild(node, 'v:group')) return null;
    if (attribute(data, 'src') || attribute(data, 'r:href')) return { external: true };
    return {
      id: attribute(data, 'r:id'),
      alt: attribute(shape, 'alt'),
      layout: Boolean(attribute(shape, 'style')),
      cropped: [...data.attrs].some(([name, value]) => name.startsWith('crop') && value !== '0'),
    };
  }
  if (node.name !== 'w:drawing') return null;
  const frame = single(node, 'wp:inline', 'wp:anchor');
  const graphic = single(single(frame, 'a:graphic'), 'a:graphicData');
  const pic = single(graphic, 'pic:pic');
  const uri = attribute(graphic, 'uri');
  if (uri && !pictureNamespaces.has(uri)) return null;
  // Eski sade çıktılarda blip doğrudan w:drawing altındadır.
  const blip = frame ? single(single(pic, 'pic:blipFill'), 'a:blip') : single(node, 'a:blip');
  if (!blip || node.children.some((c) => c !== (frame || blip) && c.name !== '#text')) return null;
  if (graphic?.children.some((c) => c !== pic && c.name !== '#text')) return null;
  if (attribute(blip, 'r:link')) return { external: true };
  const extent = single(frame, 'wp:extent');
  const props = single(frame, 'wp:docPr');
  const transform = single(single(pic, 'pic:spPr'), 'a:xfrm');
  const fill = single(pic, 'pic:blipFill');
  const cropped = fill?.children.some(
    (child) => child.name === 'a:srcRect' && [...child.attrs.values()].some((v) => v !== '0' && v !== '0%'),
  );
  return {
    id: attribute(blip, 'r:embed'),
    alt: attribute(props, 'descr') || attribute(props, 'title'),
    width: attribute(extent, 'cx'),
    height: attribute(extent, 'cy'),
    cropped,
    layout: Boolean(
      frame?.name === 'wp:anchor' ||
      ['rot', 'flipH', 'flipV'].some((key) => Number(attribute(transform, key))) ||
      hasDescendant(blip, ['foreign:svgBlip', 'a:duotone', 'a:grayscl', 'a:lum', 'a:alphaModFix']),
    ),
  };
}

function representations(node) {
  if (node.name !== 'mc:AlternateContent') return [node];
  const choices = node.children.filter((child) => child.name === 'mc:Choice');
  const fallback = single(node, 'mc:Fallback');
  if (fallback) choices.push(fallback);
  const result = [];
  for (const branch of choices) {
    const content = branch.children.filter((child) => child.name !== '#text');
    if (content.length !== 1 || !['w:drawing', 'w:pict'].includes(content[0].name)) return [];
    result.push(content[0]);
  }
  return result;
}

const pixels = (value) => (/^\d{1,12}$/.test(value ?? '') ? Math.round(Number(value) / 9525) : 0);
function imagePlacement(info, warn) {
  const placement = {};
  const width = pixels(info.width);
  const height = pixels(info.height);
  if (width && height && width <= 4096 && height <= 4096) Object.assign(placement, { width, height });
  else if (info.width !== undefined || info.height !== undefined) warn('DOCX_IMAGE_LAYOUT');
  if (info.layout) warn('DOCX_IMAGE_LAYOUT');
  if (info.alt) {
    if (info.alt.length > 300) warn('DOCX_IMAGE_LAYOUT');
    placement.alt = info.alt.slice(0, 300).replace(/[\ud800-\udbff]$/, '');
  }
  return placement;
}

const gridEdges = ['w:top', 'w:left', 'w:bottom', 'w:right', 'w:insideH', 'w:insideV'];

// The rich table writer supports a single uniform grid and flat RGB cell
// fills. Keep theme, patterned, per-edge and partial styles on the warning path.
function tableDecoration(node, parent) {
  if (node.name === 'w:shd' && parent === 'w:tcPr') {
    const fill = attribute(node, 'w:fill')?.toUpperCase();
    if (
      validDocxFill(fill) &&
      !node.children.length &&
      (attribute(node, 'w:val') ?? 'clear') === 'clear' &&
      (attribute(node, 'w:color') ?? 'auto') === 'auto' &&
      [...node.attrs.keys()].every((k) => ['w:fill', 'w:val', 'w:color'].includes(k))
    )
      return { docxFill: fill };
  }
  if (node.name !== 'w:tblBorders' || parent !== 'w:tblPr' || node.attrs.size) return null;
  const edges = node.children.filter((n) => n.name !== '#text');
  if (edges.length !== gridEdges.length || !gridEdges.every((name) => edges.some((e) => e.name === name))) return null;
  const grid = new Set();
  for (const edge of edges) {
    if (
      attribute(edge, 'w:val') !== 'single' ||
      (attribute(edge, 'w:space') ?? '0') !== '0' ||
      edge.children.length ||
      [...edge.attrs.keys()].some((k) => !['w:val', 'w:sz', 'w:space', 'w:color'].includes(k))
    )
      return null;
    grid.add(attribute(edge, 'w:sz') + ':' + attribute(edge, 'w:color')?.toUpperCase());
  }
  const [value] = grid;
  return grid.size === 1 && validDocxGrid(value) ? { docxGrid: value } : null;
}

function templateTableStyle(node, parent, header) {
  if (node.name === 'w:tblBorders' && parent === 'w:tblPr') {
    return (
      node.children.length === gridEdges.length &&
      node.children.every(
        (edge, i) =>
          edge.name === gridEdges[i] &&
          edge.attrs.size === 4 &&
          attribute(edge, 'w:val') === 'single' &&
          attribute(edge, 'w:sz') === '4' &&
          attribute(edge, 'w:space') === '0' &&
          attribute(edge, 'w:color') === '808080',
      )
    );
  }
  if (
    node.name !== 'w:shd' ||
    parent !== 'w:tcPr' ||
    attribute(node, 'w:val') !== 'clear' ||
    attribute(node, 'w:color') !== 'auto'
  )
    return false;
  // The rich table reader explicitly maps D9E2F3 to <th>. The grey TDK
  // heading instead relies on the row's own tblHeader flag.
  if (attribute(node, 'w:fill') === 'D9E2F3') return node.attrs.size === 3;
  return (
    header &&
    node.attrs.size === 5 &&
    attribute(node, 'w:fill') === 'D9D9D9' &&
    attribute(node, 'w:themeFill') === 'background1' &&
    attribute(node, 'w:themeFillShade') === 'D9'
  );
}

export function sourceContent(pkg, cellLabels) {
  const warnings = new Set();
  let sections = 0;
  const inventory = { images: 0, tables: 0, unsupportedImages: 0, unsupportedDrawings: 0 };
  const issues = [];
  const warn = (code, at) => {
    warnings.add(code);
    if (at && issues.length < 100) issues.push({ code, ...at });
  };

  function importPicture(node, at, allowed) {
    const options = representations(node);
    const preview = pkg.visioPreviews?.get(node);
    const choices = preview ? [preview] : options.map(picture);
    if (!choices.some(Boolean)) {
      if (
        node.name === 'mc:AlternateContent' &&
        !hasDescendant(node, ['w:drawing', 'w:pict', 'w:object', 'pic:pic', 'v:imagedata'])
      ) {
        warn('DOCX_CONTENT_UNSUPPORTED', at);
        return null;
      }
      const count = unsupportedPictures(node);
      inventory.images += count;
      inventory.unsupportedImages += count;
      inventory.unsupportedDrawings++;
      warn('DOCX_DRAWING_UNSUPPORTED', at);
      return null;
    }
    // Bir alternatif + yedeği bir kullanımdır. Dosya özeti tekrarları ise
    // yalnız kalıcı malzeme hazırlanırken tekilleştirilir.
    const location = { ...at, image: ++inventory.images };
    const problems = new Set();
    for (let i = 0; i < choices.length && allowed; i++) {
      const info = choices[i];
      if (!info) continue;
      // Özgün dosyayı olduğu gibi yayımlamak kırpılmış alanı açığa çıkarır.
      // Kırpmayı güvenle uygulayamadığımızda yedek dalı da yayımlama.
      if (info.cropped) {
        problems.add('DOCX_IMAGE_CROPPED');
        break;
      }
      let image;
      try {
        image = !info.external && info.id && pkg.imageOf(info.id);
      } catch (error) {
        if (error.code !== 'INVALID_FILE' && error.code !== 'EXTRACT_LIMIT') throw error;
        problems.add(error.code === 'EXTRACT_LIMIT' ? 'DOCX_IMAGE_LIMIT' : 'DOCX_IMAGE_UNAVAILABLE');
        continue;
      }
      if (!image) {
        problems.add(info.external ? 'DOCX_IMAGE_EXTERNAL' : pkg.imageIssue(info.id));
        continue;
      }
      if (i > 0) warn('DOCX_IMAGE_LAYOUT', location);
      return {
        name: 'w:drawing',
        sourceImage: { id: info.id, location, ...imagePlacement(info, (code) => warn(code, location)) },
        children: [],
      };
    }
    inventory.unsupportedImages++;
    if (!problems.size) problems.add('DOCX_DRAWING_UNSUPPORTED');
    for (const code of problems) warn(code, location);
    return null;
  }

  let bodyParagraph = 0;
  function visit(node, at, parent, allowed, cached, header = false) {
    if (node.name === 'w:p') cached = cachedReferences(node, warn);
    if (omitted.has(node.name) || review.has(node.name)) warn('DOCX_REVIEW_MARKUP');
    if (omitted.has(node.name) || node.name === '#text') return node;
    if (hiddenRun(node)) {
      // İlişkiyi çözmeden say. Uyarıya metin, alternatif metin veya adres ekleme.
      const count = unsupportedPictures(node);
      warn('DOCX_HIDDEN_CONTENT', count ? { ...at, image: inventory.images + 1 } : at);
      inventory.images += count;
      inventory.unsupportedImages += count;
      return { name: 'w:r', children: [] };
    }
    if (['w:drawing', 'w:pict', 'w:object', 'mc:AlternateContent'].includes(node.name)) {
      const mapped = importPicture(node, at, allowed && parent === 'w:r');
      // Desteklenmeyen nesnenin içindeki dolgu, resim olarak geri dönemez.
      return mapped || { name: 'unsupported:drawing', children: [] };
    }
    if (node.name === 'w:tbl') at = { table: ++inventory.tables };
    if (node.name === 'w:sectPr') sections++;
    if (node.name === 'w:hyperlink') warn('DOCX_LINK_FLATTENED');
    if (otherContent.has(node.name)) warn('DOCX_CONTENT_UNSUPPORTED');
    if (node.name === 'w:tr') {
      const flag = firstChild(firstChild(node, 'w:trPr'), 'w:tblHeader');
      header = Boolean(flag && !['0', 'false', 'off', 'none'].includes(attribute(flag, 'w:val')));
    }
    let decoration;
    if (formatting.has(node.name) && !(pkg.generatedSgd && templateTableStyle(node, parent, header))) {
      decoration = tableDecoration(node, parent);
      if (!decoration) warn('DOCX_FORMAT_PARTIAL');
    }
    let row = 0;
    let column = 0;
    let paragraph = 0;
    const next = allowed && containers.has(node.name);
    const children = [];
    if (node.name === 'w:p' && at.table) {
      const label = cellLabels?.get([at.table, at.row, at.column, at.paragraph].join(':'));
      const numbering = firstChild(firstChild(node, 'w:pPr'), 'w:numPr');
      if (label) {
        // Only a text run. Never interpret a numbering pattern as markup.
        children.push({
          name: 'w:r',
          children: [{ name: 'w:t', children: [{ name: '#text', text: label + ' ' }] }],
        });
      } else if (numbering && attribute(firstChild(numbering, 'w:numId'), 'w:val') !== '0')
        warn('DOCX_NUMBERING_PARTIAL');
    }
    for (const child of node.children) {
      let where = at;
      if (child.name === 'w:tr') where = { ...at, row: ++row };
      if (child.name === 'w:tc') where = { ...at, column: ++column };
      if (child.name === 'w:p') where = { ...at, paragraph: at.table ? ++paragraph : ++bodyParagraph };
      if (cached?.has(child)) continue;
      const value = visit(child, where, node.name, next, cached, header);
      // Kenarlık ve bağlantı adresi taşınmaz. Görünen metin ve doğrulanmış
      // resimler yerlerinde kalır. Geri aktarımın daha katı okuyucusuna dokunma.
      if (child.name === 'w:pBdr') continue;
      if (child.name === 'w:hyperlink') {
        for (const part of value.children) children.push(part);
      } else children.push(value);
    }
    if (node.name === 'w:tbl') return { ...node, children, tableIndex: at.table };
    if (node.name === 'w:p' && cached?.size) return { ...node, children, cachedReference: true };
    return { ...node, children, ...decoration };
  }

  const body = visit(pkg.body, {}, null, true);
  // A single output section cannot faithfully represent mixed sections.
  const size = sections === 1 && firstChild(firstChild(body, 'w:sectPr'), 'w:pgSz');
  if (size) {
    const orient = attribute(size, 'w:orient');
    const width = Number(attribute(size, 'w:w'));
    const height = Number(attribute(size, 'w:h'));
    if (orient === 'landscape' || (!orient && Number.isFinite(width) && width > height && height > 0))
      inventory.orientation = 'landscape';
  }
  return { body, inventory, warnings, issues };
}
