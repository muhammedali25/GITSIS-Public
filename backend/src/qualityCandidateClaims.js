import { fold } from './textFold.js';

const WORD = /[\p{L}\p{N}]+/gu;
const NUMBER_WITH_UNIT =
  /(?<![\p{L}\p{N}_.,/#-])([-+−]?\d{1,10}(?:[.,]\d{1,8})?)[ \t]*(%|[\p{L}][\p{L}/]{0,19})(?![\p{L}\p{N}_/])/gu;
const BOUND =
  /(?<lower>\b(?:at least|no less than|greater than|minimum|en az)\b|[≥>]=?)|(?<upper>\b(?:at most|up to|no more than|less than|maximum|en fazla|en cok|asmamali(?:dir)?)\b|[≤<]=?)/gu;
const METRIC_FILL = new Set('the a an is are be shall will must should olmalidir olacaktir olur bir'.split(' '));
const CONNECTOR = new Set('and of the for in ve ile icin'.split(' '));
const EN_WORD = /(?<![\p{L}\p{N}_])(?:shall|must|should|will)(?:\s+(not|never))?\s+(?=\p{L})/gu;
const TR_WORD =
  /(?<![\p{L}\p{N}_])(\p{L}{2,}?)(?:(ma|me)y?)?((?:acak|ecek)tir|(?:mali|meli)(?:dir)?)(?![\p{L}\p{N}_])/gu;
const ACRONYM_AT_END = /\(([\p{Lu}]{2,8})\)/gu;
const ACRONYM_AT_START = /(?<![\p{L}\p{N}_])([\p{Lu}]{2,8})\s*\(([^()\d]{3,96})\)/gu;

const units = new Map();
function unitsOf(dimension, factor, names) {
  for (const name of names.split(' ')) units.set(name, { dimension, factor });
}
unitsOf('duration', 1, 'ms millisecond milliseconds milisaniye');
unitsOf('duration', 1000, 's sec second seconds sn saniye');
unitsOf('duration', 60_000, 'min minute minutes dk dakika');
unitsOf('duration', 3_600_000, 'h hr hour hours saat');
unitsOf('duration', 86_400_000, 'd day days gun');
unitsOf('percentage', 1, '% percent yuzde');
unitsOf('count', 1, 'attempt attempts retry retries deneme tekrar');
unitsOf('size', 1, 'byte bytes bayt');
unitsOf('size', 1000, 'kb kilobyte kilobytes');
unitsOf('size', 1_000_000, 'mb megabyte megabytes');
unitsOf('size', 1_000_000_000, 'gb gigabyte gigabytes');
unitsOf('size', 1024, 'kib kibibyte kibibytes');
unitsOf('size', 1_048_576, 'mib mebibyte mebibytes');
unitsOf('size', 1_073_741_824, 'gib gibibyte gibibytes');

const exactUnits = new Map(
  Object.entries({ B: 1, b: 0.125, kB: 1000, KB: 1000, kb: 125, Mb: 125_000, Gb: 125_000_000 }).map(
    ([symbol, factor]) => [symbol, { dimension: 'size', factor }],
  ),
);
export const knownUnit = (symbol) => exactUnits.get(symbol) || units.get(fold(symbol));
const wordsOf = (text) => [...text.matchAll(WORD)];
const lexical = (text) => wordsOf(text).map((m) => m[0]);

function* sentences(text) {
  let start = 0;
  for (const mark of text.matchAll(/[.!?;\n]/gu)) {
    const i = mark.index;
    if (mark[0] === '.' && /\d/.test(text[i - 1] || '') && /\d/.test(text[i + 1] || '')) continue;
    if (i > start) yield { text: text.slice(start, i), start };
    start = i + 1;
  }
  if (start < text.length) yield { text: text.slice(start), start };
}

export function excerptAt(text, start, end) {
  const excerptStart = Math.max(0, start - 72);
  const excerptEnd = Math.min(text.length, end + 72);
  return {
    text: text.slice(excerptStart, excerptEnd),
    sourceStart: excerptStart,
    start: start - excerptStart,
    end: end - excerptStart,
  };
}

function magnitude(raw, normalized) {
  const matches = [...raw.matchAll(NUMBER_WITH_UNIT)].flatMap((m) => {
    const unit = knownUnit(m[2]);
    return unit ? [{ match: m, unit }] : [];
  });
  if (matches.length !== 1) return null;
  const { match, unit } = matches[0];
  const start = match.index;
  const end = start + match[0].length;
  const outside = `${normalized.slice(0, start)} ${normalized.slice(end)}`;
  const bounds = [...outside.matchAll(BOUND)];
  if (bounds.length > 1) return null;
  const relation = bounds.length ? (bounds[0].groups.lower ? 'lower' : 'upper') : 'exact';
  const measure = lexical(outside.replace(BOUND, ' '))
    .filter((word) => !METRIC_FILL.has(word))
    .join(' ');
  if (!measure || measure.length > 120 || !/\p{L}/u.test(measure)) return null;
  const value = Number(match[1].replace(',', '.').replace('−', '-'));
  return {
    rule: 'numeric',
    key: `${relation}:${measure}`,
    value: `${unit.dimension}:${value * unit.factor}`,
    data: { measure, relation, value, unit: match[2], dimension: unit.dimension, normalized: value * unit.factor },
    start,
    end,
  };
}

function polarity(normalized) {
  const en = [...normalized.matchAll(EN_WORD)];
  const tr = [...normalized.matchAll(TR_WORD)];
  if (en.length + tr.length !== 1) return null;
  const [match] = en.length ? en : tr;
  const start = match.index;
  const end = start + match[0].length;
  const stem = en.length ? '' : match[1];
  const value = (en.length ? match[1] : match[2]) ? 'negative' : 'positive';
  const wording = lexical(`${normalized.slice(0, start)} ${stem} ${normalized.slice(end)}`).join(' ');
  if (wording.length < 4 || wording.length > 180) return null;
  const language = en.length ? 'en' : 'tr';
  return { rule: 'polarity', key: `${language}:${wording}`, value, data: { polarity: value }, start, end };
}

function* expansions(text) {
  const matchesInitials = (phrase, key) => {
    const parts = lexical(fold(phrase)).filter((word) => !CONNECTOR.has(word));
    return parts.map((word) => word[0]).join('') === key;
  };
  const claim = (acronym, expansion, start, end) => ({
    rule: 'acronym',
    key: fold(acronym),
    value: lexical(fold(expansion)).join(' '),
    data: { acronym, expansion },
    start,
    end,
  });

  for (const m of text.matchAll(ACRONYM_AT_START)) {
    const phrase = m[2].trim();
    if (matchesInitials(phrase, fold(m[1]))) yield claim(m[1], phrase, m.index, m.index + m[0].length);
  }
  for (const m of text.matchAll(ACRONYM_AT_END)) {
    const key = fold(m[1]);
    const prefixStart = Math.max(0, m.index - 96);
    const prefix = text.slice(prefixStart, m.index).trimEnd();
    const parts = wordsOf(prefix);
    let remaining = key.length;
    let i = parts.length;
    while (i > 0 && remaining > 0) {
      i -= 1;
      if (!CONNECTOR.has(fold(parts[i][0]))) remaining -= 1;
    }
    if (remaining || !parts.length) continue;
    const phrase = prefix.slice(parts[i].index);
    if (!/^[\p{L}\p{N}\s-]+$/u.test(phrase) || !matchesInitials(phrase, key)) continue;
    yield claim(m[1], phrase, prefixStart + parts[i].index, m.index + m[0].length);
  }
}

export function claimsOf(text, { maxSentences, maxClaims }) {
  const claims = new Map();
  let seen = 0;
  for (const sentence of sentences(text)) {
    if (seen++ >= maxSentences) return { claims: [...claims.values()], truncated: true };
    const normalized = fold(sentence.text);
    for (const entry of [magnitude(sentence.text, normalized), polarity(normalized), ...expansions(sentence.text)]) {
      if (!entry) continue;
      const key = JSON.stringify([entry.rule, entry.key, entry.value]);
      if (claims.has(key)) continue;
      if (claims.size >= maxClaims) return { claims: [...claims.values()], truncated: true };
      const { start, end, ...rest } = entry;
      claims.set(key, { ...rest, excerpt: excerptAt(text, sentence.start + start, sentence.start + end) });
    }
  }
  return { claims: [...claims.values()], truncated: false };
}
