// ============================================================================
//  wordDiff.js — İstemci tarafı kelime farkı (yalnız ÖNİZLEME: öneri düzenleyicisinde "kayda şu
//  yazılacak", yerinde düzenleyicinin değişiklik özeti, yapay zekâ önerisi). Kayıtlı farkı her
//  zaman SUNUCU hesaplar; biçim sunucununkiyle aynıdır:
//    { ops: [{ op: 'eq'|'del'|'ins', text }], stats: { inserted, deleted, unchanged }, truncated }
//  Belirteçler sunucuyla (backend/src/wordDiff.js) aynıdır: harf/rakam dizisi, boşluk dizisi ya da
//  TEK işaret. Böylece tek bir eklenen nokta da kendi işlemi olur ("bir nokta bile görünsün").
// ============================================================================
const MAX_TOKENS = 1500

/** Kelime (harf/rakam dizisi), boşluk dizisi ya da tek işaret belirteçleri. */
export function tokenize(text) {
  return String(text ?? '').match(/[\p{L}\p{N}_]+|\s+|[^\s\p{L}\p{N}_]/gu) || []
}

const isWord = (tok) => /[\p{L}\p{N}]/u.test(tok)

function merge(ops) {
  const out = []
  for (const o of ops) {
    if (!o.text) continue
    const last = out[out.length - 1]
    if (last && last.op === o.op) last.text += o.text
    else out.push({ ...o })
  }
  return out
}

/** Sözcük sayıları sunucudaki gibi: yalnız harf/rakam içeren belirteçler sayılır. */
function statsOf(ops) {
  const stats = { inserted: 0, deleted: 0, unchanged: 0 }
  for (const o of ops) {
    const n = tokenize(o.text).filter(isWord).length
    if (o.op === 'ins') stats.inserted += n
    else if (o.op === 'del') stats.deleted += n
    else stats.unchanged += n
  }
  return stats
}

export function wordDiff(before, after) {
  const a = tokenize(before)
  const b = tokenize(after)
  // Ortak baş ve son (hızlı yol; uzun metinde küçük değişiklik sınıra takılmaz).
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1
    endB -= 1
  }
  const head = a.slice(0, start).join('')
  const tail = a.slice(endA).join('')
  const midA = a.slice(start, endA)
  const midB = b.slice(start, endB)
  if (midA.length > MAX_TOKENS || midB.length > MAX_TOKENS) {
    const ops = merge([
      { op: 'eq', text: head },
      { op: 'del', text: midA.join('') },
      { op: 'ins', text: midB.join('') },
      { op: 'eq', text: tail },
    ])
    return { ops, truncated: true, stats: statsOf(ops) }
  }
  // En uzun ortak altdizi (DP) — yalnız değişen orta bölümde.
  const n = midA.length
  const m = midB.length
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1))
  for (let i = n - 1; i >= 0; i -= 1)
    for (let j = m - 1; j >= 0; j -= 1)
      dp[i][j] = midA[i] === midB[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  const ops = [{ op: 'eq', text: head }]
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (midA[i] === midB[j]) {
      ops.push({ op: 'eq', text: midA[i] })
      i += 1
      j += 1
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ op: 'del', text: midA[i] })
      i += 1
    } else {
      ops.push({ op: 'ins', text: midB[j] })
      j += 1
    }
  }
  while (i < n) ops.push({ op: 'del', text: midA[i++] })
  while (j < m) ops.push({ op: 'ins', text: midB[j++] })
  ops.push({ op: 'eq', text: tail })
  const merged = merge(ops)
  return { ops: merged, truncated: false, stats: statsOf(merged) }
}
