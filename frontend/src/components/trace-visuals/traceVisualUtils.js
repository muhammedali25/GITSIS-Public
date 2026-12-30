// ============================================================================
//  traceVisualUtils.js — izlenebilirlik görselleri için saf yardımcılar (çizim yok).
//  Bağ durumu (12), zincir bulma (11), ısı düzeyi (13), Sankey yerleşimi (18), boşluk
//  düğümü biçemi (20), bırakma parıltısı (15).
// ============================================================================
import { motionDuration } from '../../utils/motionTempo.js'
import { useCallback } from 'react'
import { useLangOptional } from '../../context/LanguageContext.jsx'
import { STRINGS } from '../../i18n/translations.js'

/** Bağ durumları: renk + çizgi deseni + simge (renk tek başına anlam taşımaz). */
export const LINK_STATES = {
  covered: { key: 'tv.state.covered', tone: 'ok', dash: null, glyph: '✓' },
  partial: { key: 'tv.state.partial', tone: 'warn', dash: '6 3', glyph: '◐' },
  gap: { key: 'tv.state.gap', tone: 'err', dash: '2 3', glyph: '✕' },
  suspect: { key: 'tv.state.suspect', tone: 'warn', dash: '8 2 2 2', glyph: '!' },
}

/** Bir bağın durumu: şüpheli > boşluk > kısmi > kapsanmış. */
export function linkStateOf({ suspect = false, covered = 0, total = 0, gap = false } = {}) {
  if (suspect) return 'suspect'
  if (gap || total === 0) return 'gap'
  if (covered >= total) return 'covered'
  return covered > 0 ? 'partial' : 'gap'
}

export const stateStroke = (state) => `rgb(var(--ui-${LINK_STATES[state]?.tone || 'line'}))`

/** Boşluk (eksik) düğümü: kesikli çerçeve, dolgusuz (20). */
export const GAP_NODE_STYLE = {
  fill: 'none',
  stroke: 'rgb(var(--ui-err))',
  strokeDasharray: '4 3',
  strokeWidth: 1.5,
}
export const GAP_NODE_CLASS = 'border-2 border-dashed border-ui-err bg-transparent text-ui-err'

/** Seçili düğümün zinciri: yukarı (kaynaklar) ve aşağı (hedefler) yönde ulaşılan her şey. */
export function chainOf(links, id) {
  const nodes = new Set()
  const linkIds = new Set()
  if (id == null) return { nodes, links: linkIds }
  nodes.add(id)
  for (const dir of ['from', 'to']) {
    const other = dir === 'from' ? 'to' : 'from'
    const seen = new Set([id])
    const stack = [id]
    while (stack.length) {
      const cur = stack.pop()
      for (const l of links) {
        if (l[dir] !== cur) continue
        // dir='from': cur bağın kaynağı, hedef tarafına gidilir (aşağı)
        linkIds.add(l.id ?? `${l.from}>${l.to}`)
        const nxt = l[other]
        nodes.add(nxt)
        if (!seen.has(nxt)) {
          seen.add(nxt)
          stack.push(nxt)
        }
      }
    }
  }
  return { nodes, links: linkIds }
}

/** Isı düzeyi 0..4 (0 = boş). Sayı da hücrede yazılır. */
export function heatLevel(count, max) {
  if (!count || !max) return 0
  return Math.min(4, Math.max(1, Math.ceil((count / max) * 4)))
}

/** Sankey: sol düğümler (kaynak) ve sağ düğümler (hedef), akışlar yüksekliğiyle orantılı. */
export function sankeyLayout(flows, { width = 520, height = 260, nodeW = 10, gap = 8 } = {}) {
  const clean = (flows || []).filter((f) => f && f.value > 0)
  const sum = (side) => {
    const m = new Map()
    for (const f of clean) m.set(f[side], (m.get(f[side]) || 0) + f.value)
    return m
  }
  const left = sum('from')
  const right = sum('to')
  const total = Math.max(
    1,
    [...left.values()].reduce((a, b) => a + b, 0),
  )
  const place = (m) => {
    const n = m.size
    const usable = height - gap * Math.max(0, n - 1)
    const scale = usable / total
    let y = 0
    const out = new Map()
    for (const [k, v] of m) {
      out.set(k, { id: k, y, h: Math.max(2, v * scale), value: v, used: 0 })
      y += Math.max(2, v * scale) + gap
    }
    return { out, scale }
  }
  const L = place(left)
  const R = place(right)
  const paths = clean.map((f, i) => {
    const a = L.out.get(f.from)
    const b = R.out.get(f.to)
    const h = Math.max(1.5, f.value * Math.min(L.scale, R.scale))
    const y0 = a.y + a.used + h / 2
    const y1 = b.y + b.used + h / 2
    a.used += h
    b.used += h
    const x0 = nodeW
    const x1 = width - nodeW
    const mx = (x0 + x1) / 2
    return {
      key: `${f.from}>${f.to}:${i}`,
      from: f.from,
      to: f.to,
      value: f.value,
      d: `M${x0},${y0} C${mx},${y0} ${mx},${y1} ${x1},${y1}`,
      w: h,
    }
  })
  return { left: [...L.out.values()], right: [...R.out.values()], paths, width, height, nodeW }
}

/**
 * Sürükleyip bırakma parıltısı (15). Kullanım:
 *   const drop = useDropGlow({ onDropLink })   // onDropLink(dataTransferText)
 *   <div {...drop.props} style={drop.style}>…</div>
 * `drop.active` sürüklerken hedefin üstündeyken true olur; stil `box-shadow` ile verilir
 * (CSS dosyası gerekmez); odak halkası da kalır.
 */
export const DROP_GLOW_STYLE = {
  boxShadow: '0 0 0 2px rgb(var(--ui-accent)), 0 0 12px 2px rgb(var(--ui-accent) / 0.45)',
  transition: 'box-shadow ' + motionDuration(120) + 'ms ease-out',
}

/** t(key, vars): bağlam yoksa (sağlayıcı dışı) TR tablosuna düşer. */
export function useTv() {
  const ctx = useLangOptional()
  const lang = ctx?.lang === 'en' ? 'en' : 'tr'
  return useCallback(
    (key, vars) => {
      let str = STRINGS[lang]?.[key] ?? STRINGS.tr[key] ?? key
      if (vars) for (const k of Object.keys(vars)) str = str.split(`{${k}}`).join(String(vars[k]))
      return str
    },
    [lang],
  )
}
