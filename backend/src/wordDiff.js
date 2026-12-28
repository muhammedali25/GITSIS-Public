// ============================================================================
//  wordDiff.js — Faz 2 (IP-2.4): kelime duzeyi fark (kirmizi cizgi).
//  Zengin metin (HTML) once duz metne cevrilir (blok sonlari satir sonu olur),
//  sonra kelime / bosluk / noktalama belirteclerine bolunur ve Myers O(ND)
//  algoritmasiyla karsilastirilir. Cikti, ardisik ayni tur parcalari
//  birlestirilmis islem listesidir:
//    [{ op: 'eq' | 'del' | 'ins', text: string }]
//  Iki deger de saklandigi icin fark her zaman yeniden hesaplanabilir.
// ============================================================================

import { richContentForm } from './richText.js';

const ENTITIES = { '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };

// Local ordinal per distinct diagram across BOTH sides. Neither the image bytes,
// the library id nor the editable source belongs in a text diff.
export function diagramComparison() {
  const numbers = new Map();
  return (html) => {
    const s = String(html ?? '');
    if (!s.includes('data-gitsis-diagram=')) return s;
    return s.replace(/<img\b[^<>]*>/gi, (tag) => {
      if (!/\sdata-gitsis-diagram="[A-Za-z0-9_-]+"/.test(tag)) return tag;
      const key = richContentForm(tag);
      if (!numbers.has(key)) numbers.set(key, numbers.size + 1);
      const alt = /\salt="([^"]*)"/.exec(tag)?.[1];
      return `[▧${numbers.get(key)}${alt ? ` ${alt}` : ''}]`;
    });
  };
}

/** Zengin metin -> duz metin (fark ve alinti icin). Duz metin girdisi aynen doner. */
export function htmlToText(html) {
  const s = String(html ?? '');
  if (!/[<&]/.test(s)) return s;
  return (
    s
      .replace(/<br\s*\/?>/gi, '\n')
      // Asama 6: tablo hucreleri " | " ile, satirlar satir sonuyla; baslik ve yatay cizgi satir.
      .replace(/<\/t[dh]>/gi, ' | ')
      .replace(/<hr\s*\/?>|<\/caption>/gi, '\n')
      .replace(/<\/(p|div|li|h[1-6]|tr|table|blockquote|pre)>/gi, '\n')
      .replace(/<[^>]*>/g, '')
      .replace(/&(nbsp|amp|lt|gt|quot|#39);/g, (m) => ENTITIES[m] ?? m)
      .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
      .replace(/[ \t]*\|[ \t]*\n/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  );
}

/** Kelime (harf/rakam dizisi), bosluk dizisi ya da tek isaret belirtecleri. */
export function tokenize(text) {
  return String(text ?? '').match(/[\p{L}\p{N}_]+|\s+|[^\s\p{L}\p{N}_]/gu) || [];
}

export const DIFF_TOKEN_LIMIT = 20000;
const MAX_EDIT_DISTANCE = 4000;

function push(out, op, text) {
  if (!text) return;
  const last = out[out.length - 1];
  if (last && last.op === op) last.text += text;
  else out.push({ op, text });
}

/** Myers diff (iki belirtec dizisi). Sinir asilirsa null. */
function myers(a, b) {
  const n = a.length;
  const m = b.length;
  const max = Math.min(n + m, MAX_EDIT_DISTANCE);
  const offset = max + 1;
  let v = new Int32Array(2 * max + 3);
  v.fill(-1);
  v[offset + 1] = 0;
  const trace = [];
  for (let d = 0; d <= max; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x;
      if (k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])) x = v[offset + k + 1];
      else x = v[offset + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) {
        trace.push(v.slice());
        return backtrack(trace, a, b, offset);
      }
    }
  }
  return null;
}

function backtrack(trace, a, b, offset) {
  const ops = [];
  let x = a.length;
  let y = b.length;
  for (let d = trace.length - 2; d >= 0; d--) {
    const v = trace[d];
    const k = x - y;
    let prevK;
    if (k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])) prevK = k + 1;
    else prevK = k - 1;
    const prevX = Math.max(0, v[offset + prevK]);
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      ops.push(['eq', a[x - 1]]);
      x--;
      y--;
    }
    if (d > 0) {
      if (x === prevX) ops.push(['ins', b[y - 1]]);
      else ops.push(['del', a[x - 1]]);
    }
    x = prevX;
    y = prevY;
  }
  while (x > 0 && y > 0) {
    ops.push(['eq', a[x - 1]]);
    x--;
    y--;
  }
  ops.reverse();
  return ops;
}

/** Ortak bas ve son kisim (hizli yol + Myers'in yukunu azaltir). */
function commonEdges(a, b) {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  return { start, endA, endB };
}

/** Iki deger dizisinin farki: [['eq' | 'del' | 'ins', deger], ...]. Sinir asilirsa null. */
export function sequenceDiff(a, b) {
  const { start, endA, endB } = commonEdges(a, b);
  if (endA - start + endB - start > DIFF_TOKEN_LIMIT) return null;
  const mid = myers(a.slice(start, endA), b.slice(start, endB));
  return mid && [...a.slice(0, start).map((t) => ['eq', t]), ...mid, ...a.slice(endA).map((t) => ['eq', t])];
}

/** Iki kelime listesinin benzerligi (Dice, 0 ile 1 arasi). */
export function dice(a, b) {
  if (!a.length || !b.length) return 0;
  const B = new Map();
  for (const w of b) B.set(w, (B.get(w) || 0) + 1);
  let common = 0;
  for (const w of a) {
    const n = B.get(w);
    if (n) {
      common += 1;
      B.set(w, n - 1);
    }
  }
  return (2 * common) / (a.length + b.length);
}

/**
 * Iki metnin (HTML olabilir) kelime duzeyi farki.
 * @returns {{ ops: Array<{op:'eq'|'del'|'ins', text:string}>, stats: {inserted:number, deleted:number, unchanged:number}, truncated: boolean }}
 */
export function wordDiff(before, after, { html = true } = {}) {
  const project = diagramComparison();
  const a = tokenize(html ? htmlToText(project(before)) : before);
  const b = tokenize(html ? htmlToText(project(after)) : after);
  const out = [];
  const { start, endA, endB } = commonEdges(a, b);
  push(out, 'eq', a.slice(0, start).join(''));
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  let truncated = false;
  let ops = null;
  if (midA.length + midB.length <= DIFF_TOKEN_LIMIT) ops = myers(midA, midB);
  if (!ops) {
    truncated = midA.length + midB.length > 0;
    ops = [...midA.map((t) => ['del', t]), ...midB.map((t) => ['ins', t])];
  }
  for (const [op, t] of ops) push(out, op, t);
  push(out, 'eq', a.slice(endA).join(''));
  const stats = { inserted: 0, deleted: 0, unchanged: 0 };
  for (const p of out) {
    const words = tokenize(p.text).filter((t) => /[\p{L}\p{N}]/u.test(t)).length;
    if (p.op === 'ins') stats.inserted += words;
    else if (p.op === 'del') stats.deleted += words;
    else stats.unchanged += words;
  }
  // Asama 6 (sozlesme 14 §2.6): ham deger degisti ama icerik bicimi ayni ->
  // yalniz bicimlendirme degisikligi (kirmizi cizgide ekleme/silme yoktur).
  const formattingOnly =
    html && String(before ?? '') !== String(after ?? '') && richContentForm(before) === richContentForm(after);
  return { ops: out, stats, truncated, formattingOnly };
}

/** Iki zengin metin arasinda ICERIK degisikligi var mi (bicim disi)? */
export function isContentChange(before, after) {
  return richContentForm(before) !== richContentForm(after);
}
