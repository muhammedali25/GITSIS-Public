// ============================================================================
//  ProductTreeCanvas.jsx — Ürün ağacının yukarıdan aşağı, her zaman otomatik ve simetrik tuvali.
//
//  Başarım: yerleşim useMemo'da (treeLayout.js, saf). Kaydırma / yakınlaştırma React durumu
//  DEĞİLDİR: görünüm bir ref'te tutulur ve dünya katmanının transform'una doğrudan yazılır
//  (kare başına çizim yok). 300'den çok kartta yalnız görünen bölge (+ pay) çizilir; pay aşılınca
//  bir kez yeniden çizilir. Sürüklemede yalnız başta ve sonda React çizer; hedef halkası, araya
//  koyma çizgisi, aralanan komşular ve hayalet kart DOM'a doğrudan yazılır.
//
//  Hareket (treeMotion.js + motion-product-tree.css): yerleşim değişince kartlar ve bağlar aynı
//  karede kayar (FLIP). Dallar üst karta doğru toplanır, açılırken aynı yolu izler.
//  Seviye seviye giriş, listeye geçip dönüldüğünde tekrarlanmaz.
//
//  Klavye (role=tree, gezici odak): ← → kardeşler, ↑ üst, ↓ ilk çocuk (kapalıysa açar), Home/End,
//  Enter ayrıntı, Insert / + alt kalem, F2 yerinde ad, Delete sil, Alt+oklar taşı (← → sıra,
//  ↑ dışarı, ↓ içeri), Shift+F10 / menü tuşu kart menüsü. Boşluk + sürükle: kaydır.
// ============================================================================
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { useLang } from '../../context/LanguageContext.jsx'
import { IconPlus } from '../../components/common/Icons.jsx'
import MapContextMenu from '../../components/docmap/MapContextMenu.jsx'
import {
  fitViewSafe,
  isZoomWheel,
  MINIMAP_BOX,
  pastThreshold,
  viewportWorld,
  wheelFactor,
  wheelPan,
} from '../../components/docmap/mapMath.js'
import { LONG_PRESS_MS, pinchView } from '../../components/docmap/mapTools.js'
import { isTypingTarget } from '../../components/shell/shortcuts.js'
import { DOCUMENT_MIME, hasDocumentDrag } from './listMoves.js'
import { childrenOf, keyMove, navTarget, parentIdOf } from './treeModel.js'
import { CARD_H, NODE_W, cullLayout, edgePath, layoutTree } from './treeLayout.js'
import { insertionMarker, invalidSet, isPendingId, resolveDrop } from './dropTarget.js'
import { partActions } from './partActions.js'
import {
  EASE_IN,
  EASE_OUT,
  ENTER_MS,
  EXIT_MS,
  GLIDE_MS,
  INTRO_TOTAL_MS,
  branchTrack,
  createAnimator,
  filterTrack,
  motionAllowed,
  sequenceBranches,
} from './treeMotion.js'
import ProductTreeNode from './ProductTreeNode.jsx'
import ProductTreeMinimap from './ProductTreeMinimap.jsx'
import '../../styles/motion-product-tree.css'
import './branchMotion.css'

export const CULL_AT = 300
export const ZOOM_MIN = 0.2
export const ZOOM_MAX = 2
const EDGE_BAND = 48
const AUTO_PAN_MAX = 14
const HOVER_EXPAND_MS = 600
const GRID = 20
const noop = () => {}
const quiet = (p) => Promise.resolve(p).catch(noop)
const inView = (p, vp) =>
  !vp.w ||
  !vp.h ||
  (p.x + NODE_W >= vp.x && p.x <= vp.x + vp.w && p.y + CARD_H >= vp.y && p.y <= vp.y + vp.h)

const clampK = (k, minimum = ZOOM_MIN) => Math.min(ZOOM_MAX, Math.max(minimum, k))
export function zoomAround(view, pt, factor, minimum = ZOOM_MIN) {
  const k = clampK(view.k * factor, minimum)
  const r = k / view.k
  return { x: pt.x - (pt.x - view.x) * r, y: pt.y - (pt.y - view.y) * r, k }
}
const sameDrop = (a, b) =>
  (!a && !b) ||
  (a &&
    b &&
    a.kind === b.kind &&
    a.targetId === b.targetId &&
    a.noop === b.noop &&
    a.reason === b.reason)

export default function ProductTreeCanvas({
  tree,
  partTree = tree,
  introRef,
  expanded,
  onToggle,
  selectedId,
  onSelect,
  onOpen,
  onExplode,
  onAddChild,
  onEdit,
  onRequestDelete,
  onRequestLinkDocs,
  onRequestLinkReqs,
  onLevels,
  onCms,
  matches = null,
  matchNonce = 0,
  firstMatchId = null,
  docHref = null,
  onOpenDoc,
  focusTarget = null,
  apiRef,
  label,
}) {
  const { t } = useLang()
  const hostRef = useRef(null)
  const worldRef = useRef(null)
  const insertRef = useRef(null)
  const ghostRef = useRef(null)
  const reasonRef = useRef(null)
  const zoomLabelRef = useRef(null)
  const minimapApi = useRef(null)
  const viewRef = useRef({ x: 0, y: 0, k: 1 })
  const sizeRef = useRef({ w: 0, h: 0 })
  const nodeEls = useRef(new Map())
  const edgeEls = useRef(new Map())
  const prevRef = useRef(null)
  const prevIds = useRef(new Set())
  const localIntroDone = useRef(false)
  const introDone = introRef ?? localIntroDone
  const viewReady = useRef(false)
  const minScale = useRef(ZOOM_MIN)
  const dropFromRef = useRef(null)
  const candRef = useRef(null)
  const panRef = useRef(null)
  const pinchRef = useRef(null)
  const pointers = useRef(new Map())
  const dragRef = useRef(null)
  const spaceRef = useRef(false)
  const suppressClick = useRef(false)
  const tweenRef = useRef(0)
  const autoRaf = useRef(0)
  const cullRectRef = useRef(null)
  const docOverRef = useRef(null)
  const wantFocus = useRef(false)

  const [cullRect, setCullRect] = useState(null)
  const [focusedId, setFocusedId] = useState(null)
  const [focusTick, setFocusTick] = useState(0)
  const [renamingId, setRenamingId] = useState(null)
  const [menu, setMenu] = useState(null)
  const [drag, setDrag] = useState(null)
  const [transition, setTransition] = useState(null)
  const [groups, setGroups] = useState(() => new Map())

  const index = tree.index
  const parts = partTree.index
  const narrowed = parts !== index
  const indexRef = useRef(index)
  indexRef.current = index
  const treeRef = useRef(tree)
  treeRef.current = tree
  const keyOf = useCallback((id) => (tree.keyOf ? tree.keyOf(id) : id), [tree])
  const keyOfRef = useRef(keyOf)
  keyOfRef.current = keyOf
  const canEdit = Boolean(tree.canEdit)

  // Group only the existing direct leaves. Moves and edits still use the complete index.
  const toggleGroup = useCallback(
    (id) => {
      setGroups((prev) => {
        const next = new Map(prev)
        if (next.has(id)) next.delete(id)
        else {
          const leaves = childrenOf(parts, id).filter(
            (part) => !isPendingId(part.id) && !childrenOf(index, part.id).length,
          )
          if (leaves.length) next.set(id, new Set(leaves.map((part) => part.id)))
        }
        return next
      })
    },
    [parts, index],
  )
  // Search and external selection must always be able to reveal a grouped item.
  useEffect(() => {
    if (!groups.size) return
    const next = new Map(groups)
    for (const [id, leaves] of groups) {
      if (!expanded.has(id) || !index.byId.has(id) || matches || leaves.has(selectedId)) {
        next.delete(id)
      }
    }
    if (next.size !== groups.size) setGroups(next)
  }, [groups, expanded, index, matches, selectedId])
  const { displayIndex, counts } = useMemo(() => {
    const counts = new Map()
    if (!groups.size || matches) return { displayIndex: parts, counts }
    const children = new Map(parts.children)
    for (const [id, leaves] of groups) {
      if (!expanded.has(id) || leaves.has(selectedId)) continue
      const all = childrenOf(parts, id)
      const kept = all.filter((part) => !leaves.has(part.id) || childrenOf(index, part.id).length)
      if (all.length === kept.length) continue
      counts.set(id, all.length - kept.length)
      children.set(id, kept)
    }
    return { displayIndex: { ...parts, children }, counts }
  }, [parts, groups, index, expanded, matches, selectedId])
  const isOpen = useCallback((id) => expanded.has(id), [expanded])
  const layout = useMemo(() => layoutTree(displayIndex, isOpen), [displayIndex, isOpen])
  const layoutRef = useRef(layout)
  layoutRef.current = layout
  const cullOn = layout.order.length > CULL_AT
  const cullOnRef = useRef(cullOn)
  cullOnRef.current = cullOn
  const revealRef = useRef(null)
  const focusReq = useRef(null)
  const showMinimap = layout.order.length >= 8
  const minimapLayout = showMinimap ? layout : transition?.closingMap

  // Dal açıldığında harita yeniden kurulabilir veya ölçeği değişebilir.
  // Kullanıcının ilk kaydırmasını beklemeden çerçeveyi mevcut görünüme yerleştir.
  useLayoutEffect(() => {
    minimapApi.current?.setViewport(viewportWorld(viewRef.current, sizeRef.current))
  }, [minimapLayout])

  const animator = useMemo(
    () =>
      createAnimator({
        nodeEl: (k) => nodeEls.current.get(k) || null,
        edgeEl: (k) => edgeEls.current.get(k) || null,
      }),
    [],
  )

  // --- Görünüm (ref + doğrudan DOM) ------------------------------------------------------------
  const applyView = useCallback(() => {
    const v = viewRef.current
    const w = worldRef.current
    if (w) {
      w.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.k})`
      // Sığdırılmış geniş ağaçlarda da bağlantının ekrandaki kalınlığını koru.
      w.style.setProperty('--pt-line-min', `${1 / v.k}px`)
    }
    const host = hostRef.current
    if (host) {
      const g = GRID * v.k
      host.style.backgroundSize = `${g}px ${g}px`
      host.style.backgroundPosition = `${v.x}px ${v.y}px`
      host.style.backgroundImage = v.k < 0.4 ? 'none' : ''
    }
    if (zoomLabelRef.current)
      zoomLabelRef.current.textContent = v.k < 0.01 ? '<1%' : `${Math.round(v.k * 100)}%`
    const vp = viewportWorld(v, sizeRef.current)
    minimapApi.current?.setViewport(vp)
    if (cullOnRef.current) {
      const c = cullRectRef.current
      if (!c || vp.x < c.x || vp.y < c.y || vp.x + vp.w > c.x + c.w || vp.y + vp.h > c.y + c.h) {
        const mx = Math.max(vp.w * 0.5, NODE_W)
        const my = Math.max(vp.h * 0.5, CARD_H)
        const next = { x: vp.x - mx, y: vp.y - my, w: vp.w + 2 * mx, h: vp.h + 2 * my }
        cullRectRef.current = next
        setCullRect(next)
      }
    }
  }, [])
  const stopTween = useCallback(() => {
    if (tweenRef.current && typeof cancelAnimationFrame === 'function')
      cancelAnimationFrame(tweenRef.current)
    tweenRef.current = 0
  }, [])
  useEffect(
    () => () => {
      stopTween()
      animator.stop()
    },
    [animator, stopTween],
  )
  const setView = useCallback(
    (v) => {
      viewRef.current = { x: v.x, y: v.y, k: clampK(v.k, minScale.current) }
      applyView()
    },
    [applyView],
  )
  const animateView = useCallback(
    (target) => {
      stopTween()
      const to = { ...target, k: clampK(target.k, minScale.current) }
      if (!motionAllowed()) {
        setView(to)
        return
      }
      const from = { ...viewRef.current }
      if (from.x === to.x && from.y === to.y && from.k === to.k) return
      let start = null
      const step = (now) => {
        if (start == null) start = now
        const p = motionAllowed() ? Math.min(1, (now - start) / GLIDE_MS) : 1
        const e = EASE_OUT(p)
        setView(
          p === 1
            ? to
            : {
                x: from.x + (to.x - from.x) * e,
                y: from.y + (to.y - from.y) * e,
                k: from.k + (to.k - from.k) * e,
              },
        )
        tweenRef.current = p < 1 ? requestAnimationFrame(step) : 0
      }
      tweenRef.current = requestAnimationFrame(step)
    },
    [setView, stopTween],
  )
  const panBy = (dx, dy) => {
    const v = viewRef.current
    setView({ x: v.x + dx, y: v.y + dy, k: v.k })
  }
  const zoomBy = useCallback(
    (f, at) => {
      const s = sizeRef.current
      animateView(
        zoomAround(viewRef.current, at || { x: s.w / 2, y: s.h / 2 }, f, minScale.current),
      )
    },
    [animateView],
  )
  const fitTarget = useCallback(() => {
    const b = layoutRef.current.bounds
    if (!b || !sizeRef.current.w || !sizeRef.current.h) return null
    const v = fitViewSafe(b, sizeRef.current, {
      top: 0,
      pad: 40,
      minZoom: 0,
      minimap: layoutRef.current.order.length >= 8 ? MINIMAP_BOX : null,
    })
    return v
  }, [])
  const fit = useCallback(
    (animate = true) => {
      const v = fitTarget()
      if (!v) return
      // Büyük ağaçları da bütünüyle göster. Yakınlaştırma ilk adımda sıçramasın.
      minScale.current = Math.min(ZOOM_MIN, v.k)
      viewReady.current = true
      if (animate) animateView(v)
      else setView(v)
    },
    [fitTarget, animateView, setView],
  )
  const centerOnId = useCallback(
    (id, animate = true) => {
      const n = layoutRef.current.nodes.get(id)
      if (!n) return
      const v = viewRef.current
      const s = sizeRef.current
      const to = {
        x: s.w / 2 - (n.x + NODE_W / 2) * v.k,
        y: s.h / 2 - (n.y + CARD_H / 2) * v.k,
        k: v.k,
      }
      if (animate) animateView(to)
      else setView(to)
    },
    [animateView, setView],
  )
  const ensureVisible = useCallback(
    (id) => {
      const n = layoutRef.current.nodes.get(id)
      if (!n) return
      const v = viewRef.current
      const s = sizeRef.current
      const m = 24
      const sx = n.x * v.k + v.x
      const sy = n.y * v.k + v.y
      const sw = NODE_W * v.k
      const sh = CARD_H * v.k
      if (sx >= m && sy >= m && sx + sw <= s.w - m && sy + sh <= s.h - m) return
      centerOnId(id)
    },
    [centerOnId],
  )

  // Ölçü: ResizeObserver (yoksa bir kez okunur).
  useLayoutEffect(() => {
    const host = hostRef.current
    if (!host) return undefined
    const read = () => {
      sizeRef.current = { w: host.clientWidth || 0, h: host.clientHeight || 0 }
      if (!sizeRef.current.w || !sizeRef.current.h) {
        applyView()
        return
      }
      if (!viewReady.current && layoutRef.current.order.length) fit(false)
      else applyView()
    }
    read()
    if (typeof ResizeObserver !== 'function') return undefined
    const ro = new ResizeObserver(read)
    ro.observe(host)
    return () => ro.disconnect()
  }, [applyView, fit])

  // Budama açılırken (ör. "Tümünü aç" ile 300'ü aşınca) görünür dikdörtgen hemen hesaplanır; yoksa
  // kaydırma / yakınlaştırma gelene dek tuval boş kalırdı.
  useLayoutEffect(() => {
    if (cullOn) {
      cullRectRef.current = null
      applyView()
    } else if (cullRectRef.current) {
      cullRectRef.current = null
      setCullRect(null)
    }
  }, [cullOn, applyView])

  // --- Çizilecek kalemler (büyük ağaçta görünen bölge) ------------------------------------------
  const extraIds = useMemo(
    () => [selectedId, focusedId, drag?.id].filter((x) => x && layout.nodes.has(x)),
    [selectedId, focusedId, drag, layout],
  )
  const visible = useMemo(() => {
    if (!cullOn) return { ids: layout.order, edges: layout.edges }
    if (!cullRect) return { ids: extraIds, edges: [] }
    const c = cullLayout(layout, cullRect)
    for (const x of extraIds) c.ids.add(x)
    // Yeni yerleşimde alan dışına çıkacak kardeşleri hareket bitmeden sökme.
    if (transition) {
      for (const id of layout.order) {
        const tr = transition.tracks.get(keyOf(id))
        if (tr && tr.from.o !== 0 && inView(tr.from, cullRect)) c.ids.add(id)
      }
      const drawn = new Set(c.edges.map((e) => e.to))
      for (const e of layout.edges) {
        if (!drawn.has(e.to) && (c.ids.has(e.from) || c.ids.has(e.to))) c.edges.push(e)
      }
    }
    return { ids: layout.order.filter((id) => c.ids.has(id)), edges: c.edges }
  }, [cullOn, cullRect, layout, extraIds, transition, keyOf])

  const docById = useMemo(
    () => new Map((tree.documents || []).map((d) => [d.id, d])),
    [tree.documents],
  )
  const docsOf = useCallback(
    (id) => (tree.docIdsOf(id) || []).map((d) => docById.get(d)).filter(Boolean),
    [tree, docById],
  )
  const sibPos = useMemo(() => {
    const m = new Map()
    for (const list of displayIndex.children.values())
      list.forEach((it, i) => m.set(it.id, [i + 1, list.length]))
    return m
  }, [displayIndex])
  const selPath = useMemo(() => {
    const s = new Set()
    let cur = selectedId && index.byId.has(selectedId) ? selectedId : null
    while (cur) {
      s.add(cur)
      cur = parentIdOf(index, cur)
    }
    return s
  }, [selectedId, index])
  const badSet = useMemo(() => (drag ? invalidSet(index, drag.id) : null), [drag, index])

  // Gezici odak: seçili ya da ilk kök.
  const rovingId =
    (focusedId && layout.nodes.has(focusedId) && focusedId) ||
    (selectedId && layout.nodes.has(selectedId) && selectedId) ||
    layout.order[0] ||
    null

  // --- Yerleşim değişimi: FLIP planı -------------------------------------------------------------
  useLayoutEffect(() => {
    const kf = keyOfRef.current
    const prev = prevRef.current
    const filtering = prev && prev.narrowed !== narrowed
    let changed = !prev || prev.pos.size !== layout.order.length
    const next = {
      narrowed,
      pos: new Map(),
      idOf: new Map(),
      parentKeyOf: new Map(),
      items: new Map(),
      depth: new Map(),
      siblings: new Map(),
      badges: new Map(),
      groupOffsets: new Map(),
      minimap: showMinimap ? layout : null,
    }
    // Karma dalda +N rozeti aç/kapa düğmesinin solunda. Dönüşümden önceki
    // yerel ölçü, tuval yakınlaştırılsa da iki yönde aynı noktayı verir.
    for (const id of counts.keys()) {
      if (!childrenOf(displayIndex, id).length) continue
      const badge = nodeEls.current.get(kf(id))?.querySelector('.pt-group')
      if (!badge?.offsetWidth) continue
      const offset = badge.offsetLeft + badge.offsetWidth / 2 - NODE_W / 2
      for (const leaf of groups.get(id) || []) {
        if (!layout.nodes.has(leaf) && parentIdOf(index, leaf) === id)
          next.groupOffsets.set(kf(leaf), offset)
      }
    }
    for (const id of layout.order) {
      const n = layout.nodes.get(id)
      const key = kf(id)
      const parent = n.parentId ? kf(n.parentId) : null
      const old = prev?.pos.get(key)
      if (!old || old.x !== n.x || old.y !== n.y || prev.parentKeyOf.get(key) !== parent)
        changed = true
      next.pos.set(key, { x: n.x, y: n.y })
      next.idOf.set(key, id)
      next.parentKeyOf.set(key, parent)
      next.items.set(key, index.byId.get(id))
      next.depth.set(key, n.depth)
      next.siblings.set(key, sibPos.get(id))
      const kidCount = childrenOf(displayIndex, id).length
      if (kidCount) next.badges.set(key, { kidCount, hiddenCount: layout.hidden.get(id) || 0 })
    }
    const beforeIds = prevIds.current
    prevRef.current = next
    prevIds.current = new Set(index.byId.keys())
    if (!layout.order.length) {
      if (!prev) introDone.current = true
      animator.stop()
      return
    }
    if (!viewReady.current) fit(false)
    const motion = motionAllowed()
    const rest = (k) => next.pos.get(k) || null
    const parentOf = (k) => next.parentKeyOf.get(k)
    const tracks = new Map()
    // Aynı yerleşimde veri yenilemesi veya geçici kimliğin değişmesi hareketi başa sarmasın.
    if (!changed && !dropFromRef.current) {
      if (!motion) animator.stop()
      return
    }

    const dropFrom = dropFromRef.current
    dropFromRef.current = null
    const intro = !introDone.current && !prev?.pos.size
    introDone.current = true
    if (!motion) {
      if (animator.busy()) animator.run({ tracks, rest, parentOf })
      return
    }

    if (!prev || intro) {
      if (!intro) return
      let maxD = 1
      for (const d of next.depth.values()) maxD = Math.max(maxD, d)
      const step = maxD > 1 ? Math.min(48, (INTRO_TOTAL_MS - ENTER_MS) / (maxD - 1)) : 0
      for (const [key, to] of next.pos)
        tracks.set(key, {
          from: { x: to.x, y: to.y - 6, s: 0.99, o: 0 },
          to,
          delay: (next.depth.get(key) - 1) * step,
          dur: ENTER_MS,
        })
      const edges = layout.edges.map((e) => ({ parent: kf(e.from), child: kf(e.to) }))
      animator.run({ tracks, edges, rest, parentOf })
      return
    }

    // Önce-sıra sayesinde çocuğun iki ucunu planlarken üst kartın rotası hazırdır.
    for (const [key, to] of next.pos) {
      const parent = parentOf(key)
      const from =
        dropFrom?.key === key ? dropFrom.pos : animator.positionOf(key) || prev.pos.get(key)
      const returning = animator.positionOf(`x:${key}`)
      if (from) {
        if (from.x !== to.x || from.y !== to.y || (from.s ?? 1) !== 1 || (from.o ?? 1) !== 1)
          tracks.set(key, filtering ? filterTrack(from, to, narrowed) : { from, to, dur: GLIDE_MS })
      } else if (filtering) {
        tracks.set(key, filterTrack(null, to, narrowed, returning))
      } else if (parent && (returning || beforeIds.has(next.idOf.get(key)))) {
        const upper = tracks.get(parent)
        tracks.set(
          key,
          branchTrack({
            parent,
            start: upper?.from || rest(parent),
            end: rest(parent),
            from: returning,
            to,
            groupOffset: prev.groupOffsets.get(key),
            level: (upper?.level ?? -1) + 1,
            siblings: next.siblings.get(key),
            closing: false,
          }),
        )
      } else {
        // Yeni kalem, yerleşimdeki üstünün altından büyür.
        const p = parent && (tracks.get(parent)?.from || rest(parent))
        const origin = p ? { x: p.x, y: p.y + CARD_H * (p.s ?? 1) } : { x: to.x, y: to.y - 6 }
        tracks.set(key, { from: { ...origin, s: 0.88, o: 0 }, to, dur: ENTER_MS })
      }
    }

    const edges = []
    for (const e of layout.edges) {
      const child = kf(e.to)
      const parent = kf(e.from)
      if (tracks.has(child) || tracks.has(parent)) edges.push({ parent, child })
    }

    // Kapanan alt ağaç da aynı üstten alta sırayı izler. Bir başka dal açıldığında
    // henüz toplanmamış kartların son görünen karesi kaybolmaz.
    const ghosts = []
    const resolve = treeRef.current.resolveId || ((x) => x)
    const previousArea = prev.pos.size > CULL_AT ? cullRect : null
    const close = (g, from) => {
      const { gkey, parentKey } = g
      const parent = next.pos.has(parentKey) ? parentKey : `x:${parentKey}`
      const upper = tracks.get(parent)
      const start = upper?.from || rest(parent)
      const end = upper?.to || rest(parent)
      const item = index.byId.get(resolve(g.id))
      if (filtering && item) {
        tracks.set(gkey, filterTrack(from, null, narrowed))
      } else if (item && start && end) {
        tracks.set(
          gkey,
          branchTrack({
            parent,
            start,
            end,
            from,
            groupOffset: next.groupOffsets.get(g.key),
            level: (upper?.level ?? -1) + 1,
            siblings: g.siblings,
            closing: true,
          }),
        )
      } else {
        tracks.set(gkey, {
          from,
          to: { ...from, s: 0.96, o: 0 },
          dur: EXIT_MS,
          ease: EASE_IN,
          exit: true,
        })
      }
      if (start) edges.push({ parent, child: gkey })
      ghosts.push({
        ...g,
        // Kapanan kartın içeriğini her çizimde güncel görünür dizinden al.
        // Yalnız silme geçişi önceki kartın kısa süreli kopyasını kullanır.
        id: item?.id ?? g.id,
        item: item ? null : g.item,
        pos: from,
        edgeFrom: start,
        drawCard: !previousArea || inView(from, previousArea),
      })
    }

    for (const [key, p] of prev.pos) {
      if (next.pos.has(key)) continue
      close(
        {
          key,
          gkey: `x:${key}`,
          id: prev.idOf.get(key),
          item: prev.items.get(key),
          depth: prev.depth.get(key),
          siblings: prev.siblings.get(key),
          badge: prev.badges.get(key),
          parentKey: prev.parentKeyOf.get(key),
        },
        animator.positionOf(key) || p,
      )
    }
    for (const g of transition?.ghosts || []) {
      const from = animator.positionOf(g.gkey)
      if (from && !next.pos.has(g.key) && index.byId.has(resolve(g.id))) close(g, from)
    }
    if (!tracks.size && !animator.busy()) return
    sequenceBranches(tracks)
    const keep = ghosts.length > 0 || cullOn
    animator.run({
      tracks,
      edges,
      rest,
      parentOf,
      onDone: keep ? () => setTransition(null) : undefined,
    })
    if (keep && animator.busy()) {
      const closingMap = !showMinimap && ghosts.some((g) => !g.item) ? prev.minimap : null
      setTransition({ tracks, ghosts, closingMap })
    }
    if (dragRef.current) refreshDropRef.current?.()
  }, [
    layout,
    narrowed,
    index,
    animator,
    fit,
    introDone,
    sibPos,
    transition,
    cullOn,
    cullRect,
    displayIndex,
    counts,
    groups,
    showMinimap,
  ])

  useLayoutEffect(() => {
    animator.sync()
  }, [animator, visible, transition])

  // --- Odak ve seçim ----------------------------------------------------------------------------
  const focusCard = useCallback((id) => {
    const el = nodeEls.current.get(keyOfRef.current(id))
    el?.querySelector('[data-pt-card]')?.focus({ preventScroll: true })
  }, [])
  const moveFocus = useCallback(
    (id, { select = true } = {}) => {
      if (!id) return
      wantFocus.current = true
      setFocusedId(id)
      setFocusTick((n) => n + 1)
      if (select) onSelect?.(id)
    },
    [onSelect],
  )
  useEffect(() => {
    if (!wantFocus.current || !focusedId) return
    if (!nodeEls.current.has(keyOfRef.current(focusedId))) return
    wantFocus.current = false
    focusCard(focusedId)
    ensureVisible(focusedId)
  }, [focusedId, focusTick, focusCard, ensureVisible, visible])

  // Dışarıdan seçilen (arama, panel, yol, liste) kalem görünür kılınır; üstleri kapalıysa sayfa
  // önce açar, yerleşim değişince kalem çıkar ve bu etki kaydırır.
  const lastSel = useRef(selectedId)
  useEffect(() => {
    if (selectedId === lastSel.current) return
    lastSel.current = selectedId
    if (selectedId && selectedId !== focusedId) revealRef.current = selectedId
    // focusedId bilerek bağımlılık değil: yalnız seçim değişince bakılır.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId])
  useEffect(() => {
    const id = revealRef.current
    if (!id || !layout.nodes.has(id)) return
    revealRef.current = null
    setFocusedId(id)
    ensureVisible(id)
  }, [selectedId, layout, ensureVisible])

  // Odak isteği (arama Enter, silme sonrası): kart yerleşimde varsa odaklanır.
  useEffect(() => {
    if (!focusTarget?.id) return
    focusReq.current = focusTarget.id
    setGroups((prev) => {
      for (const [id, leaves] of prev) {
        if (!leaves.has(focusTarget.id)) continue
        const next = new Map(prev)
        next.delete(id)
        return next
      }
      return prev
    })
  }, [focusTarget])
  useEffect(() => {
    const id = focusReq.current
    if (!id || !layout.nodes.has(id)) return
    focusReq.current = null
    moveFocus(id, { select: false })
  }, [focusTarget, layout, moveFocus])

  // Arama: ilk eşleşmeye kay.
  // Atalar sayfada bir sonraki çizimde açılır: eşleşme yerleşime girince kayılır.
  const centerPending = useRef(0)
  useEffect(() => {
    if (matchNonce && firstMatchId) centerPending.current = matchNonce
  }, [matchNonce, firstMatchId])
  useEffect(() => {
    if (!centerPending.current || !firstMatchId || !layout.nodes.has(firstMatchId)) return
    centerPending.current = 0
    centerOnId(firstMatchId)
  }, [layout, firstMatchId, matchNonce, centerOnId])

  // --- Sürükleme (işaretçi olayları) -----------------------------------------------------------
  const nodeElOf = (id) => (id ? nodeEls.current.get(keyOfRef.current(id)) : null)
  const placeGhost = () => {
    const d = dragRef.current
    const g = ghostRef.current
    if (!d || !g) return
    g.style.transform = `translate(${d.client.x - d.off.x}px, ${d.client.y - d.off.y}px)`
  }
  const paintDrop = (drop, on) => {
    if (!drop) return
    const host = hostRef.current
    const el = nodeElOf(drop.targetId)
    // Kendi üstüne bırakmak sessiz bir "işlem yok"tur (listede olduğu gibi): ne metin ne yasak imleci.
    if (drop.kind === 'invalid' && drop.reason === 'self') return
    if (drop.kind === 'invalid') {
      if (on) {
        if (el) el.dataset.drop = 'bad'
        if (host) host.dataset.drop = 'bad'
        ghostRef.current?.setAttribute('data-bad', 'true')
        if (reasonRef.current) reasonRef.current.textContent = t(`pt.drop.${drop.reason}`)
      } else {
        if (el) delete el.dataset.drop
        if (host) delete host.dataset.drop
        ghostRef.current?.removeAttribute('data-bad')
      }
      return
    }
    if (drop.noop) return
    if (drop.kind === 'child') {
      if (el) {
        if (on) el.dataset.drop = 'child'
        else delete el.dataset.drop
      }
      return
    }
    const m = insertionMarker(layoutRef.current, indexRef.current, drop)
    const line = insertRef.current
    if (!m) return
    const l = nodeElOf(m.left)
    const r = nodeElOf(m.right)
    if (on) {
      if (line) {
        line.style.transform = `translate(${m.x}px, ${m.y}px)`
        line.style.height = `${m.h}px`
        line.dataset.on = 'true'
      }
      if (l) l.dataset.part = 'left'
      if (r) r.dataset.part = 'right'
    } else {
      if (line) delete line.dataset.on
      if (l) delete l.dataset.part
      if (r) delete r.dataset.part
    }
  }
  const updateDrop = (force = false) => {
    const d = dragRef.current
    const host = hostRef.current
    if (!d || !host) return
    const rect = host.getBoundingClientRect()
    const v = viewRef.current
    const world = {
      x: (d.client.x - rect.left - v.x) / v.k,
      y: (d.client.y - rect.top - v.y) / v.k,
    }
    const drop = resolveDrop({
      point: world,
      layout: layoutRef.current,
      index: indexRef.current,
      dragId: d.id,
    })
    if (!force && sameDrop(drop, d.drop)) return
    paintDrop(d.drop, false)
    d.drop = drop
    paintDrop(drop, true)
    // Kapalı dalın üstünde beklemek dalı açar.
    const hoverTarget =
      drop && drop.kind === 'child' && layoutRef.current.hidden.has(drop.targetId)
        ? drop.targetId
        : null
    if (hoverTarget !== d.hoverId) {
      clearTimeout(d.hoverTimer)
      d.hoverId = hoverTarget
      if (hoverTarget)
        d.hoverTimer = setTimeout(() => {
          if (dragRef.current && dragRef.current.hoverId === hoverTarget)
            onToggle?.(hoverTarget, true)
        }, HOVER_EXPAND_MS)
    }
  }
  const refreshDropRef = useRef(null)
  refreshDropRef.current = () => {
    const d = dragRef.current
    if (!d) return
    paintDrop(d.drop, false)
    d.drop = null
    updateDrop(true)
  }
  const autoPan = () => {
    const d = dragRef.current
    const host = hostRef.current
    if (!d || !host) {
      autoRaf.current = 0
      return
    }
    const r = host.getBoundingClientRect()
    const lx = d.client.x - r.left
    const ly = d.client.y - r.top
    const f = (dist) => (Math.max(0, EDGE_BAND - dist) / EDGE_BAND) * AUTO_PAN_MAX
    const dx = lx < EDGE_BAND ? f(lx) : lx > r.width - EDGE_BAND ? -f(r.width - lx) : 0
    const dy = ly < EDGE_BAND ? f(ly) : ly > r.height - EDGE_BAND ? -f(r.height - ly) : 0
    if (dx || dy) {
      panBy(dx, dy)
      updateDrop()
    }
    autoRaf.current = requestAnimationFrame(autoPan)
  }
  const onDragKey = (e) => {
    if (e.key === 'Escape' && dragRef.current) {
      e.preventDefault()
      e.stopPropagation()
      endDrag(false)
    }
  }
  const beginDrag = (cand, client) => {
    candRef.current = null
    const id = cand.id
    const el = nodeElOf(id)
    if (!treeRef.current.canEdit || isPendingId(id) || !el) return false
    const r = el.getBoundingClientRect()
    dragRef.current = {
      id,
      key: keyOfRef.current(id),
      pointerId: cand.pointerId,
      off: { x: cand.start.x - r.left, y: cand.start.y - r.top },
      client,
      drop: null,
      hoverId: null,
      hoverTimer: 0,
    }
    stopTween()
    setMenu(null)
    try {
      hostRef.current?.setPointerCapture?.(cand.pointerId)
    } catch {
      /* jsdom / iptal edilmiş işaretçi */
    }
    if (hostRef.current) hostRef.current.dataset.dragging = 'true'
    window.addEventListener('keydown', onDragKey, true)
    setDrag({ id, k: viewRef.current.k })
    if (typeof requestAnimationFrame === 'function')
      autoRaf.current = requestAnimationFrame(autoPan)
    return true
  }
  const endDrag = (commit) => {
    const d = dragRef.current
    if (!d) return
    dragRef.current = null
    window.removeEventListener('keydown', onDragKey, true)
    if (autoRaf.current && typeof cancelAnimationFrame === 'function')
      cancelAnimationFrame(autoRaf.current)
    autoRaf.current = 0
    clearTimeout(d.hoverTimer)
    paintDrop(d.drop, false)
    const host = hostRef.current
    if (host) delete host.dataset.dragging
    suppressClick.current = true
    setTimeout(() => {
      suppressClick.current = false
    }, 0)
    let gw = null
    if (host) {
      const rect = host.getBoundingClientRect()
      const v = viewRef.current
      gw = {
        x: (d.client.x - d.off.x - rect.left - v.x) / v.k,
        y: (d.client.y - d.off.y - rect.top - v.y) / v.k,
      }
    }
    const drop = d.drop
    setDrag(null)
    if (commit && drop && drop.kind !== 'invalid' && !drop.noop) {
      if (gw) dropFromRef.current = { key: d.key, pos: gw }
      quiet(treeRef.current.move(d.id, { parentId: drop.parentId, index: drop.index }))
      return
    }
    // Vazgeçildi: kart bırakıldığı yerden yerine süzülür.
    const to = layoutRef.current.nodes.get(d.id)
    if (gw && to) {
      const kf = keyOfRef.current
      const L = layoutRef.current
      const edges = []
      for (const e of L.edges)
        if (e.to === d.id || e.from === d.id) {
          edges.push({ parent: kf(e.from), child: kf(e.to) })
        }
      animator.run({
        continueLayout: true,
        tracks: new Map([
          [
            d.key,
            { from: { ...gw, s: 1, o: 1 }, to: { x: to.x, y: to.y, s: 1, o: 1 }, dur: GLIDE_MS },
          ],
        ]),
        edges,
        rest: (k) => prevRef.current.pos.get(k) || null,
      })
    }
  }
  useEffect(
    () => () => {
      window.removeEventListener('keydown', onDragKey, true)
      if (autoRaf.current && typeof cancelAnimationFrame === 'function')
        cancelAnimationFrame(autoRaf.current)
    },
    // onDragKey kararlı değildir ama söküm yalnız bir kez gerekir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )
  // Sürükleme başladı: hayalet işaretçinin altına, hedef hemen hesaplanır (ilk hareketi beklemez).
  useLayoutEffect(() => {
    if (!drag) return
    placeGhost()
    updateDrop(true)
    // Yalnız sürükleme başlarken; sonraki güncellemeler işaretçi olaylarından.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag])

  const local = (e) => {
    const r = hostRef.current?.getBoundingClientRect() || { left: 0, top: 0 }
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const onPointerDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return
    pointers.current.set(e.pointerId, local(e))
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      clearTimeout(candRef.current?.timer)
      candRef.current = null
      panRef.current = null
      pinchRef.current = { view: { ...viewRef.current }, a, b }
      return
    }
    const target = e.target
    if (target.closest?.('button, input, a, [role="menu"]')) return
    stopTween()
    const nodeEl = target.closest?.('[data-pt-id]')
    if (nodeEl && !spaceRef.current && e.button === 0) {
      const cand = {
        id: nodeEl.getAttribute('data-pt-id'),
        pointerId: e.pointerId,
        start: { x: e.clientX, y: e.clientY },
        type: e.pointerType,
        timer: 0,
      }
      if (e.pointerType === 'touch' && canEdit)
        cand.timer = setTimeout(() => {
          if (candRef.current === cand) beginDrag(cand, cand.start)
        }, LONG_PRESS_MS)
      candRef.current = cand
      return
    }
    panRef.current = {
      pointerId: e.pointerId,
      start: { x: e.clientX, y: e.clientY },
      view: { ...viewRef.current },
      moved: false,
    }
    try {
      hostRef.current?.setPointerCapture?.(e.pointerId)
    } catch {
      /* yok say */
    }
    if (hostRef.current) hostRef.current.dataset.panning = 'true'
  }
  const onPointerMove = (e) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, local(e))
    const pinch = pinchRef.current
    if (pinch && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()]
      setView(pinchView(pinch.view, pinch.a, pinch.b, a, b, minScale.current))
      return
    }
    const d = dragRef.current
    if (d) {
      d.client = { x: e.clientX, y: e.clientY }
      placeGhost()
      updateDrop()
      return
    }
    const cand = candRef.current
    if (cand && cand.pointerId === e.pointerId) {
      const now = { x: e.clientX, y: e.clientY }
      if (!pastThreshold(cand.start, now)) return
      clearTimeout(cand.timer)
      if (cand.type !== 'touch' && canEdit && !isPendingId(cand.id)) {
        if (beginDrag(cand, now)) return
      }
      // Dokunmatikte uzun basmadan kayma ya da yazma yetkisi yok: tuval kayar.
      candRef.current = null
      panRef.current = {
        pointerId: e.pointerId,
        start: cand.start,
        view: { ...viewRef.current },
        moved: true,
      }
      try {
        hostRef.current?.setPointerCapture?.(e.pointerId)
      } catch {
        /* yok say */
      }
      if (hostRef.current) hostRef.current.dataset.panning = 'true'
    }
    const p = panRef.current
    if (p && p.pointerId === e.pointerId) {
      const dx = e.clientX - p.start.x
      const dy = e.clientY - p.start.y
      if (!p.moved && !pastThreshold(p.start, { x: e.clientX, y: e.clientY })) return
      p.moved = true
      setView({ x: p.view.x + dx, y: p.view.y + dy, k: p.view.k })
    }
  }
  const onPointerUp = (e) => {
    pointers.current.delete(e.pointerId)
    if (pinchRef.current && pointers.current.size < 2) {
      pinchRef.current = null
      return
    }
    if (dragRef.current && dragRef.current.pointerId === e.pointerId) {
      endDrag(e.type === 'pointerup')
      return
    }
    const cand = candRef.current
    if (cand && cand.pointerId === e.pointerId) {
      clearTimeout(cand.timer)
      candRef.current = null
    }
    const p = panRef.current
    if (p && p.pointerId === e.pointerId) {
      panRef.current = null
      if (hostRef.current) delete hostRef.current.dataset.panning
      if (p.moved) {
        suppressClick.current = true
        setTimeout(() => {
          suppressClick.current = false
        }, 0)
      }
    }
  }

  // Tekerlek: Ctrl/⌘ (ve dokunmatik yüzey kıstırma) yakınlaştırır; düz tekerlek kaydırır.
  useEffect(() => {
    const host = hostRef.current
    if (!host) return undefined
    const onWheel = (e) => {
      if (e.target.closest?.('[data-pt-noscroll]')) return
      e.preventDefault()
      stopTween()
      if (isZoomWheel(e)) {
        const r = host.getBoundingClientRect()
        setView(
          zoomAround(
            viewRef.current,
            { x: e.clientX - r.left, y: e.clientY - r.top },
            wheelFactor(e.deltaY, e.deltaMode),
            minScale.current,
          ),
        )
      } else {
        const d = wheelPan(e)
        panBy(d.x, d.y)
      }
    }
    host.addEventListener('wheel', onWheel, { passive: false })
    return () => host.removeEventListener('wheel', onWheel)
    // setView kararlıdır.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setView])

  // Boşluk basılıyken sürükleme kaydırır (kartın üstünde de).
  useEffect(() => {
    const down = (e) => {
      if (e.code !== 'Space' && e.key !== ' ') return
      if (isTypingTarget(e.target) || spaceRef.current) return
      const host = hostRef.current
      if (!host || !(host.matches(':hover') || host.contains(document.activeElement))) return
      e.preventDefault()
      spaceRef.current = true
      host.dataset.space = 'true'
    }
    const up = (e) => {
      if (e.code !== 'Space' && e.key !== ' ') return
      spaceRef.current = false
      if (hostRef.current) delete hostRef.current.dataset.space
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [])

  // --- Tıklama (olay devri) ---------------------------------------------------------------------
  const openMenuAt = (id, el, point) => {
    const host = hostRef.current?.getBoundingClientRect()
    const r = el?.getBoundingClientRect?.()
    const anchor =
      host && r ? { x: r.right - host.left - 4, y: r.bottom - host.top + 4 } : { x: 24, y: 24 }
    setFocusedId(id)
    onSelect?.(id)
    setMenu({ id, anchor: point || anchor })
  }
  const onContextMenu = (e) => {
    if (
      e.shiftKey ||
      e.defaultPrevented ||
      dragRef.current ||
      !e.currentTarget.contains(e.target) ||
      e.target.closest(
        'input,button,textarea,select,label,a,img,[contenteditable],[role="menu"],[role="dialog"]',
      )
    )
      return
    const card = e.target.closest('[data-pt-id]')
    if (!card) return
    const selection = window.getSelection()
    if (selection && !selection.isCollapsed && selection.containsNode?.(card, true)) return
    const id = card.getAttribute('data-pt-id')
    if (!index.byId.has(id)) return
    e.preventDefault()
    e.stopPropagation()
    const rect = e.currentTarget.getBoundingClientRect()
    focusCard(id)
    openMenuAt(
      id,
      card,
      e.clientX || e.clientY ? { x: e.clientX - rect.left, y: e.clientY - rect.top } : null,
    )
  }
  const onClick = (e) => {
    if (suppressClick.current) return
    const nodeEl = e.target.closest?.('[data-pt-id]')
    if (!nodeEl) return
    const id = nodeEl.getAttribute('data-pt-id')
    const action = e.target.closest?.('[data-pt-action]')?.getAttribute('data-pt-action')
    if (action === 'menu') openMenuAt(id, e.target.closest('[data-pt-action]'))
    else if (action === 'doc') {
      e.preventDefault()
      const docId = e.target.closest('[data-pt-action]').getAttribute('data-doc-id')
      if (docId) onOpenDoc?.(docId)
    } else if (action === 'toggle') onToggle?.(id)
    else if (action === 'ungroup') {
      toggleGroup(id)
      focusCard(id)
    } else if (action === 'add') onAddChild?.(id)
    else if (action === 'more-docs') {
      onSelect?.(id)
      onOpen?.(id)
    } else if (!e.target.closest?.('input')) {
      setFocusedId(id)
      onSelect?.(id)
    }
  }
  const onDoubleClick = (e) => {
    const nodeEl = e.target.closest?.('[data-pt-id]')
    if (!nodeEl || e.target.closest?.('button, input')) return
    onOpen?.(nodeEl.getAttribute('data-pt-id'))
  }

  // --- Klavye -------------------------------------------------------------------------------------
  const onKeyDown = (e) => {
    if (e.defaultPrevented || isTypingTarget(e.target) || dragRef.current) return
    const id = rovingId
    if (!id) return
    const k = e.key
    const arrow = k === 'ArrowLeft' || k === 'ArrowRight' || k === 'ArrowUp' || k === 'ArrowDown'
    if (arrow && e.altKey) {
      e.preventDefault()
      if (!canEdit) return
      const to = keyMove(index, id, k, parts)
      if (to) {
        if (to.parentId && !expanded.has(to.parentId)) onToggle?.(to.parentId, true)
        quiet(tree.move(id, to)).then(() => focusCard(id))
      }
      return
    }
    if (e.altKey || e.ctrlKey || e.metaKey) return
    if (arrow || k === 'Home' || k === 'End') {
      e.preventDefault()
      if (k === 'ArrowDown' && counts.has(id) && !childrenOf(displayIndex, id).length) {
        toggleGroup(id)
        return
      }
      const r = navTarget(displayIndex, id, k, isOpen)
      if (r.expand) onToggle?.(r.expand, true)
      if (r.id) moveFocus(r.id)
      return
    }
    if (k === 'Enter') {
      e.preventDefault()
      onSelect?.(id)
      onOpen?.(id)
    } else if ((k === 'Insert' || k === '+') && canEdit) {
      e.preventDefault()
      onAddChild?.(id)
    } else if (k === 'F2' && canEdit && !isPendingId(id)) {
      e.preventDefault()
      setRenamingId(id)
    } else if (k === 'Delete' && canEdit && !isPendingId(id)) {
      e.preventDefault()
      onRequestDelete?.(id)
    } else if ((k === 'F10' && e.shiftKey) || k === 'ContextMenu') {
      if (e.target.closest?.('input,button,textarea,select,label,a,img,[contenteditable]')) return
      e.preventDefault()
      e.stopPropagation()
      openMenuAt(id, nodeElOf(id))
    } else if (k === '*') {
      e.preventDefault()
      if (counts.has(id)) toggleGroup(id)
      else onToggle?.(id)
    }
  }
  const onRenameDone = useCallback(
    (id, value, refocus = false) => {
      setRenamingId(null)
      const name = value == null ? null : String(value).trim()
      const cur = treeRef.current.byId.get(id)?.name || ''
      if (name && name !== cur) quiet(treeRef.current.update(id, { name }))
      if (!refocus) return
      wantFocus.current = true
      setFocusedId(id)
      setTimeout(() => focusCard(id), 0)
    },
    [focusCard],
  )

  // --- Belgeyi karta bırakma (yerel HTML5 sürükle-bırak) ------------------------------------------
  const clearDocOver = () => {
    const el = docOverRef.current
    if (el) delete el.dataset.drop
    docOverRef.current = null
  }
  const onDragOver = (e) => {
    if (!canEdit || !hasDocumentDrag(e)) return
    const nodeEl = e.target.closest?.('[data-pt-id]')
    const id = nodeEl?.getAttribute('data-pt-id')
    if (!nodeEl || isPendingId(id)) {
      clearDocOver()
      return
    }
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'link'
    if (docOverRef.current !== nodeEl) {
      clearDocOver()
      docOverRef.current = nodeEl
      nodeEl.dataset.drop = 'child'
    }
  }
  const onDragLeave = (e) => {
    if (!hostRef.current?.contains(e.relatedTarget)) clearDocOver()
  }
  const onDrop = (e) => {
    if (!canEdit || !hasDocumentDrag(e)) return
    const nodeEl = e.target.closest?.('[data-pt-id]')
    clearDocOver()
    if (!nodeEl) return
    e.preventDefault()
    const id = nodeEl.getAttribute('data-pt-id')
    const docId = e.dataTransfer?.getData(DOCUMENT_MIME)
    if (!id || !docId || isPendingId(id)) return
    onSelect?.(id)
    if ((tree.docIdsOf(id) || []).includes(docId)) return
    quiet(tree.linkDocuments(id, [docId]))
  }

  // Kaydırılabilir taşıyıcı odakta kendiliğinden kaymasın (overflow-hidden da kayabilir).
  const onScroll = (e) => {
    e.currentTarget.scrollTop = 0
    e.currentTarget.scrollLeft = 0
  }

  // --- Dış denetimler ---------------------------------------------------------------------------
  useImperativeHandle(
    apiRef,
    () => ({
      fit: () => fit(true),
      ungroupAll: () => setGroups(new Map()),
      zoomIn: () => zoomBy(1.25),
      zoomOut: () => zoomBy(1 / 1.25),
      center: (id) => centerOnId(id),
      focus: (id) => {
        const target = id || rovingId
        if (target) focusCard(target)
      },
      layout: () => layoutRef.current,
    }),
    [fit, zoomBy, centerOnId, focusCard, rovingId],
  )

  // --- Menü -----------------------------------------------------------------------------------
  const menuPart = menu && index.byId.get(menu.id)
  const canGroup =
    menuPart &&
    !matches &&
    expanded.has(menu.id) &&
    childrenOf(parts, menu.id).some(
      (part) => !isPendingId(part.id) && !childrenOf(index, part.id).length,
    )
  const menuItems = menuPart
    ? partActions(
        menu.id,
        {
          tree: partTree,
          expanded,
          onToggle,
          onOpen,
          onExplode,
          onGroup: canGroup ? toggleGroup : null,
          groupedCount: counts.get(menu.id),
          onAddChild,
          onEdit,
          onRequestDelete,
          onRequestLinkDocs,
          onRequestLinkReqs,
          onLevels,
          onCms,
        },
        t,
      )
    : []

  // --- Çizim ------------------------------------------------------------------------------------
  const registerNode = useCallback((key, el) => {
    if (el) nodeEls.current.set(key, el)
    else nodeEls.current.delete(key)
  }, [])
  const edgeRef = (key) => (el) => {
    if (el) edgeEls.current.set(key, el)
    else edgeEls.current.delete(key)
  }

  const dragItem = drag ? index.byId.get(drag.id) : null
  const ghosts = transition?.ghosts.filter((g) => g.item || index.byId.has(g.id)) || []

  return (
    <div
      ref={hostRef}
      className="pt-canvas relative h-full min-h-0 w-full overflow-hidden"
      data-testid="pt-canvas"
      data-dragging={drag ? 'true' : undefined}
      onContextMenu={onContextMenu}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onLostPointerCapture={(e) => {
        if (dragRef.current && dragRef.current.pointerId === e.pointerId) endDrag(false)
      }}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onScroll={onScroll}
    >
      <div
        ref={worldRef}
        className="pt-world"
        role="tree"
        aria-label={label}
        aria-multiselectable="false"
        onKeyDown={onKeyDown}
        onFocus={(e) => {
          const el = e.target.closest?.('[data-pt-id]')
          if (el && e.target.hasAttribute('data-pt-card'))
            setFocusedId(el.getAttribute('data-pt-id'))
        }}
      >
        <svg className="pt-edges" aria-hidden="true">
          {visible.edges.map((e) => {
            const p = layout.nodes.get(e.from)
            const c = layout.nodes.get(e.to)
            const ck = keyOf(e.to)
            return (
              <path
                key={ck}
                ref={edgeRef(ck)}
                className="pt-edge"
                data-pt-child={ck}
                d={edgePath(p, c)}
                data-dim={matches && !matches.has(e.to) ? 'true' : undefined}
                data-hl={selPath.has(e.to) ? 'true' : undefined}
              />
            )
          })}
          {ghosts.map((g) =>
            g.edgeFrom ? (
              <path
                key={g.gkey}
                ref={edgeRef(g.gkey)}
                className="pt-edge"
                data-pt-child={g.gkey}
                data-dim={matches && !matches.has(g.id) ? 'true' : undefined}
                data-hl={selPath.has(g.id) ? 'true' : undefined}
                d={edgePath(g.edgeFrom, g.pos)}
              />
            ) : null,
          )}
        </svg>
        {visible.ids.map((id) => {
          const n = layout.nodes.get(id)
          const item = index.byId.get(id)
          const key = keyOf(id)
          const docs = docsOf(id)
          const kids = childrenOf(displayIndex, id).length
          const [pos, size] = sibPos.get(id) || [1, 1]
          return (
            <ProductTreeNode
              key={key}
              nodeKey={key}
              id={id}
              item={item}
              pos={n}
              depth={n.depth}
              levelLabel={tree.levelName(n.depth)}
              docs={docs}
              docCount={docs.length || Number(item?.documentCount) || 0}
              reqCount={Number(item?.requirementCount) || 0}
              kidCount={kids}
              groupedCount={counts.get(id) || 0}
              hiddenCount={layout.hidden.get(id) || 0}
              open={expanded.has(id)}
              selected={selectedId === id}
              focused={rovingId === id}
              dim={Boolean(matches) && !matches.has(id)}
              hitNonce={matches && matches.has(id) ? matchNonce : 0}
              invalid={Boolean(badSet?.has(id)) && drag?.id !== id}
              placeholder={drag?.id === id}
              pending={isPendingId(id)}
              canEdit={canEdit}
              menuOpen={menu?.id === id}
              renaming={renamingId === id}
              docHref={docHref}
              posInSet={pos}
              setSize={size}
              t={t}
              registerNode={registerNode}
              onRenameDone={onRenameDone}
            />
          )
        })}
        {ghosts.map((g) => {
          if (!g.drawCard) return null
          // Toplanırken belge rozetleri karttan önce kaybolmasın.
          const item = index.byId.get(g.id) || g.item
          const docs = index.byId.has(g.id) ? docsOf(g.id) : []
          return (
            <ProductTreeNode
              key={g.gkey}
              nodeKey={g.gkey}
              id={g.id}
              item={item}
              pos={g.pos}
              depth={g.depth || 1}
              levelLabel={tree.levelName(g.depth || 1)}
              docs={docs}
              docCount={docs.length || Number(item?.documentCount) || 0}
              reqCount={Number(item?.requirementCount) || 0}
              kidCount={g.badge?.kidCount || 0}
              hiddenCount={g.badge?.hiddenCount || 0}
              open={Boolean(g.badge && !g.badge.hiddenCount)}
              selected={selectedId === g.id}
              dim={Boolean(matches) && !matches.has(g.id)}
              ghost
              t={t}
              registerNode={registerNode}
            />
          )
        })}
        <div ref={insertRef} className="pt-insert" aria-hidden="true">
          <span className="pt-insert-line" />
          <span className="pt-insert-cap" style={{ top: -1 }} />
          <span className="pt-insert-cap" style={{ bottom: -1 }} />
        </div>
      </div>

      {!layout.order.length && canEdit && (
        <div className="absolute inset-0 flex items-center justify-center">
          <button
            type="button"
            className="ui-focus inline-flex items-center gap-1.5 rounded-lg border border-dashed border-ui-line bg-ui-surface px-3 py-2 text-sm text-ui-text-2 hover:text-ui-text"
            onClick={() => onAddChild?.(null)}
          >
            <IconPlus size={14} />
            {t('pt.addRoot')}
          </button>
        </div>
      )}

      <div
        className="absolute bottom-3 left-3 z-10 flex items-center rounded-md border border-ui-line bg-ui-surface p-0.5"
        data-pt-noscroll="true"
      >
        <button
          type="button"
          className="ui-focus inline-flex h-6 w-6 items-center justify-center rounded text-ui-text-3 hover:bg-ui-surface-3 hover:text-ui-text"
          aria-label={t('pt.zoom.out')}
          title={t('pt.zoom.out')}
          onClick={() => zoomBy(1 / 1.25)}
          data-testid="pt-zoom-out"
        >
          <span aria-hidden="true" className="text-sm leading-none">
            −
          </span>
        </button>
        <button
          type="button"
          ref={zoomLabelRef}
          className="ui-focus inline-flex h-6 min-w-[40px] items-center justify-center rounded px-1 text-xs tabular-nums text-ui-text-3 hover:bg-ui-surface-3 hover:text-ui-text"
          aria-label={t('pt.zoom.reset')}
          title={t('pt.zoom.reset')}
          onClick={() => {
            const s = sizeRef.current
            animateView(
              zoomAround(viewRef.current, { x: s.w / 2, y: s.h / 2 }, 1 / viewRef.current.k),
            )
          }}
        >
          100%
        </button>
        <button
          type="button"
          className="ui-focus inline-flex h-6 w-6 items-center justify-center rounded text-ui-text-3 hover:bg-ui-surface-3 hover:text-ui-text"
          aria-label={t('pt.zoom.in')}
          title={t('pt.zoom.in')}
          onClick={() => zoomBy(1.25)}
          data-testid="pt-zoom-in"
        >
          <span aria-hidden="true" className="text-sm leading-none">
            +
          </span>
        </button>
        <button
          type="button"
          className="ui-focus inline-flex h-6 items-center justify-center rounded px-1.5 text-xs text-ui-text-3 hover:bg-ui-surface-3 hover:text-ui-text"
          onClick={() => fit(true)}
          title={t('pt.fitHint')}
          data-testid="pt-fit"
        >
          {t('pt.fit')}
        </button>
      </div>

      {/* Sabit taşıyıcı, hızlı yön değişiminde o anki saydamlıktan devam eder. */}
      <div className="pt-minimap absolute bottom-3 right-3 z-10" aria-hidden={!showMinimap}>
        {minimapLayout && (
          <ProductTreeMinimap
            layout={minimapLayout}
            selectedId={selectedId}
            apiRef={minimapApi}
            label={t('pt.minimap')}
            onJump={(pt) => {
              const v = viewRef.current
              const s = sizeRef.current
              stopTween()
              setView({ x: s.w / 2 - pt.x * v.k, y: s.h / 2 - pt.y * v.k, k: v.k })
            }}
          />
        )}
      </div>

      {drag &&
        dragItem &&
        createPortal(
          <div ref={ghostRef} className="pt-ghost" aria-hidden="true" data-testid="pt-ghost">
            <div style={{ transform: `scale(${drag.k})`, transformOrigin: '0 0' }}>
              <div className="pt-ghost-in relative" style={{ width: NODE_W, height: CARD_H }}>
                <ProductTreeNode
                  nodeKey="__ghost"
                  id={drag.id}
                  item={dragItem}
                  pos={{ x: 0, y: 0 }}
                  depth={index.depth.get(drag.id) || 1}
                  levelLabel={tree.levelName(index.depth.get(drag.id) || 1)}
                  docs={docsOf(drag.id)}
                  docCount={docsOf(drag.id).length}
                  reqCount={Number(dragItem.requirementCount) || 0}
                  kidCount={0}
                  hiddenCount={0}
                  ghost
                  t={t}
                />
              </div>
              <div
                ref={reasonRef}
                className="pt-ghost-reason mt-4 inline-block max-w-[224px] rounded-md bg-ui-text px-2 py-1 text-xs font-medium text-ui-surface"
                role="status"
              />
            </div>
          </div>,
          document.body,
        )}

      {menuPart && menuItems.length > 0 && (
        <MapContextMenu
          anchor={menu.anchor}
          containerRef={hostRef}
          label={[t('pt.menu.label'), menuPart.partNo, menuPart.name].filter(Boolean).join(' · ')}
          items={menuItems}
          testId="pt-menu"
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  )
}
