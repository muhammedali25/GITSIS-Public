import { useEffect, useState } from 'react'
import Modal from '../common/Modal.jsx'
import { Button, Field } from '../ui/index.js'
import { useLang } from '../../context/LanguageContext.jsx'
import useUnsavedGuard from '../../hooks/useUnsavedGuard.jsx'
import * as api from '../../services/apiClient.js'
import { emitNotice } from '../../utils/notify.js'

const LIMIT = 300
const KNOWN = ['REPORT_TEXT', 'REPORT_NOT_APPROVED', 'REPORT_NO_OWNER', 'REPORT_OWN']

/** Onaylı dokümanda görülen hatayı sahibine bildirir. Doküman ve süreci değişmez. */
export default function ReportError({ open, projectId, docId, nodeId, ownerName, onClose }) {
  const { t } = useLang()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const dirty = Boolean(text.trim())
  const { requestClose, dialog } = useUnsavedGuard({ open, dirty, onClose })
  useEffect(() => {
    if (!open) return
    setText('')
    setError('')
    setBusy(false)
  }, [open])
  const send = async () => {
    if (!dirty || busy) return
    setBusy(true)
    setError('')
    try {
      await api.post(
        `/projects/${encodeURIComponent(projectId)}/spec-documents/${encodeURIComponent(docId)}/report`,
        { text: text.trim(), ...(nodeId ? { nodeId } : {}) },
      )
      emitNotice('toast.raw', 'success', { text: t('spec.report.sent', { name: ownerName }) })
      onClose()
    } catch (err) {
      setError(KNOWN.includes(err?.code) ? t(`spec.report.err.${err.code}`) : err.message)
      setBusy(false)
    }
  }
  return (
    <>
      <Modal
        open={open}
        onClose={busy ? () => {} : requestClose}
        title={t('spec.report.title')}
        maxWidth="max-w-lg"
        persistent
        footer={
          <>
            <Button
              variant="primary"
              onClick={send}
              loading={busy}
              disabled={!dirty}
              data-testid="report-send"
            >
              {t('spec.report.send')}
            </Button>
            <Button onClick={requestClose} disabled={busy}>
              {t('common.cancel')}
            </Button>
          </>
        }
      >
        <div
          className="space-y-3"
          data-testid="report-error"
          data-unsaved-draft={dirty || undefined}
        >
          <Field label={t('spec.report.field')} help={t('spec.report.to', { name: ownerName })}>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={LIMIT}
              rows={4}
              autoFocus
              disabled={busy}
              className="ui-focus w-full rounded-md border border-ui-field bg-ui-surface px-2.5 py-1.5 text-[13px] text-ui-text"
              data-testid="report-text"
            />
          </Field>
          {error && (
            <p role="alert" className="rounded-md bg-ui-err-bg px-3 py-2 text-xs text-ui-err">
              {error}
            </p>
          )}
        </div>
      </Modal>
      {dialog}
    </>
  )
}
