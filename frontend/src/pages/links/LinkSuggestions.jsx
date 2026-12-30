import { motionDuration } from '../../utils/motionTempo.js'
import '../../styles/approval-trace.css'
import { Fragment, useEffect, useState } from 'react'
import { prefersReducedMotion } from '../../utils/motion.js'
import './linkFlow.css'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button } from '../../components/ui/index.js'
import { getLinkSuggestions } from '../../services/approvalTraceService.js'
import { parseSource } from '../../utils/linkWorkbench.js'
import { LINK_TYPE } from '../../utils/constants.js'
import { errorText } from '../../utils/errors.js'
import { atErrorKey } from '../../i18n/approvalTraceKeys.js'

export function suggestionScope(rightSource) {
  const { kind, key } = parseSource(rightSource)
  return kind === 'doc' && key ? { documentId: key } : null
}

// Highlight only words the server identified on this visible suggestion.
// Keep the explanation below for matches that occur solely in the body.
function suggestionTitle(title, terms) {
  if (!title || !terms?.length) return title
  const shared = new Set(terms.slice(0, 3).map((term) => term.toLocaleLowerCase('tr')))
  return title.split(/([\p{L}\p{M}\p{N}]+)/u).map((part, index) =>
    shared.delete(part.toLocaleLowerCase('tr')) ? (
      <mark className="lw-term" key={index}>
        {part}
      </mark>
    ) : (
      part
    ),
  )
}

export default function LinkSuggestions({
  projectId,
  sourceId,
  sourceCode,
  rightSource,
  rightLabel,
  directions,
  visibleRows,
  refreshKey,
  onBind,
  onDismiss,
}) {
  const { t } = useLang()
  const documentId = suggestionScope(rightSource)?.documentId
  const key = JSON.stringify([projectId, sourceId, documentId, refreshKey])
  const [state, setState] = useState(null)
  const [hidden, setHidden] = useState(false)

  useEffect(() => {
    if (!projectId || !sourceId || !documentId) return
    let active = true
    const ctrl = new AbortController()
    setState(null)
    getLinkSuggestions(projectId, { sourceId, documentId, limit: 5 }, { signal: ctrl.signal })
      .then((data) => {
        if (active) setState({ key, data })
      })
      .catch((err) => {
        if (active) setState({ key, err })
      })
    return () => {
      active = false
      ctrl.abort()
    }
  }, [projectId, sourceId, documentId, key])

  if (!sourceId) return null
  if (!documentId)
    return (
      <p className="text-xs text-ui-text-2" data-testid="lw-sug-scope">
        {t('at.sug.pickRight')}
      </p>
    )
  if (state?.key !== key)
    return (
      <p className="text-xs text-ui-text-2" role="status">
        {t('at.sug.loading')}
      </p>
    )
  if (state.err) {
    const k = atErrorKey(state.err.code)
    return (
      <p role="alert" className="text-xs text-ui-warn" data-testid="lw-sug-error">
        {k ? t(k) : errorText(state.err, t, String(state.err))}
      </p>
    )
  }
  const visible = new Set(visibleRows.map((row) => row.id))
  const list = (state.data?.suggestions || []).filter(
    (s) => visible.has(s.id) && s.text_id && directions.has(s.relationType + '|' + s.direction),
  )
  if (!list.length)
    return (
      <p className="text-xs text-ui-text-3" role="status" data-testid="lw-sug-empty">
        {t(
          state.data?.partial
            ? 'at.sug.partial'
            : state.data?.suggestions?.length
              ? 'at.sug.filtered'
              : 'at.sug.none',
        )}
      </p>
    )

  const animateTerms = !prefersReducedMotion()
  return (
    <section
      className="max-h-[min(35vh,21rem)] shrink-0 overflow-y-auto rounded-xl border border-ui-line bg-ui-surface px-3 text-xs"
      aria-label={t('at.sug.title')}
      data-testid="lw-suggestions"
    >
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-x-2 gap-y-1 bg-ui-surface py-1.5">
        <h2 className="flex items-center gap-2 text-[13px] font-bold text-ui-text">
          {t('at.sug.title')}
          <span
            data-preserve-case=""
            className="rounded bg-ui-accent-soft px-1.5 py-0.5 font-mono text-xs text-ui-accent-soft-fg"
          >
            {sourceCode}
          </span>
        </h2>
        {!hidden && <span className="text-ui-text-2">{t('at.sug.help')}</span>}
        <div className="ml-auto flex items-center gap-3">
          <button
            type="button"
            className="py-1 font-semibold text-ui-text-2 hover:underline"
            aria-expanded={!hidden}
            onClick={onDismiss || (() => setHidden(!hidden))}
          >
            {t(hidden ? 'at.sug.show' : 'at.sug.hide')}
          </button>
        </div>
      </div>
      {!hidden && (
        <ul data-testid="lw-sug-list">
          {list.map((s, index) => {
            const score = Number.isFinite(s.score)
              ? Math.min(100, Math.max(0, Math.round(s.score * 100)))
              : null
            // Stored forward means upper → lower. Describe the action as lower → upper.
            const lowerOnRight = s.direction === 'forward'
            const sentence =
              s.relationType === LINK_TYPE.VERIFIES ? 'lw.detail.verifies' : 'lw.detail.satisfies'
            return (
              <li
                key={s.id}
                className="lw-suggestion flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-ui-line py-1.5"
                style={{ '--lw-delay': `${index * motionDuration(55)}ms` }}
                data-testid={'lw-sug-' + s.id}
              >
                <div className="min-w-0 flex-[1_1_16rem] space-y-1 [overflow-wrap:anywhere]">
                  <div className="flex flex-wrap items-baseline gap-x-2 font-semibold text-ui-text">
                    <span className="font-mono text-ui-accent-soft-fg">
                      {rightLabel && rightLabel + ' · '}
                      {s.text_id}
                    </span>
                    <span className="text-[13px]">
                      {animateTerms ? suggestionTitle(s.title, s.sharedTerms) : s.title}
                    </span>
                  </div>
                  <p className="text-ui-text-2">
                    {s.sharedTerms?.length ? (
                      <>
                        {t('at.sug.shared')} ·{' '}
                        {s.sharedTerms.map((word, i) => (
                          <Fragment key={i}>
                            {i > 0 && ', '}
                            <mark
                              className={
                                animateTerms && i < 3 ? 'lw-term' : 'bg-transparent text-inherit'
                              }
                            >
                              {word}
                            </mark>
                          </Fragment>
                        ))}
                      </>
                    ) : (
                      t('at.sug.similar')
                    )}
                  </p>
                </div>
                <p className="min-w-0 flex-[1_1_16rem] leading-5 text-ui-text [overflow-wrap:anywhere]">
                  {t(sentence, {
                    child: lowerOnRight ? s.text_id : sourceCode,
                    parent: lowerOnRight ? sourceCode : s.text_id,
                  })}
                </p>
                {score != null && (
                  <span className="inline-flex shrink-0 items-center gap-2 font-semibold tabular-nums text-ui-accent-soft-fg">
                    <span className="at-score" aria-hidden="true">
                      <span style={{ width: score + '%' }} />
                    </span>
                    {t('at.sug.score', { n: score })}
                  </span>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label={t('at.sug.preview', { code: s.text_id })}
                  onClick={() => onBind(s.id)}
                  data-testid={'lw-sug-bind-' + s.id}
                >
                  {t('at.sug.bind')}
                </Button>
              </li>
            )
          })}
        </ul>
      )}
      {state.data?.partial && (
        <p className="pb-2 text-ui-text-3" data-testid="lw-sug-partial">
          {t('at.sug.partial')}
        </p>
      )}
    </section>
  )
}
