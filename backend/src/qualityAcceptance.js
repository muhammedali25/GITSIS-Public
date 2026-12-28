import { knownUnit } from './qualityCandidateClaims.js';
import { parseRichText, plainTextOf } from './richText.js';
import { fold } from './textFold.js';
import { tadVisibleText } from './tadRich.js';

// Compare a single, unambiguous acceptance criterion. Never infer a limit from
// setup values, actions, run results or the first number in a multi-metric test.
const quantity = /(?<![\p{L}\d_.,/])(%\s*)?([-−+]?\d+(?:[.,]\d+)?)\s*(%|°\s?[CF]|℃|℉|[\p{L}]+)?/u;
const prefixes = [
  [
    '≤',
    /(?:<=|≤|\b(?:within|up to|no more than|at most|not exceed|maximum|max|en fazla|en cok|en gec|azami|maksimum))\s*:?\s*$/,
  ],
  ['≥', /(?:>=|≥|\b(?:at least|no less than|minimum|min|en az|asgari))\s*:?\s*$/],
  ['<', /(?:<|\b(?:less than|under|below))\s*$/],
  ['>', /(?:>|\b(?:more than|greater than|over|above))\s*$/],
  ['=', /(?:=|\b(?:exactly|tam olarak))\s*$/],
];
const suffixes = [
  [
    '≤',
    /^(?:(?:veya|ya da) (?:altinda\w*|daha (?:az|kisa))|or less|icinde|icerisinde|asmama\w*|asmayacak\w*|asmaz|gecmeme\w*|gecmeyecek\w*|gecmez|(?:fazla|buyuk) olmama\w*)/,
  ],
  ['≥', /^(?:(?:veya|ya da) (?:ustunde\w*|uzerinde\w*|daha fazla)|or more|(?:az|kucuk) olmama\w*)/],
  ['<', /^(?:altinda\w*|(?:daha )?(?:az|kucuk)\b)/],
  ['>', /^(?:ustunde\w*|uzerinde\w*|(?:daha )?(?:fazla|buyuk)\b)/],
];
const uncertain =
  /[±≈~×<>=≤≥]|[+]\s*\/|\b(?:between|range|approximately|about|around|tolerance|arasi\w*|arali\w*|yaklasik|tolerans\w*|civar\w*|not|never|degil\w*|olmama\w*|unless|if|when|eger|sonra|after|before|boyunca|for|en az|en fazla|at least|at most|exceed\w*|minimum|maximum)\b/;
const extraUnits = new Map([
  ['°C', ['temperature', 1]],
  ['℃', ['temperature', 1]],
  ['°F', ['temperature', 5 / 9, -32]],
  ['℉', ['temperature', 5 / 9, -32]],
  ['V', ['voltage', 1]],
  ['mV', ['voltage', 0.001]],
  ['Hz', ['frequency', 1]],
  ['kHz', ['frequency', 1000]],
  ['MHz', ['frequency', 1e6]],
  ['GHz', ['frequency', 1e9]],
  ['ghz', ['frequency', 1e9]],
  ['mhz', ['frequency', 1e6]],
  ['khz', ['frequency', 1e3]],
  ['hz', ['frequency', 1]],
  ['ps', ['duration', 1e-9]],
  ['ns', ['duration', 1e-6]],
  ['µs', ['duration', 1e-3]],
  ['μs', ['duration', 1e-3]],
  ['us', ['duration', 1e-3]],
  ['Pa', ['pressure', 1]],
  ['kPa', ['pressure', 1000]],
  ['bar', ['pressure', 100000]],
  ['ml', ['volume', 1]],
  ['mL', ['volume', 1]],
  ['L', ['volume', 1000]],
]);

function unitOf(raw) {
  const extra = extraUnits.get(raw.replace(/\s/g, ''));
  if (extra) return { dimension: extra[0], factor: extra[1], offset: extra[2] ?? 0 };
  // Do not fold case-sensitive SI or storage symbols into unrelated units.
  if (/^[A-Za-z]{1,3}$/.test(raw) && !/^(?:ms|sn|sec|min|dk|hr|s|h|d|B|b|[kKMG]B|[kMG]b|[KMG]iB)$/.test(raw))
    return null;
  return knownUnit(raw);
}

function criterion(text) {
  const raw = text.trim().replace(/\s+/g, ' ');
  const m = quantity.exec(raw);
  if (!m || /\d/.test(raw.slice(0, m.index) + raw.slice(m.index + m[0].length))) return null;
  // Comma or dot followed by three digits may be a thousands separator.
  if (/^[-−+]?[1-9]\d{0,2}[.,]\d{3}$/.test(m[2])) return null;
  const token = m[1] ? '%' : m[3];
  if (!token) return null;
  const stem = unitOf(token) ? token : token.replace(/(?:den|dan|ten|tan|de|da|yi|yı|yu|yü|dir|dır|dur|dür)$/i, '');
  const unit = unitOf(stem);
  if (!unit) return null;
  const before = fold(raw.slice(0, m.index)).trim();
  const end = m[1] ? m.index + m[1].length + m[2].length : m.index + m[0].length;
  const after = fold(raw.slice(end))
    .replace(/^[’']?(?:den|dan|ten|tan|de|da|yi|yu)\b/, '')
    .trim();
  if (/^[/*²³]/.test(after)) return null;
  const prefix = prefixes.find(([, pattern]) => pattern.test(before));
  const suffix = suffixes.find(([, pattern]) => pattern.test(after));
  if (prefix && suffix && prefix[0] !== suffix[0]) return null;
  const left = prefix ? before.replace(prefix[1], '') : before;
  const right = suffix ? after.replace(suffix[1], '') : after;
  const context = left + ' ' + right;
  if (uncertain.test(context)) return null;
  const op = prefix?.[0] ?? suffix?.[0] ?? '=';
  const n = Number(m[2].replace(',', '.').replace('−', '-'));
  const value = (n + (unit.offset || 0)) * unit.factor;
  if (!Number.isFinite(value)) return null;
  const label = op + ' ' + raw.slice(m.index, end - (token.length - stem.length)).trim();
  return { op, value, dimension: unit.dimension, label, context };
}

// A common time unit alone cannot equate heating, brewing and response time.
// A bare expected result may inherit the metric of its verification link.
const metricWords = [
  /\b(?:demle\w*|brew\w*)/,
  /\b(?:isin\w*|heat\w*|warm\w*)/,
  /\b(?:yanit\w*|cevap\w*|respon\w*)/,
  /\b(?:gecik\w*|latency|delay)/,
  /\b(?:baslat\w*|acilis\w*|startup|boot\w*)/,
  /\b(?:kapan\w*|shutdown)/,
  /\b(?:bekleme\w*|wait\w*)/,
  /\b(?:zaman asimi|timeout)/,
  /\b(?:baglan\w*|connect\w*)/,
  /\b(?:jitter|titresim\w*)/,
  /\b(?:hata\w*|error\w*)/,
  /\b(?:basari\w*|success\w*)/,
  /\b(?:dogruluk\w*|accuracy)/,
  /\b(?:kullanilabilirlik\w*|availability)/,
];
function metrics(text) {
  return metricWords.filter((pattern) => pattern.test(text));
}

// A shared metric such as response time can still describe opposite channels.
// Check both titles as well, since the step may contain only a quantity.
const oppositeChannels = [
  [/\b(?:input|giris\w*)\b/, /\b(?:output|cikis\w*)\b/],
  [/\b(?:read|reading|okuma\w*)\b/, /\b(?:write|writing|yazma\w*)\b/],
  [/\b(?:download\w*|indirme\w*)\b/, /\b(?:upload\w*|yukleme\w*)\b/],
];

function sameMetric(req, test, reqTitle, testTitle) {
  if (req.dimension !== test.dimension) return false;
  const words = test.context.match(/\p{L}+/gu) || [];
  const generic =
    /^(?:the|a|is|be|shall|must|should|it|time|duration|elapsed|expected|result|completes?|completed|in|system|sistem|sure\w*|zaman|beklenen|sonuc|ol\w*|tamamlan\w*|dir|tir|dur|tur)$/;
  const subjects = words.filter((word) => !generic.test(word));
  const source = req.context + ' ' + fold(reqTitle);
  const target = test.context + ' ' + fold(testTitle);
  for (const [left, right] of oppositeChannels)
    if ((left.test(source) && right.test(target)) || (right.test(source) && left.test(target))) return false;
  const a = metrics(source);
  const b = metrics(target);
  if (a.length > 1 || b.length > 1) return false;
  if (b.length && a[0] !== b[0]) return false;
  if (b.length && metrics(test.context).length) return true;
  const reqWords = new Set(req.context.split(/\W+/));
  return subjects.every((word) => reqWords.has(word));
}

const upper = (op) => op === '<' || op === '≤';
const strict = (op) => op === '<' || op === '>';

function conflicts(req, test) {
  const delta = test.value - req.value;
  const cmp = Math.abs(delta) <= 1e-10 * Math.max(1, Math.abs(req.value), Math.abs(test.value)) ? 0 : Math.sign(delta);
  if (req.op === '=') {
    if (test.op === '=') return cmp !== 0;
    return (upper(test.op) ? cmp < 0 : cmp > 0) || (!cmp && strict(test.op));
  }
  const outside = upper(req.op) ? cmp > 0 : cmp < 0;
  if (test.op === '=') return outside || (!cmp && strict(req.op));
  // A stricter test is compatible. Opposite limits only conflict if disjoint.
  if (upper(req.op) === upper(test.op)) return outside || (!cmp && strict(req.op) && !strict(test.op));
  return outside || (!cmp && (strict(req.op) || strict(test.op)));
}

function requirementCriterion(row) {
  const parsed = parseRichText(row.description || '');
  return parsed.truncated ? null : criterion(plainTextOf(parsed));
}
function testCriteria(row) {
  if (!Array.isArray(row.steps)) return [];
  const steps = row.steps
    .map((s, i) => ({ text: tadVisibleText(s?.expected), step: i + 1 }))
    .filter(({ text }) => typeof text === 'string' && /\d/.test(text));
  return steps.flatMap(({ text, step }) => {
    const result = criterion(text);
    return result ? [{ ...result, step }] : [];
  });
}

export function acceptanceComparison() {
  const cache = new WeakMap();
  function read(row, extract) {
    if (!cache.has(row)) cache.set(row, extract(row));
    return cache.get(row);
  }
  return (requirement, testcase) => {
    const req = read(requirement, requirementCriterion);
    if (!req) return null;
    // A thermometry step must not hide a timing conflict in another step.
    // Two claims about the same measurement may be intermediate results.
    const matches = read(testcase, testCriteria).filter((test) =>
      sameMetric(req, test, requirement.title, testcase.title),
    );
    if (matches.length !== 1 || !conflicts(req, matches[0])) return null;
    const [test] = matches;
    return { required: req.label, expected: test.label, step: test.step };
  };
}
