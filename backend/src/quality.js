// ============================================================================
//  quality.js — Asama 6 (IP-6.3 .. IP-6.6): KURAL TABANLI gereksinim yazim
//  kalitesi denetimi (Turkce + Ingilizce, cevrimdisi, SAF modul: DB yok).
//
//  analyzeText(textOrHtml, opts) -> { language, findings[], ears, score, stats }
//    finding = { ruleId, severity, message, suggestion, start, end, excerpt, spanKey }
//    start/end: duz metindeki (richText.richPlainText) konum; spanKey = isaretli
//    parcanin katlanmis metninin ozeti (muafiyet bu anahtarla surer).
//  analyzeItem(item, opts)  -> metin + oge kurallari (bos aciklama, yontem, gerekce)
//  findDuplicates(items, opts) -> yakin kopya ciftleri (kelime 3-li kiremit + Jaccard)
//  qualityScore(findings)   -> 0..100
//  RULES                    -> kural katalogu (kimlik, varsayilan ciddiyet, TR/EN aciklama)
//
//  Kurallar INCOSE GtWR / ISO/IEC/IEEE 29148 ozelliklerine YAKLASIK eslenir
//  (yalniz "ilgili ozellik" olarak; uyum iddiasi yoktur). Sezgiseldir; her kural
//  proje ayarindan kapatilabilir ve ciddiyeti degistirilebilir. Kullanici
//  duzenli ifadesi ALINMAZ (ozel sozcukler duz metin olarak kacislanir).
// ============================================================================
import { engineeringRules, stepIssues, vagueReferences } from './qualityEngineering.js';
import { hasVerbRoot, hasNominalReading } from './qualityTurkishLexicon.js';
import { measurementHints } from './qualityMeasurements.js';
import { fold } from './textFold.js';
import { richPlainText } from './richText.js';

export const SEVERITIES = ['blocking', 'major', 'minor', 'info'];
const WEIGHT = { blocking: 25, major: 10, minor: 4, info: 1 };

/** Kural katalogu (sozlesme 14 §6). */
export const RULES = [
  ...engineeringRules,
  {
    id: 'QA-EMPTY',
    severity: 'major',
    scope: 'item',
    gtwr: 'C4 Complete',
    title: { tr: 'Boş ya da çok kısa metin', en: 'Empty or too short text' },
    explanation: {
      tr: 'Gereksinim metni boş ya da anlamlı bir ifade için çok kısa.',
      en: 'The requirement text is empty or too short to state anything.',
    },
    suggestion: { tr: 'Gereksinimi tam bir cümleyle yazın.', en: 'Write the requirement as a full sentence.' },
  },
  {
    id: 'QA-AMBIGUOUS',
    severity: 'major',
    scope: 'text',
    gtwr: 'C3 Unambiguous',
    title: { tr: 'Belirsiz ifade', en: 'Ambiguous term' },
    explanation: {
      tr: '"uygun", "yeterli", "hızlı", "kullanıcı dostu" gibi ifadeler ölçülemez ve farklı yorumlanır.',
      en: 'Terms such as "appropriate", "adequate", "fast", "user friendly" cannot be measured.',
    },
    suggestion: {
      tr: 'İfadeyi ölçülebilir bir değerle (sayı, birim, eşik) değiştirin.',
      en: 'Replace the term with a measurable value (number, unit, threshold).',
    },
  },
  {
    id: 'QA-TBD',
    severity: 'major',
    scope: 'text',
    gtwr: 'C4 Complete',
    title: { tr: 'Belirlenecek (TBD/TBC) değer', en: 'To be determined (TBD/TBC)' },
    explanation: {
      tr: 'Metinde henüz belirlenmemiş bir değer var (TBD, TBC, TBR, belirlenecek).',
      en: 'The text contains an open value (TBD, TBC, TBR).',
    },
    suggestion: {
      tr: 'Değeri belirleyin; belirlenene kadar sorumlu ve hedef tarih atayın.',
      en: 'Resolve the value; until then assign an owner and a target date.',
    },
  },
  {
    id: 'QA-NO-OBLIGATION',
    severity: 'major',
    scope: 'text',
    gtwr: 'R2 Active voice / obligation',
    title: { tr: 'Kural olduğu belli değil', en: 'Not clearly a rule' },
    explanation: {
      tr: 'Cümle bir durumu anlatıyor. Uyulması gereken bir kuralsa fiille belli edin.',
      en: 'The sentence describes a situation. If it must be followed, say so with the verb.',
    },
    suggestion: {
      tr: 'Cümleyi “-malıdır” ya da “-melidir” ile bitirin. Örnek: “Sistem kaydı saklamalıdır.”',
      en: 'Write “The system shall …”.',
    },
  },
  {
    id: 'QA-MIXED-OBLIGATION',
    severity: 'minor',
    scope: 'text',
    gtwr: 'R1 Structured statements',
    title: { tr: 'Kural dili karışık', en: 'Mixed rule wording' },
    explanation: {
      tr: 'Aynı metinde “-malıdır” ve “-acaktır” birlikte kullanılmış.',
      en: 'The text mixes “shall” with “will” or “should”.',
    },
    suggestion: { tr: 'Birini seçip hep onu kullanın.', en: 'Use one of them throughout.' },
  },
  {
    id: 'QA-CONVENTION',
    severity: 'minor',
    scope: 'text',
    gtwr: 'R1 Structured statements',
    title: { tr: 'Projenin yazım biçiminden farklı', en: 'Different from the project wording' },
    explanation: {
      tr: 'Bu projede kurallar başka bir ekle yazılıyor.',
      en: 'This project uses another word for rules.',
    },
    suggestion: { tr: 'Proje ayarındaki eki kullanın.', en: 'Use the word set in the project settings.' },
  },
  {
    id: 'QA-MULTIPLE',
    severity: 'major',
    scope: 'text',
    gtwr: 'C5 Singular',
    title: { tr: 'Tek cümlede birden çok gereksinim', en: 'Several requirements in one statement' },
    explanation: {
      tr: 'Bir cümlede birden fazla zorunluluk fiili var; her biri ayrı doğrulanmalıdır.',
      en: 'One sentence holds several obligation verbs; each needs its own verification.',
    },
    suggestion: { tr: 'Her zorunluluğu ayrı bir gereksinim yapın.', en: 'Split into atomic requirements.' },
  },
  {
    id: 'QA-AND-OR',
    severity: 'minor',
    scope: 'text',
    gtwr: 'R15 Avoid and/or',
    title: { tr: '"ve/veya" kullanımı', en: '"and/or" construct' },
    explanation: {
      tr: '"ve/veya" ifadesi hangi seçeneğin zorunlu olduğunu belirsiz bırakır.',
      en: '"and/or" leaves it unclear which option is required.',
    },
    suggestion: { tr: '"ve" ya da "veya"dan birini seçin.', en: 'Use either "and" or "or".' },
  },
  {
    id: 'QA-PASSIVE',
    severity: 'info',
    scope: 'text',
    gtwr: 'R2 Active voice',
    title: { tr: 'Kim yapacak?', en: 'Who does it?' },
    explanation: {
      tr: 'Cümlede işi kimin ya da neyin yapacağı yazmıyor.',
      en: 'The sentence does not say who or what does this.',
    },
    suggestion: { tr: 'İşi yapacak kişiyi ya da sistemi yazın.', en: 'Name the person or system.' },
  },
  {
    id: 'QA-ABSOLUTE',
    severity: 'major',
    scope: 'text',
    gtwr: 'C7 Verifiable',
    title: { tr: 'Sınırı belli değil', en: 'No stated limit' },
    explanation: {
      tr: '“Her zaman”, “asla” gibi kesin sözlerin yerine geldiği denenerek gösterilemez.',
      en: 'Words such as “always” or “never” cannot be shown by a test.',
    },
    suggestion: {
      tr: 'Ne kadar ve hangi koşulda olduğunu yazın. Örnek: “çalışma süresinin %99,9’unda”.',
      en: 'State how much and when, for example “during 99.9% of operating time”.',
    },
  },
  {
    id: 'QA-NUMBER-UNIT',
    severity: 'minor',
    scope: 'text',
    gtwr: 'R33 Units',
    title: { tr: 'Birimsiz sayı', en: 'Number without unit' },
    explanation: { tr: 'Sayısal değerin birimi yok.', en: 'A numeric value has no unit.' },
    suggestion: { tr: 'Birimi ekleyin (ms, °C, V ...).', en: 'Add the unit (ms, °C, V ...).' },
  },
  {
    id: 'QA-TOLERANCE',
    severity: 'info',
    scope: 'text',
    gtwr: 'R34 Tolerances',
    title: { tr: 'Toleranssız değer', en: 'Value without tolerance' },
    explanation: {
      tr: 'Birimli değerin toleransı ya da sınır türü (en az / en çok / ±) belirtilmemiş.',
      en: 'The value has no tolerance or bound (at least / at most / ±).',
    },
    suggestion: { tr: '"en fazla", "en az" ya da "±" ile sınırı yazın.', en: 'Add "at most", "at least" or "±".' },
  },
  {
    id: 'QA-NEGATIVE',
    severity: 'minor',
    scope: 'text',
    gtwr: 'R16 Avoid negatives',
    title: { tr: 'Olumsuz gereksinim', en: 'Negative requirement' },
    explanation: {
      tr: 'Olumsuz ifade ("-mamalıdır") doğrulamayı zorlaştırır.',
      en: 'Negative statements ("shall not") are hard to verify.',
    },
    suggestion: { tr: 'Mümkünse olumlu ifade edin.', en: 'State it positively where possible.' },
  },
  {
    id: 'QA-GLOSSARY',
    severity: 'info',
    scope: 'text',
    gtwr: 'R4 Defined terms',
    title: { tr: 'Tanımsız kısaltma / terim', en: 'Undefined abbreviation / term' },
    explanation: {
      tr: 'Metindeki kısaltma proje sözlüğünde tanımlı değil.',
      en: 'The abbreviation is not defined in the project glossary.',
    },
    suggestion: { tr: 'Sözlüğe ekleyin ya da açık yazın.', en: 'Add it to the glossary or spell it out.' },
  },
  {
    id: 'QA-PRONOUN',
    severity: 'minor',
    scope: 'text',
    gtwr: 'R24 Avoid pronouns',
    title: { tr: 'Belirsiz zamir', en: 'Pronoun without antecedent' },
    explanation: {
      tr: '"bu", "o", "bunun" gibi zamirler neyi kastettiğini söylemiyor.',
      en: 'Pronouns such as "it" or "this" do not name what they refer to.',
    },
    suggestion: { tr: 'Zamirin yerine adı yazın.', en: 'Replace the pronoun with the noun.' },
  },
  {
    id: 'QA-LENGTH',
    severity: 'minor',
    scope: 'text',
    gtwr: 'C2 Appropriate',
    title: { tr: 'Uzun cümle', en: 'Long sentence' },
    explanation: { tr: 'Cümle çok uzun; anlaşılması zor.', en: 'The sentence is too long to read reliably.' },
    suggestion: { tr: 'Cümleyi bölün.', en: 'Split the sentence.' },
  },
  {
    id: 'QA-ESCAPE',
    severity: 'major',
    scope: 'text',
    gtwr: 'R26 Avoid escape clauses',
    title: { tr: 'Kaçamak ifade', en: 'Escape clause' },
    explanation: {
      tr: '"gerekirse", "uygun görüldüğünde" gibi ifadeler gereksinimi isteğe bağlı kılar.',
      en: 'Clauses such as "if necessary" or "where applicable" make the requirement optional.',
    },
    suggestion: { tr: 'Koşulu açıkça yazın ya da ifadeyi kaldırın.', en: 'State the condition or remove the clause.' },
  },
  {
    id: 'QA-DESIGN',
    severity: 'minor',
    scope: 'text',
    gtwr: 'C2 Appropriate (level)',
    title: { tr: 'Üst seviyede tasarım çözümü', en: 'Design solution at upper level' },
    explanation: {
      tr: 'Kullanıcı / sistem seviyesindeki gereksinim bir tasarım çözümü (düğme, veritabanı, sınıf ...) içeriyor.',
      en: 'A user / system level requirement names a design solution (button, database, class ...).',
    },
    suggestion: {
      tr: 'İhtiyacı yazın; çözümü alt seviye gereksinime bırakın.',
      en: 'State the need; leave the solution to a lower level.',
    },
  },
  {
    id: 'QA-DUPLICATE',
    severity: 'major',
    scope: 'project',
    gtwr: 'C11 Unique (set)',
    title: { tr: 'Yakın kopya gereksinim', en: 'Near-duplicate requirement' },
    explanation: {
      tr: 'Projede metni çok benzeyen başka bir gereksinim var.',
      en: 'Another requirement in the project has nearly the same text.',
    },
    suggestion: { tr: 'Birleştirin ya da farkı açıkça yazın.', en: 'Merge them or make the difference explicit.' },
  },
  {
    id: 'QA-NO-METHOD',
    severity: 'minor',
    scope: 'item',
    gtwr: 'C7 Verifiable',
    title: { tr: 'Planlanan doğrulama yöntemi yok', en: 'No planned verification method' },
    explanation: {
      tr: 'Proje, gereksinimde planlanan doğrulama yöntemini zorunlu tutuyor.',
      en: 'The project requires a planned verification method.',
    },
    suggestion: { tr: 'T / A / D / I yöntemlerinden birini seçin.', en: 'Choose T / A / D / I.' },
  },
  {
    id: 'QA-NO-RATIONALE',
    severity: 'minor',
    scope: 'item',
    gtwr: 'A Rationale',
    title: { tr: 'Gerekçe yok', en: 'No rationale' },
    explanation: {
      tr: 'Proje, gereksinimde gerekçe alanını zorunlu tutuyor.',
      en: 'The project requires a rationale.',
    },
    suggestion: { tr: 'Gerekçe özniteliğini doldurun.', en: 'Fill in the rationale attribute.' },
  },
  {
    id: 'QA-EARS',
    severity: 'minor',
    scope: 'text',
    gtwr: 'R1 Structured statements (EARS)',
    title: { tr: 'Cümle kalıbı uymuyor', en: 'Sentence pattern does not match' },
    explanation: {
      tr: 'Proje EARS kalıplarını istiyor; cümle kalıplardan birine uymuyor.',
      en: 'The project uses EARS; the statement matches no pattern.',
    },
    suggestion: {
      tr: '"<koşul> olduğunda, <sistem> ... -malıdır" gibi bir kalıp kullanın.',
      en: 'Use e.g. "When <trigger>, the <system> shall <response>".',
    },
  },
];
export const RULE_BY_ID = new Map(RULES.map((r) => [r.id, r]));

// ---------------------------------------------------------------------------
//  Ayarlar
// ---------------------------------------------------------------------------
export const DEFAULT_QUALITY_SETTINGS = Object.freeze({
  enabled: true,
  language: 'auto', // 'auto' | 'tr' | 'en'
  rules: {}, // { [ruleId]: { enabled?: boolean, severity?: string } }
  obligationConvention: { tr: 'any', en: 'any' }, // tr: any|meli|ecek ; en: any|shall|must
  ambiguityWords: { tr: [], en: [] },
  ears: false,
  maxSentenceWords: 40,
  minDescriptionChars: 10,
  requireVerificationMethod: false,
  requireRationale: false,
  rationaleAttribute: 'rationale',
  duplicateThreshold: 0.85,
  designWordLevels: ['user', 'system'],
});

const clampInt = (v, lo, hi, d) => (Number.isInteger(v) && v >= lo && v <= hi ? v : d);
const cleanWords = (list) =>
  Array.isArray(list)
    ? [
        ...new Set(
          list
            .filter((w) => typeof w === 'string')
            .map((w) => w.trim())
            .filter((w) => w.length >= 2 && w.length <= 60),
        ),
      ].slice(0, 500)
    : [];

/** Kayitli ayari dogrular ve varsayilanla birlestirir (bilinmeyen alan atilir). */
export function normalizeQualitySettings(raw) {
  const s = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const d = DEFAULT_QUALITY_SETTINGS;
  const rules = {};
  if (s.rules && typeof s.rules === 'object')
    for (const [id, r] of Object.entries(s.rules)) {
      if (!RULE_BY_ID.has(id) || !r || typeof r !== 'object') continue;
      const out = {};
      if (typeof r.enabled === 'boolean') out.enabled = r.enabled;
      if (SEVERITIES.includes(r.severity) && !(RULE_BY_ID.get(id).advisory && r.severity === 'blocking'))
        out.severity = r.severity;
      if (Object.keys(out).length) rules[id] = out;
    }
  const oc = s.obligationConvention || {};
  return {
    enabled: typeof s.enabled === 'boolean' ? s.enabled : d.enabled,
    language: ['auto', 'tr', 'en'].includes(s.language) ? s.language : d.language,
    rules,
    obligationConvention: {
      tr: ['any', 'meli', 'ecek'].includes(oc.tr) ? oc.tr : 'any',
      en: ['any', 'shall', 'must'].includes(oc.en) ? oc.en : 'any',
    },
    ambiguityWords: { tr: cleanWords(s.ambiguityWords?.tr), en: cleanWords(s.ambiguityWords?.en) },
    ears: typeof s.ears === 'boolean' ? s.ears : d.ears,
    maxSentenceWords: clampInt(s.maxSentenceWords, 8, 200, d.maxSentenceWords),
    minDescriptionChars: clampInt(s.minDescriptionChars, 0, 500, d.minDescriptionChars),
    requireVerificationMethod:
      typeof s.requireVerificationMethod === 'boolean' ? s.requireVerificationMethod : d.requireVerificationMethod,
    requireRationale: typeof s.requireRationale === 'boolean' ? s.requireRationale : d.requireRationale,
    rationaleAttribute:
      typeof s.rationaleAttribute === 'string' && /^[\w.-]{1,60}$/.test(s.rationaleAttribute)
        ? s.rationaleAttribute
        : d.rationaleAttribute,
    duplicateThreshold:
      typeof s.duplicateThreshold === 'number' && s.duplicateThreshold >= 0.5 && s.duplicateThreshold <= 1
        ? s.duplicateThreshold
        : d.duplicateThreshold,
    designWordLevels: Array.isArray(s.designWordLevels)
      ? s.designWordLevels.filter((x) => ['user', 'system', 'subsystem', 'other'].includes(x))
      : [...d.designWordLevels],
  };
}

export function ruleEnabled(settings, id) {
  return settings.rules?.[id]?.enabled !== false;
}
export function ruleSeverity(settings, id) {
  return settings.rules?.[id]?.severity || RULE_BY_ID.get(id)?.severity || 'minor';
}

// ---------------------------------------------------------------------------
//  Sozcuk listeleri (katlanmis bicimde: ı->i, ş->s, ğ->g, ü->u, ö->o, ç->c)
// ---------------------------------------------------------------------------
// TR kok + ek toleransi (kok ve ardindan harfler); EN tam sozcuk.
const AMBIG_TR = [
  'uygun',
  'yeterli',
  'yeterince',
  'hizli',
  'yavas',
  'kullanici dostu',
  'mumkun oldugunca',
  'kolay',
  'kolayca',
  'esnek',
  'verimli',
  'etkin',
  'etkili',
  'makul',
  'optimum',
  'optimal',
  'gerektigi kadar',
  'cok',
  'az',
  'buyuk olcude',
  'genellikle',
  'normal',
  'vb',
  'vs',
  'gibi',
  'bazi',
  'cesitli',
  'ilgili',
  'guvenilir',
  'saglam',
  'modern',
  'iyi',
  'kabul edilebilir',
];
const AMBIG_EN = [
  'appropriate',
  'adequate',
  'adequately',
  'sufficient',
  'sufficiently',
  'fast',
  'quick',
  'quickly',
  'slow',
  'user friendly',
  'user-friendly',
  'easy',
  'easily',
  'flexible',
  'efficient',
  'efficiently',
  'effective',
  'reasonable',
  'optimal',
  'optimum',
  'as much as possible',
  'many',
  'few',
  'some',
  'various',
  'etc',
  'and so on',
  'robust',
  'reliable',
  'state of the art',
  'acceptable',
  'normal',
  'typically',
  'usually',
  'good',
  'significant',
];
// TR'de kok eslemesine uygun olmayan (cok kisa/genel) sozcukler tam sozcuk aranir.
// "saglam" kökü "sağlamalıdır" (sağla-) fiiliyle çakışır: yalnız tam sözcük (sağlam) aranır.
const AMBIG_TR_EXACT = new Set(['cok', 'az', 'vb', 'vs', 'gibi', 'iyi', 'normal', 'bazi', 'saglam']);
const TBD_RE =
  /(?<![\p{L}\p{N}_])(tbd|tbc|tbr|tba|belirlenecek(tir)?|netlestirilecek(tir)?|kararlastirilacak(tir)?)(?![\p{L}\p{N}_])/gu;
const ABSOLUTE_TR = [
  'her zaman',
  'asla',
  'hicbir zaman',
  'hicbir kosulda',
  'tamamen',
  'kesinlikle',
  'butun',
  'tum',
  'hepsi',
];
const ABSOLUTE_EN = ['always', 'never', 'all', 'every', 'completely', 'totally', 'under no circumstances', 'any'];
const ABSOLUTE_PCT = /(?<![\p{L}\p{N}_.,])(%\s?100|100\s?%)(?![\p{N}])/gu;
const ESCAPE_TR = [
  'gerekirse',
  'gerektiginde',
  'uygun goruldugunde',
  'mumkunse',
  'ihtiyac halinde',
  'ihtiyac duyuldugunda',
  'aksi belirtilmedikce',
  'olabildigince',
];
const ESCAPE_EN = [
  'if possible',
  'if necessary',
  'if needed',
  'as appropriate',
  'where applicable',
  'where possible',
  'as far as possible',
  'as required',
  'unless otherwise',
  'but not limited to',
];
const DESIGN_TR = [
  'veritabani',
  'tablo',
  'sinif',
  'fonksiyon',
  'modul',
  'buton',
  'dugme',
  'menu',
  'acilir liste',
  'algoritma',
  'sql',
  'java',
  'python',
  'xml',
  'json',
  'iplik',
  'yazmac',
  'onbellek',
];
const DESIGN_EN = [
  'database',
  'table',
  'class',
  'function',
  'module',
  'button',
  'drop-down',
  'dropdown',
  'menu',
  'algorithm',
  'sql',
  'java',
  'python',
  'xml',
  'json',
  'thread',
  'register',
  'cache',
];
const WB = '(?<![\\p{L}\\p{N}_])';
const WE = '(?![\\p{L}\\p{N}_])';
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const phraseRe = (words, { stem = false, exact = new Set() } = {}) => {
  if (!words.length) return null;
  const parts = words
    .map((w) => fold(w).trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((w) => {
      const body = escRe(w).replace(/\s+/g, '\\s+');
      return stem && !exact.has(w) ? `${body}\\p{L}{0,8}` : body;
    });
  return new RegExp(`${WB}(?:${parts.join('|')})${WE}`, 'gu');
};

/**
 * "en az 20 port", "en çok 5 kullanıcı": "az"/"çok" burada belirsiz bir nicelik değil, ölçülebilir bir SINIR
 * ifadesinin parçasıdır (üstelik sayı izler). Bu eşleşmeler belirsiz sayılmaz; yalın "az sayıda", "çok hızlı" sayılır.
 */
// Fix 18: yalnız "en" değil; asgari / azami / en fazla / en çok / en az / minimum / maksimum ve
// at least / at most / no more than / no less than de sınır ifadesidir (katlanmış ASCII metinde aranır).
const BOUND_TR =
  /(?:^|[^\p{L}\p{N}_])(?:en|en\s+(?:az|cok|fazla)|asgari|azami|minimum|maksimum|maximum|at\s+least|at\s+most|no\s+more\s+than|no\s+less\s+than)\s+$/u;
function isBoundPhrase(folded, m) {
  const word = m[0].trim();
  if (word !== 'az' && word !== 'cok') return false;
  return BOUND_TR.test(folded.slice(Math.max(0, m.index - 24), m.index));
}

const RE = {
  ambigTr: phraseRe(AMBIG_TR, { stem: true, exact: AMBIG_TR_EXACT }),
  ambigEn: phraseRe(AMBIG_EN),
  absTr: phraseRe(ABSOLUTE_TR),
  absEn: phraseRe(ABSOLUTE_EN),
  escTr: phraseRe(ESCAPE_TR),
  escEn: phraseRe(ESCAPE_EN),
  designTr: phraseRe(DESIGN_TR, { stem: true, exact: new Set(['sql', 'java', 'xml', 'json']) }),
  designEn: phraseRe(DESIGN_EN),
  // Zorunluluk (katlanmis): -mali/-meli(dir), -mamali/-memeli (olumsuz), -acak/-ecek(tir).
  oblMeli: new RegExp(`${WB}\\p{L}{2,}(?:m[ae]li)(?:d[iu]r|y?di|ydi)?(?:ler)?${WE}`, 'gu'),
  oblEcek: new RegExp(`${WB}\\p{L}{2,}(?:acak|ecek)(?:t[iu]r|d[iu]r|lar|ler|lardir|lerdir)?${WE}`, 'gu'),
  oblWord: new RegExp(`${WB}(?:zorunludur|gereklidir|gerekmektedir|gerekir|sart(?:tir|dir))${WE}`, 'gu'),
  shall: /(?<![\p{L}])(shall|must|should|will|is required to|are required to)(?![\p{L}])/gu,
  shallNot: /(?<![\p{L}])(shall not|must not|will not|should not|shall never|must never|cannot)(?![\p{L}])/gu,
  andOr: /(?<![\p{L}])(ve\s*\/\s*veya|and\s*\/\s*or)(?![\p{L}])/gu,
  passiveEn: /(?<![\p{L}])(shall|must|should|will)\s+be\s+(\p{L}+(?:ed|en))(?![\p{L}])/gu,
  pronounEn: /(?<![\p{L}])(it|this|they|these|those|them)\s+(shall|must|should|will)(?![\p{L}])/gu,
  pronounTr: new RegExp(`${WB}(?:bunun|bunu|buna|bunda|onun|onu|ona|onda|bunlar|onlar|sunun|sunu)${WE}`, 'gu'),
  pronounTrStart: /(?:^|[.!?]\s+)((?:bu|o|su)\s*,)/gu,
  abbrev: /(?<![\p{L}\p{N}_-])([A-ZÇĞİÖŞÜ]{2,6}s?)(?![\p{L}\p{N}_-])/gu,
};

// Eylemi yapanı sorabilmek için hem bir edilgenlik eki hem de sözlükte
// karşılığı olan bir fiil kökü gerekir. Salt "il"/"in" yeterli değildir.
function passivePredicate(word) {
  const stem = word.replace(/m[ae]li(?:dir|ydi|di)?(?:ler)?$/, '');
  // Önce yeterlik yapısını ayır: yap-abil-, ölç-ül-ebil-, başla-yabil-.
  const base = stem.replace(/y?[ae]bil$/, '');
  if (!base || base === 'bil' || base === 'gel') return false;
  // "katılmak", "dokunmak" vb. sözlükte bağımsız eylemlerdir.
  if (hasVerbRoot(base) && base !== 'silin') return false;
  if (/[iu]l$/.test(base)) return hasVerbRoot(base.slice(0, -2));
  if (/l[iu]n$/.test(base)) return hasVerbRoot(base.slice(0, -2));
  return /[aeiou]n$/.test(base) && hasVerbRoot(base.slice(0, -1));
}

// Geniş zamanlı bir fiile benzeyen adlar ("değer", "karar"). Katlanmış yazılır.
const aoristNouns = new Set(
  (
    'deger karar sinir satir yer eser ayar kusur emir bakir agir sagir yarar benzer seker donor teker katir ' +
    'ister veriler numaralar'
  ).split(' '),
);

// Sözlükte yalın kökler var. Yeterlik, edilgenlik ve ettirgenlik ekleri ayrılarak aranır.
function isVerbStem(stem) {
  const base = fold(stem).replace(/y?[ae]bil$/, '');
  return [base, base.replace(/(?:[iu]l|l?[iu]n)$/, ''), base.replace(/n$/, '')]
    .flatMap((s) => [s, s.replace(/(?:(?<=[aeioulr])t|[dt][iu]r)$/, '')])
    .some((root) => root.length > 1 && hasVerbRoot(root));
}

// "Sistem ekranı gösterir." -> { from: 'gösterir', to: 'göstermelidir' }. Fiil olduğu
// sözlükten anlaşılmazsa örnek verilmez, "açıktır" ve "değer" bu yüzden elenir.
function obligationExample(sentence) {
  const [, from, mark] = /(\p{L}+)\s*([.!;]?)\s*$/u.exec(sentence ?? '') ?? [];
  const word = from?.toLocaleLowerCase('tr') ?? '';
  if (!word.endsWith('r') || aoristNouns.has(fold(word))) return null;
  // Noktasız "Genel ayarlar" bir başlıktır, "ayarlamak" fiili değildir.
  if (/l[ae]r$/.test(word) && !mark) return null;
  let stem = [word.slice(0, -1), word.replace(/[aeıioöuü]r$/, '')].find((s) => s !== word && isVerbStem(s));
  if (!stem) return null;
  // Yumuşayan kök: eder -> et, kaydeder -> kaydet, gider -> git.
  if (stem.endsWith('d') && hasVerbRoot(fold(stem.slice(0, -1) + 't'))) stem = stem.slice(0, -1) + 't';
  const vowel = stem.match(/[aeıioöuü]/g)?.at(-1);
  return vowel ? { from, to: stem + ('aıou'.includes(vowel) ? 'malıdır' : 'melidir') } : null;
}

// -acak/-ecek bir yüklem, sıfat-fiil veya isim olabilir. Bütün kip kuralları
// aynı adayları kullansın ki elenen bir isim başka bir uyarıyı tetiklemesin.
function turkishObligations(sentence) {
  const candidates = [];
  for (const [re, form] of [
    [RE.oblMeli, 'meli'],
    [RE.oblEcek, 'ecek'],
    [RE.oblWord, 'word'],
  ]) {
    for (const m of matchesOf(re, sentence)) {
      const word = m[0];
      const negative = /(?:mamali|memeli|mayacak|meyecek)(?:dir|tir|lar|ler|lardir|lerdir)?$/.test(word);
      candidates.push({ i: m.index, len: word.length, form, negative, word });
    }
  }
  candidates.sort((a, b) => a.i - b.i);
  return candidates.filter(({ i, len, form, word }, index) => {
    if (form === 'word' || /(?:tir|dir)$/.test(word)) return true;
    const tail = sentence.slice(i + len, i + len + 80);
    const next = /^\s+(\p{L}+)/u.exec(tail)?.[1];
    const boundary = /^(?:ve|veya|ya|yahut|ancak|fakat|ama|ayrica|ardindan|sonra|ise|hem|de|da|ki|cunku|aksi|bunun)$/;
    const beforeNoun = next && !boundary.test(next);
    if (form === 'meli') {
      if (beforeNoun && hasNominalReading(word)) return false;
      // "kademeli ısıtma", "gecikmeli yanıt" gibi sıfatları ayırt et.
      return !(
        beforeNoun &&
        /^(?:kademeli|gecikmeli|korumali|asamali|ayarlamali|tekrarlamali|sogutmali|sifrelemeli|beslemeli|katlamali)$/.test(
          word,
        )
      );
    }
    const noun = hasNominalReading(word);
    if (noun) {
      const prev = sentence.slice(Math.max(0, i - 48), i);
      if (
        beforeNoun ||
        /^\s*[(]/.test(tail) ||
        /(?:^|\s)(?:bir|iki|uc|dort|bes|alti|yedi|sekiz|dokuz|on|her|tum|adet|farkli|sicak|soguk|\d+)\s+$/.test(prev)
      )
        return false;
      if (next === 've' && hasNominalReading(tail.trim().split(/\s+/, 2)[1] || '')) return false;
    }
    // "Kullanılacak sensör veriyi ölçmelidir" tek yüklem içerir.
    // "Sistem ölçecek ve kaydedecektir" iki yüklem içerir.
    return !(beforeNoun && index + 1 < candidates.length);
  });
}

const TR_HINT =
  /[çğıöşüÇĞİÖŞÜ]|(?<![\p{L}])(ve|bir|icin|için|ile|olarak|olan|sistem|tarafindan|tarafından|gore|göre)(?![\p{L}])/giu;
const EN_HINT = /(?<![\p{L}])(the|and|shall|of|to|with|system|must|be|when|while)(?![\p{L}])/giu;

/** Dil sezgisi: 'tr' | 'en'. */
export function detectLanguage(text) {
  const s = String(text ?? '');
  const tr = (s.match(TR_HINT) || []).length;
  const en = (s.match(EN_HINT) || []).length;
  return en > tr ? 'en' : 'tr';
}

/** Cumlelere boler (ondalik sayi ve kisaltma noktasi bolmez). Konumlu. */
export function splitSentences(text) {
  const s = String(text ?? '');
  const out = [];
  let start = 0;
  const abbr = /(?:^|\s)(?:vb|vs|örn|orn|bkz|e\.g|i\.e|etc|no|madde|şek|sek|tab)\.$/i;
  for (const m of s.matchAll(/[.!?;\n]+/g)) {
    const end = m.index + m[0].length;
    if (m[0] === '.' && end < s.length) {
      if (/\d/.test(s[m.index - 1]) && /\d/.test(s[end])) continue;
      if (abbr.test(s.slice(Math.max(start, end - 12), end))) continue;
      if (/^(?:e\.g|i\.e)\./i.test(s.slice(m.index - 1, end + 2))) continue;
    }
    const part = s.slice(start, end);
    if (part.trim()) out.push({ text: part, start, end });
    start = end;
  }
  if (s.slice(start).trim()) out.push({ text: s.slice(start), start, end: s.length });
  return out;
}

const requirementOnly = new Set([
  'QA-NO-OBLIGATION',
  'QA-MULTIPLE',
  'QA-MIXED-OBLIGATION',
  'QA-CONVENTION',
  'QA-NEGATIVE',
  'QA-PASSIVE',
  'QA-EARS',
  'QA-DESIGN',
  'QA-TOLERANCE',
]);
const wordCount = (s) => (String(s).match(/[\p{L}\p{N}]+/gu) || []).length;

/** Muafiyet anahtari: isaretli parcanin katlanmis + bosluk daraltilmis metni (kisa ozet). */
export function spanKeyOf(ruleId, excerpt) {
  const norm = fold(excerpt).replace(/\s+/g, ' ').trim().slice(0, 200);
  let h = 2166136261;
  const s = `${ruleId}|${norm}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${ruleId}:${(h >>> 0).toString(36)}`;
}

// ---------------------------------------------------------------------------
//  EARS
// ---------------------------------------------------------------------------
/** EARS kalibi: ubiquitous | event | state | unwanted | optional | complex | none. */
export function classifyEars(text, language) {
  const f = fold(text).trim();
  if (language === 'en') {
    const when = /^when\b/.test(f);
    const whilee = /^(while|during)\b/.test(f);
    const iff = /^if\b[\s\S]*\bthen\b/.test(f) || /^if\b/.test(f);
    const where = /^where\b/.test(f);
    const kinds = [when && 'event', whilee && 'state', iff && 'unwanted', where && 'optional'].filter(Boolean);
    const midTrigger = !kinds.length && /,?\s\b(when|while|if|where)\b/.test(f) && /\bshall\b/.test(f);
    if (kinds.length > 1) return { pattern: 'complex', midTrigger: false };
    if (kinds.length === 1) return { pattern: kinds[0], midTrigger: false };
    return { pattern: midTrigger ? 'none' : 'ubiquitous', midTrigger };
  }
  const event = /(d[iu]g[iu]nda|t[iu]g[iu]nda|olunca|\p{L}+(inca|ince|unca|unce)\b|aninda|oldugunda)/u.test(f);
  const state = /(\biken\b|\p{L}+yken\b|oldugu surece|surece\b|durumundayken)/u.test(f);
  const unwanted = /^eger\b|\bdurumunda\b|\bhalinde\b|\p{L}+(sa|se)\s*,/u.test(f);
  const optional = /(bulundugunda|bulunan\b|iceren\b|varsa\b|donatilmissa)/u.test(f);
  const kinds = [event && 'event', state && 'state', unwanted && 'unwanted', optional && 'optional'].filter(Boolean);
  if (kinds.length > 1) return { pattern: 'complex', midTrigger: false };
  if (kinds.length === 1) return { pattern: kinds[0], midTrigger: false };
  return { pattern: 'ubiquitous', midTrigger: false };
}

// ---------------------------------------------------------------------------
//  Cozumleyici
// ---------------------------------------------------------------------------
function makeFinding(settings, lang, ruleId, plain, start, end, extra = {}) {
  const r = RULE_BY_ID.get(ruleId);
  const excerpt = plain.slice(Math.max(0, start), Math.max(start, end)).trim() || plain.slice(0, 80);
  return {
    ruleId,
    severity: ruleSeverity(settings, ruleId),
    message: (extra.message || r.explanation)[lang] || r.explanation.tr,
    suggestion: (extra.suggestion || r.suggestion)[lang] || r.suggestion.tr,
    start,
    end,
    excerpt: excerpt.slice(0, 200),
    spanKey: spanKeyOf(ruleId, extra.keyText ?? excerpt),
    ...(extra.data ? { data: extra.data } : {}),
  };
}

function matchesOf(re, s) {
  if (!re) return [];
  re.lastIndex = 0;
  return [...s.matchAll(re)];
}

/**
 * Tek metin. opts: { settings, level ('user'|'system'|'subsystem'|'other'), glossary: [{term}], language? }
 * Metin HTML ise once duz metne cevrilir (tablolar dahil). DB yazmaz; hizlidir.
 */
export function analyzeText(input, opts = {}) {
  const settings = opts.settings ? normalizeQualitySettings(opts.settings) : normalizeQualitySettings({});
  const plain = /<[a-z!/]/i.test(String(input ?? '')) ? richPlainText(input) : String(input ?? '');
  const folded = fold(plain);
  const lang =
    opts.language && opts.language !== 'auto'
      ? opts.language
      : settings.language !== 'auto'
        ? settings.language
        : detectLanguage(plain);
  const findings = [];
  const isTest = opts.kind === 'testcase';
  const on = (id) => settings.enabled && !(isTest && requirementOnly.has(id)) && ruleEnabled(settings, id);
  const add = (id, start, end, extra) => findings.push(makeFinding(settings, lang, id, plain, start, end, extra));
  const sentences = splitSentences(plain).filter((s) => s.text.trim());
  const stats = { words: wordCount(plain), sentences: sentences.length, language: lang };
  if (!plain.trim()) return { language: lang, findings, ears: null, score: qualityScore(findings), stats, plain };

  // Belirsiz ifade (+ proje sozcukleri)
  if (on('QA-AMBIGUOUS')) {
    const custom = phraseRe(settings.ambiguityWords[lang] || [], { stem: lang === 'tr' });
    const base = lang === 'en' ? RE.ambigEn : RE.ambigTr;
    for (const re of [base, custom])
      for (const m of matchesOf(re, folded)) {
        if (isBoundPhrase(folded, m)) continue;
        add('QA-AMBIGUOUS', m.index, m.index + m[0].length);
      }
  }
  if (on('QA-TBD')) for (const m of matchesOf(TBD_RE, folded)) add('QA-TBD', m.index, m.index + m[0].length);
  if (on('QA-ABSOLUTE')) {
    for (const m of matchesOf(lang === 'en' ? RE.absEn : RE.absTr, folded))
      add('QA-ABSOLUTE', m.index, m.index + m[0].length);
    for (const m of matchesOf(ABSOLUTE_PCT, folded)) add('QA-ABSOLUTE', m.index, m.index + m[0].length);
  }
  if (on('QA-ESCAPE'))
    for (const m of matchesOf(lang === 'en' ? RE.escEn : RE.escTr, folded))
      add('QA-ESCAPE', m.index, m.index + m[0].length);
  if (on('QA-AND-OR')) for (const m of matchesOf(RE.andOr, folded)) add('QA-AND-OR', m.index, m.index + m[0].length);
  if (on('QA-DESIGN') && opts.level && settings.designWordLevels.includes(opts.level))
    for (const m of matchesOf(lang === 'en' ? RE.designEn : RE.designTr, folded))
      add('QA-DESIGN', m.index, m.index + m[0].length);

  // Zorunluluk kipi: cumle bazinda
  const oblForms = new Set();
  let anyObligation = false;
  for (const s of sentences) {
    const fs = folded.slice(s.start, s.end);
    if (on('QA-REFERENCE'))
      for (const m of vagueReferences(fs)) add('QA-REFERENCE', s.start + m.index, s.start + m.index + m[0].length);
    let obl;
    if (isTest) obl = [];
    else if (lang === 'en') {
      obl = matchesOf(RE.shall, fs).map((m) => ({ i: m.index, len: m[0].length, form: m[1] }));
      for (const o of obl) oblForms.add(o.form.startsWith('is ') || o.form.startsWith('are ') ? 'must' : o.form);
    } else {
      obl = turkishObligations(fs);
      for (const o of obl) {
        if (o.form === 'word') continue;
        oblForms.add(o.form);
        const start = s.start + o.i;
        if (o.negative && on('QA-NEGATIVE')) add('QA-NEGATIVE', start, start + o.len);
        if (on('QA-PASSIVE') && o.form === 'meli' && !fs.includes('tarafindan') && passivePredicate(o.word)) {
          const verb = plain.slice(start, start + o.len);
          add('QA-PASSIVE', start, start + o.len, {
            message: { tr: '“' + verb + '” işini kim ya da hangi sistem yapacak?' },
          });
        }
        const expected = settings.obligationConvention.tr;
        if (on('QA-CONVENTION') && expected !== 'any' && expected !== o.form)
          add('QA-CONVENTION', start, start + o.len, { data: { expected } });
      }
    }
    if (obl.length) anyObligation = true;
    if (on('QA-MULTIPLE') && obl.length > 1) {
      const first = obl[0];
      const last = obl[obl.length - 1];
      const verbs = obl
        .slice(0, 4)
        .map((o) => '“' + s.text.slice(o.i, o.i + o.len).slice(0, 48) + '”')
        .join(', ');
      add('QA-MULTIPLE', s.start + first.i, s.start + last.i + last.len, {
        keyText: fs.trim(),
        message: {
          tr: verbs + ' ifadeleri ayrı eylemler tarif ediyor olabilir.',
          en: 'These expressions may describe separate actions: ' + verbs + '.',
        },
        suggestion: {
          tr: 'Eylemler ayrı ayrı doğrulanabiliyorsa her birini ayrı bir gereksinim olarak yazın.',
          en: 'If the actions can be verified independently, write a requirement for each.',
        },
      });
    }
    if (on('QA-LENGTH') && wordCount(s.text) > settings.maxSentenceWords)
      add('QA-LENGTH', s.start, s.end, {
        keyText: fs.trim(),
        data: { words: wordCount(s.text), max: settings.maxSentenceWords },
      });
  }
  if (on('QA-NO-OBLIGATION') && !anyObligation) {
    const example =
      lang === 'tr' && settings.obligationConvention.tr !== 'ecek' ? obligationExample(sentences[0]?.text) : null;
    add('QA-NO-OBLIGATION', 0, Math.min(plain.length, 120), {
      keyText: '',
      ...(example && { suggestion: { tr: `Kuralsa “${example.from}” yerine “${example.to}” yazın.` } }),
    });
  }
  if (lang === 'en') {
    const usesShall = oblForms.has('shall');
    const others = [...oblForms].filter((f) => f !== 'shall' && f !== 'must');
    if (on('QA-MIXED-OBLIGATION') && (usesShall || oblForms.has('must')) && others.length)
      add('QA-MIXED-OBLIGATION', 0, 0, { keyText: [...oblForms].sort().join(',') });
    const conv = settings.obligationConvention.en;
    if (on('QA-CONVENTION') && conv !== 'any') {
      const bad = [...oblForms].filter((f) => f !== conv);
      for (const m of matchesOf(RE.shall, folded))
        if (bad.includes(m[1])) add('QA-CONVENTION', m.index, m.index + m[0].length, { data: { expected: conv } });
    }
  } else {
    if (on('QA-MIXED-OBLIGATION') && oblForms.has('meli') && oblForms.has('ecek'))
      add('QA-MIXED-OBLIGATION', 0, 0, { keyText: 'meli,ecek' });
  }
  if (lang === 'en' && on('QA-NEGATIVE'))
    for (const m of matchesOf(RE.shallNot, folded)) add('QA-NEGATIVE', m.index, m.index + m[0].length);
  if (on('QA-PASSIVE')) {
    if (lang === 'en') {
      for (const m of matchesOf(RE.passiveEn, folded)) {
        const sent = sentences.find((s) => m.index >= s.start && m.index < s.end);
        if (sent && /(?<![\p{L}])by(?![\p{L}])/u.test(folded.slice(sent.start, sent.end))) continue;
        add('QA-PASSIVE', m.index, m.index + m[0].length);
      }
    }
  }
  if (on('QA-PRONOUN')) {
    if (lang === 'en')
      for (const m of matchesOf(RE.pronounEn, folded)) add('QA-PRONOUN', m.index, m.index + m[1].length);
    else {
      for (const m of matchesOf(RE.pronounTr, folded)) add('QA-PRONOUN', m.index, m.index + m[0].length);
      for (const m of matchesOf(RE.pronounTrStart, folded)) {
        const i = m.index + m[0].indexOf(m[1]);
        add('QA-PRONOUN', i, i + m[1].length - 1);
      }
    }
  }
  // Sayi / birim / tolerans
  const measures =
    on('QA-BOUNDS') || on('QA-NUMBER-UNIT') || on('QA-TOLERANCE') || (on('QA-GLOSSARY') && Array.isArray(opts.glossary))
      ? measurementHints(plain, folded)
      : { out: [], spans: [] };
  for (const hint of measures.out) if (on(hint.id)) add(hint.id, hint.start, hint.end, hint.extra);
  // Tanimsiz kisaltma (sozluk)
  if (on('QA-GLOSSARY') && Array.isArray(opts.glossary)) {
    const known = new Set();
    for (const g of opts.glossary) {
      const t = String(g.term || '').trim();
      if (!t) continue;
      known.add(t.toUpperCase());
      for (const ab of t.match(/\(([A-ZÇĞİÖŞÜ]{2,8})\)/g) || []) known.add(ab.slice(1, -1));
      if (/^[A-ZÇĞİÖŞÜ0-9]{2,8}\b/.test(t)) known.add(t.split(/[\s(—-]/)[0]);
    }
    const ignore = new Set(['TBD', 'TBC', 'TBR', 'TBA', 'OK', 'ID', 'VE', 'VEYA', 'AND', 'OR', 'NOT']);
    const seen = new Set();
    let unitIndex = 0;
    for (const m of matchesOf(RE.abbrev, plain)) {
      while (unitIndex < measures.spans.length && measures.spans[unitIndex].end <= m.index) unitIndex++;
      if (measures.spans[unitIndex]?.start <= m.index && m.index + m[0].length <= measures.spans[unitIndex].end)
        continue;
      const ab = m[1].replace(/s$/, '');
      if (known.has(ab) || known.has(m[1]) || ignore.has(ab) || seen.has(ab)) continue;
      seen.add(ab);
      add('QA-GLOSSARY', m.index, m.index + m[1].length, { data: { abbreviation: ab } });
    }
  }
  // EARS
  let ears = null;
  if (settings.ears && !isTest) {
    const first = sentences[0]?.text || plain;
    const cls = classifyEars(first, lang);
    const conforming = anyObligation && cls.pattern !== 'none' && !findings.some((f) => f.ruleId === 'QA-MULTIPLE');
    ears = { pattern: cls.pattern, conforming };
    if (on('QA-EARS') && !conforming)
      add('QA-EARS', 0, Math.min(plain.length, 120), { keyText: '', data: { pattern: cls.pattern } });
  }
  findings.sort((a, b) => a.start - b.start || a.ruleId.localeCompare(b.ruleId));
  return { language: lang, findings: dedupe(findings), ears, score: qualityScore(findings), stats, plain };
}

function dedupe(findings) {
  const seen = new Set();
  return findings.filter((f) => {
    const k = `${f.ruleId}:${f.start}:${f.end}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function stepFindings(steps, settings, lang) {
  if (!settings.enabled) return [];
  return stepIssues(steps)
    .filter((issue) => ruleEnabled(settings, issue.ruleId))
    .map((issue) => {
      const { ruleId, field, step, key, excerpt } = issue;
      const rule = RULE_BY_ID.get(ruleId);
      const f = makeFinding(settings, lang, ruleId, '', 0, 0, {
        keyText: step + ' ' + field + ' ' + key,
        data: { step, field },
      });
      f.excerpt = excerpt.slice(0, 200);
      f.message = (lang === 'en' ? 'Step ' + step : step + '. adım') + ' · ' + rule.explanation[lang];
      return f;
    });
}

/** Oge: metin kurallari + oge kurallari. item: { description|body, title, plannedVerificationMethod, attributes } */
export function analyzeItem(item, opts = {}) {
  const settings = normalizeQualitySettings(opts.settings || {});
  const text = item.description ?? item.body ?? '';
  const res = analyzeText(text, { ...opts, settings });
  const lang = res.language;
  const on = (id) => settings.enabled && ruleEnabled(settings, id);
  const extra = [];
  if (on('QA-EMPTY') && res.plain.replace(/\s+/g, ' ').trim().length < Math.max(1, settings.minDescriptionChars))
    extra.push(makeFinding(settings, lang, 'QA-EMPTY', res.plain, 0, res.plain.length, { keyText: '' }));
  if (opts.kind === 'testcase') extra.push(...stepFindings(item.steps, settings, lang));
  if (opts.kind !== 'testcase' && opts.kind !== 'documentNode') {
    if (on('QA-NO-METHOD') && settings.requireVerificationMethod && !item.plannedVerificationMethod)
      extra.push(makeFinding(settings, lang, 'QA-NO-METHOD', res.plain, 0, 0, { keyText: '' }));
    const attrs = item.attributes && typeof item.attributes === 'object' ? item.attributes : {};
    const rv = attrs[settings.rationaleAttribute];
    if (on('QA-NO-RATIONALE') && settings.requireRationale && !(typeof rv === 'string' ? rv.trim() : rv))
      extra.push(makeFinding(settings, lang, 'QA-NO-RATIONALE', res.plain, 0, 0, { keyText: '' }));
  }
  // Bos metinde metin kurallari (zorunluluk yok vb.) gurultu olur.
  const findings = res.plain.trim() ? [...extra, ...res.findings] : extra;
  return { ...res, findings, score: qualityScore(findings) };
}

/** 0..100: 100 - agirliklar toplami (engelleyici 25, onemli 10, kucuk 4, bilgi 1). */
export function qualityScore(findings) {
  let p = 0;
  for (const f of findings || []) if (!f.waived) p += WEIGHT[f.severity] ?? 0;
  return Math.max(0, 100 - p);
}

/** TBD izleme listesi satirlari (QA-TBD bulgularindan). */
export function tbdEntries(findings) {
  return (findings || []).filter((f) => f.ruleId === 'QA-TBD').map((f) => ({ token: f.excerpt, start: f.start }));
}

// ---------------------------------------------------------------------------
//  Yakin kopya (kiremit + Jaccard; ters dizin, cok yaygin kiremit atlanir)
// ---------------------------------------------------------------------------
const STOP = new Set(
  (
    've veya ile bir bu su o icin olarak da de ki the a an and or of to in on for with by be is are shall must ' +
    'sistem system malidir melidir olmalidir'
  ).split(' '),
);
export function shinglesOf(text, k = 3) {
  const words = (fold(text).match(/[\p{L}\p{N}]+/gu) || []).filter((w) => !STOP.has(w));
  const out = new Set();
  if (words.length < k) {
    if (words.length) out.add(words.join(' '));
    return out;
  }
  for (let i = 0; i + k <= words.length; i++) out.add(words.slice(i, i + k).join(' '));
  return out;
}

/**
 * items: [{ id, text }] (duz metin). opts: { threshold=0.85, maxDf=60, maxPairs=5000 }
 * Donus: [{ a, b, similarity }] (benzerlige gore azalan).
 */
export function findDuplicates(items, opts = {}) {
  const threshold = opts.threshold ?? 0.85;
  const maxDf = opts.maxDf ?? 60;
  const maxPairs = opts.maxPairs ?? 5000;
  const sh = items.map((it) => shinglesOf(it.text));
  const index = new Map();
  sh.forEach((set, i) => {
    for (const s of set) {
      let l = index.get(s);
      if (!l) index.set(s, (l = []));
      l.push(i);
    }
  });
  const pairs = [];
  const counts = new Map();
  for (let i = 0; i < items.length; i++) {
    counts.clear();
    for (const s of sh[i]) {
      const l = index.get(s);
      if (l.length > maxDf) continue;
      for (const j of l) if (j > i) counts.set(j, (counts.get(j) || 0) + 1);
    }
    for (const j of counts.keys()) {
      const a = sh[i].size;
      const b = sh[j].size;
      // Jaccard ust siniri: min/max < esik ise hesaplama yok.
      if (Math.min(a, b) / Math.max(a, b) < threshold) continue;
      // Aday bulundu: kesisim TUM kiremitler uzerinden (yaygin olanlar dahil) kesin hesaplanir.
      const [small, big] = a <= b ? [sh[i], sh[j]] : [sh[j], sh[i]];
      let inter = 0;
      for (const x of small) if (big.has(x)) inter += 1;
      const sim = inter / (a + b - inter);
      if (sim >= threshold) pairs.push({ a: items[i].id, b: items[j].id, similarity: Math.round(sim * 1000) / 1000 });
    }
    if (pairs.length >= maxPairs * 2) break;
  }
  pairs.sort((x, y) => y.similarity - x.similarity);
  return pairs.slice(0, maxPairs);
}
