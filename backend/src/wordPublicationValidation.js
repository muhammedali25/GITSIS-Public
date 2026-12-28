import { purposeCatalog } from './purposeCatalog.js';
import { fieldsByFormat, validPeriod } from './tdkExtensions.js';
import { capturedAbbreviationNodes, structuredCandidates } from './abbreviationReview.js';

// Keep this module independent of the database and of the Word writer.
// A compatibility preview may be evaluating an option the user has not selected yet.
const labels = {
  abbreviations: [
    'Kısaltmalar (eksik açılımları dokümana kaydedin)',
    'Abbreviations (save missing definitions in the document)',
  ],
  format: ['Kalite şablonu', 'Quality template'],
  language: ['Şablon dili', 'Template language'],
  contractName: ['Sözleşme adı', 'Contract name'],
  contractNumber: ['Sözleşme numarası', 'Contract number'],
  cdrl: ['SDİL / Çıktı numarası', 'CDRL / Deliverable number'],
  versionLabel: ['Sürüm', 'Version'],
  documentNumber: ['Doküman numarası', 'Document number'],
  reportNumber: ['Rapor numarası', 'Report number'],
  projectName: ['İngilizce proje adı', 'English project name'],
  documentTitle: ['İngilizce doküman başlığı', 'English document title'],
  project: ['Proje adı', 'Project name'],
  title: ['Doküman başlığı', 'Document title'],
  period: ['Geçerli rapor dönemi (başlangıç ve bitiş tarihleri)', 'Valid reporting period (start and end dates)'],
};

const present = (value) =>
  typeof value === 'string' && !!value.trim() && !/^(?:[-–—]+|\{\{[^{}]+\}\})$/u.test(value.trim());

function coverIssues(doc, cover, format, language) {
  const required = {
    contractName: cover?.contractName,
    contractNumber: cover?.contractNumber,
    cdrl: cover?.cdrl,
    versionLabel: doc?.versionLabel,
    ...(format === 'tdk22' ? { reportNumber: cover?.reportNumber } : { documentNumber: doc?.documentNumber }),
  };
  if (language === 'en') {
    required.projectName = cover?.projectName;
    required.documentTitle = cover?.documentTitle;
  }
  const missing = Object.keys(required).filter((key) => !present(required[key]));
  if (typeof format === 'string' && Object.hasOwn(fieldsByFormat, format)) {
    for (const field of fieldsByFormat[format]) {
      if (field.required && !present(cover?.details?.[field.key])) missing.push('details.' + field.key);
    }
  }
  if (format === 'tdk38' && !validPeriod(cover?.details ?? {})) {
    if (!missing.some((key) => key === 'details.periodStart' || key === 'details.periodEnd'))
      missing.push('details.periodStart', 'details.periodEnd');
  }
  return missing;
}

export function publicationFieldLabels(fields, lang) {
  const names = fields.map((key) => {
    const label = key === 'details.periodStart' || key === 'details.periodEnd' ? 'period' : key;
    return labels[label]?.[lang === 'en' ? 1 : 0] ?? key;
  });
  return [...new Set(names)];
}

export function coverGaps(doc, cover, format, language) {
  return publicationFieldLabels(coverIssues(doc, cover, format, language), 'tr');
}

// Call only for an intended quality output. For Turkish, publicationCover
// supplies the project's actual name. English titles must be entered explicitly.
export function wordPublicationIssues(doc, cover, source) {
  const { format, purposeKey, language } = cover ?? {};
  const issues = [];
  if (
    typeof format !== 'string' ||
    !Object.hasOwn(purposeCatalog, format) ||
    (purposeKey != null && purposeKey !== '' && purposeKey !== format)
  )
    issues.push('format');
  if (!['tr', 'en'].includes(language)) issues.push('language');
  if (language === 'tr') {
    if (!present(cover.projectName)) issues.push('project');
    if (!present(doc?.title)) issues.push('title');
  }
  issues.push(...coverIssues(doc, cover, format, language));
  // Never fill a frozen approval from today's project glossary or emit a
  // candidate (which can contain document text) in a process error.
  if (source && !doc?.euroOfficeHash && doc?.euroOfficeFormat !== 'xlsx') {
    const nodes = source.nodes ?? capturedAbbreviationNodes(source.items, doc.id);
    if (structuredCandidates(nodes, cover).some((row) => !row.defined)) issues.push('abbreviations');
  }
  return issues;
}

export function publicationMessage(fields, lang = 'tr') {
  const list = publicationFieldLabels(fields, lang).join(', ');
  return lang === 'en'
    ? `Check the following fields before publishing the document. ${list}.`
    : `Resmî çıktı için şu alanları kontrol edin. ${list}.`;
}

export function assertWordPublication(doc, cover, source) {
  const missingFields = wordPublicationIssues(doc, cover, source);
  if (missingFields.length)
    throw Object.assign(new Error(publicationMessage(missingFields)), {
      status: 409,
      code: 'WORD_PUBLICATION_INCOMPLETE',
      extra: { missingFields },
    });
}
