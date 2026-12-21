import { versionNumber } from '../../utils/docRevision.js'
// ============================================================================
//  NodeDialogs.jsx — Küçük belge iletişim kutuları:
//    DocumentPickerDialog      hedef belge seç (başka belgeye aktar / belgeye yerleştir)
//    DocumentPropertiesDialog  belge özellikleri (başlık, sürüm etiketi, durum, açıklama)
//  07-belge-onayi: "Onayda" / "Onaylandı" buradan seçilmez (onay yalnız turla; sunucu 409
//  APPROVAL_VIA_ROUND); belge bu durumlardaysa onay durumu salt okunur gösterilir. Sahip burada
//  değil, yalnız "Belge yetkileri"nde değişir.
//  Kod değişmez (CODE_IMMUTABLE); gizlilik yalnız yükseltilir (CLEARANCE_DOWNGRADE).
// ============================================================================
import { useEffect, useState } from 'react'
import Modal from '../common/Modal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import CmsDocumentNumber, { useCmsNumber } from './CmsDocumentNumber.jsx'
import { Badge, Button, Field, Input, Select, Tooltip } from '../ui/index.js'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { useDocumentClasses } from '../../context/documentClassification.js'
import { clearanceChoices, clearanceDisplay } from '../../utils/clearance.js'
import { patchSpecDocument, specErrorText } from '../../services/specDocumentsService.js'

/** Elle seçilebilen belge durumları; onay durumları ("in_review", "approved") yalnız turla. */
export const EDITABLE_DOCUMENT_STATUSES = ['draft', 'obsolete']
const APPROVAL_STATUSES = ['in_review', 'approved']

export function DocumentPickerDialog({
  open,
  title,
  subtitle,
  confirmLabel,
  documents,
  onClose,
  onConfirm,
  testId = 'doc-picker',
}) {
  const { t } = useLang()
  const [target, setTarget] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!open) return
    setTarget(documents[0]?.id || '')
    setBusy(false)
    setError('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  const submit = async () => {
    if (!target || busy) return
    setBusy(true)
    setError('')
    try {
      await onConfirm(target)
    } catch (err) {
      setError(specErrorText(err, t))
      setBusy(false)
    }
  }
  return (
    <Modal
      open={open}
      onClose={busy ? () => {} : onClose}
      title={title}
      subtitle={subtitle}
      maxWidth="max-w-md"
      persistent
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            onClick={submit}
            loading={busy}
            disabled={!target}
            data-testid={`${testId}-confirm`}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-3" data-testid={testId}>
        {documents.length === 0 ? (
          <p className="text-sm text-ui-text-3">{t('spec.picker.none')}</p>
        ) : (
          <Field label={t('spec.picker.target')}>
            <Select
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              data-testid={`${testId}-select`}
            >
              {documents.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code} — {d.title}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {error && (
          <p
            role="alert"
            data-testid={`${testId}-error`}
            className="rounded-md bg-ui-err-bg px-3 py-2 text-xs text-ui-err"
          >
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}

export function DocumentPropertiesDialog({
  open,
  onClose,
  projectId,
  doc,
  documents = [],
  onSaved,
  // K1-F3: onaylı belgenin durumu buradan değiştirilemez (409 DOCUMENT_APPROVED); verilirse yeniden
  // açma yolu sunulur.
  onReopen,
  managed = false,
  readOnly = false,
  notice = '',
}) {
  const { t } = useLang()
  const { projectAccess } = useSafeAuth()
  const [approvedBlock, setApprovedBlock] = useState(false)
  // PY / proje teknik yürütücüsü / yönetici: belgenin gizlilik sınıfını değiştirebilir.
  const canClassify = Boolean(projectAccess?.canClassify)
  const policy = useDocumentClasses(projectId)
  const choices = clearanceChoices(doc?.clearanceLevel).filter(
    (level) => !policy || policy.levels.includes(level) || level === doc?.clearanceLevel,
  )
  const [f, setF] = useState({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!open || !doc) return
    setF({
      classifyReason: '',
      clearanceLevel: doc.clearanceLevel ?? 1,
      title: doc.title || '',
      stockNumber: doc.stockNumber || '',
      status: doc.status || 'draft',
      description: doc.description || '',
      parentDocumentId: doc.parentDocumentId || '',
    })
    setError('')
    setApprovedBlock(false)
    setBusy(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, doc?.id])
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }))
  const levelChanged = canClassify && Number(f.clearanceLevel) !== Number(doc?.clearanceLevel ?? 1)
  const numbering = useCmsNumber({
    open: open && !readOnly,
    projectId,
    doc,
    level: f.clearanceLevel ?? doc?.clearanceLevel,
  })
  const submit = async () => {
    if (readOnly || !numbering.canSave) return
    setBusy(true)
    setError('')
    setApprovedBlock(false)
    try {
      const body = {
        title: f.title.trim(),
        description: f.description,
      }
      if (canClassify && Number(f.clearanceLevel) !== Number(doc.clearanceLevel ?? 1)) {
        body.clearanceLevel = Number(f.clearanceLevel)
        body.reason = (f.classifyReason || '').trim()
      }
      // K1-F3: durum yalnız değiştiyse gönderilir (onaylı belgede aynı durumu yeniden yazmak da
      // sunucuda 409 DOCUMENT_APPROVED olur; başlık / numara değişikliği engellenmesin).
      if (!managed && f.status !== (doc.status || 'draft')) body.status = f.status
      Object.assign(body, numbering.body)
      if ((f.stockNumber || '').trim() !== (doc.stockNumber || ''))
        body.stockNumber = (f.stockNumber || '').trim()
      // Üst belge yalnız DEĞİŞTİYSE gönderilir (değişmeyen kayıtta gövde eskisiyle aynı kalır).
      if ((f.parentDocumentId || '') !== (doc.parentDocumentId || ''))
        body.parentDocumentId = f.parentDocumentId || null
      const saved = await patchSpecDocument(projectId, doc.id, body)
      onSaved?.(saved)
    } catch (err) {
      if (err?.code === 'DOCUMENT_APPROVED') setApprovedBlock(true)
      else if (
        ['APPROVAL_VIA_ROUND', 'DOCUMENT_MANAGER_REQUIRED', 'DOCUMENT_GRANT_CONTENT_ONLY'].includes(
          err?.code,
        )
      )
        setError(t(`bo.err.${err.code}`))
      else setError(numbering.error(err) || specErrorText(err, t))
      setBusy(false)
    }
  }
  return (
    <Modal
      open={open}
      onClose={busy ? () => {} : onClose}
      title={t('spec.props.title')}
      subtitle={doc?.code}
      maxWidth="max-w-lg"
      persistent
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            onClick={submit}
            loading={busy}
            disabled={
              readOnly ||
              !numbering.canSave ||
              !f.title?.trim() ||
              (levelChanged && (f.classifyReason || '').replace(/[^\p{L}\p{N}]/gu, '').length < 3)
            }
            data-testid="props-save"
          >
            {t('spec.edit.save')}
          </Button>
        </>
      }
    >
      <fieldset disabled={readOnly} className="min-w-0 space-y-3" data-testid="doc-props">
        {notice && (
          <p role="status" className="text-sm text-ui-text-2">
            {notice}
          </p>
        )}
        <Field label={t('spec.new.docTitle')}>
          <Input
            value={f.title || ''}
            onChange={set('title')}
            maxLength={200}
            data-testid="props-title"
          />
        </Field>
        <CmsDocumentNumber
          model={numbering}
          disabled={busy || readOnly}
          testId="props-documentNumber"
        />
        <Field label={t('spec.field.stockNumber')} help={t('spec.field.stockNumber.help')}>
          <Input
            value={f.stockNumber || ''}
            onChange={set('stockNumber')}
            maxLength={120}
            data-testid="props-stockNumber"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('spec.field.version')}>
            <span className="text-sm tabular-nums">
              {doc ? versionNumber(doc.versionLabel) : ''}
            </span>
          </Field>
          {managed ? (
            <Field label={t('spec.field.status')}>
              <Input readOnly value="QDMS" />
            </Field>
          ) : APPROVAL_STATUSES.includes(doc?.status) ? (
            <Field label={t('spec.field.status')}>
              <Tooltip label={t('bo.props.viaRound')}>
                <span
                  className="inline-flex min-h-8 items-center"
                  data-testid="props-approval-state"
                >
                  <Badge tone={doc.status === 'approved' ? 'ok' : 'accent'}>
                    {t(`spec.status.${doc.status}`)}
                  </Badge>
                </span>
              </Tooltip>
            </Field>
          ) : (
            <Field label={t('spec.field.status')}>
              <Select
                value={f.status || 'draft'}
                onChange={set('status')}
                data-testid="props-status"
              >
                {EDITABLE_DOCUMENT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {t(`spec.status.${s}`)}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
        {documents.length > 0 && (
          <Field label={t('vdg.parent.label')} help={t('vdg.parent.help')}>
            <Select
              value={f.parentDocumentId || ''}
              onChange={set('parentDocumentId')}
              data-testid="props-parent"
            >
              <option value="">{t('vdg.parent.none')}</option>
              {documents
                .filter((d) => d.id !== doc?.id)
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.title}
                  </option>
                ))}
            </Select>
          </Field>
        )}
        {canClassify && (
          <Field label={t('spec.field.clearance')} help={t('spec.field.clearance.help')}>
            <Select
              value={f.clearanceLevel ?? 1}
              onChange={set('clearanceLevel')}
              data-testid="props-clearance"
            >
              {choices.map((l) => (
                <option key={l} value={l}>
                  {clearanceDisplay(l, t)}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {levelChanged && (
          <Field label={t('classify.reason.field')} help={t('classify.reason.hint')}>
            <Input
              value={f.classifyReason || ''}
              onChange={set('classifyReason')}
              maxLength={500}
              placeholder={t('classify.reason.placeholder')}
              data-testid="props-classify-reason"
            />
          </Field>
        )}
        <Field label={t('spec.field.description')}>
          <textarea
            value={f.description || ''}
            onChange={set('description')}
            rows={3}
            className="ui-focus w-full rounded-md border border-ui-field bg-ui-surface px-2.5 py-1.5 text-[13px] text-ui-text"
          />
        </Field>
        {error && (
          <p role="alert" className="rounded-md bg-ui-err-bg px-3 py-2 text-xs text-ui-err">
            {error}
          </p>
        )}
        {(approvedBlock ||
          (doc?.narrativeLocked === true &&
            f.status &&
            f.status !== 'approved' &&
            f.status !== (doc.status || 'draft'))) && (
          <div
            role="alert"
            className="space-y-2 rounded-md border border-ui-warn/40 bg-ui-warn-bg px-3 py-2 text-xs text-ui-text"
            data-testid="props-approved"
          >
            <p>{t('k1f.status.approvedReopen')}</p>
            {onReopen && (
              <Button
                onClick={() => {
                  onClose?.()
                  onReopen()
                }}
                data-testid="props-reopen"
              >
                {t('ekf.reopen.action')}
              </Button>
            )}
          </div>
        )}
      </fieldset>
    </Modal>
  )
}
