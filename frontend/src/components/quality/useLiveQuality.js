// ============================================================================
//  useLiveQuality.js — Düzenleyici canlı kalite ipucu (14 §4, §13.2 adım 4): gecikmeli
//  `POST /quality/analyze-text` (DB'ye yazmaz); eski yanıtlar atılır; hata sessizdir ve kaydı HİÇ
//  engellemez. `html` değişince `delayMs` sonra çözümler.
// ============================================================================
import { useEffect, useRef, useState } from 'react'
import { analyzeText } from '../../services/qualityService.js'
import { isBlankHtml } from '../../utils/richDom.js'

export const LIVE_DELAY_MS = 600

const EMPTY = { findings: [], score: null, ears: null, language: null, busy: false, error: null }

export function useLiveQuality({
  projectId,
  html,
  enabled,
  itemType,
  entityType,
  // Kayıtlı öğe: sunucu bu öğenin muafiyetlerini işaretler.
  entityId,
  steps,
  language,
  delayMs = LIVE_DELAY_MS,
}) {
  const [state, setState] = useState(EMPTY)
  const seq = useRef(0)
  useEffect(() => {
    const mine = ++seq.current
    // Önceki metnin bulgularını gecikme süresince ya da istek hatasında göstermeyin.
    setState(EMPTY)
    if (!enabled || !projectId || (!steps?.length && isBlankHtml(html))) return undefined
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null
    const timer = setTimeout(async () => {
      setState((s) => ({ ...s, busy: true }))
      try {
        const body = { html }
        if (steps) body.steps = steps.map(({ action, expected }) => ({action,expected}))
        if (language) body.language = language
        if (itemType) body.itemType = itemType
        if (entityType) body.entityType = entityType
        if (entityType && entityId) body.entityId = entityId
        const res = await analyzeText(projectId, body, { signal: ctl?.signal })
        if (mine !== seq.current) return
        setState({
          findings: res?.findings || [],
          score: res?.score ?? null,
          ears: res?.ears || null,
          language: res?.language || null,
          busy: false,
          error: null,
        })
      } catch (e) {
        if (mine !== seq.current || e?.code === 'ERR_CANCELED') return
        setState((s) => ({ ...s, busy: false, error: e }))
      }
    }, delayMs)
    return () => {
      seq.current++
      clearTimeout(timer)
      ctl?.abort()
    }
  }, [projectId, html, enabled, itemType, entityType, entityId, delayMs, steps, language])
  return state
}
