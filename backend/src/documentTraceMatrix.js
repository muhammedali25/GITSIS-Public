// Browser and Word supply only visible direct Satisfies edges, or the
// authorized Verifies endpoints of the document's test cases.
const order = new Intl.Collator('tr', { numeric: true });
const compare = (a, b) => order.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);
const byPair = (a, b) => compare(a[0], b[0]) || compare(a[1], b[1]);

export const traceMatrixTitle = (lang) =>
  lang === 'en' ? 'Requirements Traceability Matrix' : 'Gereksinim izlenebilirlik matrisi';

export function traceHeadingId(nodes) {
  for (const n of nodes) {
    if (n.kind !== 'heading') continue;
    const title = (n.heading ?? n.node?.title ?? '')
      .replace(/[İı]/g, 'i')
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/^\s*(?:\d+(?:\.\d+)*\.?\s+)?/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (
      /^(?:gereksinim(?:ler(?:in)?)? izlenebilirli(?:k matrisi|gi)|izlenebilirlik matrisi|requirements? traceability(?: matrix)?|traceability matrix)$/.test(
        title,
      )
    )
      return n.id ?? n.node?.id;
  }
  return null;
}

export function sgdTraceCode(code, attributes) {
  const source = attributes?.clause_no;
  return (attributes?.sgd_nitelik || attributes?.sgd_nature) && typeof source === 'string' && source.trim()
    ? source.trim()
    : code;
}

// Infer a specific column label only from unanimous, explicit ID segments.
// Mixed chains and arbitrary project codes keep their directional labels.
function family(code) {
  const parts = code.toLocaleUpperCase('tr').replaceAll('İ', 'I').split(/[-_.]/);
  return parts.findLast((part) => ['TID', 'SGD', 'ASGD'].includes(part));
}

// `auto`: tablo kendiliğinden konur (amaç ve izlenebilirlik başlığı yok). Bağ yoksa hiçbir şey basılmaz.
export function documentTraceMatrix(items, lang, { sgd = false, tdk21 = false, auto = false } = {}) {
  const en = lang === 'en';
  const aliases = new Map();
  const edges = new Map();
  let suspect = false;
  const add = (parent, child) => {
    if (!parent || !child || (!tdk21 && parent === child)) return;
    if (!edges.has(parent)) edges.set(parent, new Set());
    edges.get(parent).add(child);
  };
  for (const item of items) {
    if (tdk21) {
      // Source references and step notes do not establish test-case links.
      for (const id of item.addressed || []) add(item.code, id);
      continue;
    }
    aliases.set(item.code, item.displayCode || item.code);
    for (const parent of item.up || []) add(parent, item.code);
    for (const child of item.down || []) add(item.code, child);
    if (item.traceSuspect) suspect = true;
  }
  const forward = [];
  let localParents = sgd;
  let localChildren = sgd;
  for (const [parent, children] of edges)
    for (const child of children) {
      localParents &&= aliases.has(parent);
      localChildren &&= aliases.has(child);
      forward.push([aliases.get(parent) || parent, aliases.get(child) || child]);
    }
  if (auto && !forward.length) return { tables: [], note: '' };
  forward.sort(byPair);
  const reverse = forward.map(([parent, child]) => [child, parent]).sort(byPair);
  const label = (column, fallback) => {
    const first = forward[0]?.[column];
    const key = first && family(first);
    return key && forward.every((pair) => family(pair[column]) === key)
      ? !en && key === 'TID'
        ? 'TİD'
        : key
      : fallback;
  };
  const upper = en ? 'Parent requirement' : 'Üst gereksinim';
  const lower = en ? 'Child requirement' : 'Alt gereksinim';
  let parent = tdk21 ? 'Test' : label(0, localParents && !localChildren ? 'SGD' : upper);
  let child = tdk21 ? (en ? 'Requirement' : 'Gereksinim') : label(1, localChildren && !localParents ? 'SGD' : lower);
  // Two requirements of the same family still need distinct column labels.
  if (parent === child) [parent, child] = [upper, lower];
  const table = (direction, from, to, rows) => ({
    caption: `${direction} · ${from} → ${to}`,
    headers: [from, to].map((name) => name + (en ? ' ID' : name.includes(' ') ? ' kimliği' : ' Kimliği')),
    rows,
  });
  return {
    tables: [
      table(en ? 'Forward' : 'İleri', parent, child, forward),
      table(en ? 'Reverse' : 'Ters', child, parent, reverse),
    ],
    note: !forward.length
      ? en
        ? 'No visible requirement links.'
        : 'Görünür gereksinim bağlantısı yok.'
      : suspect
        ? en
          ? 'Some links require review. Check the linked items.'
          : 'Bazı bağlantılar inceleme gerektiriyor. Bağlı maddeleri kontrol edin.'
        : '',
  };
}
