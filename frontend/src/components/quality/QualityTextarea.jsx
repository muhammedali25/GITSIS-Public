// ============================================================================
//  QualityTextarea.jsx — Düz metin alanında yazarken yazım uyarısı (yeni madde, form ile
//  düzenleme). Arkadaki saydam yazılı "ayna" katmanı işaretli parçaların altını çizer; altta
//  bulgu listesi durur. Kaydı HİÇ engellemez. Proje sağlayıcısı yoksa düz textarea'dır.
//  Zengin metin (HTML etiketli) değerde alt çizgi çizilmez, yalnız liste gösterilir.
// ============================================================================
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
  const [width, setWidth] = useState(0)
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
      {live.resolution && <QualityResolution change={live.resolution} />}
      {findings.length > 0 && (
        <div data-testid="quality-warnings" className="mt-1 rounded-md border border-ui-line">
          <p className="px-2 py-1 text-xs font-semibold text-ui-text-2">
            {t('qa.warn.count', { n: findings.length })}
          </p>
          <div className="max-h-32 overflow-auto border-t border-ui-line">
            <FindingList findings={findings} onSelect={locate} dense />
          </div>
        </div>
      )}
    </div>
  )
})

export default QualityTextarea
