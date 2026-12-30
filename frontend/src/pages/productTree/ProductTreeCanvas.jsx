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
//  Diziliş (treeLayout.js): satırdaki kart sayısı çerçevenin genişliğinden gelir. Açılış ve "Sığdır"
//  (treeView.js) iki temada aynıdır; ağacın ekseni tuvalin ortasındadır.
//
//  Klavye (role=tree, gezici odak): ← → kardeşler, ↑ üst, ↓ ilk çocuk (kapalıysa açar), Home/End,
//  Enter ayrıntı, Insert / + alt kalem, F2 yerinde ad, Delete sil, Alt+oklar taşı (← → sıra,
//  ↑ dışarı, ↓ içeri), Shift+F10 / menü tuşu kart menüsü. Boşluk + sürükle: kaydır. Kardeşler
//  birden çok satırdaysa ↑ ↓ önce komşu satırdaki kardeşe gider.
// ============================================================================
import { motionDuration } from '../../utils/motionTempo.js'
import { themeTraits } from '../../utils/themeTraits.js'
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
import MapZoom, { zoomText } from '../../components/docmap/MapZoom.jsx'
import {
  MINIMAP_H,
  MINIMAP_W,
  isZoomWheel,
  pastThreshold,
  viewportWorld,
  wheelFactor,
  wheelPan,
} from '../../components/docmap/mapMath.js'
import { LONG_PRESS_MS, pinchView } from '../../components/docmap/mapTools.js'
import { isTypingTarget } from '../../components/shell/shortcuts.js'
import { DOCUMENT_MIME, hasDocumentDrag } from './listMoves.js'
import { ancestorIds, childrenOf, keyMove, navTarget, parentIdOf } from './treeModel.js'
import {
  NODE_W,
  cardShape,
  cullLayout,
  edgePath,
  gridFor,
  layoutTree,
  siblingInRow,
} from './treeLayout.js'
import { branchView, closeToFit, fitTree, openTree } from './treeView.js'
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
/** Zemin noktalarının aralığı (haritayla aynı): kart kenarının ve bağların hep arasına düşer. */
const GRID = 32
const noop = () => {}
const quiet = (p) => Promise.resolve(p).catch(noop)
const inView = (p, vp) =>
  !vp.w ||
  !vp.h ||
  (p.x + (p.w ?? NODE_W) >= vp.x &&
    p.x <= vp.x + vp.w &&
    p.y + (p.h ?? 0) >= vp.y &&
    p.y <= vp.y + vp.h)

const clampK = (k, minimum = ZOOM_MIN) => Math.min(ZOOM_MAX, Math.max(minimum, k))
export function zoomAround(view, pt, factor, minimum = ZOOM_MIN) {
  const k = clampK(view.k * factor, minimum)
  const r = k / view.k
  return { x: pt.x - (pt.x - view.x) * r, y: pt.y - (pt.y - view.y) * r, k }
}
// Duran görünüm tam piksele oturur: kart kenarı ve çizgi bulanık kalmaz.
function settle(v, minimum) {
  const px = (typeof window !== 'undefined' && window.devicePixelRatio) || 1
  return { x: Math.round(v.x * px) / px, y: Math.round(v.y * px) / px, k: clampK(v.k, minimum) }
}
// Tuvalin üstünde duran denetimlerin yeri temaya göre değişir, bu yüzden ölçülür.
function coverBoxes(host) {
  const at = host.getBoundingClientRect()
  return [...host.querySelectorAll('[data-pt-cover]')]
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width && r.height)
    .map((r) => ({ x: r.left - at.left, y: r.top - at.top, w: r.width, h: r.height }))
}
const sameDrop = (a, b) =>
  (!a && !b) ||
  (a &&
    b &&
    a.kind === b.kind &&
    a.targetId === b.targetId &&
    a.noop === b.noop &&
    a.reason === b.reason)

/** Bundan küçük genişlik oynaması (kaydırma çubuğu, yuvarlama) kartları yeniden dizdirmez. */
const WIDTH_SLACK = 24
/** Dar tuvalde küçük harita kartların yarısını örter. */
const NARROW = 640
const UNMEASURED = {
  nodes: new Map(),
  order: [],
  edges: [],
  rows: new Map(),
  bounds: null,
  hidden: new Map(),
  cardH: 0,
  lines: 1,
  meta: false,
}

export default function ProductTreeCanvas({
  tree,
  partTree = tree,
  introRef,
  opening = null,
  onAutoClose,
  expanded,
  exportExpanded = expanded,
  onToggle,
  selectedId,
  onSelect,
  onBlank, // boş alana basıldı (kaydırma sayılmaz)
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
  const { t, lang } = useLang()
  const hostRef = useRef(null)
  const gridRef = useRef(null)
  const worldRef = useRef(null)
  const insertRef = useRef(null)
  const ghostRef = useRef(null)
  const reasonRef = useRef(null)
  const zoomLabelRef = useRef(null)
  const minimapApi = useRef(null)
  const viewRef = useRef({ x: 0, y: 0, k: 1 })
  const sizeRef = useRef({ w: 0, h: 0 })
  const widthRef = useRef(null)
  const nodeEls = useRef(new Map())
  const edgeEls = useRef(new Map())
  const prevRef = useRef(null)
  const prevIds = useRef(new Set())
  const localIntroDone = useRef(false)
  const introDone = introRef ?? localIntroDone
  const viewReady = useRef(false)
  const autoView = useRef(null) // 'open' | 'fit': görünümü açılış / Sığdır verdi, kullanıcı oynatmadı
  const reopen = useRef(null)
  const openedRef = useRef(null) // kullanıcının az önce açtığı dal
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

  const [width, setWidth] = useState(null) // dizilişin genişliği; ölçülmeden kart çizilmez
  const [cullRect, setCullRect] = useState(null)
  const [focusedId, setFocusedId] = useState(null)
  const [focusTick, setFocusTick] = useState(0)
  const [renamingId, setRenamingId] = useState(null)
  const [menu, setMenu] = useState(null)
  const [drag, setDrag] = useState(null)
  const [transition, setTransition] = useState(null)
  const [groups, setGroups] = useState(() => new Map())
  const [atLimit, setAtLimit] = useState(0) // yakınlaştırma sonunda ilgili düğme kapanır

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
  const canMove = canEdit && tree.canArrange !== false

  const toggleBranch = (id) => {
    openedRef.current = expanded.has(id) ? null : id
    onToggle?.(id)
  }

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
  // Kart boyu bütün ağaçtan gelir: süzünce ya da dal kapanınca kartlar kısalıp uzamaz.
  const { docIdsOf } = tree
  const shape = useMemo(() => {
    const hasDocs = (it) => Boolean(docIdsOf(it.id)?.length || Number(it.documentCount))
    return cardShape(index.byId.values(), hasDocs, gridFor(width || 0).nodeW)
  }, [index, docIdsOf, width])
  const grid = useMemo(() => ({ ...gridFor(width || 0), ...shape }), [width, shape])
  const layout = useMemo(
    () => (width === null ? UNMEASURED : layoutTree(displayIndex, isOpen, grid)),
    [displayIndex, isOpen, width, grid],
  )
  const layoutRef = useRef(layout)
  layoutRef.current = layout
  const langRef = useRef(lang)
  langRef.current = lang
  const cullOn = layout.order.length > CULL_AT
  const cullOnRef = useRef(cullOn)
  cullOnRef.current = cullOn
  const revealRef = useRef(null)
  const focusReq = useRef(null)
  const showMinimap = layout.order.length >= 8 && !(width > 0 && width < NARROW)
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
        onMotion: (on) =>
          hostRef.current?.toggleAttribute('data-moving', on && themeTraits().glass),
      }),
    [],
  )

  // --- Görünüm (ref + doğrudan DOM) ------------------------------------------------------------
  const applyView = useCallback(() => {
    const v = viewRef.current
    const w = worldRef.current
    if (w) {
      w.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.k})`
      // Çizgi her ölçekte tam pikseldir: iki piksel, uzaktan bakınca bir.
      w.style.setProperty('--pt-line', `${(v.k < 0.5 ? 1 : 2) / v.k}px`)
    }
    const dots = gridRef.current
    if (dots) {
      const g = GRID * v.k
      dots.style.backgroundSize = `${g}px ${g}px`
      dots.style.backgroundPosition = `${Math.round(v.x - g / 2)}px ${Math.round(v.y - g / 4)}px`
      dots.style.backgroundImage = v.k < 0.4 ? 'none' : ''
    }
    if (zoomLabelRef.current) zoomLabelRef.current.textContent = zoomText(v.k, langRef.current)
    setAtLimit(v.k >= ZOOM_MAX ? 1 : v.k <= minScale.current ? -1 : 0)
    const vp = viewportWorld(v, sizeRef.current)
    minimapApi.current?.setViewport(vp)
    if (cullOnRef.current) {
      const c = cullRectRef.current
      if (!c || vp.x < c.x || vp.y < c.y || vp.x + vp.w > c.x + c.w || vp.y + vp.h > c.y + c.h) {
        const mx = Math.max(vp.w * 0.5, NODE_W)
        const my = vp.h * 0.5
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
    (v, auto = null) => {
      viewRef.current = { x: v.x, y: v.y, k: clampK(v.k, minScale.current) }
      autoView.current = auto
      applyView()
    },
    [applyView],
  )
  const animateView = useCallback(
    (target, auto = null) => {
      stopTween()
      const to = settle(target, minScale.current)
      if (!motionAllowed()) {
        setView(to, auto)
        return
      }
      const from = { ...viewRef.current }
      if (from.x === to.x && from.y === to.y && from.k === to.k) {
        autoView.current = auto
        return
      }
      let start = null
      const step = (now) => {
        if (start == null) start = now
        const p = motionAllowed() ? Math.min(1, (now - start) / motionDuration(GLIDE_MS)) : 1
        const e = EASE_OUT(p)
        setView(
          p === 1
            ? to
            : {
                x: from.x + (to.x - from.x) * e,
                y: from.y + (to.y - from.y) * e,
                k: from.k + (to.k - from.k) * e,
              },
          auto,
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
  /** `opening`: ağaç sığmıyorsa bütünü yerine okunur boyda üst satırları gösterir. */
  const fit = useCallback(
    (animate = true, opening = false) => {
      const covers = coverBoxes(hostRef.current)
      const whole = fitTree(layoutRef.current, sizeRef.current, covers)
      if (!whole) return
      // Büyük ağaçları da bütünüyle göster. Yakınlaştırma ilk adımda sıçramasın.
      minScale.current = Math.min(ZOOM_MIN, whole.k)
      viewReady.current = true
      const v = opening ? openTree(layoutRef.current, sizeRef.current, covers) : whole
      const mode = opening ? 'open' : 'fit'
      if (animate) animateView(v, mode)
      else setView(settle(v, minScale.current), mode)
    },
    [animateView, setView],
  )
  // Sığmayan ağaç ilk açılışta düzey düzey kapanır. Bir kez karar verilir: pencere boyu değişince
  // dal açılıp kapanmaz. Genişlik çerçeveden gelir, açık yan panel fazladan dal kapattırmaz.
  const trimmedRef = useRef(null)
  const trim = () => {
    if (trimmedRef.current === layout) return true
    const plan = opening?.current
    const host = hostRef.current
    const size = { w: widthRef.current, h: sizeRef.current.h }
    if (!plan || plan.done || !host || !size.w || !size.h || !layout.order.length) return false
    plan.done = true
    const beside = size.w - sizeRef.current.w
    const covers = coverBoxes(host).map((c) => ({ ...c, x: c.x + beside }))
    const keep = new Set([...plan.keep, ...ancestorIds(index, selectedId)])
    const closed = closeToFit(displayIndex, expanded, grid, size, covers, keep)
    if (!closed.size) return false
    trimmedRef.current = layout
    onAutoClose?.(closed)
    return true
  }
  const trimRef = useRef(trim)
  trimRef.current = trim
  const centerOnId = useCallback(
    (id, animate = true) => {
      const n = layoutRef.current.nodes.get(id)
      if (!n) return
      const v = viewRef.current
      const s = sizeRef.current
      const to = {
        x: Math.round(s.w / 2 - n.cx * v.k),
        y: Math.round(s.h / 2 - (n.y + n.h / 2) * v.k),
        k: v.k,
      }
      if (animate) animateView(to)
      else setView(to)
    },
    [animateView, setView],
  )
  /** `mode` verilirse ortalamaz, gereken kadar kayar ve görünüm kendiliğinden verilmiş sayılır. */
  const ensureVisible = useCallback(
    (id, mode = null) => {
      const n = layoutRef.current.nodes.get(id)
      if (!n) return
      const v = viewRef.current
      const s = sizeRef.current
      const m = 24
      const sx = n.x * v.k + v.x
      const sy = n.y * v.k + v.y
      const sw = n.w * v.k
      const sh = n.h * v.k
      if (sx >= m && sy >= m && sx + sw <= s.w - m && sy + sh <= s.h - m) return
      if (!mode) centerOnId(id)
      else
        animateView(
          {
            x: v.x + Math.max(0, m - sx) - Math.max(0, sx + sw + m - s.w),
            y: v.y + Math.max(0, m - sy) - Math.max(0, sy + sh + m - s.h),
            k: v.k,
          },
          mode,
        )
    },
    [animateView, centerOnId],
  )

  // Ölçü: ResizeObserver (yoksa bir kez okunur). Satır genişliği çerçeveden gelir: ayrıntı paneli
  // açılınca ağaç yeniden dizilmez, seçili kart görünür kalır.
  const selectedRef = useRef(selectedId)
  selectedRef.current = selectedId
  const measure = useCallback(() => {
    const host = hostRef.current
    if (!host) return
    const old = sizeRef.current
    const size = { w: host.clientWidth || 0, h: host.clientHeight || 0 }
    sizeRef.current = size
    const frame = (host.closest('[data-pt-frame]') || host).clientWidth || 0
    const settled = widthRef.current
    if (settled === null || (!dragRef.current && Math.abs(frame - settled) >= WIDTH_SLACK)) {
      // Yeni diziliş çizilince, kullanıcı oynatmadıysa görünüm yeniden ortalanır.
      reopen.current = viewReady.current ? autoView.current : 'open'
      widthRef.current = frame
      setWidth(frame)
    } else if (size.w && size.h && layoutRef.current.order.length) {
      const mode = autoView.current
      if (!viewReady.current) {
        if (!trimRef.current()) fit(false, true)
      } else if (size.w < old.w) {
        if (selectedRef.current) ensureVisible(selectedRef.current, mode)
      } else if (mode && (size.w > old.w || Math.abs(size.h - old.h) >= WIDTH_SLACK))
        fit(true, mode === 'open')
    }
    applyView()
  }, [applyView, ensureVisible, fit])
  useLayoutEffect(() => {
    measure()
    if (typeof ResizeObserver !== 'function') return undefined
    const ro = new ResizeObserver(measure)
    ro.observe(hostRef.current)
    return () => ro.disconnect()
  }, [measure])
  // Sürüklerken değişen genişlik bırakınca uygulanır.
  useLayoutEffect(() => {
    if (!drag) measure()
  }, [drag, measure])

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
    if (layout === UNMEASURED) return
    // Kapanacak düzeyler varsa ilk çizim hiç görünmeden kısa ağaç kurulur.
    if (!viewReady.current && trimRef.current()) return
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
      row: new Map(),
      places: new Map(),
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
      const offset = badge.offsetLeft + badge.offsetWidth / 2 - layout.nodes.get(id).w / 2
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
      next.pos.set(key, { x: n.x, y: n.y, w: n.w, h: n.h })
      next.idOf.set(key, id)
      next.parentKeyOf.set(key, parent)
      next.items.set(key, index.byId.get(id))
      next.depth.set(key, n.depth)
      next.row.set(key, n.row)
      next.places.set(key, n.place)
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
    const settled = viewReady.current
    if (!settled || reopen.current) {
      const mode = reopen.current
      reopen.current = null
      fit(settled, mode !== 'fit')
    }
    const opened = openedRef.current
    openedRef.current = null
    const before = opened && prev?.pos.get(kf(opened))
    // Görünümü kullanıcı ayarladıysa yerinde kalır.
    if (settled && before && autoView.current && layout.nodes.has(opened)) {
      const v = viewRef.current
      const top = before.y * v.k + v.y
      const covers = coverBoxes(hostRef.current)
      animateView(branchView(layout, sizeRef.current, covers, opened, top), autoView.current)
    }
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
      const rows = layout.rows.size
      const step = rows > 1 ? Math.min(48, (INTRO_TOTAL_MS - ENTER_MS) / (rows - 1)) : 0
      for (const [key, to] of next.pos)
        tracks.set(key, {
          from: { x: to.x, y: to.y - 6, s: 0.99, o: 0 },
          to,
          delay: (next.row.get(key) - 1) * step,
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
            siblings: next.places.get(key),
            closing: false,
          }),
        )
      } else {
        // Yeni kalem, yerleşimdeki üstünün altından büyür.
        const p = parent && (tracks.get(parent)?.from || rest(parent))
        const origin = p ? { x: p.x, y: p.y + to.h * (p.s ?? 1) } : { x: to.x, y: to.y - 6 }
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
          siblings: prev.places.get(key),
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
    animateView,
    layout,
    narrowed,
    index,
    animator,
    fit,
    introDone,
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
    if (!treeRef.current.canEdit || treeRef.current.canArrange === false || isPendingId(id) || !el)
      return false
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
            {
              from: { ...gw, s: 1, o: 1 },
              to: { x: to.x, y: to.y, w: to.w, h: to.h, s: 1, o: 1 },
              dur: GLIDE_MS,
            },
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
      if (e.pointerType === 'touch' && canMove)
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
      if (cand.type !== 'touch' && canMove && !isPendingId(cand.id)) {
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
    if (!nodeEl) {
      if (!e.target.closest?.('button, input, a, [role="menu"]')) onBlank?.()
      return
    }
    const id = nodeEl.getAttribute('data-pt-id')
    const action = e.target.closest?.('[data-pt-action]')?.getAttribute('data-pt-action')
    if (action === 'menu') openMenuAt(id, e.target.closest('[data-pt-action]'))
    else if (action === 'doc') {
      e.preventDefault()
      const docId = e.target.closest('[data-pt-action]').getAttribute('data-doc-id')
      if (docId) onOpenDoc?.(docId)
    } else if (action === 'toggle') toggleBranch(id)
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
      if (!canMove) return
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
      const dir = k === 'ArrowUp' ? -1 : k === 'ArrowDown' && !r.id ? 1 : 0
      const near = dir && siblingInRow(layout, displayIndex, id, dir)
      if (r.expand) onToggle?.(r.expand, true)
      if (near || r.id) moveFocus(near || r.id)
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
      else toggleBranch(id)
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
      // Açılışta yer için kapanan dallar indirilen görselde yer alır.
      exportLayout: () =>
        exportExpanded === expanded
          ? layoutRef.current
          : layoutTree(displayIndex, (id) => exportExpanded.has(id), grid),
    }),
    [fit, zoomBy, centerOnId, focusCard, rovingId, exportExpanded, expanded, displayIndex, grid],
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
          onToggle: toggleBranch,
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

  // Seçili yolun çizgisi ortak gövdede öbürlerinin altında kalmasın diye en son çizilir.
  const rank = (e) => (selPath.has(e.to) ? 2 : matches?.has(e.to) ? 1 : 0)
  const paths =
    selPath.size || matches ? [...visible.edges].sort((a, b) => rank(a) - rank(b)) : visible.edges
  const dragItem = drag ? index.byId.get(drag.id) : null
  const dragWidth = layout.nodes.get(drag?.id)?.w ?? NODE_W
  const { cardH, lines, meta } = layout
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
      <div ref={gridRef} className="pt-grid" aria-hidden="true" />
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
          {paths.map((e) => {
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
              lines={lines}
              meta={meta}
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
              lines={lines}
              meta={meta}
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

      {layout !== UNMEASURED && !layout.order.length && canEdit && (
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

      {/* Haritayla aynı köşe ve ölçü. Küçük harita çizilmiyorsa yakınlaştırma onun yerine iner. */}
      {layout !== UNMEASURED && (
        <div className="pt-corner pointer-events-none absolute z-10 flex flex-col gap-2">
          <div
            className="pt-zoom"
            data-low={showMinimap ? undefined : 'true'}
            data-pt-noscroll="true"
            data-pt-cover=""
          >
            <MapZoom
              prefix="pt"
              t={t}
              lang={lang}
              scale={viewRef.current.k}
              percentRef={zoomLabelRef}
              min={atLimit < 0 ? Infinity : 0}
              max={atLimit > 0 ? 0 : Infinity}
              onZoomIn={() => zoomBy(1.25)}
              onZoomOut={() => zoomBy(1 / 1.25)}
              onReset={() => zoomBy(1 / viewRef.current.k)}
              onFit={() => fit(true)}
              labels={{
                in: t('pt.zoom.in'),
                out: t('pt.zoom.out'),
                reset: t('pt.zoom.reset'),
                fit: t('pt.fitHint'),
              }}
            />
          </div>
          {/* Sabit taşıyıcı, hızlı yön değişiminde o anki saydamlıktan devam eder. */}
          <div
            className="pt-minimap"
            style={{ width: MINIMAP_W, height: MINIMAP_H }}
            aria-hidden={!showMinimap}
            data-pt-cover={showMinimap ? '' : undefined}
          >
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
        </div>
      )}

      {drag &&
        dragItem &&
        createPortal(
          <div ref={ghostRef} className="pt-ghost" aria-hidden="true" data-testid="pt-ghost">
            <div style={{ transform: `scale(${drag.k})`, transformOrigin: '0 0' }}>
              <div className="pt-ghost-in relative" style={{ width: dragWidth, height: cardH }}>
                <ProductTreeNode
                  nodeKey="__ghost"
                  id={drag.id}
                  item={dragItem}
                  pos={{ x: 0, y: 0, w: dragWidth, h: cardH }}
                  lines={lines}
                  meta={meta}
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
