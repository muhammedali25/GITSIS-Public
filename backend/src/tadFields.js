// A TDK 21 case is a single TestCase. These paragraphs are fields of that
// case. They do not receive DocumentNode IDs, test codes or independent runs.
import { TEST_DESCRIPTION_ATTRIBUTES, TEST_DESCRIPTION_ATTRIBUTE_EN } from './docProfiles.js';

// Fixed field identities, independent of the visible Heading 4 text or language.
export const tadHeadings = [
  ['refs', 'Adreslenen Gereksinimler', 'Addressed Requirements'],
  ['preconditions', 'Önkoşullar', 'Preconditions'],
  ['inputs', 'Test Girdileri', 'Test Inputs'],
  ['expected', 'Beklenen Test Sonuçları', 'Expected Test Results'],
  ['criteria', 'Test Sonuçlarını Değerlendirme Kriteri', 'Evaluation Criteria'],
  ['procedure', 'Test Prosedürü', 'Test Procedure'],
  ['constraints', 'Varsayım ve Kısıtlar', 'Assumptions and Constraints'],
].map(([field, tr, en], i) => ({ field, tr, en, key: 'tad_heading_' + (i + 1) }));

// Empty resets the override. Invalid input must not be stringified or truncated.
export function tadHeadingText(value) {
  if (value == null || value === '') return '';
  if (
    typeof value !== 'string' ||
    value.length > 500 ||
    /[\p{Cc}\p{Cs}\u2028\u2029\uFFFE\uFFFF]|<[/!?a-z][^>]*>/iu.test(value)
  )
    return null;
  return value.trim();
}

const extra = [
  ['tad_refs', 'Adreslenen Gereksinimler (Kaynak)', 'Source Requirements'],
  ['tad_expected', 'Beklenen Test Sonuçları', 'Expected Test Results'],
  ['tad_procedure', 'Test Prosedürü Notları', 'Test Procedure Notes'],
  ['tad_addressed', 'Gereksinim Numaraları (Kaynak)', 'Source Requirement IDs'],
  ['tad_groups', 'Adım Grupları', 'Step Groups'],
  ['tad_steprefs', 'Adımlarda Adreslenen Gereksinimler', 'Step Requirements'],
  ...tadHeadings.map(({ key }, i) => [key, 'Bölüm başlığı ' + (i + 1), 'Section heading ' + (i + 1)]),
];
const headingKeys = new Set(tadHeadings.map((h) => h.key));
export const tadDefs = [
  ...TEST_DESCRIPTION_ATTRIBUTES,
  ...extra.map(([key, label]) => ({ key, label, dataType: 'text', entityType: 'testcase' })),
];
export const tadHeadingDefs = tadDefs.filter(({ key }) => headingKeys.has(key));
export const tadEnglish = {
  ...TEST_DESCRIPTION_ATTRIBUTE_EN,
  ...Object.fromEntries(extra.map(([key, , en]) => [key, en])),
};
export function tadValues(bag) {
  const values = {};
  for (const { key } of tadDefs) {
    const value = headingKeys.has(key) ? tadHeadingText(bag?.[key]) : bag?.[key];
    if (typeof value === 'string' && value.trim()) values[key] = value;
  }
  return values;
}
// Existing project definitions keep their validation and display names.
// Old projects need no schema changes to write these optional text fields.
export function withTadDefs(defs, bag, { forExport = false } = {}) {
  if (!bag) return defs;
  if (!forExport) {
    for (const key of headingKeys) {
      if (Object.hasOwn(bag, key) && tadHeadingText(bag[key]) === null)
        throw Object.assign(new Error('Bölüm başlığı en fazla 500 karakterlik tek satır düz metin olmalıdır.'), {
          status: 400,
          attributeCode: 'INVALID_ATTRIBUTE_VALUE',
        });
    }
  }
  const present = new Set(defs.map((d) => d.key));
  const all = [...defs, ...tadDefs.filter((d) => !present.has(d.key) && Object.hasOwn(bag, d.key))];
  // Titles are emitted by TDK21, never again in the generic property table.
  return forExport ? all.filter((d) => !headingKeys.has(d.key)) : all;
}
