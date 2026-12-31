import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import Modal from '../common/Modal.jsx'
import ChangeNoteField from '../common/ChangeNoteField.jsx'
import { Button } from '../ui/index.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { emitNotice } from '../../utils/notify.js'
import { plainOfHtml } from '../../utils/richDom.js'
import { noteRequiredBy } from '../spec/writing/useNotePolicy.js'
import { formatSelection, mayFormat, richField } from './bulkTextFormat.js'

export default function BulkTextFormat({ env, checked, visible, selectedNode }) {
  const { lang, t } = useLang()
  const en = lang === 'en'
  const [rows, setRows] = useState(null)
  const [picked, setPicked] = useState(new Set())
  const [mark, setMark] = useState('bold')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const latest = useRef(null)
  useLayoutEffect(() => {
    latest.current = env
    return () => {
      latest.current = null
    }
  }, [env])

  // Clauses and requirements have checkboxes. Standalone text blocks
  // use the current block as the starting point for an explicit selection.
  const checkedMode = checked.size > 0
  const title = en ? 'Bulk formatting' : 'Toplu biçimlendirme'
  const { canEditNode } = env
  const canPickText = useMemo(() => {
    if (checkedMode) return false
    let count = 0
    for (const node of visible) {
      if (node.kind === 'text' && canEditNode(node) && ++count === 2) return true
    }
    return false
  }, [checkedMode, visible, canEditNode])
  if (!checkedMode && !canPickText && !rows) return null
  const required = noteRequiredBy(env.notePolicy, env.doc)
  const open = () => {
    const targets = checkedMode
      ? [...checked].map((id) => env.byId.get(id)).filter(Boolean)
      : visible.filter((node) => node.kind === 'text')
    const options = targets.map((node, index) => ({
      node,
      label: [
        node.requirement?.text_id || node.clauseNo || index + 1,
        node.requirement?.title || plainOfHtml(richField(node)?.value || '').slice(0, 90),
      ].join(' · '),
      allowed: mayFormat(node, env),
    }))
    setRows(options)
    setPicked(
      new Set(
        options
          .filter(({ node, allowed }) => allowed && (checkedMode || node.id === selectedNode?.id))
          .map(({ node }) => node.id),
      ),
    )
    setNote('')
    setMark('bold')
  }
  const submit = async () => {
    if (running.current || env.blocked || !picked.size || (required && note.trim().length < 3))
      return
    running.current = true
    setBusy(true)
    try {
      const targets = rows.filter(({ node }) => picked.has(node.id)).map(({ node }) => node)
      const result = await formatSelection(targets, mark, note.trim(), () => latest.current)
      if (!latest.current) return
      const message = en
        ? 'Saved ' + result.saved + ' · Skipped ' + result.skipped + ' · Failed ' + result.failed
        : 'Kaydedilen ' +
          result.saved +
          ' · Atlanan ' +
          result.skipped +
          ' · Başarısız ' +
          result.failed
      const missing = result.note ? ' ' + t('ep.replace.noteMissing', { n: result.note }) : ''
      emitNotice('toast.raw', result.failed || result.note ? 'error' : 'info', {
        text: message + missing,
      })
      if (result.saved || result.failed) {
        await Promise.allSettled([env.load({ silent: true }), env.refreshApp?.()])
      }
      if (latest.current) setRows(null)
    } finally {
      running.current = false
      if (latest.current) setBusy(false)
    }
  }

  return (
    <>
      <Button
        size="sm"
        onClick={open}
        disabled={busy || env.blocked}
        data-testid="bulk-text-format"
      >
        {title}
      </Button>
      {rows && (
        <Modal
          open
          persistent
          title={title}
          maxWidth="max-w-lg"
          onClose={() => !busy && setRows(null)}
          footer={
            <>
              <Button
                variant="primary"
                onClick={submit}
                loading={busy}
                data-testid="bulk-format-apply"
                disabled={
                  busy || env.blocked || !picked.size || (required && note.trim().length < 3)
                }
              >
                {en ? 'Apply' : 'Uygula'} ({picked.size})
              </Button>
              <Button onClick={() => setRows(null)} disabled={busy}>
                {t('common.cancel')}
              </Button>
            </>
          }
        >
          <div className="space-y-3 text-sm text-ui-text">
            <div
              className="flex flex-wrap gap-2"
              role="group"
              aria-label={en ? 'Text style' : 'Metin biçimi'}
            >
              {['bold', 'italic', 'underline'].map((key) => (
                <Button
                  key={key}
                  size="sm"
                  aria-pressed={mark === key}
                  disabled={busy}
                  variant={mark === key ? 'primary' : 'secondary'}
                  onClick={() => setMark(key)}
                >
                  <span
                    className={{ bold: 'font-bold', italic: 'italic', underline: 'underline' }[key]}
                  >
                    {t('rte.' + key)}
                  </span>
                </Button>
              ))}
            </div>
            <p className="text-xs text-ui-text-2">
              {en
                ? 'Only the body text of checked blocks changes. Titles, tables, images and references stay intact. Each block is saved separately.'
                : 'Yalnızca işaretli blokların gövde metni değişir. Başlıklar, tablolar, görseller ve atıflar korunur. Her blok ayrı kaydedilir.'}
            </p>
            <div className="max-h-56 overflow-auto rounded-md border border-ui-line">
              {rows.map(({ node, label, allowed }) => (
                <label
                  key={node.id}
                  className="flex items-start gap-2 border-b border-ui-line p-2 last:border-none"
                >
                  <input
                    type="checkbox"
                    disabled={busy || !allowed}
                    checked={picked.has(node.id)}
                    onChange={() =>
                      setPicked((before) => {
                        const next = new Set(before)
                        if (next.has(node.id)) next.delete(node.id)
                        else next.add(node.id)
                        return next
                      })
                    }
                  />
                  <span className="min-w-0 break-words">{label}</span>
                  {!allowed && (
                    <span className="ml-auto text-xs text-ui-text-2">
                      {en ? 'Read only' : 'Salt okunur'}
                    </span>
                  )}
                </label>
              ))}
            </div>
            <ChangeNoteField
              value={note}
              onChange={setNote}
              disabled={busy}
              required={required}
              variant="ui"
            />
          </div>
        </Modal>
      )}
    </>
  )
}
