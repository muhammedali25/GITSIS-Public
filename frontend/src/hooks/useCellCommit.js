// ============================================================================
//  useCellCommit — tablo hücresinin kaydı: `PATCH …/requirements|testcases/:id/field` (sözleşme 19 §4.1).
//  expectedVersion ZORUNLU (satırın sürümü). Yanıttaki TEK satır yerinde değiştirilir (`applyRow`; tüm koleksiyon
//  yeniden çekilmez). Hata kodları PUT ile aynıdır; hücre akışı EntityTable'dadır. Değişiklik talebi seçimi oturum boyunca
//  hatırlanır (sessionStorage, proje başına): talep gerektiren satırda ilk denemeye eklenir; sunucu 409
//  CHANGE_REQUEST_REQUIRED derse ve hatırlanan talep denenmediyse bir kez onunla yeniden denenir.
//  Kullanım: <EntityTable cellEdit={{ entityType, methods, ...cell }} /> — cell = useCellCommit(...) çıktısı.
// ============================================================================
import { useCallback } from 'react'
import { useApp } from '../context/AppContext.jsx'
import { getItemRow, patchItemField } from '../services/queryService.js'
import { patchBody } from '../utils/cellEdit.js'

const CR_KEY = (pid) => `gitsis_cell_cr:${pid}`

export function recalledCr(projectId) {
  try {
    const raw = sessionStorage.getItem(CR_KEY(projectId))
    const v = raw ? JSON.parse(raw) : null
    return v?.changeRequestId ? v : null
  } catch {
    return null
  }
}
export function rememberCr(projectId, cr) {
  try {
    if (cr?.changeRequestId)
      sessionStorage.setItem(
        CR_KEY(projectId),
        JSON.stringify({
          changeRequestId: cr.changeRequestId,
          extendScope: Boolean(cr.extendScope),
        }),
      )
  } catch {
    /* depo yok: oturum boyunca hatırlanmaz */
  }
}

/** @param {'requirement'|'testcase'} entityType  @param {{ onRow?: Function, onKeep?: Function }} opts */
export default function useCellCommit(entityType, { onRow } = {}) {
  const { projectId, applyRow, refresh } = useApp()

  const applied = useCallback(
    (row) => {
      if (!row?.id) return
      if (applyRow) applyRow(entityType, row)
      else refresh?.()
      onRow?.(row)
    },
    [applyRow, refresh, entityType, onRow],
  )

  const onCommit = useCallback(
    async (row, f, value, extra = {}, { needsCr = false } = {}) => {
      const recalled = recalledCr(projectId)
      let cr = extra.changeRequestId ? extra : needsCr ? recalled : null
      const send = (withCr) =>
        patchItemField(
          projectId,
          entityType,
          row.id,
          patchBody(f, value, row, { ...extra, ...(withCr || {}) }),
        )
      let res
      try {
        res = await send(cr)
      } catch (err) {
        // Talep gerektiren satır, hatırlanan talep henüz denenmediyse: bir kez onunla yeniden dene.
        if (err?.code === 'CHANGE_REQUEST_REQUIRED' && !cr && recalled) {
          cr = recalled
          res = await send(cr)
        } else throw err
      }
      if (cr) rememberCr(projectId, cr)
      applied(res?.row)
      return res
    },
    [projectId, entityType, applied],
  )

  /** Sürüm çakışması sonrası: satırı sunucudan yenile ve yerinde değiştir. */
  const onRefreshRow = useCallback(
    async (row) => {
      const fresh = await getItemRow(projectId, entityType, row.id)
      applied(fresh)
      return fresh
    },
    [projectId, entityType, applied],
  )

  return { onCommit, onRefreshRow }
}
