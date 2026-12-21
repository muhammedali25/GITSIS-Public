import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { IconClose, IconComment } from '../common/Icons.jsx'
import { ReviewComments } from '../qdms/LocalReviewPanel.jsx'
import { expired } from '../qdms/localReview.js'
import { Button } from '../ui/index.js'
import ContextActions, { actionTarget } from '../ui/ContextActions.jsx'
import { findOfficeText, officeAnchor, watchWordSelection } from './officeSelection.js'
import { useSheetReview } from './SheetReview.jsx'

// Keep review threads outside the signed document, including across retries.
export default function OfficeComments({
  toolbar,
  workflow,
  q,
  nodes,
  phone,
  paused,
  spreadsheet,
}) {
  const id = useId()
  const { data, error } = workflow
  const canComment = data.rights.canComment && !expired(data)
  const [open, setOpen] = useState(() => Boolean(!phone && canComment))
  const panel = useRef(null)
  const input = useRef(null)
  const [position, setPosition] = useState(null)
  const [anchor, setAnchor] = useState(null)
  const [notice, setNotice] = useState(null)
  const cells = useSheetReview({
    source: spreadsheet && data.cellSource,
    panel,
    input,
    phone,
    setOpen,
    paused,
    disabled: Boolean(paused || workflow.busy || workflow.unavailable),
  })
  const enabled =
    data.textReview && canComment && !paused && !workflow.busy && !workflow.unavailable
  const attach = useCallback(() => {
    if (!enabled || expired(data)) return
    setOpen(true)
    setPosition(null)
    try {
      const host = panel.current.parentElement.querySelector('.eow-frame[data-office-source]')
      const selected = officeAnchor(
        host?.querySelector('iframe'),
        host?.dataset.officeSource || data.contentHash,
      )
      setAnchor(selected)
      setNotice(null)
      requestAnimationFrame(() => input.current?.focus())
    } catch (e) {
      setNotice(
        ['officeSelectHint', 'officeLong'].includes(e.message) ? e.message : 'officeNotReady',
      )
    }
  }, [enabled, data])
  useEffect(() => {
    if (enabled) return watchWordSelection(panel.current.parentElement, setPosition, attach)
  }, [enabled, attach])
  const locate = (quote) => {
    setPosition(null)
    try {
      const frame = panel.current.parentElement.querySelector(
        '.eow-frame[data-office-source] iframe',
      )
      const result = findOfficeText(frame, quote)
      setNotice(result)
      if (!result && phone) setOpen(false)
    } catch {
      setNotice('officeNotReady')
    }
  }
  const clear = () => {
    setAnchor(null)
    cells?.clear()
    setNotice(null)
  }
  const [drafts, setDrafts] = useState({})
  const onDraft = (key, dirty) => setDrafts((prev) => ({ ...prev, [key]: dirty }))
  return (
    <>
      {enabled && position && (
        <button
          type="button"
          className="ui-focus absolute z-20 inline-flex max-w-[11rem] items-center gap-1.5 rounded-lg bg-ui-accent px-3 py-2 text-xs font-semibold text-ui-accent-fg shadow-e1"
          style={position}
          onMouseDown={(e) => e.preventDefault()}
          onClick={attach}
        >
          <IconComment size={15} />
          {q('officeSelect')}
        </button>
      )}
      {toolbar &&
        createPortal(
          <span {...actionTarget} className="inline-flex items-center gap-0.5">
            {cells?.back || (
              <Button
                data-context-delegate=""
                data-cell-comments={cells ? '' : undefined}
                size="sm"
                aria-controls={id}
                aria-expanded={open}
                onClick={() => setOpen((shown) => !shown)}
              >
                <IconComment size={15} />
                {q('comments')}
              </Button>
            )}
            {enabled && position && (
              <ContextActions
                label={q('officeSelected')}
                items={[
                  {
                    key: 'attach',
                    label: q('officeSelect'),
                    shortcut: 'Ctrl+Alt+M',
                    onSelect: attach,
                  },
                  {
                    key: 'toggle',
                    label: q(open ? 'closeComments' : 'comments'),
                    onSelect: () => setOpen((shown) => !shown),
                  },
                ]}
              />
            )}
          </span>,
          toolbar,
        )}
      <aside
        ref={panel}
        id={id}
        aria-label={q('comments')}
        hidden={!open}
        data-unsaved-draft={Object.values(drafts).some(Boolean)}
        className="absolute inset-0 z-10 mx-3 mb-1.5 overflow-auto rounded-xl border border-ui-line bg-ui-surface p-3 text-sm text-ui-text sm:static sm:ml-0 sm:w-[35%] sm:min-w-[18rem] sm:max-w-sm"
      >
        <div className="mb-2 flex items-start justify-between gap-2">
          {enabled ? (
            <Button
              size="sm"
              onMouseDown={(e) => e.preventDefault()}
              onClick={attach}
              aria-keyshortcuts="Control+Alt+M"
              title={q('officeSelectHint') + ' (Ctrl+Alt+M)'}
            >
              <IconComment size={15} /> {q('officeSelect')}
            </Button>
          ) : (
            <p className="text-xs leading-relaxed text-ui-text-2">{q(data.stage)}</p>
          )}
          <Button
            size="sm"
            variant="ghost"
            aria-label={q('closeComments')}
            onClick={() => setOpen(false)}
          >
            <IconClose size={15} />
          </Button>
        </div>
        {canComment && (
          <p className="mb-3 text-xs leading-relaxed text-ui-text-2">{q('officeCommentOnly')}</p>
        )}
        {notice && (
          <p
            role="status"
            className="sticky top-0 z-10 mb-2 rounded-md bg-ui-surface-2 p-2 text-xs text-ui-warn"
          >
            {q(notice)}
          </p>
        )}
        {error && (
          <p role="alert" className="mb-2 text-sm text-ui-err">
            {q(error)}
          </p>
        )}
        <ReviewComments
          {...{ workflow, q, nodes, onDraft }}
          office={{ anchor, input, clear, locate, cells }}
        />
      </aside>
    </>
  )
}
