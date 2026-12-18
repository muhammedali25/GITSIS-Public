// ============================================================================
//  SpecOutline.jsx — Sol bölme: belge içinde arama + numaralı içindekiler +
//  canlı göstergeler. İçindekiler `role=tree`; etkin bölüm kaydırmayla izlenir
//  (scroll-spy, aria-current). Her bölüm satırında değişti / gözden geçirme /
//  şüpheli sayaçları görünür; gösterge satırı tıklanınca belgede vurgulanır.
//  `replace` verilirse (kullanıcı düzenleyebiliyorsa) arama kutusunun altında "Değiştir" HEP görünür
//  (U24): geçerli isabeti ya da (onaylı önizlemeden sonra) tümünü değiştirir; kayıt kuralları
//  components/spec/replace/useDocReplace.jsx. Ref: { focusSearch(), openReplace() } — belgede
//  Ctrl+F aramaya odaklanır, Ctrl+H Değiştir'i açar.
// ============================================================================
import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import '../../styles/motion-shell.css'
import { SearchInput } from '../ui/index.js'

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
    <span className="ml-auto flex shrink-0 items-center gap-1.5" data-testid="outline-counters">
      {parts.map(([k, n, label]) => (
        <span
          key={k}
          title={`${label}: ${n}`}
          className="inline-flex items-center gap-0.5 text-xs font-semibold tabular-nums text-ui-text-2"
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
  const [replaceOpen, setReplaceOpen] = useState(false)
  const [replacement, setReplacement] = useState('')
  const searchRef = useRef(null)
  const replaceRef = useRef(null)
  // Değiştir kutusu aranan metin olmasa da açılabilir; değiştirme düğmeleri isabet ister.
  const canRun = Boolean(query?.trim()) && !indicator && hitCount > 0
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
      <div ref={searchRef} className="space-y-1.5 border-b border-ui-line p-2.5">
        <SearchInput
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              onHitStep(e.shiftKey ? -1 : 1)
            }
          }}
          placeholder={t('spec.search.placeholder')}
          aria-label={t('spec.search.label')}
          data-testid="spec-search"
        />
        {(query || indicator || replace) && (
          <div className="flex items-center justify-between gap-1 text-xs text-ui-text-3">
            <span role="status" data-testid="spec-hit-count">
              {query || indicator
                ? hitCount > 0
                  ? t('spec.search.count', { i: hitIndex + 1, n: hitCount })
                  : t('spec.search.none')
                : ''}
            </span>
            <span className="flex gap-1">
              {(query || indicator) && (
                <>
                  <button
                    type="button"
                    className="ui-focus inline-flex h-6 w-6 items-center justify-center rounded hover:bg-ui-surface-3"
                    onClick={() => onHitStep(-1)}
                    aria-label={t('spec.search.prev')}
                  >
                    ▲
                  </button>
                  <button
                    type="button"
                    className="ui-focus inline-flex h-6 w-6 items-center justify-center rounded hover:bg-ui-surface-3"
                    onClick={() => onHitStep(1)}
                    aria-label={t('spec.search.next')}
                  >
                    ▼
                  </button>
                </>
              )}
              {replace && (
                <button
                  type="button"
                  className="ui-focus inline-flex h-6 items-center rounded px-1.5 text-xs font-semibold text-ui-accent-soft-fg hover:bg-ui-surface-3"
                  aria-expanded={replaceOpen}
                  aria-controls="spec-replace-box"
                  onClick={() => setReplaceOpen((o) => !o)}
                  data-testid="spec-replace-toggle"
                >
                  {t('ep.replace.toggle')}
                </button>
              )}
            </span>
          </div>
        )}
        {replace && replaceOpen && (
          <div id="spec-replace-box" className="space-y-1.5" data-testid="spec-replace">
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
                className="ui-focus inline-flex h-7 items-center rounded-md border border-ui-field bg-ui-surface px-2.5 text-xs font-semibold text-ui-text hover:bg-ui-surface-2 disabled:opacity-50"
                data-testid="spec-replace-one"
              >
                {t('ep.replace.one')}
              </button>
              <button
                type="button"
                disabled={replace.busy || !canRun}
                onClick={() => replace.onAll(replacement)}
                className="ui-focus rounded text-xs font-semibold text-ui-accent-soft-fg hover:underline disabled:opacity-50"
                data-testid="spec-replace-all"
              >
                {t('ep.replace.all')}
              </button>
            </div>
          </div>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto py-1.5">
        <p className="px-3 pb-1 text-xs font-bold uppercase tracking-wider text-ui-text-3">
          {t('spec.outline')}
        </p>
        {outline.length === 0 ? (
          <p className="px-3 py-2 text-xs text-ui-text-3">{t('spec.outline.empty')}</p>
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
            <ul role="tree" aria-label={t('spec.outline')} className="px-1.5">
              {outline.map((h) => (
                <li key={h.id} role="none">
                  <button
                    type="button"
                    role="treeitem"
                    aria-level={h.depth + 1}
                    aria-current={activeId === h.id ? 'location' : undefined}
                    onClick={() => onJump(h.id)}
                    data-testid={`outline-${h.id}`}
                    style={{ paddingLeft: 8 + Math.min(h.depth, 5) * 12 }}
                    className={`ui-focus flex w-full items-baseline gap-2 rounded-md py-1 pr-2 text-left text-[13px] ${
                      activeId === h.id
                        ? `${slide ? '' : 'bg-ui-accent-soft'} font-semibold text-ui-accent-soft-fg`
                        : 'text-ui-text-2 hover:bg-ui-surface-3'
                    }`}
                  >
                    <span className="min-w-[1.75rem] shrink-0 tabular-nums text-ui-text-3">
                      {h.number}
                    </span>
                    <span className="min-w-0 flex-1 truncate" title={h.heading || undefined}>
                      {h.heading}
                    </span>
                    <Counters s={stats.get(h.id)} t={t} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <div className="border-t border-ui-line p-2.5">
        <p className="pb-1 text-xs font-bold uppercase tracking-wider text-ui-text-3">
          {t('spec.ind.title')}
        </p>
        <ul>
          {rows.map(([k, n, label]) => (
            <li key={k}>
              <button
                type="button"
                disabled={n === 0}
                aria-pressed={indicator === k}
                onClick={() => onIndicator(indicator === k ? null : k)}
                data-testid={`indicator-${k}`}
                className={`ui-focus flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-[12px] disabled:opacity-50 ${
                  indicator === k
                    ? 'bg-ui-accent-soft text-ui-accent-soft-fg'
                    : 'text-ui-text-2 hover:bg-ui-surface-3'
                }`}
              >
                <span aria-hidden="true" className={`h-2 w-2 rounded-full ${DOT[k]}`} />
                <span className="flex-1">{label}</span>
                <span className="font-semibold tabular-nums">{n}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  )
})
