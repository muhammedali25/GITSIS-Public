// ============================================================================
//  LinkDetailDialog.jsx — Mevcut bir bağın ayrıntısı ve kaldırma akışı ("Bağ kur" çalışma alanı, A4).
//  Kaldırma sunucuda GEREKÇE ister (en az 3 harf / rakam; DELETE /links/:id) — burada gerekçe sorulur.
//  Üst maddeyi belirleyen bağ kaldırılınca kalan en eski üst geçerli olur, yoksa madde üstsüz kalır.
//  Kapatırken yazılmış ama kaydedilmemiş gerekçe kaydedilir.
// ============================================================================
import { useEffect, useState } from 'react'
import Modal from '../common/Modal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import useDataModel from '../../hooks/useDataModel.js'
import { Button, Input } from '../ui/index.js'
import { removeLink, updateLinkRationale } from '../../services/linkOpsService.js'
import LinkRelationPreview from './LinkRelationPreview.jsx'
import LinkRationaleField from './LinkRationaleField.jsx'
import { linkTypeLabel } from '../../utils/valueLabels.js'
import { formatDateTime } from '../../utils/format.js'
import { documentMenus } from '../../i18n/documentMenus.js'
import { emitNotice } from '../../utils/notify.js'

const REASON_MIN = 3

export default function LinkDetailDialog({
  open,
  projectId,
  link,
  rowsById,
  people = [],
  initialField,
  canChange = true, // gerekçe (not) değiştirilebilir
  canRemove: mayRemove = canChange,
  removeBlock = null, // kaldırılamıyorsa nedeni
  onClose,
  onRemoved,
  onUpdated,
}) {
  const { t } = useLang()
  const { model } = useDataModel()
  const lang = t('lang.code') === 'en' ? 'en' : 'tr'
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // D1: bağ gerekçesi (isteğe bağlı; PATCH /links/:id).
  const [note, setNote] = useState('')
  const [savedNote, setSavedNote] = useState('') // sunucudaki son değer
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  useEffect(() => {
    if (open) {
      setReason('')
      setError('')
      setBusy(false)
      setNote(link?.rationale || '')
      setSavedNote(link?.rationale || '')
      setSaved(false)
    }
    // Yalnız açılışta / başka bağa geçişte doldurulur (kaydetme sonrası yazılan metin korunur).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, link?.id])
  const noteChanged = note.trim() !== savedNote
  const saveNote = async () => {
    if (!canChange || !noteChanged || saving || busy) return false
    setSaving(true)
    setError('')
    setSaved(false)
    try {
      const value = note.trim() || null
      const updated = await updateLinkRationale(projectId, link.id, value)
      const stored = updated ? updated.rationale || '' : value || ''
      setNote(stored)
      setSavedNote(stored)
      setSaved(true)
      onUpdated?.(updated || { ...link, rationale: value })
      return true
    } catch (err) {
      if (!err?.cancelled) setError(err?.message || t('ekf.link.rationaleError'))
      return false
    } finally {
      setSaving(false)
    }
  }

  const closeAndSave = async () => {
    if (busy || saving) return
    // Kayıt bir kez başarısız olduysa ikinci kapatma not kaydetmeden çıkar.
    if (canChange && noteChanged && !error && !(await saveNote())) return
    onClose?.()
  }

  const author = link?.createdBy ? people.find((person) => person.id === link.createdBy) : null
  const creatorName = [
    link?.createdByName,
    author?.name,
    author?.displayName,
    author?.username,
  ].find(
    (name) =>
      typeof name === 'string' &&
      name.trim() &&
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(name.trim()),
  )
  const from = link ? rowsById.get(link.fromId) : null
  const to = link ? rowsById.get(link.toId) : null
  const meaningful = (reason.match(/[\p{L}\p{N}]/gu) || []).length
  const canRemove = mayRemove && meaningful >= REASON_MIN && !busy && !saving

  const remove = async () => {
    if (!canRemove) return
    setBusy(true)
    setError('')
    try {
      const res = await removeLink(projectId, link.id, reason.trim())
      const parent = res?.treeParentMovedTo
      if (parent) emitNotice('link.treeParentMoved', 'info', { code: parent.text_id || parent.id })
      else if (res?.treeParentRemoved)
        emitNotice('link.treeParentRemoved', 'info', { code: to?.code || '' })
      onRemoved?.(link)
      onClose?.()
    } catch (err) {
      setError(err?.message || t('lw.detail.removeError'))
      setBusy(false)
    }
  }
  return (
    <Modal
      open={open && Boolean(link)}
      onClose={closeAndSave}
      title={t('lw.detail.title')}
      maxWidth="max-w-2xl"
      persistent
      guarded
      footer={
        <>
          {mayRemove && (
            <Button
              variant="danger"
              onClick={remove}
              disabled={!canRemove}
              loading={busy}
              data-testid="lw-detail-remove"
            >
              {t('lw.detail.remove')}
            </Button>
          )}
          <Button onClick={closeAndSave} loading={saving} data-testid="lw-detail-close">
            {t('common.close')}
          </Button>
        </>
      }
    >
      {link && (
        <div className="space-y-3 text-[13px]" data-testid="lw-detail">
          {['Satisfies', 'Verifies'].includes(link.type) ? (
            <LinkRelationPreview type={link.type} from={from} to={to} detail />
          ) : (
            <p data-testid="lw-detail-type">
              {from?.code || '—'} ·{' '}
              {model.linkName(link.type, 'forward', lang) || linkTypeLabel(link.type, t)} ·{' '}
              {to?.code || '—'}
            </p>
          )}
          <p
            className={
              initialField === 'suspect'
                ? 'rounded bg-ui-warn-bg p-2 font-semibold text-ui-text'
                : 'text-xs text-ui-text-3'
            }
          >
            {t('lw.detail.meta', {
              by: creatorName || t('lw.detail.unknownCreator'),
              at: link.createdAt ? formatDateTime(link.createdAt) : '—',
            })}
            {link.isSuspect ? ` · ${t('lw.detail.suspect')}` : ''}
          </p>
          <div className="space-y-1" data-testid="lw-detail-rationale-box">
            <LinkRationaleField
              value={note}
              onChange={(v) => {
                setNote(v)
                setSaved(false)
              }}
              disabled={!canChange || saving || busy}
              initialFocus={initialField === 'rationale'}
              testId="lw-detail-rationale"
            />
            {canChange && (noteChanged || saving) && (
              <Button
                size="sm"
                onClick={saveNote}
                loading={saving}
                disabled={saving}
                data-testid="lw-detail-rationale-save"
              >
                {t('ekf.link.rationaleSave')}
              </Button>
            )}
            {saved && !noteChanged && (
              <p
                role="status"
                className="text-xs text-ui-ok"
                data-testid="lw-detail-rationale-saved"
              >
                {t('ekf.link.rationaleSaved')}
              </p>
            )}
          </div>
          {!mayRemove && removeBlock && (
            <p className="text-xs text-ui-text-2" data-testid="lw-detail-blocked">
              {removeBlock}
            </p>
          )}
          {mayRemove && (
            <label className="block">
              <span className="mb-1 block text-xs text-ui-text-2">
                {documentMenus(lang).keepItems}
              </span>
              <span className="mb-1 block text-xs font-semibold text-ui-text-2">
                {t('lw.detail.reason')}
              </span>
              <Input
                value={reason}
                disabled={busy || saving}
                data-modal-initial-focus={initialField === 'remove' ? '' : undefined}
                onChange={(e) => setReason(e.target.value)}
                maxLength={500}
                placeholder={t('lw.detail.reasonPlaceholder')}
                aria-required="true"
                data-testid="lw-detail-reason"
              />
            </label>
          )}
          {error && (
            <p
              role="alert"
              className="rounded-md border border-ui-err/40 bg-ui-err-bg px-3 py-2 text-ui-err"
              data-testid="lw-detail-error"
            >
              <span aria-hidden="true">⚠ </span>
              {error}
            </p>
          )}
        </div>
      )}
    </Modal>
  )
}
