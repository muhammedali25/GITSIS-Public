// ============================================================================
//  useLiveQuality.js — Düzenleyici canlı kalite ipucu (14 §4, §13.2 adım 4): gecikmeli
//  `POST /quality/analyze-text` (DB'ye yazmaz); eski yanıtlar atılır; hata sessizdir ve kaydı HİÇ
//  engellemez. `html` değişince `delayMs` sonra çözümler.
// ============================================================================
import { useEffect, useRef, useState } from 'react'
import { analyzeText } from '../../services/qualityService.js'
import { isBlankHtml } from '../../utils/richDom.js'
import { qualityResolution, qualitySnapshot } from './qualityResolution.js'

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
  const previous = useRef(null)
  const scope = JSON.stringify([projectId, entityType, entityId, itemType, language])
  useEffect(() => {
    // Önceki metnin bulgularını gecikme süresince ya da istek hatasında göstermeyin.
    setState(EMPTY)
    if (previous.current?.scope !== scope) previous.current = null
    if (!enabled || !projectId || (!steps?.length && isBlankHtml(html))) {
      previous.current = null
      return undefined
    }
    let active = true
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null
    const timer = setTimeout(async () => {
      setState({ ...EMPTY, scope, html, busy: true })
      try {
        const body = { html }
        if (steps) body.steps = steps.map(({ action, expected }) => ({ action, expected }))
        if (language) body.language = language
        if (itemType) body.itemType = itemType
        if (entityType) body.entityType = entityType
        if (entityType && entityId) body.entityId = entityId
        const res = await analyzeText(projectId, body, { signal: ctl?.signal })
        if (!active) return
        const snapshot = steps ? null : qualitySnapshot(res)
        const resolution = qualityResolution(previous.current?.snapshot, snapshot)
        previous.current = { scope, snapshot }
        setState({
          scope,
          html,
          resolution,
          analyzed: Boolean(snapshot),
          findings: res?.findings || [],
          score: res?.score ?? null,
          ears: res?.ears || null,
          language: res?.language || null,
          busy: false,
          error: null,
        })
      } catch (e) {
        if (!active || e?.code === 'ERR_CANCELED') return
        previous.current = null
        setState((s) => ({ ...s, busy: false, error: e }))
      }
    }, delayMs)
    return () => {
      active = false
      clearTimeout(timer)
      ctl?.abort()
    }
  }, [projectId, html, enabled, itemType, entityType, entityId, delayMs, steps, language, scope])
  return enabled && state.scope === scope && state.html === html ? state : EMPTY
}
