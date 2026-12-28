import { bad } from './chainCommon.js';
import { headingKey, matchSections, purposeLabels } from './compatibilityAnalysis.js';
import { requestedPurpose } from './documentPurpose.js';
import { headingValue } from './ingestionHeadings.js';
import { purposeCatalog } from './purposeCatalog.js';
import { shortCodeFromTitle } from './shortCode.js';

// Only public translations and stable keys belong in the proposal. Test
// definitions require the testImport parser and its validated steps.
const catalog = Object.keys(purposeCatalog)
  .sort()
  .map((key) => ({
    key,
    content: purposeCatalog[key].content,
    sections: purposeCatalog[key].sections.map(({ key, tr, en, depth }) => ({ key, tr, en, depth })),
  }));
const general = catalog.filter(({ content }) => content === 'requirement' || content === 'structured');
const tad = catalog.filter(({ key }) => key === 'tdk21');

// A shared heading (including one shared with a test template) is no evidence.
// Count the two translations of a single section only once.
const uniqueTitles = new Map();
for (const { key, sections } of catalog) {
  for (const section of sections) {
    for (const title of new Set([headingKey(section.tr), headingKey(section.en)])) {
      uniqueTitles.set(title, uniqueTitles.has(title) ? null : { key, section });
    }
  }
}

function headingSuggestion(candidates) {
  const seen = new Set();
  let key;
  for (const candidate of candidates) {
    if ((candidate.decision || candidate.classification) !== 'heading') continue;
    const match = uniqueTitles.get(headingKey(headingValue(candidate)));
    if (!match) continue;
    if (seen.has(match.section) || (key && key !== match.key)) return null;
    seen.add(match.section);
    key = match.key;
  }
  // Tek ortak baslik (or. "Doğrulama") kanit sayilmaz; ayni sablonun en az iki bolumu gerekir.
  return seen.size >= 2 && general.some((entry) => entry.key === key) ? { key, reason: 'headings' } : null;
}

export function purposeOptions(proposal) {
  if (proposal.previousDocumentId || proposal.status !== 'draft') return { catalog: [], suggestion: null };
  if (proposal.summary?.testImport) return { catalog: tad, suggestion: { key: 'tdk21', reason: 'tad' } };
  return {
    catalog: general,
    suggestion: proposal.summary?.sgd ? { key: 'tdk15', reason: 'sgd' } : headingSuggestion(proposal.candidates),
  };
}

const purposeFields = ['purposeKey', 'purposeLanguage', 'purposePeriod', 'purposeMapping'];
const invalid = () => bad('Seçilen amaç bu içe aktarma için uygun değil.', 400, 'DOCUMENT_PURPOSE_INVALID');

export function requestedIngestionPurpose(proposal, body) {
  const fields = Object.keys(body).filter((key) => key.startsWith('purpose'));
  if (!fields.length) return null;
  if (proposal.previousDocumentId || body.append !== undefined)
    throw bad('Mevcut dokümanın amacı içe aktarmayla değiştirilemez.', 400, 'DOCUMENT_PURPOSE_CONFLICT');
  if (fields.some((key) => !purposeFields.includes(key))) throw invalid();
  if (proposal.summary?.testImport) {
    // prepareTadOutline owns the generated TDK 21 sections and their IDs.
    if ((body.purposeKey !== undefined && body.purposeKey !== 'tdk21') || body.purposePeriod !== undefined)
      throw invalid();
    const mapping = body.purposeMapping;
    if (
      mapping !== undefined &&
      (!mapping || typeof mapping !== 'object' || Array.isArray(mapping) || Object.keys(mapping).length)
    )
      throw invalid();
    return null;
  }
  // Genel doküman: katalogda yer almaz, kapak ve bolum eslemesi istemez.
  if (body.purposeKey === 'general') {
    if (fields.length > 1) throw invalid();
    return { key: 'general', content: 'structured', sections: [], cover: null };
  }
  const entry = general.find(({ key }) => key === body.purposeKey);
  if (!entry) throw invalid();
  const { cover } = requestedPurpose(body, entry);
  return { ...entry, cover };
}

export function purposeDocumentType(key, title = '') {
  if (key === 'general')
    return {
      name: (title || 'Genel Doküman').slice(0, 120),
      shortCode: shortCodeFromTitle(title),
      content: 'structured',
    };
  const { content } = purposeCatalog[key];
  if (key === 'tdk15') return { name: 'Sistem Gereksinim Dokümanı', shortCode: 'SGD', content, role: 'system' };
  return { name: purposeLabels[key], shortCode: key.toUpperCase(), content };
}

export function assertPurposeType(type, purpose) {
  if (!type?.isActive || type.generated || type.role === 'test-description') throw invalid();
  const kinds = type.nodeKinds;
  const compatible =
    purpose.content === 'requirement'
      ? kinds.includes('requirement')
      : kinds.includes('heading') &&
        kinds.includes('text') &&
        !kinds.includes('requirement') &&
        !kinds.includes('testItem');
  if (!compatible || (type.authoringPurpose && type.authoringPurpose !== purpose.content)) throw invalid();
}

// Validate against the final, locked transfer plan. These IDs are proposal-local,
// not DocumentNode IDs. Only a newly written heading can supply a persisted ID.
export function matchIngestionSections(purpose, plan, mapping = {}) {
  const headings = plan.filter(({ d }) => d === 'heading').map(({ c }) => ({ id: c.id, title: headingValue(c) }));
  const sections = matchSections(purpose.sections, headings, purpose.cover.language, mapping, []);
  return new Map(sections.filter((s) => s.nodeId != null).map((s) => [s.nodeId, s.key]));
}
