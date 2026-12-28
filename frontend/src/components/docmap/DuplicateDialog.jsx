// ============================================================================
//  DuplicateDialog.jsx — "Çoğalt" (madde 13): yeni belgenin adı ("… (kopya)" ile dolu) ve
//  belgenin bağlarının da kopyalanıp kopyalanmayacağı. Onaylanınca çağıran POST
//  /spec-documents/:docId/duplicate gönderir; yeni blok kaynağın yanında, seçili belirir.
// ============================================================================
import { useEffect, useRef, useState } from 'react'
import Modal from '../common/Modal.jsx'
import { documentMenus } from '../../i18n/documentMenus.js'
import { Button } from '../ui/index.js'
import { errorText } from '../../utils/errors.js'

// Çoğaltmaya özgü sunucu kodları -> sade dil (öbür kodlar ortak errorText ile çevrilir).
const DUP_ERROR_CODES = [
  'DOCUMENT_TOO_LARGE',
  'DOCUMENT_DUPLICATE_TIMEOUT',
  'DOCUMENT_TYPE_NOT_REPEATABLE',
]
const duplicateErrorText = (err, t, fallback) =>
  DUP_ERROR_CODES.includes(err?.code) ? t(`dmap.dup.err.${err.code}`) : errorText(err, t, fallback)

export default function DuplicateDialog({ t, open, doc, onClose, onConfirm }) {
  const [title, setTitle] = useState('')
  const titleInput = useRef(null)
  const initialSelection = useRef(null)
  const [withLinks, setWithLinks] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!open || !doc) return
    const source = doc.title || doc.code || ''
    const suggested = t('dmap.dup.default', { title: source })
    const suffix = suggested.slice(source.length).trimStart()
    initialSelection.current = { suggested, start: suggested.length - suffix.length }
    setTitle(suggested)
    setWithLinks(false)
    setBusy(false)
    setError('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, doc?.id])

  // Öneri alana yazıldıktan sonra yalnız bir kez seç. Taslağı düzenlerken imleci taşıma.
  useEffect(() => {
    const selection = initialSelection.current
    if (!open || busy || !selection || title !== selection.suggested) return
    titleInput.current.focus()
    titleInput.current.setSelectionRange(selection.start, title.length)
    initialSelection.current = null
  }, [open, doc?.id, title, busy])

  const submit = async (e) => {
    e?.preventDefault?.()
    const clean = title.trim()
    if (!clean) {
      setError(t('dmap.dup.required'))
      return
    }
    setBusy(true)
    setError('')
    try {
      await onConfirm({ title: clean, withLinks })
    } catch (err) {
      setError(duplicateErrorText(err, t, t('form.saveError')))
      setBusy(false)
    }
  }

  return (
    <Modal
      persistent
      open={open}
      onClose={busy ? () => {} : onClose}
      title={t('dmap.dup.title')}
      maxWidth="max-w-md"
      footer={
        <>
          <Button
            variant="primary"
            type="submit"
            form="dm-dup-form"
            loading={busy}
            data-testid="dm-dup-confirm"
          >
            {t('dmap.dup.confirm')}
          </Button>
          <Button onClick={onClose} disabled={busy}>
            {t('dmap.dup.cancel')}
          </Button>
        </>
      }
    >
      <form id="dm-dup-form" onSubmit={submit} className="space-y-3" data-testid="dm-dup-dialog">
        <label className="block text-xs font-semibold text-ui-text-2">
          {t('dmap.dup.name')}
          <input
            ref={titleInput}
            value={title}
            maxLength={300}
            onChange={(e) => setTitle(e.target.value)}
            disabled={busy}
            data-testid="dm-dup-title"
            className="ui-focus mt-1 block h-9 w-full rounded-md border border-ui-field bg-ui-surface px-2 text-sm font-normal text-ui-text"
          />
        </label>
        <label className="flex items-center gap-2 text-sm text-ui-text">
          <input
            type="checkbox"
            checked={withLinks}
            disabled={busy}
            onChange={(e) => setWithLinks(e.target.checked)}
            data-testid="dm-dup-links"
            className="h-4 w-4"
          />
          {t('dmap.dup.links')}
        </label>
        <p className="text-xs text-ui-text-2">{documentMenus(t('lang.code')).copyHint}</p>
        {error && (
          <p role="alert" className="rounded-md bg-ui-err-bg px-3 py-2 text-sm text-ui-err">
            {error}
          </p>
        )}
      </form>
    </Modal>
  )
}
