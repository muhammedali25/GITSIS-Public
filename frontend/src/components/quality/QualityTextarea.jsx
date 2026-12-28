// ============================================================================
//  QualityTextarea.jsx — Düz metin alanında yazarken yazım önerisi (yeni madde, form ile
//  düzenleme). Arkadaki saydam yazılı "ayna" katmanı işaretli parçaların altını çizer; altta
//  yeri sabit tek satır durur, liste bu satıra basınca açılır. Kaydı HİÇ engellemez. Proje
//  sağlayıcısı yoksa düz textarea'dır.
//  Zengin metin (HTML etiketli) değerde alt çizgi çizilmez, yalnız liste gösterilir.
// ============================================================================
import Mark from '../common/Mark.jsx'
import { forwardRef, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useRichProject } from '../../context/RichTextContext.js'
import FindingList from './FindingList.jsx'
import QualityResolution from './QualityResolution.jsx'
import { useLiveQuality } from './useLiveQuality.js'
import { useQualityInk } from './useQualityInk.js'
import { isRichValue, locateFinding, sortFindings, underlineSegments } from './qualityUtils.js'
import { useT } from '../rich/useT.js'

const UNDERLINE = {
  blocking: 'decoration-ui-err',
  major: 'decoration-ui-warn',
  minor: 'decoration-ui-accent',
  info: 'decoration-ui-accent',
}

/** Düz metindeki "<" işaretini sunucu etiket sanmasın. */
function analysisHtml(value) {
  if (isRichValue(value) || !value.includes('<')) return value
  const escaped = value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return `<p>${escaped.replace(/\n/g, '<br>')}</p>`
}

const QualityTextarea = forwardRef(function QualityTextarea(
  { value = '', itemType, entityType, entityId, className = '', onScroll, ...props },
  ref,
) {
  const t = useT()
  const projectId = useRichProject()
  const area = useRef(null)
  const mirror = useRef(null)
  const notes = useRef(null)
  const listHeight = useRef(0)
  const [width, setWidth] = useState(0)
  const [open, setOpen] = useState(false)
  useImperativeHandle(ref, () => area.current, [])

  const live = useLiveQuality({
    projectId,
    html: analysisHtml(value),
    enabled: Boolean(projectId),
    itemType,
    entityType,
    entityId,
  })
  const findings = useMemo(
    () => (value.trim() ? sortFindings(live.findings.filter((f) => !f.waived)) : []),
    [value, live.findings],
  )
  const segments = useMemo(() => underlineSegments(value, findings), [value, findings])
  const marked = segments.length > 0

  // Ayna, textarea ile aynı satır kırılımını verebilmek için kaydırma çubuğu kadar daralır.
  // Bunun için genişliği "auto" olmalıdır; w-full kalırsa "right" değeri yok sayılır.
  const sync = () => {
    const el = area.current
    const back = mirror.current
    if (!el || !back) return
    const style = window.getComputedStyle(el)
    const border =
      (parseFloat(style.borderLeftWidth) || 0) + (parseFloat(style.borderRightWidth) || 0)
    back.style.right = `${Math.max(0, el.offsetWidth - el.clientWidth - border)}px`
    back.scrollTop = el.scrollTop
  }
  useLayoutEffect(sync, [value, marked, width])
  useLayoutEffect(() => {
    if (!marked || typeof ResizeObserver === 'undefined') return undefined
    const watcher = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    watcher.observe(area.current)
    return () => watcher.disconnect()
  }, [marked])

  // Liste açıkken yazılırsa yeni sonuç gelene kadar yüksekliği korunur, altındaki alan kaymaz.
  const listed = open && findings.length > 0
  const waiting = open && Boolean(value.trim()) && !live.analyzed && !live.error
  useLayoutEffect(() => {
    const box = notes.current
    if (!box) return
    box.style.minHeight = waiting && listHeight.current ? `${listHeight.current}px` : ''
    if (listed) listHeight.current = box.offsetHeight
  })

  const { layer, draw } = useQualityInk()
  useLayoutEffect(() => {
    if (!live.analyzed) return undefined
    const spans = mirror.current?.children
    const targets = segments
      .filter((s) => s.severity)
      .map((s, i) => ({ source: spans?.[i], finding: s.finding }))
    let pending
    const clear = draw(area.current, live, targets, (delayed) => {
      pending?.forEach((span) => span.classList.remove('qa-ink-pending'))
      pending = delayed
      pending?.forEach((span) => span.classList.add('qa-ink-pending'))
    })
    return () => {
      clear?.()
      pending?.forEach((span) => span.classList.remove('qa-ink-pending'))
    }
  }, [draw, live, segments])

  const locate = (f) => {
    const span = locateFinding(value, f)
    if (!span) return
    area.current.focus()
    area.current.setSelectionRange(span.start, span.end)
  }

  return (
    <div>
      <div className={`relative ${marked ? 'rounded-lg bg-ui-surface' : ''}`}>
        {marked && (
          <div
            ref={mirror}
            aria-hidden="true"
            data-testid="quality-mirror"
            className={`${className} pointer-events-none absolute inset-0 !min-h-0 !w-auto overflow-hidden whitespace-pre-wrap break-words !border-transparent !bg-transparent !text-transparent`}
          >
            {segments.map((s, i) =>
              s.severity ? (
                <span
                  key={i}
                  data-severity={s.severity}
                  className={`underline decoration-wavy ${UNDERLINE[s.severity] || ''}`}
                >
                  {s.text}
                </span>
              ) : (
                s.text
              ),
            )}
            {/* Son satır sonu yükseklikte sayılsın. */}
            {'\n '}
          </div>
        )}
        <textarea
          {...props}
          ref={area}
          value={value}
          onScroll={(e) => {
            sync()
            onScroll?.(e)
          }}
          className={`${className} relative block ${marked ? '!bg-transparent' : ''}`}
        />
        <span aria-hidden="true" ref={layer} className="rte-paint-layer" />
      </div>
      {projectId && (
        <div ref={notes} className="mt-1">
          <div data-testid="quality-row" className="flex min-h-[1.75rem] items-center gap-2">
            <QualityResolution change={live.resolution} />
            {findings.length > 0 && (
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen((o) => !o)}
                title={t('rte.hints.nonBlocking')}
                data-testid="quality-summary"
                className="ui-focus flex shrink-0 items-center gap-2 rounded px-2 py-1 text-xs font-semibold text-ui-text-2 hover:bg-ui-surface-2"
              >
                <span aria-hidden="true">
                  <Mark>{open ? '▾' : '▸'}</Mark>
                </span>
                {t(findings.length === 1 ? 'qa.warn.one' : 'qa.warn.count', {
                  n: findings.length,
                })}
              </button>
            )}
          </div>
          {listed && (
            <div
              data-testid="quality-warnings"
              className="max-h-32 overflow-auto rounded-md border border-ui-line"
            >
              <FindingList findings={findings} onSelect={locate} dense />
            </div>
          )}
        </div>
      )}
    </div>
  )
})

export default QualityTextarea
