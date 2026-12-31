// ============================================================================
//  SpecOutline.jsx — Sol bölme: belge içinde arama + numaralı içindekiler +
//  canlı göstergeler. İçindekiler `role=tree`; etkin bölüm kaydırmayla izlenir
//  (scroll-spy, aria-current). Her bölüm satırında değişti / gözden geçirme /
//  şüpheli sayaçları görünür; gösterge satırı tıklanınca belgede vurgulanır.
//  `replace` verilirse (kullanıcı düzenleyebiliyorsa) arama kutusunun içinde "Değiştir" HEP görünür
//  (U24): geçerli isabeti ya da (onaylı önizlemeden sonra) tümünü değiştirir; kayıt kuralları
//  components/spec/replace/useDocReplace.jsx. Ref: { focusSearch(), openReplace() } — belgede
//  Ctrl+F aramaya odaklanır, Ctrl+H Değiştir'i açar.
// ============================================================================
import Mark from '../common/Mark.jsx'
import { forwardRef, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import ReadingMarks, { OUTLINE_ROW, OUTLINE_TITLE, readSections } from './ReadingMarks.jsx'
import { labelWidths, numberWidth } from './documentModel.js'
import { IconTransfer } from '../common/glyphs.jsx'
import '../../styles/motion-shell.css'
import { SearchInput } from '../ui/index.js'
import { PaneResizeHandle } from '../ui/SplitPane.jsx'
import { useUiPref } from '../../utils/uiPrefs.js'

const OUTLINE_DEFAULT = 236
const OUTLINE_MIN = 200
const OUTLINE_MAX = 380

// Yalnız masaüstündeki içindekiler. Sağ panel açıldığında kullanıcının tercihini
// değiştirmeden metne yer bırak, kapanınca seçilen genişliğe dön.
export function OutlinePane({ children }) {
  const { t } = useLang()
  const [preferred, setPreferred] = useUiPref('docOutlineWidth', OUTLINE_DEFAULT)
  const pane = useRef(null)
  const [max, setMax] = useState(OUTLINE_MAX)
  useLayoutEffect(() => {
    const host = pane.current.parentElement
    const update = (space) => {
      if (space > 0) setMax(Math.max(OUTLINE_MIN, Math.min(OUTLINE_MAX, Math.floor(space * 0.4))))
    }
    update(host.clientWidth)
    if (typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver(([entry]) => update(entry.contentRect.width))
    observer.observe(host)
    return () => observer.disconnect()
  }, [])
  const width = Math.max(
    OUTLINE_MIN,
    Math.min(max, Math.round(Number(preferred) || OUTLINE_DEFAULT)),
  )
  return (
    <div ref={pane} className="contents" data-gate-free="">
      <div className="min-h-0 shrink-0" style={{ width }}>
        {children}
      </div>
      <PaneResizeHandle
        leftPane
        testId="outline-resize"
        label={t('spec.s.contentsPanelWidth')}
        width={width}
        min={OUTLINE_MIN}
        max={max}
        defaultWidth={OUTLINE_DEFAULT}
        onWidthChange={setPreferred}
      />
    </div>
  )
}

const hitButton =
  'ui-focus inline-flex h-6 w-6 items-center justify-center rounded enabled:hover:bg-ui-surface-3 disabled:opacity-50'

const DOT = {
  changed: 'bg-ui-warn',
  review: 'bg-ui-info',
  suspect: 'bg-ui-err',
}

function Counters({ s, t }) {
  if (!s) return null
  const parts = [
    ['changed', s.changed, t('spec.ind.changed')],
    ['review', s.review, t('spec.ind.review')],
    ['suspect', s.suspect, t('spec.ind.suspect')],
  ].filter(([, n]) => n > 0)
  if (!parts.length) return null
  return (
    <span className="flex shrink-0 items-center gap-2" data-testid="outline-counters">
      {parts.map(([k, n, label]) => (
        <span
          key={k}
          title={`${label}: ${n}`}
          className="inline-flex items-center gap-1 text-xs font-medium tabular-nums text-ui-text-2"
        >
          <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${DOT[k]}`} />
          <span className="sr-only">{label}</span>
          {n}
        </span>
      ))}
    </span>
  )
}

export default forwardRef(function SpecOutline(
  {
    outline,
    stats,
    activeId,
    reading,
    onJump,
    query,
    onQuery,
    hitCount,
    hitIndex,
    onHitStep,
    docStats,
    indicator,
    onIndicator,
    // { onOne(text), onAll(text), busy } | null — kullanıcının düzenleyebileceği madde yoksa verilmez.
    replace = null,
    // Çekmecede (dar ekran) tam genişlik; yan bölmede sabit genişlik.
    wide = false,
  },
  ref,
) {
  const { t } = useLang()
  const [marks] = useUiPref('reading:' + reading?.key, null)
  const version = reading?.version
  const read = useMemo(
    () => readSections(marks, version, new Set(outline.map((h) => h.id))),
    [marks, version, outline],
  )
  const [replaceOpen, setReplaceOpen] = useState(false)
  const [replacement, setReplacement] = useState('')
  const searchRef = useRef(null)
  const replaceRef = useRef(null)
  // Değiştir kutusu aranan metin olmasa da açılabilir; değiştirme düğmeleri isabet ister.
  const hasHits = hitCount > 0
  const searching = Boolean(query || indicator)
  const widths = useMemo(
    () => labelWidths(outline.map((h) => ({ ...h, kind: 'heading' }))),
    [outline],
  )
  const canRun = Boolean(query?.trim()) && !indicator && hasHits
  useImperativeHandle(
    ref,
    () => ({
      focusSearch() {
        const input = searchRef.current?.querySelector('[data-testid="spec-search"]')
        input?.focus()
        input?.select?.()
      },
      openReplace() {
        if (!replace) {
          searchRef.current?.querySelector('[data-testid="spec-search"]')?.focus()
          return
        }
        setReplaceOpen(true)
        // Kutu bir sonraki çizimde gelir.
        setTimeout(() => replaceRef.current?.focus(), 0)
      },
    }),
    [replace],
  )
  // Etkin başlığın vurgusu satırlar arasında kayar. Ölçü yoksa (jsdom: 0) satır kendi zeminini kullanır.
  const tocRef = useRef(null)
  const [slide, setSlide] = useState(null)
  useLayoutEffect(() => {
    const el =
      activeId &&
      tocRef.current?.querySelector(`[data-testid="outline-${CSS.escape(String(activeId))}"]`)
    if (!el || !el.offsetHeight) {
      setSlide(null)
      return
    }
    setSlide((prev) =>
      prev && prev.top === el.offsetTop && prev.height === el.offsetHeight
        ? prev
        : { top: el.offsetTop, height: el.offsetHeight },
    )
  }, [activeId, outline])
  const rows = [
    ['changed', docStats.changed, t('spec.ind.changed')],
    ['review', docStats.review, t('spec.ind.review')],
    ['suspect', docStats.suspect, t('spec.ind.suspect')],
  ]
  return (
    <nav
      aria-label={t('spec.outline')}
      data-testid="spec-outline"
      className={`flex h-full min-h-0 shrink-0 flex-col bg-ui-surface ${wide ? 'w-full' : 'w-[236px] border-r border-ui-line'}`}
    >
      {/* SearchInput ref almaz: arama kutusu bu kapsayıcıdan bulunur. */}
      <div ref={searchRef} className="space-y-2 px-3 pt-3">
        <div className="relative">
          <SearchInput
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                if (hasHits) onHitStep(e.shiftKey ? -1 : 1)
              }
            }}
            placeholder={t('spec.search.placeholder')}
            aria-label={t('spec.search.label')}
            className={replace ? 'pr-9' : ''}
            data-testid="spec-search"
          />
          {replace && (
            <button
              type="button"
              className="ui-focus absolute inset-y-0 right-0 inline-flex w-8 items-center justify-center rounded-full text-ui-text-3 hover:text-ui-text aria-expanded:text-ui-accent-soft-fg"
              title={`${t('ep.replace.hint')} (Ctrl+H)`}
              aria-label={t('ep.replace.toggle')}
              aria-expanded={replaceOpen}
              aria-controls="spec-replace-box"
              onClick={() => setReplaceOpen((o) => !o)}
              data-testid="spec-replace-toggle"
            >
              <IconTransfer size={16} />
            </button>
          )}
        </div>
        <div
          className={
            searching
              ? 'flex min-h-6 items-center justify-between gap-2 text-xs text-ui-text-2'
              : 'sr-only'
          }
        >
          <span role="status" data-testid="spec-hit-count">
            {searching &&
              (hasHits
                ? t('spec.search.count', { i: hitIndex + 1, n: hitCount })
                : t('spec.search.none'))}
          </span>
          {searching && (
            <span className="-mr-1 flex gap-1">
              <button
                type="button"
                disabled={!hasHits}
                className={hitButton}
                onClick={() => onHitStep(-1)}
                aria-label={t('spec.search.prev')}
              >
                <Mark>▲</Mark>
              </button>
              <button
                type="button"
                disabled={!hasHits}
                className={hitButton}
                onClick={() => onHitStep(1)}
                aria-label={t('spec.search.next')}
              >
                <Mark>▼</Mark>
              </button>
            </span>
          )}
        </div>
        {replace && replaceOpen && (
          <div id="spec-replace-box" className="space-y-2" data-testid="spec-replace">
            <input
              ref={replaceRef}
              type="text"
              value={replacement}
              onChange={(e) => setReplacement(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !replace.busy && canRun) {
                  e.preventDefault()
                  replace.onOne(replacement)
                }
              }}
              placeholder={t('ep.replace.label')}
              aria-label={t('ep.replace.label')}
              maxLength={500}
              className="ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2.5 text-[13px] text-ui-text placeholder:text-ui-text-3"
              data-testid="spec-replace-input"
            />
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={replace.busy || !canRun}
                onClick={() => replace.onOne(replacement)}
                className="ui-focus inline-flex h-7 items-center rounded text-xs font-medium text-ui-accent-soft-fg hover:underline disabled:opacity-50"
                data-testid="spec-replace-one"
              >
                {t('ep.replace.one')}
              </button>
              <button
                type="button"
                disabled={replace.busy || !canRun}
                onClick={() => replace.onAll(replacement)}
                className="ui-focus inline-flex h-7 items-center rounded text-xs font-medium text-ui-accent-soft-fg hover:underline disabled:opacity-50"
                data-testid="spec-replace-all"
              >
                {t('ep.replace.all')}
              </button>
            </div>
          </div>
        )}
      </div>
      <div className="spec-outline-scroll min-h-0 overflow-y-auto" style={widths}>
        {reading && <ReadingMarks key={reading.key} scope={reading} outline={outline} />}
        <p className={`${OUTLINE_TITLE} flex min-h-7 items-center`}>{t('spec.outline')}</p>
        {outline.length === 0 ? (
          <p className="py-1 text-xs text-ui-text-3">{t('spec.outline.empty')}</p>
        ) : (
          <div ref={tocRef} className="sx-toc">
            {slide && (
              <div
                aria-hidden="true"
                data-testid="outline-slider"
                className="sx-toc-slider"
                style={{ transform: `translateY(${slide.top}px)`, height: slide.height }}
              />
            )}
            <ul role="tree" aria-label={t('spec.outline')}>
              {outline.map((h) => (
                <li key={h.id} role="none">
                  <button
                    type="button"
                    role="treeitem"
                    aria-level={h.depth + 1}
                    aria-current={activeId === h.id ? 'location' : undefined}
                    onClick={() => onJump(h.id)}
                    data-testid={`outline-${h.id}`}
                    style={{ paddingInlineStart: 6 + Math.min(h.depth, 5) * 12 }}
                    className={`${OUTLINE_ROW} flex items-baseline gap-2 py-1 text-[13px] leading-5 ${
                      activeId === h.id
                        ? `${slide ? '' : 'bg-ui-accent-soft'} font-medium text-ui-accent-soft-fg`
                        : 'text-ui-text-2'
                    }`}
                  >
                    <span
                      style={numberWidth(h.depth)}
                      className="shrink-0 tabular-nums text-ui-text-3"
                    >
                      {h.number}
                    </span>
                    <span
                      className="line-clamp-2 min-w-0 flex-1 [overflow-wrap:anywhere]"
                      title={h.heading || undefined}
                    >
                      {h.heading}
                    </span>
                    {read.has(h.id) && (
                      <span className="shrink-0 text-ui-ok" data-testid={`outline-read-${h.id}`}>
                        <span aria-hidden="true">✓</span>
                        <span className="sr-only">{t('spec.outline.read')}</span>
                      </span>
                    )}
                    <Counters s={stats.get(h.id)} t={t} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <div className="px-3 pb-3 pt-1">
        <p className={`${OUTLINE_TITLE} flex min-h-7 items-center`}>{t('spec.ind.title')}</p>
        <ul>
          {rows.map(([k, n, label]) => (
            <li key={k}>
              <button
                type="button"
                disabled={n === 0}
                aria-pressed={indicator === k}
                onClick={() => onIndicator(indicator === k ? null : k)}
                data-testid={`indicator-${k}`}
                className={`${OUTLINE_ROW} flex items-center gap-2 text-[13px] text-ui-text-2 disabled:bg-transparent disabled:text-ui-text-3 aria-pressed:bg-ui-accent-soft aria-pressed:text-ui-accent-soft-fg`}
              >
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 shrink-0 rounded-full ${n ? DOT[k] : 'bg-ui-line'}`}
                />
                <span className="flex-1">{label}</span>
                <span className="font-medium tabular-nums">{n}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  )
})
