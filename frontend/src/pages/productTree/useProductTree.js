// ============================================================================
//  useProductTree.js — Ürün ağacı verisi ve işlemleri (paylaşılan arayüz; iki ajan bunu kullanır).
//  Yükleme: GET /components + /component-documents + /component-levels + projenin okunabilen
//  belgeleri (/spec-documents). Yalnız bileşen listesi zorunludur; bağ / seviye / belge listesi
//  alınamazsa (ör. sunucu henüz eski sürüm) sayfa yine çalışır (boş bağ, varsayılan seviye adları).
//
//  Bütün değişiklikler İYİMSERDİR (useDocumentMap kalıbı): ekran hemen değişir, sunucu reddederse
//  o işlem geri alınır, bildirim (toast) çıkar ve söz sunucu hatasıyla REDDEDİLİR (`err.code`).
//  `{ inline: true }` (create / update / remove / setLevels): hatayı çağıran (pencere, yerinde alan) kendi
//  yerinde gösterir, bu yüzden bildirim (toast) çıkmaz; yoksa her hata bildirilir.
//  move(id, { parentId, index }): index, taşınan kalem eski yerinden ÇIKARILDIKTAN sonraki kardeş
//  listesindeki 0 tabanlı yerdir (P(A,B,C) içinde A'yı C'nin arkasına taşımak { P, 2 }).
//  pathOf(id): atalar + kalemin kendisi (kökten başlayarak).
//  Geri al / yinele (oturum boyunca, 50 adım): taşıma, ekleme, bağlama / bağ kaldırma, ad ve alan
//  düzenleme. Silme geri alınmaz (gerekçeli, etki özetli). Hedefi artık olmayan adım yığından düşer.
//  Başarısız adım da yığından düşer ve bildirilir.
//  Eklemenin geri alınması altına sonradan bir şey asıldıysa reddedilir.
//
//  Geçici kimlik: eklenen kalem sunucu yanıtına dek `tmp-N` kimliğiyle görünür; yanıt gelince
//  gerçek kimliğe döner. `keyOf(id)` çizimde kararlı anahtar verir (kart yeniden kurulmaz,
//  canlandırma "yeni kart" sanmaz); `resolveId(tmp)` gerçek kimliği verir.
// ============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { REQ_COMPONENT_KEYS } from '../../utils/permissions.js'
import { emitApiError, emitNotice } from '../../utils/notify.js'
import { listSpecDocuments } from '../../services/specDocumentsService.js'
import {
  createComponent,
  deleteComponent,
  restoreComponent,
  getComponentDeleteImpact,
  getComponentLevels,
  linkComponentDocuments,
  listComponentDocuments,
  listComponents,
  moveComponent,
  putComponentLevels,
  suggestComponentPartNo,
  unlinkComponentDocument,
  updateComponent,
} from '../../services/productTreeService.js'
import {
  emptyHistory,
  pushStep,
  settle,
  takeRedo,
  takeUndo,
} from '../../components/docmap/mapTools.js'
import {
  applyMove,
  buildIndex,
  childrenOf as childrenIn,
  descendantIds,
  pathOf as pathIn,
  placeOf,
} from './treeModel.js'

const EMPTY = Object.freeze([])
const KNOWN_ERRORS = {
  COMPONENT_CYCLE: 'pt.err.cycle',
  COMPONENT_DEPTH: 'pt.err.depth',
}
/** Varsayılan seviye adları (proje ayarı yoksa): 1..4, daha derini "Seviye N". */
export const DEFAULT_LEVEL_KEYS = ['pt.level.d1', 'pt.level.d2', 'pt.level.d3', 'pt.level.d4']

/** Kalem formunun kendi alanına yazdığı hatalar (ProductItemDialog): bildirim çıkmaz. */
export const isFormError = (err) => /^COMPONENT_NAME|PART_NO/.test(String(err?.code || ''))

// Çıkan bildirim sayısı: geri al / yinele adımı hiç bildirim üretmeden başarısız olduysa genel bildirim çıkar.
let noticed = 0
const say = (...args) => {
  noticed += 1
  emitNotice(...args)
}

/**
 * Hata bildirimi. `inline`: hatayı çağıran (pencere, yerinde alan) kendi yerinde gösteriyor; çifte
 * gösterim olmasın diye bildirim çıkmaz.
 */
export function notifyTreeError(err, inline = false) {
  if (inline) return
  noticed += 1
  const key = KNOWN_ERRORS[err?.code]
  if (key) emitNotice(key, 'error')
  else emitApiError(err)
}

const arr = (v) => (Array.isArray(v) ? v : Array.isArray(v?.data) ? v.data : [])

/** Belge listesi satırı -> ağacın belge kaydı. */
export function toTreeDocument(d) {
  return {
    id: d.id,
    code: d.documentNumber || d.code || '',
    title: d.title || '',
    status: d.displayStatus || d.status || 'draft',
    typeCode: d.typeCode || d.type?.shortCode || d.shortCode || '',
    versionLabel: d.versionLabel || '',
  }
}

const isPending = (id) => String(id || '').startsWith('tmp-')
let tmpSeq = 0

export function useProductTree(projectId) {
  const { t } = useLang()
  const { can, isProjectLead } = useAuth()
  const canEdit =
    Boolean(isProjectLead) || REQ_COMPONENT_KEYS.some((key) => Boolean(can?.('write', key)))
  const canManageLevels = Boolean(isProjectLead) || Boolean(can?.('manage_documents'))

  const [state, setState] = useState({
    status: 'loading',
    error: null,
    items: EMPTY,
    links: EMPTY,
    levels: EMPTY,
    levelsDefault: false,
    documents: EMPTY,
  })
  const canArrange = canEdit && state.pilotProject === projectId && Boolean(projectId)
  const itemsRef = useRef(EMPTY)
  const linksRef = useRef(EMPTY)
  const levelsRef = useRef(EMPTY)
  const defaultRef = useRef(false)
  const pidRef = useRef(projectId)
  pidRef.current = projectId
  const seq = useRef(0)
  const inflight = useRef(0)
  // Geçici -> gerçek kimlik ve gerçek -> ilk (kararlı) anahtar.
  const renamed = useRef(new Map())
  const stable = useRef(new Map())
  // Geri alınan eklemenin yeniden kurulunca aldığı kimlik (eski kimlik -> yeni).
  const alias = useRef(new Map())
  const [hist, setHist] = useState(emptyHistory)
  const histRef = useRef(hist)
  histRef.current = hist
  const histBusy = useRef(false)
  const histGen = useRef(0)

  const setItems = useCallback((fn) => {
    setState((s) => {
      const items = fn(s.items)
      itemsRef.current = items
      return { ...s, items }
    })
  }, [])
  const setLinks = useCallback((fn) => {
    setState((s) => {
      const links = fn(s.links)
      linksRef.current = links
      return { ...s, links }
    })
  }, [])

  const load = useCallback(async () => {
    const pid = projectId
    if (!pid) return
    const my = ++seq.current
    setState((s) => ({ ...s, status: s.status === 'ready' ? 'ready' : 'loading', error: null }))
    const [comps, links, levels, docs] = await Promise.allSettled([
      listComponents(pid),
      listComponentDocuments(pid),
      getComponentLevels(pid),
      listSpecDocuments(pid),
    ])
    if (my !== seq.current) return
    if (comps.status === 'rejected') {
      setState((s) => ({ ...s, status: 'error', error: comps.reason }))
      return
    }
    const items = arr(comps.value)
    const linkRows = links.status === 'fulfilled' ? arr(links.value) : []
    const levelRows =
      levels.status === 'fulfilled' && Array.isArray(levels.value?.levels)
        ? levels.value.levels
        : []
    const documents = docs.status === 'fulfilled' ? arr(docs.value).map(toTreeDocument) : []
    itemsRef.current = items
    linksRef.current = linkRows
    levelsRef.current = levelRows
    defaultRef.current = levels.status === 'fulfilled' && levels.value?.isDefault === true
    setState({
      status: 'ready',
      error: null,
      items,
      links: linkRows,
      levels: levelRows,
      pilotProject: levels.status === 'fulfilled' && levels.value?.canArrange === true ? pid : null,
      levelsDefault: levels.status === 'fulfilled' && levels.value?.isDefault === true,
      documents,
    })
  }, [projectId])

  useEffect(() => {
    setHist(emptyHistory())
    load()
  }, [load])

  const index = useMemo(() => buildIndex(state.items), [state.items])
  const indexRef = useRef(index)
  indexRef.current = index

  const linkIndex = useMemo(() => {
    const byComp = new Map()
    const byDoc = new Map()
    for (const l of state.links) {
      if (!byComp.has(l.componentId)) byComp.set(l.componentId, [])
      byComp.get(l.componentId).push(l.documentId)
      if (!byDoc.has(l.documentId)) byDoc.set(l.documentId, [])
      byDoc.get(l.documentId).push(l.componentId)
    }
    return { byComp, byDoc }
  }, [state.links])

  const pushHistory = useCallback((step) => {
    histGen.current += 1
    setHist((h) => pushStep(h, step))
  }, [])

  const rid = useCallback((id) => {
    let x = id
    const seen = new Set()
    while (alias.current.has(x) && !seen.has(x)) {
      seen.add(x)
      x = alias.current.get(x)
    }
    return renamed.current.get(x) || x
  }, [])
  const exists = (id) => buildIndex(itemsRef.current).byId.has(rid(id))

  // Sunucunun döndürdüğü tam liste: henüz yazılmamış (tmp) kalemler korunur. Başka bir işlem
  // yoldayken eski liste yeni iyimser değişikliği ezmesin diye yalnız tek işlem varken uygulanır.
  const adoptServerList = useCallback(
    (rows) => {
      if (!Array.isArray(rows) || inflight.current > 1) return
      setItems((items) => [...rows, ...items.filter((x) => isPending(x.id))])
    },
    [setItems],
  )

  const track = async (fn) => {
    inflight.current += 1
    try {
      return await fn()
    } finally {
      inflight.current -= 1
    }
  }

  // --- Taşıma ----------------------------------------------------------------------------------
  const moveRaw = useCallback(
    async (rawId, to, { record = true } = {}) => {
      if (!canArrange) return false
      const id = rid(rawId)
      const idx = buildIndex(itemsRef.current)
      if (!idx.byId.has(id)) return false
      if (isPending(id) || isPending(to?.parentId)) {
        say('pt.err.pending', 'info')
        return false
      }
      const target = { parentId: to?.parentId ?? null, index: Number(to?.index) || 0 }
      const from = placeOf(idx, id)
      if ((from.parentId ?? null) === target.parentId && from.index === target.index) return true
      setItems((items) => applyMove(items, id, target))
      return track(async () => {
        try {
          const res = await moveComponent(pidRef.current, id, target)
          adoptServerList(res?.components)
          if (record) pushHistory({ type: 'move', id, from, to: target })
          return true
        } catch (err) {
          setItems((items) => applyMove(items, id, from))
          notifyTreeError(err)
          throw err
        }
      })
    },
    [canArrange, rid, setItems, adoptServerList, pushHistory],
  )

  // --- Ekleme ----------------------------------------------------------------------------------
  const createRaw = useCallback(
    async (body, { record = true, inline = false } = {}) => {
      const parentId = body?.parentId ? rid(body.parentId) : null
      if (isPending(parentId)) {
        say('pt.err.pending', 'info')
        return null
      }
      const clean = {
        name: String(body?.name || '').trim(),
        ...(parentId ? { parentId } : {}),
        ...(body?.partNo ? { partNo: String(body.partNo).trim() } : {}),
        ...(body?.description ? { description: body.description } : {}),
      }
      const idx = buildIndex(itemsRef.current)
      const tmp = {
        id: `tmp-${++tmpSeq}`,
        parentId,
        name: clean.name,
        description: clean.description || '',
        partNo: clean.partNo || '',
        sortIndex: childrenIn(idx, parentId).length,
        clearanceLevel: null,
        childCount: 0,
        requirementCount: 0,
        documentCount: 0,
      }
      setItems((items) => [...items, tmp])
      return track(async () => {
        try {
          const saved = await createComponent(pidRef.current, clean)
          const item = { ...tmp, ...(saved || {}) }
          if (item.id !== tmp.id) {
            renamed.current.set(tmp.id, item.id)
            stable.current.set(item.id, stable.current.get(tmp.id) || tmp.id)
          }
          setItems((items) => items.map((x) => (x.id === tmp.id ? item : x)))
          if (record) pushHistory({ type: 'create', id: item.id, body: clean })
          return item
        } catch (err) {
          setItems((items) => items.filter((x) => x.id !== tmp.id))
          notifyTreeError(err, inline)
          throw err
        }
      })
    },
    [rid, setItems, pushHistory],
  )

  // --- Düzenleme -------------------------------------------------------------------------------
  const updateRaw = useCallback(
    async (rawId, patch, { record = true, inline = false } = {}) => {
      const id = rid(rawId)
      const cur = itemsRef.current.find((x) => x.id === id)
      if (!cur || !patch) return false
      if (isPending(id)) {
        say('pt.err.pending', 'info')
        return false
      }
      const keys = Object.keys(patch).filter((k) => ['name', 'description', 'partNo'].includes(k))
      if (!keys.length) return true
      const after = Object.fromEntries(keys.map((k) => [k, patch[k]]))
      const before = Object.fromEntries(keys.map((k) => [k, cur[k] ?? '']))
      if (keys.every((k) => (before[k] ?? '') === (after[k] ?? ''))) return true
      setItems((items) => items.map((x) => (x.id === id ? { ...x, ...after } : x)))
      return track(async () => {
        try {
          const saved = await updateComponent(pidRef.current, id, after)
          if (saved && typeof saved === 'object')
            setItems((items) => items.map((x) => (x.id === id ? { ...x, ...saved } : x)))
          if (record) pushHistory({ type: 'update', id, before, after })
          return true
        } catch (err) {
          setItems((items) => items.map((x) => (x.id === id ? { ...x, ...before } : x)))
          notifyTreeError(err, inline)
          throw err
        }
      })
    },
    [rid, setItems, pushHistory],
  )

  // --- Silme ve arşivden geri yükleme --------------------------------------------------------------------
  const remove = useCallback(
    async (rawId, reason, { inline = false, record = true, step } = {}) => {
      const id = rid(rawId)
      const idx = buildIndex(itemsRef.current)
      if (!idx.byId.has(id) || isPending(id)) return false
      const gone = descendantIds(idx, id)
      gone.add(id)
      const removedItems = itemsRef.current.filter((x) => gone.has(x.id))
      const removedLinks = linksRef.current.filter((l) => gone.has(l.componentId))
      setItems((items) => items.filter((x) => !gone.has(x.id)))
      setLinks((ls) => ls.filter((l) => !gone.has(l.componentId)))
      return track(async () => {
        try {
          const pid = pidRef.current
          const deleted = await deleteComponent(pid, id, reason)
          if (canArrange && pid === pidRef.current && deleted?.archiveId) {
            if (record) pushHistory({ type: 'remove', id, reason, archiveId: deleted.archiveId })
            else if (step) step.archiveId = deleted.archiveId
          }
          return true
        } catch (err) {
          setItems((items) => {
            const have = new Set(items.map((x) => x.id))
            return [...items, ...removedItems.filter((x) => !have.has(x.id))]
          })
          setLinks((ls) => [...ls, ...removedLinks])
          notifyTreeError(err, inline)
          throw err
        }
      })
    },
    [rid, setItems, setLinks, canArrange, pushHistory],
  )

  const restore = useCallback(
    async (archiveId, fromHistory = false) => {
      if (!canArrange) throw new Error('PERMISSION_DENIED')
      const pid = pidRef.current
      const result = await restoreComponent(pid, archiveId)
      const n = (result?.skipped?.requirements || 0) + (result?.skipped?.documents || 0)
      if (n) say('pt.restore.skipped', 'info', { n })
      if (pid !== pidRef.current) return result
      if (!fromHistory) {
        histGen.current += 1
        setHist(emptyHistory())
      }
      await load()
      return result
    },
    [canArrange, load],
  )

  // --- Belge bağları ---------------------------------------------------------------------------
  const bumpDocs = useCallback(
    (id, n) =>
      setItems((items) =>
        items.map((x) =>
          x.id === id
            ? { ...x, documentCount: Math.max(0, (Number(x.documentCount) || 0) + n) }
            : x,
        ),
      ),
    [setItems],
  )

  const linkRaw = useCallback(
    async (rawId, documentIds, { record = true } = {}) => {
      const id = rid(rawId)
      if (isPending(id)) {
        say('pt.err.pending', 'info')
        return false
      }
      if (!itemsRef.current.some((x) => x.id === id)) return false
      const have = new Set(
        linksRef.current.filter((l) => l.componentId === id).map((l) => l.documentId),
      )
      const ids = [...new Set((documentIds || []).map(String))].filter((d) => !have.has(d))
      if (!ids.length) return true
      const rows = ids.map((documentId) => ({ componentId: id, documentId }))
      setLinks((ls) => [...ls, ...rows])
      bumpDocs(id, ids.length)
      return track(async () => {
        try {
          await linkComponentDocuments(pidRef.current, id, ids)
          if (record) pushHistory({ type: 'link', id, documentIds: ids })
          return true
        } catch (err) {
          const drop = new Set(ids)
          setLinks((ls) => ls.filter((l) => !(l.componentId === id && drop.has(l.documentId))))
          bumpDocs(id, -ids.length)
          notifyTreeError(err)
          throw err
        }
      })
    },
    [rid, setLinks, bumpDocs, pushHistory],
  )

  const unlinkRaw = useCallback(
    async (rawId, documentId, { record = true } = {}) => {
      const id = rid(rawId)
      const at = linksRef.current.findIndex(
        (l) => l.componentId === id && l.documentId === documentId,
      )
      if (at < 0) return true
      const row = linksRef.current[at]
      setLinks((ls) => ls.filter((l) => l !== row))
      bumpDocs(id, -1)
      return track(async () => {
        try {
          await unlinkComponentDocument(pidRef.current, id, documentId)
          if (record) pushHistory({ type: 'unlink', id, documentIds: [documentId] })
          return true
        } catch (err) {
          setLinks((ls) => {
            const n = [...ls]
            n.splice(Math.min(at, n.length), 0, row)
            return n
          })
          bumpDocs(id, 1)
          notifyTreeError(err)
          throw err
        }
      })
    },
    [rid, setLinks, bumpDocs, pushHistory],
  )

  // --- Seviye adları ---------------------------------------------------------------------------
  const setLevels = useCallback(async (levels, { inline = false } = {}) => {
    const next = (Array.isArray(levels) ? levels : []).map((s) => String(s ?? '').trim())
    const before = levelsRef.current
    const beforeDefault = defaultRef.current
    levelsRef.current = next
    defaultRef.current = false
    setState((s) => ({ ...s, levels: next, levelsDefault: false }))
    try {
      const res = await putComponentLevels(pidRef.current, next)
      if (Array.isArray(res?.levels)) {
        levelsRef.current = res.levels
        setState((s) => ({ ...s, levels: res.levels }))
      }
      return true
    } catch (err) {
      levelsRef.current = before
      defaultRef.current = beforeDefault
      setState((s) => ({ ...s, levels: before, levelsDefault: beforeDefault }))
      notifyTreeError(err, inline)
      throw err
    }
  }, [])

  // --- Geri al / yinele ------------------------------------------------------------------------
  // Eklemenin geri alınması: altına sonradan bir şey (alt kalem, bağ, gereksinim) asıldıysa
  // zorla silmek yerine reddedilir.
  const hangsUnder = async (id) => {
    const real = rid(id)
    const idx = buildIndex(itemsRef.current)
    if (childrenIn(idx, real).length > 0) return true
    if (linksRef.current.some((l) => l.componentId === real)) return true
    if ((Number(idx.byId.get(real)?.requirementCount) || 0) > 0) return true
    const res = await getComponentDeleteImpact(pidRef.current, real)
    const n = (v) => Number(v) || 0
    return (
      n(res?.children ?? res?.childCount) +
        n(res?.requirements ?? res?.requirementCount) +
        n(res?.documents ?? res?.documentCount) >
      0
    )
  }
  const runStep = async (step, dir) => {
    const fwd = dir === 'redo'
    switch (step.type) {
      case 'remove':
        if (!fwd) {
          await restore(step.archiveId, true)
          return true
        }
        if (!exists(step.id)) return 'gone'
        if (await hangsUnder(step.id)) {
          say('pt.history.addBusy', 'info')
          return 'refused'
        }
        return remove(step.id, step.reason, { record: false, step })
      case 'move':
        if (!exists(step.id)) return 'gone'
        return moveRaw(step.id, fwd ? step.to : step.from, { record: false })
      case 'create': {
        if (fwd && step.archiveId) {
          await restore(step.archiveId, true)
          return true
        }
        if (fwd) {
          const item = await createRaw(step.body || {}, { record: false })
          if (item) alias.current.set(rid(step.id), item.id)
          return Boolean(item)
        }
        if (!exists(step.id)) return 'gone'
        if (await hangsUnder(step.id)) {
          say('pt.history.addBusy', 'info')
          return 'refused'
        }
        return remove(step.id, t('pt.undo.reason'), { record: false, step })
      }
      case 'update': {
        if (!exists(step.id)) return 'gone'
        return updateRaw(step.id, fwd ? step.after : step.before, { record: false })
      }
      case 'link':
      case 'unlink': {
        if (!exists(step.id)) return 'gone'
        const add = step.type === 'link' ? fwd : !fwd
        if (add) return linkRaw(step.id, step.documentIds, { record: false })
        let ok = true
        for (const d of step.documentIds)
          ok = (await unlinkRaw(step.id, d, { record: false })) && ok
        return ok
      }
      default:
        return false
    }
  }
  // Başarısız adım yığından düşer (düğme takılı kalmaz) ve kullanıcıya bildirilir.
  const travel = async (dir) => {
    if (histBusy.current || !canEdit) return false
    const taken = dir === 'undo' ? takeUndo(histRef.current) : takeRedo(histRef.current)
    if (!taken) return false
    histBusy.current = true
    histRef.current = taken.history
    setHist(taken.history)
    const gen = histGen.current
    const seen = noticed
    let ok
    try {
      ok = await runStep(taken.step, dir)
    } catch (error) {
      if (taken.step.archiveId && noticed === seen) notifyTreeError(error)
      ok = false
    }
    histBusy.current = false
    if (ok === 'gone') {
      say('pt.history.gone', 'info')
      return false
    }
    if (!ok || ok === 'refused') {
      if (taken.step.archiveId && gen === histGen.current)
        setHist((h) => settle(h, taken.step, dir, false))
      if (noticed === seen) say('pt.history.failed', 'error')
      return false
    }
    if (gen === histGen.current) setHist((h) => settle(h, taken.step, dir, true))
    return true
  }
  const travelRef = useRef(travel)
  travelRef.current = travel
  const undo = useCallback(() => travelRef.current('undo'), [])
  const redo = useCallback(() => travelRef.current('redo'), [])

  // --- Okuma yardımcıları ----------------------------------------------------------------------
  const levels = state.levels
  const levelsDefault = state.levelsDefault
  const levelName = useCallback(
    (depth) => {
      const d = Math.max(1, Number(depth) || 1)
      const own = String(levels[d - 1] ?? '').trim()
      // Varsayılan adlar (sunucu `isDefault`) arayüz diline çevrilir; özel adlar olduğu gibi gelir.
      if (own && !(levelsDefault && d <= DEFAULT_LEVEL_KEYS.length)) return own
      return d <= DEFAULT_LEVEL_KEYS.length
        ? t(DEFAULT_LEVEL_KEYS[d - 1])
        : own || t('pt.level.deep', { n: d })
    },
    [levels, levelsDefault, t],
  )
  const childrenOf = useCallback((id) => childrenIn(index, id ?? null), [index])
  const depthOf = useCallback((id) => index.depth.get(id) || 1, [index])
  const pathOf = useCallback((id) => pathIn(index, id), [index])
  const docIdsOf = useCallback((id) => linkIndex.byComp.get(id) || EMPTY, [linkIndex])
  const componentIdsOf = useCallback((docId) => linkIndex.byDoc.get(docId) || EMPTY, [linkIndex])
  const keyOf = useCallback((id) => stable.current.get(id) || id, [])
  const resolveId = useCallback((id) => rid(id), [rid])
  const deleteImpact = useCallback((id) => getComponentDeleteImpact(pidRef.current, rid(id)), [rid])
  const suggestPartNo = useCallback(
    async (parentId) => {
      const res = await suggestComponentPartNo(pidRef.current, parentId ? rid(parentId) : null)
      return res?.partNo || ''
    },
    [rid],
  )

  const canUndo = canEdit && hist.past.length > 0
  const canRedo = canEdit && hist.future.length > 0

  return useMemo(
    () => ({
      status: state.status,
      error: state.error,
      items: state.items,
      byId: index.byId,
      index,
      childrenOf,
      depthOf,
      pathOf,
      levels,
      levelsDefault,
      levelName,
      documents: state.documents,
      links: state.links,
      docIdsOf,
      componentIdsOf,
      canEdit,
      canArrange,
      canManageLevels,
      canConfigureSystemInfo: Boolean(isProjectLead),
      reload: load,
      create: createRaw,
      update: updateRaw,
      move: moveRaw,
      remove,
      restore,
      deleteImpact,
      suggestPartNo,
      linkDocuments: linkRaw,
      unlinkDocument: unlinkRaw,
      setLevels,
      undo,
      redo,
      canUndo,
      canRedo,
      keyOf,
      resolveId,
    }),
    [
      state.status,
      state.error,
      state.items,
      state.documents,
      state.links,
      index,
      childrenOf,
      depthOf,
      pathOf,
      levels,
      levelsDefault,
      levelName,
      docIdsOf,
      componentIdsOf,
      canEdit,
      canArrange,
      canManageLevels,
      isProjectLead,
      load,
      createRaw,
      updateRaw,
      moveRaw,
      remove,
      restore,
      deleteImpact,
      suggestPartNo,
      linkRaw,
      unlinkRaw,
      setLevels,
      undo,
      redo,
      canUndo,
      canRedo,
      keyOf,
      resolveId,
    ],
  )
}

export default useProductTree
