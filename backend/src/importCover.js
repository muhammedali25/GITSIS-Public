// Only the proposal sees this projection. Original text, media, file digests,
// physical table IDs and UTF-16 offsets are shared with revisions and exports.
const fold = (s) =>
  String(s ?? '')
    .replace(/[İı]/g, 'i')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const labels = [
  /^(?:dokuman|belge|document|doc) (?:no|numarasi|number|id|kodu|code)\b/,
  /^(?:proje (?:adi|ismi|no|kodu)|project (?:name|title|number|no|code))\b/,
  /^(?:(?:dokuman|belge) (?:adi|basligi)|document (?:name|title))\b/,
  /^(?:yayin|surum|versiyon|revizyon|issue|release|revision|version|rev)(?: no| tarihi| date| number| \d|$)/,
  /^(?:sozlesme|contract|cdrl|sdil)\b/,
  /^(?:hazirlayan|kontrol eden|onaylayan|prepared by|reviewed by|approved by)\b/,
  /^(?:tarih|date|gizlilik derecesi|classification)\b/,
];
const bodyStart =
  /^(?:\d+(?: \d+)* )?(?:kapsam|amac|konu|giris|tanim|scope|purpose|introduction|identification|test tanimlari|test descriptions)$/;
const frontSection =
  /^(?:(?:dokuman )?degisiklik(?:leri)? (?:cizelgesi|gecmisi|kaydi)|revizyon gecmisi|icindekiler|table of contents|(?:document )?change (?:record|history)|revision history)\b/;
const typeTitle =
  /\b(?:dokumani|sartnamesi|plani|raporu|kilavuzu|specification|test description|test plan|test report|user manual)$/;
const coverStyle = /^(?:kapak|cover page|coverpage|title page)/;
const bodyTable =
  /\b(?:nitelik|nature|test adimi|beklenen sonuc|expected result|verification method|dogrulama yontemi)\b/;
const obligation = /\b(?:shall|must|[a-z]+(?:malidir|melidir|acaktir|ecektir))\b/;
const maxPrefix = 32768;
export const maxCoverLines = 256;
export { fold as foldCover, maxPrefix as maxCoverPrefix };

export function isCoverSheet(name) {
  return /^(?:kapak(?: sayfasi)?|on kapak|cover(?: page| sheet)?|title page)$/.test(fold(name));
}

// Require independent identity fields before accepting a boundary. In GİTSİS
// layouts section 1 contains the signatures; its last paragraph can be empty.
// A generic page break, an isolated logo, or the word "Project" never suffice.
export function coverLineCount(lines, meta = [], stopAtItem) {
  const seen = new Set();
  let styled = false;
  let title = false;
  let size = 0;
  const confident = () =>
    (seen.has(0) && (seen.size >= 3 || (seen.size >= 2 && (title || styled)))) ||
    (seen.has(1) && seen.has(2) && (seen.has(3) || seen.has(4) || seen.has(5))) ||
    (styled && (seen.size >= 2 || seen.has(0)));
  for (let i = 0; i < Math.min(lines.length, maxCoverLines); i++) {
    const m = meta[i] || {};
    if (i && m.pageBefore) return confident() ? i : 0;
    const raw = lines[i];
    size += raw.length + 1;
    if (size > maxPrefix) break;
    const s = fold(raw);
    const style = fold(m.style || m.styleId);
    // For a new import, a later heading/page break cannot prove that an
    // intervening ordinary paragraph still belongs to a recognized cover.
    const plainAfterCover =
      stopAtItem &&
      confident() &&
      !m.table &&
      !m.imageOnly &&
      !raw.includes('\t') &&
      !coverStyle.test(style) &&
      style !== 'title' &&
      !typeTitle.test(s) &&
      !labels.some((re) => re.test(s));
    if (
      s &&
      (plainAfterCover ||
        stopAtItem?.(raw, m) ||
        bodyStart.test(s) ||
        frontSection.test(s) ||
        m.toc ||
        ((m.table || raw.includes('\t')) && bodyTable.test(s)) ||
        (/^\d+(?:\.\d+)*[.)]?\s+\p{L}/u.test(raw.trim()) && !/^\d{4}\b/.test(s)) ||
        /^\[[^\]]{1,100}-\d+\]/.test(raw.trim()) ||
        obligation.test(s))
    ) {
      return confident() ? i : 0;
    }
    if (i && m.headingLevel && confident() && !coverStyle.test(style) && !labels.some((re) => re.test(s))) return i;
    if (coverStyle.test(style)) styled = true;
    if (typeTitle.test(s) || style === 'title') title = true;
    for (const cell of raw.split('\t')) {
      const value = fold(cell);
      for (let k = 0; k < labels.length; k++) if (labels[k].test(value)) seen.add(k);
    }
    if (m.pageAfter) return confident() ? i + 1 : 0;
  }
  return 0;
}

function withoutCoverMedia(rich, end) {
  if (!rich?.units) return rich;
  let images = 0;
  const tables = new Set();
  const units = rich.units.filter((u) => {
    if (u.end > end) return true;
    images += u.images || 0;
    if (u.kind === 'row') tables.add(u.tableIndex);
    return false;
  });
  const result = { ...rich, units };
  if (rich.inventory) {
    const inv = rich.inventory;
    result.inventory = {
      ...inv,
      images: Math.max(inv.unsupportedImages ?? 0, inv.images - images),
      tables: Math.max(0, inv.tables - tables.size),
    };
    // Keep all safety warnings about material whose placement is uncertain.
    if (images && result.inventory.images === 0)
      result.warnings = (rich.warnings ?? []).filter((w) => w !== 'DOCX_RICH_UNANCHORED_IMAGE');
  }
  return result;
}

export function proposalSource(ext, text, hints = {}, stopAtItem) {
  const original = { text, hints };
  if (!['.docx', '.pdf', '.xlsx'].includes(ext)) return original;
  const lines = text.slice(0, maxPrefix + 1).split('\n', maxCoverLines + 1);
  let count;
  if (ext === '.xlsx') {
    if (!lines[0].startsWith('# ') || !isCoverSheet(lines[0].slice(2))) return original;
    count = lines.findIndex((s, i) => i > 0 && s.startsWith('# '));
  } else {
    const meta = hints.lineMeta?.slice(0, maxCoverLines) ?? [];
    const page = hints.pageStarts?.[1];
    if (page > 0 && page <= maxPrefix && text[page - 1] === '\n') {
      const start = text.slice(0, page).split('\n').length - 1;
      if (start < maxCoverLines) meta[start] = { ...meta[start], pageBefore: true };
    }
    count = coverLineCount(lines, meta, stopAtItem);
  }
  if (count <= 0) return original;
  const end = Math.min(text.length, lines.slice(0, count).join('\n').length + 1);
  const filtered = { ...hints };
  if (hints.lineMeta) filtered.lineMeta = hints.lineMeta.slice().fill(null, 0, count);
  if (hints.rich) filtered.rich = withoutCoverMedia(hints.rich, end);
  return { text: text.slice(0, end).replace(/[^\r\n]/g, ' ') + text.slice(end), hints: filtered, coverLines: count };
}
