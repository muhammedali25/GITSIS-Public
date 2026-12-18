// ============================================================================
//  docxRoundTrip.js — 7a (IP-7.8): dis incelemeden donen .docx'in SAF
//  cozumleyicisi (worker thread'de calisir: extractWorker 'docx-roundtrip').
//
//  Disa aktarimda (templateExport.js, roundTrip) her oge bir Word ICERIK
//  DENETIMI (content control, w:sdt) ile isaretlenir; etiket (w:tag):
//    gitsis:title:<gereksinimId>:<surum>   satir ici — gereksinim basligi
//    gitsis:text:<gereksinimId>:<surum>    blok      — gereksinim metni (paragraflar)
//    gitsis:heading:<dugumId>:0            satir ici — belge basligi
//    gitsis:body:<dugumId>:0               blok      — bilgi metni
//    gitsis:test:<testId>:0                satir ici — test maddesi (salt okunur)
//    gitsis:begin:<exportId> / gitsis:end:<exportId>  icerik bolgesinin sinirlari
//  Neden icerik denetimi: Word metin duzenlemesinde denetimi korur (yer imi
//  metin degistirilince/kopyalaninca kaybolur ya da yinelenir), denetim
//  silinmeye karsi kilitlenebilir (sdtLocked) ve etiket kullaniciya
//  gorunmeden kimligi tasir. Writer 7.4 etiketi siler; tek paragraflik
//  denetimlerde disa aktarima bagli yer imleri de kullanilir.
//
//  Izlenen degisiklikler: w:ins / w:moveTo kabul edilmis sayilir, w:del /
//  w:moveFrom metne girmez (kabul edilmis gorunum); yazar adlari toplanir.
//  Word yorumlari (comments.xml) denetime commentRangeStart ile baglanir.
// ============================================================================
import { attribute, firstChild, openDocxPackage } from './docxSafePackage.js';
import { renderWordBlocks, richRoundTripOf, roundTripBookmark } from './docxRichFields.js';

const TAG_RE = /<(\/?)([A-Za-z][\w.-]*:[\w.-]+|[A-Za-z][\w.-]*)\b[^>]*?(\/?)>/g;

/** Bir elemanin dogrudan cocuklari: [{ name, xml, inner }]. */
export function children(xml) {
  const out = [];
  let depth = 0;
  let start = -1;
  let name = null;
  let innerStart = -1;
  TAG_RE.lastIndex = 0;
  let m;
  while ((m = TAG_RE.exec(xml))) {
    if (m[0].startsWith('<?') || m[0].startsWith('<!')) continue;
    const closing = m[1] === '/';
    const self = m[3] === '/';
    if (!closing) {
      if (depth === 0) {
        start = m.index;
        name = m[2];
        innerStart = m.index + m[0].length;
        if (self) {
          out.push({ name, xml: m[0], inner: '' });
          continue;
        }
      }
      if (!self) depth++;
    } else {
      depth--;
      if (depth === 0)
        out.push({ name, xml: xml.slice(start, m.index + m[0].length), inner: xml.slice(innerStart, m.index) });
    }
  }
  return out;
}

/** gitsis etiketini cozer: { kind, id, version } | null */
export function parseGitsisTag(tag) {
  const m = /^gitsis:(title|text|heading|body|test|begin|end):([^:]+)(?::(-?\d+))?$/.exec(String(tag || ''));
  return m ? { kind: m[1], id: m[2], version: m[3] !== undefined ? Number(m[3]) : null } : null;
}

const invalid = () => Object.assign(new Error('Word alanları doğrulanamadı.'), { status: 400, code: 'INVALID_FILE' });
const limit = () => Object.assign(new Error('Word inceleme sınırı aşıldı.'), { status: 413, code: 'EXTRACT_LIMIT' });

// Collect evidence that the accepted-text projection omits. Work on the
// package reader's bounded namespace-aware tree, including for older exports.
function inspectReview(pkg) {
  const warnings = new Set();
  const ambiguous = new Set();
  const authors = new Map();
  const controls = new Map();
  let trackedChanges = false;
  let inRegion = false;
  let fields = 0;
  const visit = (node, field = null, paragraph = null) => {
    if (node.name === 'w:p') paragraph = { controls: 0 };
    if (['w:del', 'w:ins', 'w:moveFrom', 'w:moveTo', 'w:rPrChange', 'w:pPrChange'].includes(node.name)) {
      trackedChanges = true;
      if (node.name.startsWith('w:move')) warnings.add('ROUNDTRIP_TRACKED_MOVE');
      if (node.name.endsWith('PrChange')) warnings.add('ROUNDTRIP_TRACKED_FORMAT');
      const author = attribute(node, 'w:author');
      if (author && author.length > 300) throw limit();
      if (field && author) {
        if (!authors.has(field)) authors.set(field, new Set());
        authors.get(field).add(author);
      }
      if (node.name === 'w:del' || node.name === 'w:moveFrom') return;
    }
    if (node.name === 'w:sdt') {
      const pr = firstChild(node, 'w:sdtPr');
      const tag = attribute(firstChild(pr, 'w:tag'), 'w:val');
      if (
        node.children.filter((c) => c.name === 'w:sdtPr').length > 1 ||
        node.children.filter((c) => c.name === 'w:sdtContent').length !== 1 ||
        pr?.children.filter((c) => c.name === 'w:tag').length > 1
      )
        throw invalid();
      if (tag?.startsWith('gitsis:') && !tag.startsWith('gitsis:rich:')) {
        const parsed = parseGitsisTag(tag);
        if (
          !parsed ||
          field ||
          parsed.id.length > 128 ||
          (parsed.version !== null && (!Number.isSafeInteger(parsed.version) || parsed.version < 0))
        )
          throw invalid();
        if (paragraph && ++paragraph.controls > 1) throw invalid();
        if (parsed.kind === 'begin' || parsed.kind === 'end') {
          if (parsed.version !== null) throw invalid();
          inRegion = parsed.kind === 'begin';
        }
        if (++fields > 20002) throw limit();
        field = tag;
        if (!['begin', 'end'].includes(parsed.kind)) {
          if (controls.has(tag) && ['heading', 'title'].includes(parsed.kind)) ambiguous.add(tag);
          if (!controls.has(tag)) controls.set(tag, []);
        }
      }
    }
    if (node.name === 'w:bookmarkStart' && field) {
      const name = attribute(node, 'w:name');
      if (name?.startsWith('GitsisRT')) controls.get(field)?.push(name);
    }
    if (
      field &&
      ['w:color', 'w:highlight', 'w:rFonts', 'w:sz', 'w:jc', 'w:shd', 'w:vAlign', 'w:numPr'].includes(node.name)
    )
      warnings.add('ROUNDTRIP_PARTIAL_STYLE');
    if (inRegion && !field && node.name === 'w:tbl') warnings.add('ROUNDTRIP_OUTSIDE_TABLE');
    if (inRegion && !field && ['w:drawing', 'w:pict', 'w:object'].includes(node.name))
      warnings.add('ROUNDTRIP_OUTSIDE_MEDIA');
    for (const child of node.children ?? []) visit(child, field, paragraph);
  };
  visit(pkg.body);
  return { trackedChanges, authors, controls, ambiguous, warnings };
}

export function parseRoundTripDocx(buffer) {
  const pkg = openDocxPackage(buffer);
  const evidence = inspectReview(pkg);
  const parsed = richRoundTripOf(pkg);
  const { warnings, authors, controls, ambiguous } = evidence;
  const { GitsisProjectId: pid, GitsisRoundTripId: exportId } = parsed.props;
  if (pid?.length > 128 || exportId?.length > 128) throw invalid();
  if (parsed.entries.length > 20000 || Object.keys(parsed.comments).length > 5000) throw limit();
  if (pid && exportId) {
    for (const [tag, points] of controls) {
      if (points.length > 1 || (points.length && points[0] !== roundTripBookmark(pid, exportId, tag)))
        ambiguous.add(tag);
    }
  }
  const used = new Set();
  const ambiguousComments = new Set();
  for (const entry of parsed.entries) {
    for (const id of entry.commentIds) {
      if (used.has(id) || !parsed.comments[id]?.text) ambiguousComments.add(id);
      used.add(id);
    }
  }
  if (ambiguousComments.size) warnings.add('ROUNDTRIP_COMMENT_UNBOUND');
  const entries = parsed.entries.map((entry) => {
    const tag = `gitsis:${entry.kind}:${entry.id}:${entry.version}`;
    const names = [...new Set([...entry.authors, ...(authors.get(tag) ?? [])])];
    if (names.join(', ').length > 4000) throw limit();
    if (entry.kind === 'test') warnings.add('ROUNDTRIP_READONLY_TEST');
    if (entry.commentIds.length && ['added', 'test'].includes(entry.kind)) warnings.add('ROUNDTRIP_COMMENT_UNBOUND');
    return {
      ...entry,
      authors: names,
      commentIds: entry.commentIds.filter((id) => !ambiguousComments.has(id)),
      ...(ambiguous.has(tag) ? { ambiguous: true } : {}),
      html: renderWordBlocks(entry.blocks, () => ''),
    };
  });
  if (Object.keys(parsed.comments).some((id) => !used.has(id))) warnings.add('ROUNDTRIP_COMMENT_UNBOUND');
  return {
    customProps: parsed.props,
    bookmarkFallback: parsed.bookmarkFallback,
    entries,
    markers: parsed.markers,
    region: {
      begin: parsed.markers.some((m) => m.kind === 'begin'),
      end: parsed.markers.some((m) => m.kind === 'end'),
    },
    trackedChanges: evidence.trackedChanges || entries.some((entry) => entry.authors.length),
    comments: parsed.comments,
    warnings: [...warnings],
  };
}
