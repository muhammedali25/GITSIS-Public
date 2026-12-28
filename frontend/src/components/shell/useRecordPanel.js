// ============================================================================
//  useRecordPanel — Tablo + sağ yan panel ortak davranışı (Gereksinimler, Testler):
//    * önceki/sonraki kayıt (panelden ya da `j` / `k` ile; metin alanında çalışmaz)
//    * açık satır görünür kalır (scrollIntoView)
//    * kabuğa "panel açık" bildirimi
//    * açık kayıt kullanıcı başına hatırlanır (URL'de ?item yoksa son açık kayıt dönülür)
//  `rows`: görünen sayfa satırları · `viewRow`/`setViewRow`: açık kayıt (URL ?item ile senkron).
// ============================================================================
import { useEffect, useRef } from 'react'
import { readPref, writePref } from '../../utils/uiPrefs.js'
import { useShell } from './ShellContext.jsx'
import { dialogIsOpen, isTypingTarget, usePageShortcuts } from './shortcuts.js'

export function useRecordPanel({ enabled, rows, viewRow, setViewRow, ready, userId, navKey }) {
  const { setPanelOpen } = useShell()
  usePageShortcuts('table', Boolean(enabled))
  const index = viewRow ? rows.findIndex((r) => r.id === viewRow.id) : -1

  const step = (delta) => {
    if (!rows.length) return
    const i = index < 0 ? (delta > 0 ? -1 : rows.length) : index
    const next = rows[Math.min(rows.length - 1, Math.max(0, i + delta))]
    if (next) setViewRow(next)
  }
  const stepRef = useRef(step)
  stepRef.current = step

  useEffect(() => {
    setPanelOpen(Boolean(enabled && viewRow))
    return () => setPanelOpen(false)
  }, [enabled, viewRow, setPanelOpen])

  useEffect(() => {
    if (!enabled) return undefined
    const onKey = (e) => {
      // Hücre "yazarak düzenleme" (A1) tuşu zaten kullandıysa (preventDefault) satır gezinmesi tetiklenmez.
      if (e.defaultPrevented) return
      if (e.ctrlKey || e.metaKey || e.altKey || (e.key !== 'j' && e.key !== 'k')) return
      if (isTypingTarget(e.target) || dialogIsOpen()) return
      e.preventDefault()
      stepRef.current(e.key === 'j' ? 1 : -1)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [enabled])

  useEffect(() => {
    if (!enabled || !viewRow?.id) return
    const el = document.querySelector(`tr[data-row-id="${String(viewRow.id).replace(/"/g, '')}"]`)
    el?.scrollIntoView?.({ block: 'nearest' })
  }, [enabled, viewRow?.id])

  const restored = useRef(false)
  const key = `panelItem:${navKey}`
  useEffect(() => {
    if (!enabled || !ready) return
    if (!restored.current) {
      restored.current = true
      const hasItem = new URLSearchParams(window.location.search).get('item')
      const last = readPref(userId, key, null)
      if (!hasItem && last) {
        const row = rows.find((r) => r.id === last)
        if (row) setViewRow(row)
      }
      return
    }
    writePref(userId, key, viewRow?.id ?? null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, ready, viewRow?.id, userId, key])

  return { index, step }
}
