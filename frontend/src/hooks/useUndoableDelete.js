// ============================================================================
//  useUndoableDelete.js  —  Sunucuda geri alinabilir silme + "Geri Al" toast'u.
//
//  Mantik: silme istegi HEMEN sunucuya gider (soft-delete; kayit Cop Kutusu'na
//  duser). Hook, silinen id'leri toast suresince "pendingIds" olarak tutar
//  (cagiran sayfa tabloda gizleyebilir). `hold(true)` geri sayimi bekletir (bildirimin
//  ustunde durulurken/odaktayken); kesin silme sunucuda zaten yapilmistir.
//  Toast'taki "Geri Al" -> `restore(ids)`
//  (sunucudaki restore ucu) cagrilir. Toast suresi dolarsa yalnizca toast kapanir;
//  silme zaten yapilmistir ve Cop Kutusu'ndan geri yuklenebilir.
//    * commitFn(ids, reason) sunucu yanitini dondurebilir: `{ skipped:[{id,reason}] }`
//      -> atlanan (kilitli) kayitlar `skipped` ile bildirilir, geri alma listesinden
//      dusulur.
//    * Alt gereksinimi olan kayit (409 HAS_CHILDREN): `childrenPrompt` dolar; UI
//      (DeleteChildrenModal) kullaniciya "altlari tasi / tum alt agaci sil"
//      secenegini sorar ve `resolveChildren({ childPolicy, newParentId })` ile
//      ayni silmeyi yeniden dener. Cascade sonrasi "Geri Al" alt agaci da
//      geri getirir (`restoreFn(ids, { withChildren: true })`).
//    * Sunucu hatasi yutulmaz: `error` olarak yuzeye cikar (mesaj kullaniciya gosterilir).
// ============================================================================
import { useState, useRef, useEffect, useCallback } from 'react'

const errMsg = (e) => e?.response?.data?.error || e?.message || String(e)
// Silme akisinda kullaniciya ozel mesaj gosterilen sunucu kodlari.
const KNOWN_CODES = ['REPARENT_INVALID', 'LOCKED_DESCENDANT', 'HIDDEN_DESCENDANTS']

export function useUndoableDelete(commitFn, { seconds = 8, restoreFn } = {}) {
  const [pending, setPending] = useState(null) // { ids, reason } | null — silinmis, geri alinabilir
  const [secondsLeft, setSecondsLeft] = useState(seconds)
  const [error, setError] = useState(null)
  const [errorCode, setErrorCode] = useState(null)
  const [skipped, setSkipped] = useState([]) // [{ id, reason }]
  // 409 HAS_CHILDREN: { ids, reason, children:[{id,text_id,title,type}], error }
  const [childrenPrompt, setChildrenPrompt] = useState(null)

  const intervalRef = useRef(null)
  const heldRef = useRef(false)
  const hold = useCallback((held) => {
    heldRef.current = held
  }, [])
  const commitRef = useRef(commitFn)
  const restoreRef = useRef(restoreFn)
  commitRef.current = commitFn
  restoreRef.current = restoreFn

  const clearTimer = useCallback(() => {
    if (intervalRef.current) clearInterval(intervalRef.current)
    intervalRef.current = null
  }, [])

  const dismiss = useCallback(() => {
    clearTimer()
    setPending(null)
    setError(null)
    setErrorCode(null)
    setSkipped([])
  }, [clearTimer])

  // Sunucuya HEMEN silme istegi gonder. `opts` ({ childPolicy, newParentId })
  // yalniz alt gereksinim politikasi secildiyse iletilir. Donus: { ok } ya da
  // { err } (HAS_CHILDREN / bilinen kodlar cagirana birakilir).
  const run = useCallback(
    async (ids, reason, opts) => {
      clearTimer()
      setError(null)
      setErrorCode(null)
      setSkipped([])
      setPending(null)
      let res
      try {
        res = opts
          ? await commitRef.current([...ids], reason, opts)
          : await commitRef.current([...ids], reason)
      } catch (e) {
        return { err: e }
      }
      const skippedList = Array.isArray(res?.skipped) ? res.skipped : []
      const skippedIds = new Set(skippedList.map((s) => s.id))
      const deletedIds = ids.filter((id) => !skippedIds.has(id))
      setSkipped(skippedList)
      if (deletedIds.length > 0) {
        const cascaded = Array.isArray(res?.cascaded) ? res.cascaded : []
        setPending({
          ids: deletedIds,
          reason,
          withChildren: cascaded.length > 0,
          cascadedCount: cascaded.length,
        })
        setSecondsLeft(seconds)
        intervalRef.current = setInterval(() => {
          if (heldRef.current) return
          setSecondsLeft((s) => {
            if (s > 1) return s - 1
            clearTimer()
            setPending(null) // toast kapanir; kayit Cop Kutusu'nda
            return s
          })
        }, 1000)
      }
      return { ok: true }
    },
    [seconds, clearTimer],
  )

  const schedule = useCallback(
    async (ids, reason) => {
      if (!ids || ids.length === 0) return
      setChildrenPrompt(null)
      const r = await run(ids, reason)
      if (!r.err) return
      if (r.err.code === 'HAS_CHILDREN') {
        setChildrenPrompt({
          ids: [...ids],
          reason,
          children: r.err.data?.details?.children || [],
          error: null,
        })
        return
      }
      setError(errMsg(r.err))
      setErrorCode(r.err.code || null)
    },
    [run],
  )

  // Dialogdaki secim: { childPolicy: 'reparent'|'cascade', newParentId? }.
  const resolveChildren = useCallback(
    async (choice) => {
      const p = childrenPrompt
      if (!p) return
      const r = await run(p.ids, p.reason, choice)
      if (!r.err) {
        setChildrenPrompt(null)
        return
      }
      const code = r.err.code || null
      if (code === 'HAS_CHILDREN') {
        setChildrenPrompt({
          ...p,
          children: r.err.data?.details?.children || p.children,
          error: { code, message: errMsg(r.err) },
        })
        return
      }
      // Dialog acik kalir; kod/mesaj orada gosterilir (KNOWN_CODES + diger).
      setChildrenPrompt({
        ...p,
        error: { code: KNOWN_CODES.includes(code) ? code : null, message: errMsg(r.err) },
      })
    },
    [childrenPrompt, run],
  )

  const cancelChildren = useCallback(() => setChildrenPrompt(null), [])

  // Geri al: sunucudaki restore ucunu cagir.
  const undo = useCallback(async () => {
    const p = pending
    clearTimer()
    setPending(null)
    if (!p) return
    try {
      if (p.withChildren) await restoreRef.current?.(p.ids, { withChildren: true })
      else await restoreRef.current?.(p.ids)
    } catch (e) {
      setError(errMsg(e))
      setErrorCode(e?.code || null)
    }
  }, [pending, clearTimer])

  useEffect(() => clearTimer, [clearTimer])

  return {
    pending,
    pendingIds: pending ? pending.ids : [],
    // Toast sayaci: silinen kayit + cascade ile giden alt kayitlar.
    pendingCount: pending ? pending.ids.length + (pending.cascadedCount || 0) : 0,
    secondsLeft,
    isPending: Boolean(pending),
    error,
    errorCode,
    skipped,
    childrenPrompt,
    resolveChildren,
    cancelChildren,
    schedule,
    undo,
    dismiss,
    hold,
  }
}
