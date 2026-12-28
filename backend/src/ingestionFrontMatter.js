import { foldCover as fold, maxCoverLines, maxCoverPrefix, proposalSource } from './importCover.js';

const fields = {
  title: /^(?:(?:belge|dokuman) (?:adi|basligi)|document (?:title|name))$/,
  documentNumber: /^(?:belge|dokuman|document|doc) (?:no|number|numarasi|kodu|code|id)$/,
  versionLabel: /^(?:yayin|surum|versiyon|revizyon|version|revision|rev|issue)(?: no| numarasi| number)?$/,
  contractName: /^(?:sozlesme adi|contract (?:name|title))$/,
  contractNumber: /^(?:sozlesme|contract) (?:no|numarasi|number|id)$/,
  cdrl: /^(?:sdil|cdrl)(?: no| numarasi| number| id| kodu)?$/,
};
const privateLabel =
  /\b(?:hazirlayan|imza\w*|onay\w*|kontrol eden|kisi|soyad\w*|tarih\w*|date|signature|signed|prepared|reviewed|approv\w*|author|email|telefon|phone|gizli|confidential|personnel|personel|sorumlu|isim|paraf|unvan)\b/;
const approvalTitle =
  /^(?:(?:dokuman |belge )?(?:onay|imza) (?:sayfasi|tablosu|cizelgesi|listesi)|(?:document )?(?:approvals?|signatures?) (?:sheet|page|table)|approvals)$/;
const revisionTitle =
  /^(?:(?:dokuman |belge )?(?:revizyon|degisiklik|degisiklikler|degisiklikleri|surum) (?:kaydi|kayitlari|tarihcesi|gecmisi|tablosu|cizelgesi|listesi)|(?:document )?(?:revision|change|version) (?:log|record|history)|record of changes)$/;
const indexTitle =
  /^(?:icindekiler|(?:sekil|sekiller|tablo|tablolar|cizelge|cizelgeler|resimler) (?:listesi|dizini)|sekiller|tablolar|table of contents|list of (?:figures|tables|illustrations))$/;
const role = /^(?:hazirlayan|kontrol eden|inceleyen|onaylayan|prepared by|checked by|reviewed by|approved by)$/;
const weak = /^(?:onay|imza|revizyon|degisiklikler|signature|approval|revision|change log|hazirlayan|onaylayan)$/;
const indexEntry = /(?:\.{3,}|…+|\t+)\s*(?:\d{1,4}|[ivxlcdm]{1,8})\s*$/i;
const itemId = /^(?:\d+(?:\.\d+)*[.)]?\s+)?(?:\[[^\]]{1,100}[-_]\d+\]|[\p{L}][\p{L}\d._-]{0,90}[-_]\d+\b)/u;
const itemFields =
  /^(?:test (?:case )?(?:id|no|kodu|numarasi|proseduru|procedure|adimi)|test durumu (?:id|no|kodu|numarasi)|gereksinim (?:id|no|numarasi)|requirement (?:id|no)|on kosullar|onkosullar|preconditions)\b/;
const obligation = /\b(?:shall|must|[a-z]+(?:malidir|melidir|acaktir|ecektir))\b/;

function itemBoundary(raw, meta) {
  const s = fold(raw);
  return (
    itemId.test(raw.trim()) ||
    itemFields.test(s) ||
    obligation.test(s) ||
    (meta?.table && /\b(?:test adimi|test step|beklenen sonuc|expected result|nitelik|nature)\b/.test(s))
  );
}

function fieldOf(label) {
  const names = label.split('/').map(fold);
  return Object.keys(fields).find((key) => names.every((name) => fields[key].test(name)));
}

function safeValue(key, value) {
  if (
    !value ||
    value.length > 120 ||
    privateLabel.test(fold(value)) ||
    /[\p{Cc}\p{Cf}<>@=]|https?:|www\.|\d{1,4}[./-]\d{1,2}[./-]\d{1,4}\b/iu.test(value) ||
    fieldOf(value)
  )
    return false;
  if (key === 'versionLabel') return /^(?:[a-z]|v?\d{1,3}(?:\.\d{1,3}){0,2}[a-z]?)$/i.test(value);
  if (key === 'title' || key === 'contractName') {
    // A bare person-like name is not a reliable title, even next to a label.
    const subject =
      /\b(?:dokuman\w*|belge\w*|sartname\w*|gereksinim\w*|sistem\w*|tasarim\w*|plan\w*|rapor\w*|proje\w*|sozlesme\w*|test\w*|hizmet\w*|tedarik\w*|yazilim\w*|document|specification|requirements|contract|project|system|design|report|services|software|manual)\b/;
    return /^[\p{L}\d][\p{L}\d .()&/_-]*$/u.test(value) && subject.test(fold(value)) && !obligation.test(fold(value));
  }
  return /^(?=.{1,64}$)(?=.*\d)[\p{L}\d][\p{L}\d._/-]*$/u.test(value);
}

// Only the value beside an explicit label is evidence. Never use the next
// paragraph, a bare title, a person column or a change-history row.
function identity(raw, evidence) {
  const cells = raw
    .split('\t')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!cells.length || privateLabel.test(fold(raw))) return false;
  const pairs = [];
  for (let i = 0; i < cells.length; i++) {
    const pair = /^([^:]{1,80}):\s*(.+)$/.exec(cells[i]);
    const key = fieldOf(pair?.[1] ?? cells[i]);
    if (!key) return false;
    const value = pair?.[2]?.trim() ?? cells[++i];
    if (!safeValue(key, value)) return false;
    pairs.push([key, value]);
  }
  for (const [key, value] of pairs) {
    if (evidence.has(key) && evidence.get(key) !== value) evidence.set(key, null);
    else evidence.set(key, value);
  }
  return true;
}

function tableKind(raw, section) {
  const cols = raw.split('\t').map(fold).filter(Boolean);
  const has = (pattern) => cols.some((col) => pattern.test(col));
  const roles = new Set(cols.filter((col) => role.test(col)));
  const signature = has(/^(?:imza|signature)$/);
  const date = has(/^(?:(?:yayin|revizyon|degisiklik|revision) )?(?:tarihi?|date)$/);
  if (roles.size >= 2 || (signature && (roles.size || has(/^(?:ad soyad|adi soyadi|name|full name)$/))))
    return 'approval';
  if (
    date &&
    (has(/^(?:rev|revision|revizyon|surum|version|issue|yayin)(?: no| numarasi| number)?$/) ||
      (section === 'revision' && has(/^(?:no|sira no)$/))) &&
    has(/(?:aciklama|degisiklik|description|change|reason|gerekce)/)
  )
    return 'revision';
}

function scan(text, hints, coverLines) {
  const evidence = new Map();
  const marks = [];
  const lines = text.slice(0, maxCoverPrefix + 1).split('\n', maxCoverLines + 1);
  // A flattened TOC may have lost the Word TOC style and the page number.
  // Require both an index context and an exact later, styled body heading.
  const bodyHeadings = new Map();
  for (let i = 0; i < Math.min(lines.length, maxCoverLines); i++) {
    const meta = hints.lineMeta?.[i];
    if (meta?.headingLevel && !meta.toc) bodyHeadings.set(lines[i].trim(), i);
  }
  let offset = 0;
  let section;
  let inHistory = false;
  for (let i = 0; i < Math.min(lines.length, maxCoverLines); i++) {
    const start = offset;
    const raw = lines[i];
    offset += raw.length + 1;
    if (offset - 1 > maxCoverPrefix) break;
    if (!raw.trim()) continue;
    const meta = hints.lineMeta?.[i] || {};
    const s = fold(raw);
    const style = fold(meta.style || meta.styleId);
    const table = meta.tableIndex;
    const nativeIndex = Boolean(meta.toc);
    const isIndex = nativeIndex || indexTitle.test(s) || /^(?:table of figures|tableoffigures)$/.test(style);
    const listing =
      (indexEntry.test(raw) && (section === 'index' || /\.{3,}|…/.test(raw))) ||
      (section === 'index' &&
        !meta.headingLevel &&
        !meta.table &&
        (meta.cachedReference ||
          (/^\d+(?:\.\d+)*[.)]?\s+\p{L}/u.test(raw.trim()) && bodyHeadings.get(raw.trim()) > i)));
    if (!nativeIndex && itemBoundary(raw, meta)) break;
    let kind;
    if (isIndex || listing) kind = 'index';
    else if (approvalTitle.test(s)) kind = 'approval';
    else if (revisionTitle.test(s)) kind = 'revision';
    else if (raw.includes('\t')) kind = tableKind(raw, section);
    if (!kind && !inHistory && identity(raw, evidence)) kind = 'header';
    if (
      !kind &&
      (/^(?:header|footer|ust bilgi|alt bilgi|antet)$/.test(style) || /^(?:sayfa|page) \d+ (?:of )?\d+$/.test(s))
    )
      kind = 'header';
    if (i < coverLines) continue;
    if (!kind && weak.test(s)) kind = 'uncertain';
    if (
      !kind &&
      (meta.headingLevel ||
        /^\s*(?:#|\d+[.)]?\s+\p{L})/u.test(raw) ||
        /^(?:kapsam|amac|konu|giris|scope|introduction|purpose|test descriptions|test tanimlari)$/.test(s))
    )
      break;
    if (!kind && section === 'approval' && raw.includes(':') && role.test(fold(raw.split(':')[0]))) kind = 'approval';
    if (!kind) {
      if (section && (privateLabel.test(s) || /^\d+[./-]\d+[./-]\d+/.test(raw))) kind = 'uncertain';
      else if (!typeLikeTitle(s, style)) break;
    }
    if (!kind) continue;
    if (kind !== 'uncertain') section = kind;
    if (kind === 'approval' || kind === 'revision' || kind === 'index') inHistory = true;
    let last = i;
    // A physical admin table is a single reversible block. Never extend an
    // inference into the next table, or across an item or a test identifier.
    if (table && (kind === 'approval' || kind === 'revision') && tableKind(raw, section)) {
      while (last + 1 < maxCoverLines && hints.lineMeta[last + 1]?.tableIndex === table) {
        const next = lines[last + 1];
        if (next === undefined || offset + next.length > maxCoverPrefix || itemBoundary(next, hints.lineMeta[last + 1]))
          break;
        offset += next.length + 1;
        last++;
      }
    }
    marks.push({ start, end: offset - 1, first: i, last, kind, nativeIndex });
    i = last;
  }
  const suggestions = Object.fromEntries([...evidence].filter(([, value]) => value));
  return { marks, suggestions };
}

function typeLikeTitle(s, style) {
  return style === 'title' || /(?:dokumani|sartnamesi|plani|raporu|specification|test plan|test report)$/.test(s);
}

export function ingestionSource(ext, text, hints, previous, testImport) {
  if (previous) return proposalSource(ext, text, hints);
  const source = proposalSource(ext, text, hints, (raw, meta) => {
    const title = fold(raw);
    return itemBoundary(raw, meta) || approvalTitle.test(title) || revisionTitle.test(title) || indexTitle.test(title);
  });
  const coverLines = source.coverLines ?? 0;
  const counts = { cover: Number(coverLines > 0), approval: 0, revision: 0, index: 0, header: 0, uncertain: 0 };
  source.front = { counts, suggestions: {}, marks: [] };
  // A workbook's flattened text does not prove sheet/row visibility. Use only
  // the visible cover count reported by the test workbook reader.
  if (ext === '.xlsx' || hints.rich?.warnings?.includes('DOCX_HIDDEN_CONTENT')) return source;
  const { marks, suggestions } = scan(text, hints, coverLines);
  source.front.suggestions = suggestions;
  const omitted = [];
  for (const mark of marks) {
    if (mark.nativeIndex) counts.index++;
    else if (!testImport) source.front.marks.push(mark);
    else if (mark.kind !== 'uncertain') {
      counts[mark.kind]++;
      omitted.push(mark);
    }
  }
  if (source.front.marks.length && source.hints.lineMeta) {
    // Keep an unstyled first body paragraph separate from rejected metadata.
    const lineMeta = source.hints.lineMeta.slice();
    for (const { first, last } of source.front.marks) {
      for (const i of [first, last + 1]) {
        if (i < lineMeta.length) lineMeta[i] = { ...lineMeta[i], frontBoundary: true };
      }
    }
    source.hints = { ...source.hints, lineMeta };
  }
  if (omitted.length) {
    const meta = source.hints.lineMeta?.slice();
    const parts = [];
    let from = 0;
    for (const { start, end, first, last } of omitted) {
      parts.push(source.text.slice(from, start), source.text.slice(start, end).replace(/[^\r\n]/g, ' '));
      meta?.fill(null, first, last + 1);
      from = end;
    }
    source.text = parts.join('') + source.text.slice(from);
    source.hints = { ...source.hints, lineMeta: meta };
  }
  return source;
}

export function frontMatterSummary(source, candidates) {
  if (!source.front) return {};
  const { marks, counts, suggestions } = source.front;
  if (source.hints.sheetReview) counts.cover = source.hints.sheetReview.covers;
  let autoSkipped = Object.values(counts).reduce((a, b) => a + b, 0);
  for (const c of candidates) {
    if (!marks.length || c.start >= marks.at(-1).end) continue;
    const matches = marks.filter((m) => m.start < c.end && m.end > c.start);
    if (!matches.length) continue;
    // A splitter can join paragraphs. Never reject a combined block when
    // some of its original source range has no matching evidence.
    let from = c.start;
    let kind = matches[0].kind;
    for (const mark of matches) {
      if (mark.kind !== kind || (from < mark.start && source.text.slice(from, mark.start).trim())) kind = 'uncertain';
      from = mark.end;
    }
    if (from < c.end && source.text.slice(from, c.end).trim()) kind = 'uncertain';
    c.frontKind = kind;
    counts[kind]++;
    if (kind !== 'uncertain' && !c.decision) {
      c.decision = 'reject';
      autoSkipped++;
    }
  }
  return { frontMatter: { counts, suggestions, autoSkipped } };
}

// Preserve omissions made before splitting (cover, native TOC and TAD).
// Recount only the editable rows, without ever reapplying a default decision.
export function updateFrontMatter(before, previous, current) {
  if (!before) return {};
  const counts = { ...before.counts };
  let { autoSkipped } = before;
  for (const [rows, delta] of [
    [previous, -1],
    [current, 1],
  ]) {
    for (const c of rows) {
      if (!c.frontKind) continue;
      counts[c.frontKind] += delta;
      if (c.frontKind !== 'uncertain' && c.decision === 'reject') autoSkipped += delta;
    }
  }
  return { frontMatter: { ...before, counts, autoSkipped } };
}
