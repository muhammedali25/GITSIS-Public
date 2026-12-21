import { purposeCatalog } from './purposeCatalog.js';
import { validPeriod } from './tdkExtensions.js';

// Use complete codes and document names. A content kind or the last remaining
// choice alone cannot distinguish a plan from a description or a report.
const labels = {
  tdk04: 'Teknik Şartname',
  tdk14a: 'Yazılım Test Planı',
  tdk14b: 'Sistem ve Donanım Test Planı',
  tdk15: 'Sistem ve Alt Sistem Gereksinimleri',
  tdk16: 'Sistem Mimari Tasarım',
  tdk17: 'Arayüz Gereksinim Dokümanı',
  tdk18: 'Arayüz Tasarım Dokümanı',
  tdk19: 'Yazılım Gereksinimleri (YGÖ)',
  tdk20: 'Konfigürasyon Elemanı Tasarım Dokümanı',
  tdk21: 'Test Açıklama Dokümanı',
  tdk22: 'Test Raporu',
  tdk24: 'Versiyon Açıklama Dokümanı',
  tdk29: 'Donanım Konfigürasyon Elemanı Tasarım Tanımları Dokümanı',
  tdk31: 'Arayüz Kontrol Dokümanı',
  tdk38: 'Konfigürasyon Durum Değerlendirme Raporu',
};

const codes = new Map(
  Object.entries({
    tid: 'tdk04',
    ts: 'tdk04',
    ytp: 'tdk14a',
    dtp: 'tdk14b',
    sgd: 'tdk15',
    sgo: 'tdk15',
    asgd: 'tdk15',
    asgo: 'tdk15',
    smtd: 'tdk16',
    agd: 'tdk17',
    irs: 'tdk17',
    atd: 'tdk18',
    idd: 'tdk18',
    ygo: 'tdk19',
    ygd: 'tdk19',
    ketd: 'tdk20',
    ytd: 'tdk20',
    sdd: 'tdk20',
    tad: 'tdk21',
    trd: 'tdk22',
    str: 'tdk22',
    vad: 'tdk24',
    vdd: 'tdk24',
    dkettd: 'tdk29',
    dketd: 'tdk29',
    akd: 'tdk31',
    icd: 'tdk31',
    kddr: 'tdk38',
  }),
);
for (const key of Object.keys(labels)) codes.set(key, key);

const names = {
  tdk04:
    /\b(?:teknik (?:sartname\w*|ister\w*)|musteri (?:ister|gereksinim|sartname)\w*|technical specification|customer requirements?)\b/,
  tdk14a: /\b(?:yazilim test plani|software test plan)\b/,
  tdk14b: /\b(?:(?:sistem|donanim) test plani|(?:system|hardware) test plan)\b/,
  tdk15: /\b(?:(?:alt)?sistem gereksinim\w*|(?:sub)?system requirements?)\b/,
  tdk16: /\b(?:sistem (?:mimari\w* )?tasarim\w*|system (?:architectural )?design)\b/,
  tdk17: /\b(?:arayuz gereksinim\w*|interface requirements?)\b/,
  tdk18: /\b(?:arayuz tasarim\w*|interface design)\b/,
  tdk19: /\b(?:yazilim (?:(?:ust|alt) duzey )?gereksinim\w*|software (?:(?:high|low) level )?requirements?)\b/,
  tdk20: /\b(?:(?:konfigurasyon elemani|ke|yazilim) tasarim\w*|software design)\b/,
  tdk21: /\b(?:test (?:aciklama\w*|tanimi|description))\b/,
  tdk22: /\btest (?:raporu|rapor|report)\b/,
  tdk24: /\b(?:(?:versiyon|surum) aciklama\w*|version description)\b/,
  tdk29: /\b(?:donanim (?:konfigurasyon elemani )?tasarim\w*|hardware design)\b/,
  tdk31: /\b(?:arayuz kontrol|interface control)\b/,
  tdk38: /\b(?:konfigurasyon durum degerlendirme|configuration status assessment)\b/,
};

function words(value) {
  return (value || '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/ı/g, 'i')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\btdk (\d\d)(?: ?([ab]))?\b/g, 'tdk$1$2')
    .replace(/\balt sistem\b/g, 'altsistem')
    .replace(/\bdonanim konfigurasyon elemani tasarim/g, 'donanim tasarim');
}

// Project prefixes can themselves contain codes. Only inspect the series
// immediately before the sequence and never treat TC-SYS as a SYS requirement.
const requirementSeries = new Map(
  Object.entries({
    usr: 'tdk04',
    sys: 'tdk15',
    sub: 'tdk15',
    sw: 'tdk19',
    if: 'tdk17',
  }),
);

function seriesKey(prefix, kind, subsystem) {
  const code = words(prefix).split(' ').at(-1);
  // docProfiles assigns SW to ASGD as well as software types. In a known
  // subsystem document it does not independently identify a software spec.
  if (subsystem && code === 'sw') return null;
  const key = codes.get(code) || requirementSeries.get(code);
  return purposeCatalog[key]?.content === kind ? key : null;
}

function recommend(doc, type, cover, formats, requirements, tests, warnings) {
  const candidates = new Set();
  const reasons = new Set();
  let plan = type?.role === 'test-plan';
  let subsystem = type?.role === 'subsystem';
  function note(key, reason) {
    if (!key) return;
    candidates.add(key);
    reasons.add(reason);
  }
  function inspect(value, reason) {
    const text = words(value);
    if (!text) return;
    if (/\b(?:asgd|asgo|altsistem|subsystem)\b/.test(text)) subsystem = true;
    for (const token of text.split(' ')) note(codes.get(token), reason);
    for (const [key, pattern] of Object.entries(names)) {
      if (pattern.test(text)) note(key, reason);
    }
    if (/\b(?:tdap|stp|tdk14|test plani?|test ve degerlendirme ana plani)\b/.test(text)) plan = true;
    if (/\b(?:yazilim (?:ve )?(?:sistem|donanim)|software (?:and )?(?:system|hardware)) test plani?\b/.test(text))
      note('tdk14a', reason);
    if (/\b(?:(?:sistem|donanim) (?:ve )?yazilim|(?:system|hardware) (?:and )?software) test plani?\b/.test(text))
      note('tdk14b', reason);
  }
  inspect(doc.code, 'Doküman kodu şablonla eşleşiyor.');
  inspect(doc.title, 'Doküman adı şablonla eşleşiyor.');
  const byType = 'Doküman türü şablonla eşleşiyor.';
  inspect(doc.typeKey, byType);
  inspect(type?.key, byType);
  inspect(type?.name, byType);
  inspect(type?.shortCode, 'Türün kısa kodu şablonla eşleşiyor.');
  if (type?.role === 'test-description') note('tdk21', byType);
  if (type?.role === 'customer') note('tdk04', byType);
  if (['system', 'subsystem'].includes(type?.role)) note('tdk15', byType);
  if (['software-high', 'software-low'].includes(type?.role)) note('tdk19', byType);
  if (type?.idPrefix && !/^(?:TC-|IF$)/i.test(type.idPrefix))
    note(seriesKey(type.idPrefix, 'requirement', subsystem), 'Türün madde kodu ön eki şablonla eşleşiyor.');
  for (const [items, kind] of [
    [requirements, 'requirement'],
    [tests, 'test'],
  ]) {
    for (const { text_id } of items) {
      const prefix = /^(.*?)[-_.]\d+$/u.exec(text_id)?.[1];
      if (prefix && !/^EH-.+-\d{4}-\d{3}$/u.test(text_id))
        note(seriesKey(prefix, kind, subsystem), 'Mevcut madde kodlarının ön eki şablonla eşleşiyor.');
    }
  }

  const [key] = candidates;
  const planConflict = plan && key && !['tdk14a', 'tdk14b'].includes(key);
  const coverConflict = cover.format && key && cover.format !== key;
  if (!formats.length) warnings.push('Dokümanın içeriğine uygun bir şablon bulunamadı.');
  else if (candidates.size > 1 || planConflict || coverConflict) {
    warnings.push('Dokümandaki bilgiler farklı şablonlara işaret ediyor. Uygun şablonu elle seçin.');
  } else if (key && formats.includes(key)) {
    return { key, reasons: [...reasons] };
  } else if (plan && !key) {
    warnings.push('Test planının yazılım için mi, sistem veya donanım için mi hazırlandığını belirtin.');
  } else {
    warnings.push('Tek bir uygun şablon önerilemedi. Şablonu elle seçin.');
  }
  return null;
}

function invalidMapping(message) {
  return Object.assign(new Error(message), { status: 400, code: 'DOCUMENT_COMPATIBILITY_MAPPING' });
}

// Preserve punctuation, numbers and accents. Only the catalog's translations
// are interchangeable. A repeated title on either side needs a human decision.
function headingKey(value) {
  return value.normalize('NFC').trim().replace(/\s+/gu, ' ').replace(/[İIı]/g, 'i').toLowerCase();
}

function matchSections(outline, headings, language, mapping, warnings) {
  if (!mapping || typeof mapping !== 'object' || ![null, Object.prototype].includes(Object.getPrototypeOf(mapping)))
    throw invalidMapping('Başlık eşleştirmesi bir nesne olmalıdır.');
  if (!outline.length && !Object.keys(mapping).length) return [];
  const ids = new Set(headings.map((h) => h.id));
  const keys = new Set(outline.map((s) => s.key));
  const reserved = new Set();
  for (const [key, id] of Object.entries(mapping)) {
    if (!keys.has(key)) throw invalidMapping('Seçilen şablonda bu bölüm bulunmuyor.');
    if (id === null) continue;
    if (typeof id !== 'string' || !ids.has(id)) throw invalidMapping('Dokümanda bulunmayan bir başlık seçildi.');
    if (reserved.has(id)) throw invalidMapping('Aynı başlık birden fazla bölüme bağlanamaz.');
    reserved.add(id);
  }

  const byTitle = new Map();
  for (const section of outline) {
    for (const title of new Set([headingKey(section.tr), headingKey(section.en)])) {
      if (!byTitle.has(title)) byTitle.set(title, []);
      byTitle.get(title).push(section.key);
    }
  }
  const matches = new Map();
  for (const heading of headings) {
    const targets = byTitle.get(headingKey(heading.title)) || [];
    for (const key of targets) {
      matches.set(key, targets.length === 1 && !matches.has(key) ? heading.id : null);
    }
  }
  let ambiguous = false;
  const sections = outline.map((section) => {
    const { key, depth } = section;
    const candidate = matches.get(key);
    const manual = Object.hasOwn(mapping, key);
    if (!manual && candidate === null) ambiguous = true;
    const nodeId = manual ? mapping[key] : reserved.has(candidate) ? null : (candidate ?? null);
    return { key, title: section[language], depth, nodeId };
  });
  if (ambiguous) warnings.push('Birden fazla karşılığı olan başlıklar için eşleştirmeyi elle yapın.');
  const missing = sections.filter((s) => !s.nodeId).length;
  if (missing) warnings.push(missing + ' bölüm yalnızca Word şablonunda yer alacak. Dokümana başlık eklenmeyecek.');
  return sections;
}

function coverGaps(doc, cover, format, language) {
  const fields = [
    [cover.contractName, 'Sözleşme adı'],
    [cover.contractNumber, 'Sözleşme numarası'],
    [cover.cdrl, 'SDİL / Çıktı numarası'],
    [doc.versionLabel, 'Sürüm'],
    format === 'tdk22' ? [cover.reportNumber, 'Rapor numarası'] : [doc.documentNumber, 'Doküman numarası'],
  ];
  if (language === 'en')
    fields.push([cover.projectName, 'İngilizce proje adı'], [cover.documentTitle, 'İngilizce doküman başlığı']);
  const missing = fields.filter(([value]) => !value?.trim()).map(([, label]) => label);
  if (format === 'tdk38' && !validPeriod(cover.details || {}))
    missing.push('Geçerli rapor dönemi (başlangıç ve bitiş tarihleri)');
  return missing;
}

function numberingGaps(requirements, tests) {
  // Without the project prefix we can check the shape, not the assignment
  // of the project, component or group. Existing identifiers are never changed.
  const warnings = [];
  const req = requirements.filter((r) => !/^EH-.+-\d{4}-(?!000)\d{3}$/u.test(r.text_id)).length;
  const test = tests.filter((t) => !/^EH-.+-(?!000)\d{3}$/u.test(t.text_id)).length;
  if (req) warnings.push(req + ' gereksinim kodu TDK 28 biçiminde değil. Mevcut kodlar korunacak.');
  if (test) warnings.push(test + ' test kodu TDK 28 biçiminde değil. Mevcut kodlar korunacak.');
  return warnings;
}

function linkGaps(requirements, tests, linkedRequirementIds, verifiedRequirementIds, linkedTestIds) {
  const warnings = [];
  const unlinked = requirements.filter((r) => !linkedRequirementIds.has(r.id)).length;
  const noTest = requirements.filter((r) => {
    const methods = r.plannedVerificationMethod?.split(',').filter((m) => ['A', 'I', 'D', 'C', 'T'].includes(m)) || [];
    return (!methods.length || methods.includes('T')) && !verifiedRequirementIds.has(r.id);
  }).length;
  const noRequirement = tests.filter((t) => !linkedTestIds.has(t.id)).length;
  if (unlinked) warnings.push(unlinked + ' gereksinimin başka bir gereksinimle bağı yok.');
  if (noTest) warnings.push(noTest + ' gereksinim için doğrulayan test bağı yok.');
  if (noRequirement) warnings.push(noRequirement + ' testin gereksinim bağı yok.');
  return warnings;
}

export function analyseCompatibility({
  doc,
  type,
  nodes = [],
  cover,
  formats = [],
  language = 'tr',
  format,
  mapping = {},
  linkedRequirementIds = new Set(),
  verifiedRequirementIds = new Set(),
  linkedTestIds = new Set(),
}) {
  const headings = [];
  const requirements = [];
  const tests = [];
  for (const node of nodes) {
    if (node.documentId && doc.id && node.documentId !== doc.id) continue;
    if (node.kind === 'heading') headings.push({ id: node.id, title: node.heading ?? '' });
    if (node.kind === 'requirement' && node.requirement && !node.requirement.deletedAt)
      requirements.push(node.requirement);
    if (node.kind === 'testItem' && node.testCase && !node.testCase.deletedAt) tests.push(node.testCase);
  }

  const warnings = [];
  const choices = formats.map((key) => ({ key, label: 'TDK ' + key.slice(3).toUpperCase() + ' · ' + labels[key] }));
  const recommendation = recommend(doc, type, cover ?? {}, formats, requirements, tests, warnings);
  // List requests have no selected format. A recommendation is never a selection.
  const outline = format ? purposeCatalog[format].sections : [];
  const sections = matchSections(outline, headings, language, mapping, warnings);
  return {
    recommendation,
    choices,
    sections,
    headings,
    missingCover: coverGaps(doc, cover ?? {}, format, language),
    numberingWarnings: numberingGaps(requirements, tests),
    linkWarnings: linkGaps(requirements, tests, linkedRequirementIds, verifiedRequirementIds, linkedTestIds),
    warnings,
  };
}
