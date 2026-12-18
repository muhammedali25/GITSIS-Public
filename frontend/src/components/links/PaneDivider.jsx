// ============================================================================
//  PaneDivider.jsx — "Bağ kur" iki paneli arasındaki sürüklenebilir ayraç. Genişlik (sol panelin yüzdesi)
//  localStorage'da saklanır. Klavye: odaktayken Sol/Sağ ok 2 puan, Home/End uçlar, Enter/çift tık sıfırlar.
//  Yalnız yan yana düzende (lg ve üstü) görünür; alt alta düzende gizlidir.
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import '../../styles/motion-lists.css'

export const PANE_MIN = 25
export const PANE_MAX = 75
const DEFAULT = 50
const STEP = 2
const KEY = 'gitsis.lw.leftPct'

const clamp = (n) => Math.min(PANE_MAX, Math.max(PANE_MIN, Math.round(n)))

function readStored() {
  try {
    const n = Number(window.localStorage.getItem(KEY))
    return Number.isFinite(n) && n > 0 ? clamp(n) : DEFAULT
  } catch {
    return DEFAULT
  }
}

/** Sol panel yüzdesi + ayraç özellikleri. `containerRef` iki paneli saran kutudur. */
export function usePaneSplit(_containerRef) {
  const [pct, setPctState] = useState(readStored)
  const setPct = useCallback((n) => {
    const v = clamp(n)
    setPctState(v)
    try {
      window.localStorage.setItem(KEY, String(v))
    } catch {
      /* depolama kapalı: yalnız bu oturumda geçerli */
    }
  }, [])
  return { pct, setPct, reset: () => setPct(DEFAULT) }
}

export default function PaneDivider({ containerRef, pct, onChange, onReset }) {
  const { t } = useLang()
  const dragging = useRef(false)
  const [active, setActive] = useState(false)

  const move = useCallback(
    (clientX) => {
      const box = containerRef.current?.getBoundingClientRect()
      if (!box || box.width <= 0) return
      onChange(((clientX - box.left) / box.width) * 100)
    },
    [containerRef, onChange],
  )

  useEffect(() => {
    if (!active) return undefined
    const onMove = (e) => dragging.current && move(e.clientX)
    const onUp = () => {
      dragging.current = false
      setActive(false)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }, [active, move])

  const onKeyDown = (e) => {
    let next = null
    if (e.key === 'ArrowLeft') next = pct - STEP
    else if (e.key === 'ArrowRight') next = pct + STEP
    else if (e.key === 'Home') next = PANE_MIN
    else if (e.key === 'End') next = PANE_MAX
    else if (e.key === 'Enter') {
      e.preventDefault()
      onReset()
      return
    }
    if (next == null) return
    e.preventDefault()
    onChange(next)
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t('lw.divider.label')}
      aria-valuemin={PANE_MIN}
      aria-valuemax={PANE_MAX}
      aria-valuenow={pct}
      tabIndex={0}
      title={t('lw.divider.hint')}
      data-testid="lw-divider"
      data-active={active ? 'true' : undefined}
      className="lw-divider ui-focus"
      onPointerDown={(e) => {
        e.preventDefault()
        dragging.current = true
        setActive(true)
      }}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
    />
  )
}
