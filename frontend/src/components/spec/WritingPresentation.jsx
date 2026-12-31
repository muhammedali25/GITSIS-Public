import { BAR_ICONS } from '../common/actionIcons.js'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useDocumentWindow } from '../../context/DocumentWindow.jsx'
import { readPref, writePref } from '../../utils/uiPrefs.js'
import Modal from '../common/Modal.jsx'
import { Button } from '../ui/index.js'
import { normalizePresentation, presentationText } from './writingPresentationModel.js'
import { HeadingDirectory } from './WritingLayout.jsx'

export function useWritingPresentation(userId, docId, lang) {
  const name = userId && docId ? `writingPresentation:${docId}` : null
  const read = () => ({
    userId,
    name,
    value: normalizePresentation(name ? readPref(userId, name) : null),
  })
  const [state, setState] = useState(read)
  // Drop the previous reader's layout before rendering any blocks for a different scope.
  if (state.userId !== userId || state.name !== name) setState(read())

  const update = (next) => {
    if (!name) return
    const value = normalizePresentation(next)
    setState({ userId, name, value })
    writePref(userId, name, value)
  }
  return { value: state.value, update, enabled: Boolean(name), text: presentationText(lang) }
}

export function WritingPresentation({ presentation, variant, size = 'sm' }) {
  const [open, setOpen] = useState(false)
  const { hostRef } = useDocumentWindow()
  const { value, update, enabled, text } = presentation
  const { fields } = value
  const close = () => setOpen(false)
  const toggle = (key) => (
    <label className="flex cursor-pointer items-center gap-2 py-1.5">
      <input
        type="checkbox"
        className="ui-focus h-4 w-4 shrink-0 accent-[rgb(var(--ui-accent))]"
        checked={value[key]}
        onChange={(event) => update({ ...value, [key]: event.target.checked })}
      />
      {text[key]}
    </label>
  )

  return (
    <>
      <Button
        size={size}
        variant={variant}
        aria-haspopup="dialog"
        disabled={!enabled}
        onClick={() => setOpen(true)}
        data-icon-only=""
        data-testid="writing-presentation"
        title={text.title}
      >
        <BAR_ICONS.layout size={14} />
        <span>{text.title}</span>
      </Button>
      {/* Araç kapsülünün camı içindeki pencereyi kendi kutusuna hapseder; pencere dışında çizilir. */}
      {createPortal(
        <Modal
          open={open && enabled}
          title={text.title}
          subtitle={text.hint}
          onClose={close}
          maxWidth="max-w-lg"
          footer={
            <>
              <Button onClick={() => update(null)}>{text.reset}</Button>
              <Button variant="primary" onClick={close}>
                {text.done}
              </Button>
            </>
          }
        >
          <div className="text-sm text-ui-text">
            {toggle('compact')}
            <fieldset className="my-3 min-w-0 rounded-lg border border-ui-line p-3">
              <legend className="px-1 font-semibold">{text.fields}</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {[text.first, text.second].map((label, i) => (
                  <label key={label} className="min-w-0 text-xs font-medium text-ui-text-2">
                    {label}
                    <select
                      className="ui-focus mt-1 block w-full rounded-md border border-ui-field bg-ui-surface px-2 py-2 text-sm text-ui-text disabled:opacity-60"
                      value={fields[i] || ''}
                      disabled={i === 1 && !fields.length}
                      onChange={(event) => {
                        const next = fields.slice()
                        next[i] = event.target.value
                        update({ ...value, fields: next })
                      }}
                    >
                      <option value="">{text.hidden}</option>
                      {Object.entries(text.labels).map(([key, title]) => (
                        <option key={key} value={key} disabled={fields[1 - i] === key}>
                          {title}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
              <Button
                className="mt-3"
                size="sm"
                disabled={fields.length !== 2}
                onClick={() => update({ ...value, fields: [fields[1], fields[0]] })}
              >
                {text.swap}
              </Button>
            </fieldset>
          </div>
        </Modal>,
        hostRef?.current || document.body,
      )}
    </>
  )
}

/** `inPanel`: aynı liste sol panelde görünüyor; kutu ekranda gizlenir, kâğıtta kalır. */
export function WritingDirectory({ nodes, onJump, inPanel }) {
  return <HeadingDirectory nodes={nodes} onJump={onJump} inPanel={inPanel} />
}
