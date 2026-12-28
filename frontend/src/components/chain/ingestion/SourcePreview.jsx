// ============================================================================
//  SourcePreview.jsx — Kaynak belgenin çıkarılmış metni; seçili adayın [start, end)
//  aralığı vurgulanır, penceredeki diğer adaylar karar rengiyle işaretlenir.
//  Metin React metin düğümü olarak çizilir; adayın görselleri ayrı ve isteğe bağlı açılır.
// ============================================================================
import { useEffect, useMemo, useRef } from 'react'
import { buildSegments } from '../../documents/DocumentTextView.jsx'
import { useLang } from '../../../context/LanguageContext.jsx'
import SourceCandidateImages, { isWordImagePlaceholder } from './SourceCandidateImages.jsx'

const WINDOW = 1800
const MAX_NEIGHBOURS = 120
const validRange = (c, text) =>
  Number.isInteger(c.start) &&
  Number.isInteger(c.end) &&
  c.start >= 0 &&
  c.end > c.start &&
  c.end <= text.length

const MARK = {
  requirement: 'bg-ui-accent-soft',
  information: 'bg-ui-info-bg',
  heading: 'bg-ui-violet-bg',
  reject: 'bg-ui-err-bg line-through decoration-ui-err/50',
  clause: 'bg-ui-warn-bg',
  none: 'bg-ui-surface-3/60',
}

export default function SourcePreview({
  text,
  loading,
  error,
  candidate,
  candidates,
  onPick,
  projectId,
  proposalId,
  version,
  getVersion,
  saved,
}) {
  const { t } = useLang()
  const focusRef = useRef(null)

  const view = useMemo(() => {
    if (!text || !candidate || !validRange(candidate, text)) return null
    const from = Math.max(0, candidate.start - WINDOW)
    const to = Math.min(text.length, candidate.end + WINDOW, from + 24000)
    const slice = text.slice(from, to)
    // buildSegments aralıkları çift döngüde karşılaştırır. Odaktaki aday her zaman ilk sırada.
    const ranges = [
      { start: candidate.start - from, end: candidate.end - from, label: candidate.id },
    ]
    for (const c of candidates) {
      if (c === candidate || !validRange(c, text) || c.end <= from || c.start >= to) continue
      if (ranges.length > MAX_NEIGHBOURS) break
      ranges.push({
        start: Math.max(c.start, from) - from,
        end: Math.min(c.end, to) - from,
        label: c.id,
      })
    }
    return { from, to, segments: buildSegments(slice, ranges) }
  }, [text, candidate, candidates])

  const byId = useMemo(() => new Map(candidates.map((c) => [c.id, c])), [candidates])

  useEffect(() => {
    const mark = focusRef.current
    const panel = mark?.closest('aside')?.lastElementChild
    if (panel) {
      const offset = mark.getBoundingClientRect().top - panel.getBoundingClientRect().top
      panel.scrollTop += offset - panel.clientHeight / 2
    }
  }, [candidate?.id, loading, text])

  const imagePlaceholder = isWordImagePlaceholder(candidate)
  const showPlaceholder =
    imagePlaceholder && text?.slice(candidate.start, candidate.end).trim() !== candidate.text
  let attached = showPlaceholder
  return (
    <>
      <SourceCandidateImages
        {...{ candidate, projectId, proposalId, version, getVersion, saved }}
      />
      {loading ? (
        <p className="p-3 text-[13px] text-ui-text-3">{t('chain.ing.preview.loading')}</p>
      ) : error ? (
        <p className="p-3 text-[13px] text-ui-err">{error}</p>
      ) : !view && !showPlaceholder ? (
        <p className="p-3 text-[13px] text-ui-text-3">
          {t(
            candidate && text
              ? 'importUx.range'
              : text
                ? 'chain.ing.preview.pick'
                : 'chain.ing.preview.empty',
          )}
        </p>
      ) : (
        <div
          data-testid="source-preview"
          className="whitespace-pre-wrap break-words p-3 font-serif text-[13px] leading-relaxed text-ui-text"
        >
          {showPlaceholder && (
            <p ref={focusRef} data-hl="focus" className="text-ui-warn">
              {candidate.text}
            </p>
          )}
          {view?.from > 0 && <span className="text-ui-text-3">…</span>}
          {view?.segments.map((s) => {
            const mine = !showPlaceholder && s.marks.includes(candidate.id)
            const other = s.marks.find((m) => m !== candidate.id)
            const oc = other ? byId.get(other) : null
            const cls = mine
              ? 'rounded-sm bg-ui-warn-bg px-0.5 ring-1 ring-ui-warn'
              : oc
                ? `rounded-sm ${MARK[oc.decision || 'none']} cursor-pointer`
                : ''
            const props = {}
            if (mine && !attached) {
              attached = true
              props.ref = focusRef
            }
            return (
              <span
                key={s.start}
                {...props}
                data-preserve-case=""
                data-hl={mine ? 'focus' : undefined}
                className={cls}
                role={!mine && oc ? 'button' : undefined}
                tabIndex={!mine && oc ? 0 : undefined}
                onKeyDown={(e) => {
                  if (!mine && oc && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault()
                    onPick?.(oc.id)
                  }
                }}
                onClick={!mine && oc ? () => onPick?.(oc.id) : undefined}
              >
                {s.text}
              </span>
            )
          })}
          {view && view.to < text.length && <span className="text-ui-text-3">…</span>}
        </div>
      )}
    </>
  )
}
