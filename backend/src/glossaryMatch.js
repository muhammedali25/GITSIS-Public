// ============================================================================
//  glossaryMatch.js — Asama 6 (IP-6.7): metinde sozluk terimi tanima (SAF).
//
//  Turkce cekim eki toleransi: terim katlanir (textFold.fold, search.js ile ayni
//  tablo; uzunluk korundugu icin konumlar ozgun metinle ortusur), son sozcuge
//  ek izni verilir (kok + en cok 12 harf; kesme isaretli ek "VAM'nin"), son
//  unsuz yumusamasi (p->b, t->d, k->g/ğ, ç->c) tolere edilir. Kisaltma (tamami
//  buyuk harf, 2-32) buyuk/kucuk harf duyarli ve yalniz kesmeli ek alir.
//  Kisa (< 4 harf) terimler ek almaz (yanlis pozitif).
//
//  matchTerms(text, terms) -> [{ termId, term, start, end, matched, kind: 'term'|'abbreviation' }]
//  abbreviationOf(term)    -> "Veri Analiz Modülü (VAM)" -> { abbreviation:'VAM', expansion:'Veri Analiz Modülü' }
//  undefinedCandidates(texts, terms, { minCount }) -> aday kisaltma / buyuk harfli sozcuk obekleri
// ============================================================================
import { fold } from './textFold.js';

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const WB = '(?<![\\p{L}\\p{N}_])';
const WE = '(?![\\p{L}\\p{N}_])';
const ABBR_RE = /^\p{Lu}[\p{Lu}0-9+._&/-]{1,31}$/u;

// Use the same identity for the document's dotted initials and the glossary's
// short form. Keep the spelling in both records as supplied by their authors.
export const abbreviationKey = (term) => term.trim().normalize('NFC').replaceAll('.', '').toLocaleUpperCase('tr');

/** "Veri Analiz Modülü (VAM)" -> { abbreviation, expansion }; "VAM" -> { abbreviation:'VAM', expansion:null }. */
export function abbreviationOf(term) {
  const t = String(term ?? '').trim();
  const m = /^(.*?)\s*\(([^()]+)\)$/u.exec(t);
  if (m && m[1].trim() && ABBR_RE.test(m[2])) return { abbreviation: m[2], expansion: m[1].trim() };
  if (ABBR_RE.test(t)) return { abbreviation: t, expansion: null };
  const m2 = /^([A-ZÇĞİÖŞÜ][A-ZÇĞİÖŞÜ0-9&/-]{1,7})\s*[-–—:]\s*(.+)$/u.exec(t);
  if (m2) return { abbreviation: m2[1], expansion: m2[2].trim() };
  return { abbreviation: null, expansion: t };
}

function softenAlt(last) {
  // Son unsuz yumusamasi (katlanmis bicim: ç->c, ğ->g zaten katlanir).
  return { p: '[pb]', t: '[td]', k: '[kg]', c: 'c', g: 'g' }[last] || escRe(last);
}

/** Terim (ifade kismi) icin katlanmis eslesme deseni. */
function phrasePattern(phrase) {
  const words = fold(phrase).match(/[\p{L}\p{N}]+/gu) || [];
  if (!words.length) return null;
  const parts = words.map((w, i) => {
    const isLast = i === words.length - 1;
    if (!isLast) return `${escRe(w)}\\p{L}{0,4}`; // ara sozcuk: kucuk ek toleransi
    if (w.length < 4) return `${escRe(w)}(?:'\\p{L}{1,6})?`;
    return `${escRe(w.slice(0, -1))}${softenAlt(w.slice(-1))}\\p{L}{0,12}(?:'\\p{L}{1,6})?`;
  });
  return `${WB}${parts.join('[\\s\\-]+')}${WE}`;
}

/** Terim listesini tek seferlik derlenmis eslestiricilere cevirir. */
export function compileTerms(terms) {
  const out = [];
  for (const t of terms || []) {
    const term = String(t.term ?? '').trim();
    if (!term) continue;
    const { abbreviation, expansion } = abbreviationOf(term);
    if (expansion) {
      const p = phrasePattern(expansion);
      if (p)
        out.push({
          termId: t.id ?? null,
          term,
          kind: 'term',
          re: new RegExp(p, 'gu'),
          folded: true,
          len: expansion.length,
        });
    }
    if (abbreviation) {
      const letters = abbreviation.replaceAll('.', '');
      const pattern = /^\p{Lu}{2,10}$/u.test(letters)
        ? '(?:' + letters + '|' + [...letters].join('\\.') + '\\.?)'
        : escRe(abbreviation);
      out.push({
        termId: t.id ?? null,
        term,
        kind: 'abbreviation',
        re: new RegExp(`(?<![\\p{L}\\p{N}_-])${pattern}(?:['’]\\p{L}{1,6})?(?![\\p{L}\\p{N}_-])`, 'gu'),
        folded: false,
        len: abbreviation.length,
      });
    }
  }
  // Uzun terim once (ic ice eslesmede uzun olan kazanir).
  return out.sort((a, b) => b.len - a.len);
}

/** Metindeki terim gecisleri (ortusen eslesmelerde uzun olan kalir). */
export function matchTerms(text, termsOrCompiled) {
  const s = String(text ?? '');
  if (!s.trim()) return [];
  const compiled = termsOrCompiled?.[0]?.re ? termsOrCompiled : compileTerms(termsOrCompiled);
  const f = fold(s);
  const taken = new Uint8Array(s.length);
  const out = [];
  for (const c of compiled) {
    c.re.lastIndex = 0;
    const hay = c.folded ? f : s;
    for (const m of hay.matchAll(c.re)) {
      const start = m.index;
      const end = start + m[0].length;
      let free = true;
      for (let i = start; i < end; i++)
        if (taken[i]) {
          free = false;
          break;
        }
      if (!free) continue;
      taken.fill(1, start, end);
      out.push({ termId: c.termId, term: c.term, kind: c.kind, start, end, matched: s.slice(start, end) });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

const STOP_CAPS = new Set([
  'TBD',
  'TBC',
  'TBR',
  'TBA',
  'OK',
  'ID',
  'NOT',
  'AND',
  'OR',
  'VE',
  'VEYA',
  'II',
  'III',
  'IV',
]);

/**
 * Sozlukte OLMAYAN ve en az minCount kez gecen adaylar:
 *  - kisaltmalar (2-8 buyuk harf),
 *  - cumle basi disinda buyuk harfle baslayan 2-4 sozcukluk obekler.
 * texts: [{ id, text }] (duz metin). Donus: [{ candidate, kind, count, items: [id...] (ilk 20) }]
 */
export function undefinedCandidates(texts, terms, { minCount = 3, limit = 200, singleAbbreviations = false } = {}) {
  const compiled = compileTerms(terms);
  const known = new Set();
  for (const t of terms || []) {
    const { abbreviation, expansion } = abbreviationOf(t.term);
    if (abbreviation) known.add(abbreviation);
    if (expansion) known.add(fold(expansion));
  }
  const counts = new Map();
  const bump = (key, kind, id) => {
    let e = counts.get(key);
    if (!e) counts.set(key, (e = { candidate: key, kind, count: 0, items: new Set() }));
    e.count += 1;
    if (e.items.size < 20) e.items.add(id);
  };
  for (const { id, text } of texts) {
    const s = String(text ?? '');
    const covered = matchTerms(s, compiled);
    const inTerm = (i) => covered.some((c) => i >= c.start && i < c.end);
    for (const m of s.matchAll(
      /(?<![\p{L}\p{N}_-])([A-ZÇĞİÖŞÜ][A-ZÇĞİÖŞÜ0-9]{1,7})(?:['’]\p{L}{1,6})?(?![\p{L}\p{N}_-])/gu,
    )) {
      const ab = m[1];
      if (known.has(ab) || STOP_CAPS.has(ab) || /^\d/.test(ab) || inTerm(m.index)) continue;
      bump(ab, 'abbreviation', id);
    }
    if (singleAbbreviations) continue;
    const phraseRe =
      /(?<=[\p{Ll}\p{N},;:)]\s+)((?:[A-ZÇĞİÖŞÜ][\p{Ll}]{2,}\s+){1,3}[A-ZÇĞİÖŞÜ][\p{Ll}]{2,})(?![\p{L}])/gu;
    for (const m of s.matchAll(phraseRe)) {
      const ph = m[1].replace(/\s+/g, ' ');
      if (known.has(fold(ph)) || inTerm(m.index)) continue;
      bump(ph, 'phrase', id);
    }
  }
  return [...counts.values()]
    .filter((e) => (singleAbbreviations ? e.count === 1 : e.count >= minCount))
    .sort((a, b) => b.count - a.count || a.candidate.localeCompare(b.candidate, 'tr'))
    .slice(0, limit)
    .map((e) => ({ ...e, items: [...e.items] }));
}

/** Sozcuk kokune dayali tanima icin SQL on suzgeci: terimin katlanmis ilk sozcugunun ilk 4 harfi. */
export function prefilterStem(term) {
  const { expansion, abbreviation } = abbreviationOf(term);
  const w = (fold(expansion || abbreviation || '').match(/[\p{L}\p{N}]+/u) || [''])[0];
  return w.slice(0, Math.max(2, Math.min(4, w.length)));
}

export { WB, WE };
