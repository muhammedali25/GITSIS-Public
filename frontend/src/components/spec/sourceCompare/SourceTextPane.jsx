import { Fragment, useEffect, useId, useMemo, useRef } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import { Button } from '../../ui/Button.jsx'
import { sourcePieces } from './sourceComparisonModel.js'

export default function SourceTextPane({
  chunk,
  loading,
  error,
  itemIndex,
  selectedItem,
  selectedRange,
  onPickRange,
  onPage,
  onRetry,
}) {
  const { t, lang } = useLang()
  const heading = useId()
  const linked = useId()
  const unlinked = useId()
  const scroll = useRef(null)
  const highlight = useRef(null)
  const shown = loading || error ? null : chunk
  const pieces = useMemo(
    () => sourcePieces(shown, itemIndex, selectedItem?.id, selectedRange),
    [shown, itemIndex, selectedItem?.id, selectedRange],
  )
  const firstActive = pieces.find((piece) => piece.active && piece.text.trim())
  const expected = selectedItem?.range
  const noPassage =
    shown?.textLength > 0 &&
    !selectedRange &&
    expected &&
    !firstActive &&
    (expected.start >= shown.textLength ||
      (expected.end > shown.offset && expected.start < shown.offset + shown.length))

  useEffect(() => {
    if (highlight.current) {
      highlight.current.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'auto' })
    } else if (scroll.current) {
      scroll.current.scrollTop = 0
    }
  }, [shown, firstActive?.start, firstActive?.end])

  const position = (value) => value.toLocaleString(lang)
  return (
    <section
      aria-labelledby={heading}
      className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border border-ui-line bg-ui-surface"
    >
      <div className="space-y-2 border-b border-ui-line bg-ui-surface-2 px-3 py-2.5">
        <h3 id={heading} className="text-sm font-semibold text-ui-text">
          {t('sourceCompare.source')}
        </h3>
        {chunk?.textLength > 0 && (
          <>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ui-text-2">
              <span id={linked} className="decoration-ui-info underline decoration-solid">
                {t('sourceCompare.linked')}
              </span>
              <span id={unlinked} className="underline decoration-dotted">
                {t('sourceCompare.unlinked')}
              </span>
            </div>
            {(chunk.offset > 0 || chunk.nextOffset != null) && (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  aria-disabled={loading || chunk.offset === 0}
                  className="aria-disabled:opacity-50 motion-reduce:transition-none"
                  onClick={() => !loading && chunk.offset > 0 && onPage('previous')}
                >
                  {t('sourceCompare.previous')}
                </Button>
                <Button
                  size="sm"
                  aria-disabled={loading || chunk.nextOffset == null}
                  className="aria-disabled:opacity-50 motion-reduce:transition-none"
                  onClick={() => !loading && chunk.nextOffset != null && onPage('next')}
                >
                  {t('sourceCompare.next')}
                </Button>
                <span className="text-xs text-ui-text-2">
                  {t('sourceCompare.position', {
                    start: position(chunk.offset + 1),
                    end: position(chunk.offset + chunk.length),
                    total: position(chunk.textLength),
                  })}
                </span>
              </div>
            )}
          </>
        )}
      </div>
      <div
        ref={scroll}
        className="max-h-[45vh] min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 md:max-h-none"
      >
        {loading && (
          <p role="status" className="text-sm text-ui-text-2">
            {t('sourceCompare.loading')}
          </p>
        )}
        {error && (
          <div className="flex flex-wrap items-center gap-2">
            <p role="alert" className="text-sm text-ui-err">
              {t('sourceCompare.mapError')}
            </p>
            <Button size="sm" onClick={onRetry} className="motion-reduce:transition-none">
              {t('sourceCompare.retry')}
            </Button>
          </div>
        )}
        {shown?.textLength === 0 && (
          <p role="status" className="text-sm text-ui-text-2">
            {t('sourceCompare.emptyText')}
          </p>
        )}
        {noPassage && (
          <p role="status" className="mb-3 text-sm text-ui-text-2">
            {t('sourceCompare.noPassage')}
          </p>
        )}
        <div className="whitespace-pre-wrap text-sm leading-7 text-ui-text [overflow-wrap:anywhere]">
          {pieces.map((piece) => (
            <Fragment key={piece.start}>
              {piece.pages.map((page) => (
                <div
                  key={page}
                  className="mb-2 mt-3 border-b border-ui-line text-xs font-semibold leading-6 text-ui-text-2"
                >
                  {t('sourceCompare.page', { page })}
                </div>
              ))}
              {piece.text.trim() ? (
                <span
                  role="button"
                  tabIndex={0}
                  aria-pressed={piece.active}
                  aria-describedby={piece.linked ? linked : unlinked}
                  ref={piece === firstActive ? highlight : null}
                  onClick={() => onPickRange(piece)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      if (!event.repeat) onPickRange(piece)
                    }
                  }}
                  className={`ui-focus cursor-pointer rounded-sm underline underline-offset-4 [box-decoration-break:clone] ${
                    piece.linked ? 'decoration-ui-info' : 'decoration-dotted'
                  } ${
                    piece.active
                      ? 'bg-ui-accent-soft font-semibold text-ui-accent-soft-fg ring-1 ring-ui-accent'
                      : 'hover:bg-ui-surface-3'
                  }`}
                >
                  {piece.text}
                </span>
              ) : (
                piece.text
              )}
            </Fragment>
          ))}
        </div>
      </div>
    </section>
  )
}
