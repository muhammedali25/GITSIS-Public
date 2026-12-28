// Measurements are recognized, never converted. Keep source offsets in UTF-16 for the editor.
import { fold } from './textFold.js';

const symbols = new Set();
const prefixes = [
  '',
  'q',
  'r',
  'y',
  'z',
  'a',
  'f',
  'p',
  'n',
  'µ',
  'μ',
  'u',
  'm',
  'c',
  'd',
  'da',
  'h',
  'k',
  'M',
  'G',
  'T',
  'P',
  'E',
  'Z',
  'Y',
  'R',
  'Q',
];
for (const base of 's Hz V A W Wh Ah F H S Ω Pa N J C K T Wb lm lx cd Bq Gy Sv mol rad sr g m L l bit B b bps bit/s b/s B/s Bd VA var'.split(
  ' ',
)) {
  for (const prefix of prefixes) symbols.add(prefix + base);
}
const units = new Set(
  (
    'ms sn sec saniye saniyede dk dakika dakikada min saat hr hrs gun hafta ay yil ' +
    'pikosaniye nanosaniye mikrosaniye milisaniye pikosaniyede milisaniyede ' +
    'years year months month days day weeks week hours hour minutes minute seconds second times users items ' +
    'picoseconds nanoseconds microseconds milliseconds picosecond nanosecond microsecond millisecond ' +
    'derece deg santigrat kelvin bar mbar psi atm torr volt amper watt joule ohm ohms hertz gigahertz megahertz kilohertz ' +
    'metre santimetre milimetre kilometre kilometrede gram kilogram litre liter metre meter meters ' +
    'db dbm dbc dbi dbw dbuv dbfs dbhz dbspl ppm ppb ppt rms vrms vpp vac vdc kva mah wh kwh ' +
    'bit bits byte bytes kib mib gib tib pib kbit mbit gbit kbyte mbyte gbyte kbps mbps gbps tbps ksps msps gsps sps baud ' +
    'rpm fps ft in inch inches knot knots mph kmh kt kn mile miles yard yd oz lb lbf hp lux nit ' +
    'lt adet kez defa kere sayfa satir karakter piksel px pt kullanici ogrenci kisi eksen kanal channel channels sample samples ornek percent yuzde ' +
    'port paket baglanti donem cevrim cevrimde darbe darbe/s yil cores core cekirdek msps dev/dk tur/dk dev/dak km/sa km/saat istek/s m/sn m/s km/h ma/h'
  ).split(/\s+/),
);
for (const sym of symbols) units.add(fold(sym));
const suffix =
  /(?:['’ʼ]?(?:lik|luk|lar|ler|de|da|te|ta|den|dan|ten|tan|dir|dur|tir|tur|ye|ya|yi|yu|nin|nun|lerce|liktir|luktu|likte))$/u;
function tokenKnown(raw) {
  if (!raw) return false;
  if (symbols.has(raw)) return true;
  const word = fold(raw).replace(/[µμ]/g, 'u');
  if (units.has(word)) return true;
  const root = word.replace(suffix, '');
  return root !== word && units.has(root);
}
const exponent = '(?:[²³]|\\^[+−-]?\\d{1,2}|[23])?';
const token = "[\\p{L}µμΩ]{1,32}(?:[’'ʼ][\\p{L}]{1,10})?";
const unitPattern = new RegExp(
  '^([\\t \\u00a0\\u202f\\u2009\\u200b]*)(%|‰|°\\s?[cCfFkK]?|℃|℉|' +
    token +
    exponent +
    '(?:\\s*[·⋅*/]\\s*' +
    token +
    exponent +
    '){0,3})(?![\\p{L}\\p{N}_])',
  'u',
);
function unitAt(plain, offset) {
  const found = unitPattern.exec(plain.slice(offset, offset + 96));
  if (!found) return null;
  const raw = found[2];
  const parts = raw.split(/\s*[·⋅*/]\s*/u);
  const valid =
    /^[%‰°℃℉]/u.test(raw) ||
    tokenKnown(raw) ||
    parts.every((p) => tokenKnown(p.replace(/[²³]$|\^[+−-]?\d{1,2}$|[23]$/u, '')));
  if (!valid) return null;
  return { start: offset + found[1].length, end: offset + found[0].length, raw };
}

const number = /(?<![\p{L}\p{N}_.,/§#])(?:[+\-−]?(?:\d+(?:[.,]\d+)?(?:[eE][+\-−]?\d+)?))(?![\p{N}]|[.,]\d)/gu;
const ref =
  /(?:^|[^\p{L}\p{N}])(?:madde|bolum|section|rev|revizyon|version|surum|v|sayfa|page|tablo|table|sekil|figure|asama|phase|adim|step|faz|iso(?:\/iec)?|iec|ieee|en|rfc|mil-std|do|id|no|sira|paragraf|clause|ref|ek|figure|sira no)[.:#-]?\s*$/u;
const countBound =
  /(?:^|[^\p{L}])(?:en\s+(?:az|cok|fazla|dusuk|yuksek)|asgari|azami|minimum|maksimum|maximum|at\s+least|at\s+most|no\s+more\s+than|no\s+less\s+than)\s*$/u;
const boundary =
  /(?:[<>≤≥≈=]|±|\+\s*\/\s*[-−]|(?:^|[^\p{L}])(?:en\s+(?:az|fazla|cok|dusuk|yuksek|gec|erken)|asgari|azami|minimum|maksimum|maximum|min|maks|max|icinde|arasinda|arasi|altinda|ustunde|uzerinde|tolerans\p{L}*|as(?:ma|mi)\p{L}*|gecme\p{L}*|buyuk|kucuk|daha az|daha fazla|at least|at most|no more than|no less than|not exceed|within|between|below|above|less than|greater than|up to|kadar|exactly|tam olarak)(?![\p{L}]))/u;
const rangeSeparator = /^\s*(?:[-−–—…]|\.{2,3}|ile|ila|to|through|±|\+\s*\/\s*[-−]|x|×)\s*$/u;
const around = (s) => s.split(/(?:[;!?\n]|[.,](?!\d)|\s+(?:ama|ancak|but|whereas)\s+)/u);

// A dotted decimal is a time only in a clock context. Keep bare measurements like 12.30 visible.
const clockPrefix =
  /(?:^|[^\p{L}\p{N}_])(?:saat(?:leri)?|sabah|ogleyin|ogle(?:den\s+(?:once|sonra))?|ikindi|aksam|gece|mesai(?:\s+(?:saati|baslangici|bitimi))?|en\s+(?:gec|erken))(?:\s*:\s*|\s+)$/u;
const clockSuffix = /^\s*[’'ʼ]?[dt][ae]n\s+(?:sonra|once|itibaren)(?!\p{L})/u;
const clockValue = /^(?:[01]?\d|2[0-3])\.[0-5]\d$/u;
const clockRange = /^\s*(?:[-–—]|ile|ila)\s*$/u;

export function measurementHints(plain, folded) {
  const out = [],
    spans = [],
    tokens = [];
  let clockEnd = null;
  for (const match of folded.matchAll(number)) {
    const i = match.index,
      end = i + match[0].length;
    const prefix = folded.slice(Math.max(0, i - 48), i),
      tail = folded.slice(end, end + 64);
    const unit = unitAt(plain, end);
    const percentage = /%\s*$/u.test(prefix) || /(?:^|\s)yuzde\s+$/u.test(prefix);
    const followsClock = clockEnd !== null && clockRange.test(folded.slice(clockEnd, i));
    clockEnd = null;
    if (
      !unit &&
      !percentage &&
      (clockPrefix.test(prefix) || followsClock || clockSuffix.test(tail)) &&
      clockValue.test(match[0]) &&
      !/^[\p{L}\p{N}_]/u.test(tail)
    ) {
      clockEnd = end;
      continue;
    }
    if (unit) spans.push(unit);
    if (
      !unit &&
      !percentage &&
      (ref.test(prefix) ||
        /[\p{L}\d_]-$/u.test(prefix) ||
        /^\s*[:/]\d/u.test(tail) ||
        /\d:$/u.test(prefix) ||
        /^\s*[-–]\d{2}[-–]\d{2}/u.test(tail) ||
        (/^\s*(?:\d+[.)])\s/u.test(folded.slice(i, i + 12)) && /(?:^|\n)\s*$/u.test(prefix)))
    )
      continue;
    const n = Number(match[0].replace(',', '.').replace('−', '-'));
    if (!unit && Number.isInteger(n) && n >= 1900 && n <= 2100) continue;
    tokens.push({ i, end, n, prefix, tail, unit, percentage, text: plain.slice(i, end) });
  }
  for (let j = 0; j < tokens.length; j++) {
    const a = tokens[j],
      b = tokens[j + 1],
      prev = tokens[j - 1];
    const start = a.i,
      end = a.unit?.end ?? a.end;
    const connector = b ? folded.slice(end, b.i) : '';
    // Only compare adjacent limits for the same unit. "20 ms latency and
    // 10 ms jitter" or different unit prefixes are not a single interval.
    if (b && a.unit && b.unit && a.unit.raw === b.unit.raw && Number.isFinite(a.n) && Number.isFinite(b.n)) {
      const lowerFirst =
        /(?:^|\s)(?:en az|asgari|minimum|at least)\s*$/.test(a.prefix) &&
        /^\s*(?:ve|and|,)\s*(?:en fazla|en cok|azami|maksimum|maximum|at most)\s*$/.test(connector);
      const upperFirst =
        /(?:^|\s)(?:en fazla|en cok|azami|maksimum|maximum|at most)\s*$/.test(a.prefix) &&
        /^\s*(?:ve|and|,)\s*(?:en az|asgari|minimum|at least)\s*$/.test(connector);
      if ((lowerFirst && a.n > b.n) || (upperFirst && a.n < b.n)) {
        out.push({ id: 'QA-BOUNDS', start: a.i, end: b.unit.end });
        j++;
        continue;
      }
    }
    const paired =
      b &&
      (rangeSeparator.test(connector) ||
        (/^\s*$/u.test(connector) && /^[-−]/.test(b.text)) ||
        (/^\s*(?:ve|and)\s*$/u.test(connector) &&
          (/\bbetween\s*$/u.test(a.prefix) ||
            /^\s*(?:arasinda|arasi)\b/u.test(folded.slice(b.unit?.end ?? b.end, (b.unit?.end ?? b.end) + 20)))));
    if (paired && (b.unit || b.percentage || a.unit || a.percentage)) {
      j++;
      continue;
    }
    if (!a.unit && !a.percentage) {
      if (
        countBound.test(a.prefix) &&
        /^\s+\p{L}/u.test(a.tail) &&
        !/^\s+(?:olmali|olacak|olmalidir|shall|must|be|is|olmasi|olarak|olur)\b/u.test(a.tail)
      )
        continue;
      if (a.n >= 0 && a.n <= 10 && Number.isInteger(a.n) && /^\s+\p{L}/u.test(a.tail)) continue;
      const context = a.prefix + a.tail;
      const example = /gecikme|sure|time|delay|latency/u.test(context)
        ? 'ms'
        : /frekans|frequency|bant genisligi/u.test(context)
          ? 'Hz'
          : /sicaklik|temperature/u.test(context)
            ? '°C'
            : /gerilim|voltage/u.test(context)
              ? 'V'
              : null;
      out.push({
        id: 'QA-NUMBER-UNIT',
        start,
        end: a.end,
        extra: {
          keyText: a.text + a.tail.slice(0, 10),
          message: {
            tr: '“' + a.text + '” için birim veya sayım ifadesi tanınamadı.',
            en: 'No unit or count was recognized for “' + a.text + '”.',
          },
          suggestion: {
            tr: example
              ? 'Ölçüm birimini belirtin. Örneğin ' + a.text + ' ' + example + ' yazabilirsiniz.'
              : 'Ölçüyü birimiyle yazın. Bir sayım ise “' + a.text + ' adet” gibi açıkça belirtin.',
            en: example
              ? 'Specify the measurement unit, for example ' + a.text + ' ' + example + '.'
              : 'Add the measurement unit or make the count explicit.',
          },
        },
      });
      continue;
    }
    const left = around(folded.slice(Math.max(start - 50, prev?.unit?.end ?? prev?.end ?? 0), start)).at(-1);
    const right = around(folded.slice(end, Math.min(end + 48, b?.i ?? plain.length)))[0];
    if (!boundary.test(left) && !boundary.test(right)) {
      const value = plain.slice(start, end);
      out.push({
        id: 'QA-TOLERANCE',
        start,
        end,
        extra: {
          suggestion: {
            tr:
              '“' +
              value +
              '” bir üst sınırsa “en fazla”, alt sınırsa “en az” yazın. Hedef değerse kabul edilebilir sapmayı belirtin.',
            en:
              'Specify whether “' +
              value +
              '” is a maximum or minimum. For a target value, give its allowed deviation.',
          },
        },
      });
    }
  }
  return { out, spans };
}
