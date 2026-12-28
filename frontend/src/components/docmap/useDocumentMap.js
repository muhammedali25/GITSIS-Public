// ============================================================================
//  useDocumentMap.js — Belge haritası verisi: GET /document-map, konumlar ve bağ işlemleri.
//  - Konumu olmayan (x/y null) belgeler layoutDocuments(..., { keep: kayıtlılar }) ile yerleşir;
//    `placeHint` ({ documentId, x, y }) verilmişse o belge istenen noktaya konur. Düzenleyebilen
//    kullanıcıda bu hesaplanan konumlar BİR KEZ kaydedilir (her yüklemede düzen yeniden koşmaz).
//  - Projenin ilk yüklemesinde üst üste binen kartlar ayrılır ve düzenleyebilen kullanıcıda bir kez
//    kaydedilir. Sonraki yüklemeler kullanıcının üst üste bıraktığı kartlara dokunmaz.
//  - Yeniden yüklemede: henüz gönderilmemiş / yolda olan konumlar önce gönderilir ve sunucu verisinin
//    üstüne yazılır; sunucuda konumu olmayan ama ekranda zaten duran blok yerinde kalır (zıplamaz).
//  - Bağ kur / değiştir / sil iyimserdir: ekran hemen değişir, hata olursa geri alınır ve
//    bildirim (toast) gösterilir.
//  - Konum kayıtları SAVE_DEBOUNCE_MS bekletilip tek PUT'ta toplanır; bileşen kalkarken
//    bekleyenler hemen gönderilir.
//  - Blok rengi (PUT positions `color`) ve notlar / çerçeveler (annotations) de iyimserdir: sunucu
//    reddederse ekran eski hâline döner, bildirim çıkar ve işlem `false`/`null` döner (geri al /
//    yinele yığını adımı yerinde tutar).
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import { layoutDocuments, overlapsAny, placeNew, separateOverlaps } from './engine/index.js'
import { SAVE_DEBOUNCE_MS, isPendingLink } from './mapMath.js'
import { framesUnder } from './mapTools.js'
import {
  MAX_POSITIONS_PER_SAVE,
  createDocumentLink,
  createMapAnnotation,
  deleteDocumentLink,
  deleteMapAnnotation,
  getDocumentMap,
  saveDocumentMapPositions,
  saveDocumentMapPositionsKeepalive,
  updateDocumentLink,
  updateMapAnnotation,
} from '../../services/documentMapService.js'
import { emitApiError, emitNotice } from '../../utils/notify.js'
import { readProfile } from '../../services/sessionStore.js'

const EMPTY = Object.freeze([])
const KNOWN_ERRORS = {
  DOCUMENT_LINK_SELF: 'dmap.err.self',
  DOCUMENT_LINK_EXISTS: 'dmap.err.duplicate',
  DOCUMENT_LINK_CYCLE: 'dmap.err.cycle',
  DOCUMENT_LINK_VERIFY_DIRECTION: 'dmap.reason.verifyDirection',
}

// Bu yanıtlarda "yetkiniz yok" bildirimini istek katmanı zaten gösterir. Aynı iş için ikincisi çıkmaz.
const ALREADY_SHOWN = ['DOCUMENT_OWNER_ONLY', 'QDMS_OWNER_ONLY', 'PERMISSION_DENIED']

/** Bağ hatası bildirimi: bilinen kod çevrilir, diğerleri sunucu metniyle. */
export function notifyLinkError(err) {
  const key = KNOWN_ERRORS[err?.code]
  if (key) emitNotice(key, 'error')
  else if (!ALREADY_SHOWN.includes(err?.code)) emitApiError(err)
}

/**
 * Konum kaydı. `outsideFrames` (kartın içine girmediği katlı çerçeveler) verilmişse geçerlidir,
 * verilmemişse kartın önceki değeri korunur. Boş liste saklanmaz.
 */
const located = (p, prev) => {
  const outside = 'outsideFrames' in p ? p.outsideFrames : prev?.outsideFrames
  return outside?.length ? { x: p.x, y: p.y, outsideFrames: outside } : { x: p.x, y: p.y }
}
/** Sunucuya giden biçim: alan yalnız söyleyecek bir şey varken gider (yoksa sunucu değerini korur). */
const wired = (p, prev) =>
  'outsideFrames' in p && (p.outsideFrames?.length || prev?.outsideFrames?.length)
    ? { x: p.x, y: p.y, outsideFrames: p.outsideFrames || [] }
    : { x: p.x, y: p.y }

const isFinitePos = (d) => Number.isFinite(d?.x) && Number.isFinite(d?.y)

/** Nokta kayıtlı bir kartın üstüne biniyorsa en yakın boş yer, yoksa noktanın kendisi. */
const freeSpot = (point, saved) =>
  overlapsAny(point, saved) ? placeNew(saved, point) : { x: point.x, y: point.y }

/**
 * Sunucu yanıtından başlangıç konumları.
 * Öncelik: gönderilmemiş yerel konum (`pending`) > sunucu > ekrandaki konum (`current`, yalnız sunucuda
 * konumu olmayanlar için) > `placeHint` > otomatik düzen. Son üçü dolu bir yere denk gelirse kayar.
 * `separate`: kayıtlı konumlarda üst üste binen kartlar da ayrılır (`pending` olanlar yerinde kalır).
 * @returns {{positions: Map, hinted: string[], unsaved: string[]}} unsaved: sunucuda konumu olmayan ya da
 *   burada belirlenen (düzen / ekrandaki konum / ayırma) belgeler — kaydedilmeleri gerekir.
 */
export function initialPositions(
  documents,
  links,
  placeHint,
  { current, pending, separate = false, frames = EMPTY } = {},
) {
  const saved = new Map()
  const fromServer = new Set()
  const outside = new Map()
  for (const d of documents)
    if (isFinitePos(d)) {
      saved.set(d.id, { x: d.x, y: d.y })
      fromServer.add(d.id)
      if (d.outsideFrames?.length) outside.set(d.id, d.outsideFrames)
    }
  for (const d of documents) {
    const p = pending?.get?.(d.id)
    if (!p) continue
    saved.set(d.id, { x: p.x, y: p.y })
    if ('outsideFrames' in p) outside.set(d.id, p.outsideFrames)
  }
  for (const d of documents) {
    const c = current?.get?.(d.id)
    if (saved.has(d.id) || !c) continue
    saved.set(d.id, freeSpot(c, saved))
    if (c.outsideFrames) outside.set(d.id, c.outsideFrames)
  }
  const hinted = []
  if (placeHint && isFinitePos(placeHint)) {
    const d = documents.find((x) => x.id === placeHint.documentId)
    if (d && !saved.has(d.id)) {
      const at = freeSpot(placeHint, saved)
      saved.set(d.id, at)
      if (placeHint.outsideFrames) outside.set(d.id, placeHint.outsideFrames)
      // Kaydırılan ipucu istenen yer değildir: hesaplanan konumlarla birlikte kaydedilir.
      if (at.x === placeHint.x && at.y === placeHint.y) hinted.push(d.id)
    }
  }
  const apart = separate ? separateOverlaps(documents, saved, pending) : null
  const moved = new Set(apart?.moved)
  const known = apart ? apart.positions : saved
  const all = documents.every((d) => known.has(d.id))
    ? known
    : layoutDocuments(documents, links, { keep: known })
  const unsaved = documents
    .map((d) => d.id)
    .filter(
      (id) => moved.has(id) || (!fromServer.has(id) && !hinted.includes(id) && !pending?.has?.(id)),
    )
  // Yerini kullanıcının seçmediği yeni kart, rastladığı çerçevenin içine kendiliğinden girmez.
  if (saved.size)
    for (const d of documents)
      if (!saved.has(d.id)) outside.set(d.id, framesUnder(all.get(d.id), frames))
  const positions = new Map(all)
  for (const [id, list] of outside)
    if (list?.length) positions.set(id, { ...positions.get(id), outsideFrames: list })
  return { positions, hinted, unsaved }
}

// Position and color PUTs both write x/y. Preserve submission order across map remounts.
const positionWrites = new Map()
function writePositions(pid, actor, write) {
  const start = async () => actor === readProfile()?.id && write()
  const previous = positionWrites.get(pid)
  const job = (previous ? previous.then(start, start) : start()).finally(() => {
    if (positionWrites.get(pid) === job) positionWrites.delete(pid)
  })
  positionWrites.set(pid, job)
  return job
}

let tmpSeq = 0

export function useDocumentMap({ projectId, reloadKey = 0, placeHint = null }) {
  const [state, setState] = useState({
    status: 'loading',
    documents: EMPTY,
    links: EMPTY,
    annotations: EMPTY,
    canEdit: false,
    error: null,
  })
  const [positions, setPositionsRaw] = useState(() => new Map())
  const [actor] = useState(() => readProfile()?.id)
  // Ekrandaki son konumlar (yeniden yüklemede zıplamayı önlemek için yükleyici okur).
  const posRef = useRef(positions)
  const setPositionsState = useCallback((next) => {
    setPositionsRaw((prev) => {
      const value = typeof next === 'function' ? next(prev) : next
      posRef.current = value
      return value
    })
  }, [])
  // Geçici bağ kimliği -> sunucunun verdiği kimlik (açık panel bağı kaybetmesin).
  const renamed = useRef(new Map())
  // Yeni kurulan bağlar (çizilme hareketi için kısa süre işaretli).
  const [fresh, setFresh] = useState(() => new Set())
  const linksRef = useRef(EMPTY)
  const annRef = useRef(EMPTY)
  const docsRef = useRef(EMPTY)
  docsRef.current = state.documents
  const pending = useRef(new Map())

  // Gönderilmiş ama henüz bir GET ile görülmemiş konumlar (yeniden yükleme bunları sunucunun üstüne yazar).
  const unconfirmed = useRef(new Map())
  // Yanıtı beklenen konumlar (sayfa kapanırsa istek iptal olabilir).
  const sending = useRef(new Map())
  const timer = useRef(null)
  const pidRef = useRef(projectId)
  // Üst üste binen kartları ilk yüklemesinde ayrılmış proje.
  const separatedFor = useRef(null)
  const seq = useRef(0)
  const hintRef = useRef(placeHint)
  hintRef.current = placeHint

  const flush = useCallback(
    (rollback) => {
      clearTimeout(timer.current)
      timer.current = null
      const pid = pidRef.current
      if (!pid || pending.current.size === 0) return Promise.resolve(true)
      const all = [...pending.current.entries()].map(([documentId, p]) => ({
        documentId,
        ...p,
      }))
      for (const entry of all) {
        unconfirmed.current.set(entry.documentId, entry)
        sending.current.set(entry.documentId, entry)
      }
      pending.current = new Map()
      return writePositions(pid, actor, async () => {
        const jobs = []
        const save = async (batch) => {
          try {
            await saveDocumentMapPositions(pid, batch)
            return true
          } catch (err) {
            const restore = new Map()
            for (const entry of batch) {
              const id = entry.documentId
              if (unconfirmed.current.get(id) !== entry) continue
              unconfirmed.current.delete(id)
              if (rollback?.has(id) && !pending.current.has(id)) restore.set(id, rollback.get(id))
            }
            if (restore.size) setPositionsState((prev) => new Map([...prev, ...restore]))
            emitApiError(err)
            return false
          } finally {
            for (const entry of batch)
              if (sending.current.get(entry.documentId) === entry)
                sending.current.delete(entry.documentId)
          }
        }
        for (let i = 0; i < all.length; i += MAX_POSITIONS_PER_SAVE) {
          jobs.push(save(all.slice(i, i + MAX_POSITIONS_PER_SAVE)))
        }
        return (await Promise.all(jobs)).every(Boolean)
      })
    },
    [actor, setPositionsState],
  )

  const queueSave = useCallback(
    (entries) => {
      for (const [id, p] of entries)
        pending.current.set(id, { ...pending.current.get(id), ...wired(p, posRef.current.get(id)) })
      clearTimeout(timer.current)
      timer.current = setTimeout(flush, SAVE_DEBOUNCE_MS)
    },
    [flush],
  )

  const load = useCallback(async () => {
    if (!projectId) return
    const my = ++seq.current
    setState((s) => ({ ...s, status: s.status === 'ready' ? 'ready' : 'loading', error: null }))
    try {
      // Bekleyen konumlar önce gönderilir; yolda olan kayıt beklenir (bayat konum dönmesin).
      if (pending.current.size) flush()
      // Only acknowledge entries belonging to the writes this load actually waited for.
      const sent = new Map(unconfirmed.current)
      await positionWrites.get(projectId)
      if (my !== seq.current) return
      const res = await getDocumentMap(projectId)
      if (my !== seq.current) return
      const local = new Map([...unconfirmed.current, ...pending.current])
      for (const [id, p] of sent)
        if (unconfirmed.current.get(id) === p) unconfirmed.current.delete(id)
      const documents = Array.isArray(res?.documents) ? res.documents : []
      const links = Array.isArray(res?.links) ? res.links : []
      const annotations = Array.isArray(res?.annotations) ? res.annotations : []
      annRef.current = annotations
      const same = pidRef.current === projectId
      const {
        positions: pos,
        hinted,
        unsaved,
      } = initialPositions(documents, links, hintRef.current, {
        current: same ? posRef.current : null,
        pending: local,
        // Salt okurda hiçbir şey kaydedilmez, bu yüzden her yüklemede aynı ayırma yinelenir.
        frames: annotations.filter((a) => a.kind === 'frame'),
        separate: separatedFor.current !== projectId || !res?.canEdit,
      })
      separatedFor.current = projectId
      linksRef.current = links
      setPositionsState(pos)
      setState({
        status: 'ready',
        documents,
        links,
        annotations,
        truncated: res?.truncated === true,
        canEdit: Boolean(res?.canEdit),
        error: null,
      })
      // Hesaplanan konumlar bir kez kaydedilir: bir sonraki yükleme aynı yerleşimi görür.
      const persist = [...hinted, ...unsaved]
      if (persist.length && res?.canEdit) {
        for (const id of persist) {
          const p = pos.get(id)
          if (p) pending.current.set(id, wired(p))
        }
        flush()
      }
    } catch (err) {
      if (my !== seq.current) return
      setState((s) => ({ ...s, status: 'error', error: err }))
    }
  }, [projectId, flush, setPositionsState])

  useEffect(() => {
    pidRef.current = projectId
    load()
    return () => {
      seq.current += 1
    }
  }, [load, reloadKey, projectId])

  // Proje değişince ya da bileşen kalkarken bekleyen konumlar gönderilir.
  useEffect(
    () => () => {
      flush()
    },
    [projectId, flush],
  )

  // Sayfa yenilenir ya da kapanırken son taşıma kaybolmasın.
  useEffect(() => {
    const send = () => {
      if (actor !== readProfile()?.id) return
      const waiting = [...pending.current].map(([documentId, p]) => ({ documentId, ...p }))
      const seen = new Set(waiting.map((entry) => entry.documentId))
      const all = [
        ...waiting,
        ...[...sending.current.values()].filter((entry) => !seen.has(entry.documentId)),
      ]
      for (let i = 0; i < all.length; i += MAX_POSITIONS_PER_SAVE)
        saveDocumentMapPositionsKeepalive(pidRef.current, all.slice(i, i + MAX_POSITIONS_PER_SAVE))
    }
    window.addEventListener('pagehide', send)
    return () => window.removeEventListener('pagehide', send)
  }, [actor])

  const setLinks = useCallback((fn) => {
    const links = fn(linksRef.current)
    linksRef.current = links
    setState((s) => ({ ...s, links }))
  }, [])

  /** Konumları değiştirir; save=false ise yalnız ekranda (ör. geri alınabilir ara durum). */
  const movePositions = useCallback(
    (entries, { save = true } = {}) => {
      const list = entries instanceof Map ? [...entries.entries()] : entries
      if (!list.length) return
      // Kayıt, ekrandaki önceki değerle karşılaştırır: ekran değişmeden önce kuyruğa girer.
      if (save) queueSave(list)
      setPositionsState((prev) => {
        const next = new Map(prev)
        for (const [id, p] of list) next.set(id, located(p, prev.get(id)))
        return next
      })
    },
    [queueSave, setPositionsState],
  )

  const markFresh = useCallback((id) => {
    setFresh((s) => new Set(s).add(id))
    setTimeout(
      () =>
        setFresh((s) => {
          const n = new Set(s)
          n.delete(id)
          return n
        }),
      700,
    )
  }, [])

  const createLink = useCallback(
    async ({ fromDocumentId, toDocumentId, kind, customName, note = '', restoreOf = null }) => {
      const tmp = {
        id: `tmp-${++tmpSeq}`,
        fromDocumentId,
        toDocumentId,
        kind,
        ...(customName ? { customName } : {}),
        note,
        coverage: null,
        suspect: 0,
      }
      setLinks((ls) => [...ls, tmp])
      markFresh(tmp.id)
      try {
        // restoreOf: silmeyi geri alma — sunucu bağı eski kurulma zamanıyla geri kurar.
        const body = {
          fromDocumentId,
          toDocumentId,
          kind,
          ...(customName ? { customName } : {}),
          ...(note ? { note } : {}),
          ...(restoreOf?.createdAt ? { restoreOf: { createdAt: restoreOf.createdAt } } : {}),
        }
        const saved = await createDocumentLink(pidRef.current, body)
        const link = { ...tmp, ...(saved || {}) }
        if (link.id !== tmp.id) renamed.current.set(tmp.id, link.id)
        setLinks((ls) => ls.map((l) => (l.id === tmp.id ? link : l)))
        if (link.id !== tmp.id) markFresh(link.id)
        return link
      } catch (err) {
        setLinks((ls) => ls.filter((l) => l.id !== tmp.id))
        notifyLinkError(err)
        return null
      }
    },
    [setLinks, markFresh],
  )

  /** Geçici kimlik sunucuda kalıcı kimliğe döndüyse onu verir; değilse aynen. */
  const resolveId = useCallback((id) => (id && renamed.current.get(id)) || id, [])

  // Not alanından çıkarken aynı anda yön/tür değişirse yanıtlar birbirini ezmesin.
  const linkWrites = useRef(new Map())
  const writePatch = useCallback(
    async (id, patch) => {
      const before = linksRef.current.find((l) => l.id === id)
      // Geçici bağ henüz sunucuda yok: PATCH 404 olurdu (arayüz eylemleri zaten kapalı).
      if (!before || isPendingLink(before)) return null
      const next = { ...before, ...patch }
      if (next.kind !== 'other') next.customName = null
      if (patch.fromDocumentId || next.kind !== before.kind) {
        next.coverage = null
        next.missingRules = []
      }
      setLinks((ls) => ls.map((l) => (l.id === id ? next : l)))
      try {
        const saved = await updateDocumentLink(pidRef.current, id, patch)
        const link = { ...next, ...(saved || {}) }
        setLinks((ls) => ls.map((l) => (l.id === id ? link : l)))
        return link
      } catch (err) {
        setLinks((ls) => ls.map((l) => (l.id === id ? before : l)))
        notifyLinkError(err)
        return null
      }
    },
    [setLinks],
  )

  const updateLink = useCallback(
    (id, patch) => {
      const writes = linkWrites.current
      const previous = writes.get(id)
      const pid = pidRef.current
      const generation = seq.current
      const run = () =>
        pidRef.current === pid && seq.current === generation ? writePatch(id, patch) : null
      const current = previous ? previous.then(run) : run()
      writes.set(id, current)
      return current.finally(() => {
        if (writes.get(id) === current) writes.delete(id)
      })
    },
    [writePatch],
  )

  const deleteLink = useCallback(
    async (id, reason) => {
      const pending = linkWrites.current.get(id)
      if (pending) {
        const generation = seq.current
        await pending
        if (generation !== seq.current) return false
      }
      const list = linksRef.current
      const idx = list.findIndex((l) => l.id === id)
      if (idx < 0 || isPendingLink(list[idx])) return false
      const before = list[idx]
      setLinks((ls) => ls.filter((l) => l.id !== id))
      try {
        await deleteDocumentLink(pidRef.current, id, reason)
        return true
      } catch (err) {
        setLinks((ls) => {
          if (ls.some((l) => l.id === id)) return ls
          const n = [...ls]
          n.splice(Math.min(idx, n.length), 0, before)
          return n
        })
        throw err
      }
    },
    [setLinks],
  )

  // --- Blok rengi ---------------------------------------------------------------------------
  const setDocs = useCallback((fn) => {
    setState((s) => {
      const documents = fn(s.documents)
      docsRef.current = documents
      return { ...s, documents }
    })
  }, [])

  /** entries: [[documentId, color]]. Hemen kaydedilir (konumla birlikte); hata: geri + bildirim. */
  const setDocColors = useCallback(
    async (entries) => {
      const list = entries instanceof Map ? [...entries.entries()] : entries
      if (!list.length) return true
      const want = new Map(list)
      const before = new Map(
        docsRef.current.filter((d) => want.has(d.id)).map((d) => [d.id, d.color || '']),
      )
      setDocs((ds) => ds.map((d) => (want.has(d.id) ? { ...d, color: want.get(d.id) } : d)))
      const body = list
        .map(([documentId, color]) => {
          const p = posRef.current.get(documentId)
          return p ? { documentId, x: p.x, y: p.y, color } : null
        })
        .filter(Boolean)
      const pid = pidRef.current
      if (!body.length) return true
      return writePositions(pid, actor, async () => {
        try {
          await saveDocumentMapPositions(pid, body)
          return true
        } catch (err) {
          setDocs((ds) => ds.map((d) => (before.has(d.id) ? { ...d, color: before.get(d.id) } : d)))
          emitApiError(err)
          return false
        }
      })
    },
    [actor, setDocs],
  )

  // --- Notlar ve çerçeveler ---------------------------------------------------------------------
  const setAnns = useCallback((fn) => {
    setState((s) => {
      const annotations = fn(s.annotations)
      annRef.current = annotations
      return { ...s, annotations }
    })
  }, [])

  /** Yalnız ekranda (sürüklerken); kayıt `updateAnnotation` ile. */
  const setAnnotationLocal = useCallback(
    (id, patch) => setAnns((as) => as.map((a) => (a.id === id ? { ...a, ...patch } : a))),
    [setAnns],
  )

  /** body: { kind, x, y, w, h, text?, color? } -> not | null */
  const createAnnotation = useCallback(
    async (body) => {
      const tmp = { id: `tmp-a${++tmpSeq}`, text: '', color: '', ...body }
      setAnns((as) => [...as, tmp])
      try {
        const saved = await createMapAnnotation(pidRef.current, body)
        const ann = { ...tmp, ...(saved || {}) }
        if (ann.id !== tmp.id) renamed.current.set(tmp.id, ann.id)
        setAnns((as) => as.map((a) => (a.id === tmp.id ? ann : a)))
        return ann
      } catch (err) {
        setAnns((as) => as.filter((a) => a.id !== tmp.id))
        emitApiError(err)
        return null
      }
    },
    [setAnns],
  )

  /**
   * Notu günceller. `before`: geri dönülecek alanlar (sürüklemede başlangıç; verilmezse şimdiki).
   * @returns {Promise<boolean>}
   */
  const updateAnnotation = useCallback(
    async (id, patch, { before } = {}) => {
      const cur = annRef.current.find((a) => a.id === id)
      if (!cur || String(id).startsWith('tmp-')) return false
      const back = before || Object.fromEntries(Object.keys(patch).map((k) => [k, cur[k]]))
      setAnns((as) => as.map((a) => (a.id === id ? { ...a, ...patch } : a)))
      try {
        await updateMapAnnotation(pidRef.current, id, patch)
        return true
      } catch (err) {
        setAnns((as) => as.map((a) => (a.id === id ? { ...a, ...back } : a)))
        emitApiError(err)
        return false
      }
    },
    [setAnns],
  )

  const moveFrame = useCallback(
    (id, after, before, next, previous) => {
      if (!annRef.current.some((a) => a.id === id && a.kind === 'frame'))
        return Promise.resolve(false)
      const pid = pidRef.current
      flush()
      setAnnotationLocal(id, after)
      const body = [...next].map(([documentId, p]) => ({
        documentId,
        ...wired(p, posRef.current.get(documentId)),
      }))
      setPositionsState((prev) => {
        const merged = new Map(prev)
        for (const [key, p] of next) merged.set(key, located(p, prev.get(key)))
        return merged
      })
      for (const entry of body) unconfirmed.current.set(entry.documentId, entry)
      return writePositions(pid, actor, async () => {
        try {
          await saveDocumentMapPositions(pid, body, { id, ...after })
          return true
        } catch (err) {
          if (pid === pidRef.current) {
            setAnns((list) =>
              list.map((a) =>
                a.id === id && a.x === after.x && a.y === after.y ? { ...a, ...before } : a,
              ),
            )
            setPositionsState((prev) => {
              const result = new Map(prev)
              for (const [key, pos] of previous) {
                const cur = prev.get(key),
                  to = next.get(key)
                if (cur && cur.x === to?.x && cur.y === to?.y) result.set(key, pos)
              }
              return result
            })
            emitApiError(err)
          }
          return false
        } finally {
          for (const entry of body)
            if (unconfirmed.current.get(entry.documentId) === entry)
              unconfirmed.current.delete(entry.documentId)
        }
      })
    },
    [actor, flush, setAnns, setAnnotationLocal, setPositionsState],
  )

  const deleteAnnotation = useCallback(
    async (id) => {
      const list = annRef.current
      const idx = list.findIndex((a) => a.id === id)
      if (idx < 0 || String(id).startsWith('tmp-')) return false
      const before = list[idx]
      setAnns((as) => as.filter((a) => a.id !== id))
      try {
        await deleteMapAnnotation(pidRef.current, id)
        return true
      } catch (err) {
        setAnns((as) => {
          if (as.some((a) => a.id === id)) return as
          const n = [...as]
          n.splice(Math.min(idx, n.length), 0, before)
          return n
        })
        emitApiError(err)
        return false
      }
    },
    [setAnns],
  )

  return {
    ...state,
    positions,
    fresh,
    reload: load,
    resolveId,
    movePositions,
    flush,
    createLink,
    updateLink,
    deleteLink,
    setDocColors,
    setAnnotationLocal,
    createAnnotation,
    updateAnnotation,
    moveFrame,
    deleteAnnotation,
  }
}

export default useDocumentMap
