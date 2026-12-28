import { versionNumber } from '../../utils/docRevision.js'
import { cloudAddress } from '../../utils/cloudDocument.js'
import { canLeadTransferOwnership } from '../../utils/documentOwnership.js'
import CloudLinkField from './CloudLinkField.jsx'
import DocumentOwnerTools from './DocumentOwnerTools.jsx'
import StageBadge from './StageBadge.jsx'
import WaitingOn from './WaitingOn.jsx'
// ============================================================================
//  NodeDialogs.jsx — Küçük belge iletişim kutuları:
//    DocumentPickerDialog      hedef doküman seç (başka dokümana aktar / dokümana yerleştir)
//    DocumentPropertiesDialog  belge özellikleri (başlık, sürüm etiketi, durum, açıklama)
//  07-belge-onayi: "Onayda" / "Onaylandı" buradan seçilmez (onay yalnız turla; sunucu 409
//  APPROVAL_VIA_ROUND); doküman sahibi devri ayrı onay adımıyla yapılır.
//  Kod değişmez (CODE_IMMUTABLE); gizlilik yalnız yükseltilir (CLEARANCE_DOWNGRADE).
// ============================================================================
import { useEffect, useState } from 'react'
import Modal from '../common/Modal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import CmsDocumentNumber, { useCmsNumber } from './CmsDocumentNumber.jsx'
import DocumentCatalogItems from './DocumentCatalogItems.jsx'
import { Badge, Button, Field, Input, Select, Tooltip } from '../ui/index.js'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { useDocumentClasses } from '../../context/documentClassification.js'
import { clearanceChoices, clearanceDisplay, isValidClearanceLevel } from '../../utils/clearance.js'
import { patchSpecDocument, specErrorText } from '../../services/specDocumentsService.js'
import { windowTitle } from '../../utils/uiHeading.js'

/** Elle seçilebilen belge durumları; onay durumları ("in_review", "approved") yalnız turla. */
export const EDITABLE_DOCUMENT_STATUSES = ['draft', 'obsolete']
const APPROVAL_STATUSES = ['in_review', 'approved']

export function DocumentPickerDialog({
  open,
  title,
  subtitle,
  confirmLabel,
  documents,
  transfer,
  // Hazır gelecek doküman (ör. maddenin son yeri). Listede yoksa seçim boş gelir.
  initialTarget = '',
  onClose,
  onConfirm,
  testId = 'doc-picker',
}) {
  const { t } = useLang()
  const [target, setTarget] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const destination = documents.find((d) => d.id === target)
  const node = transfer?.node
  const itemCode =
    node?.requirement?.text_id || node?.testCase?.text_id || node?.clauseNo || node?.number
  const canConfirm = Boolean(destination) && (!transfer || Boolean(node))
  useEffect(() => {
    if (!open) return
    setTarget(documents.some((d) => d.id === initialTarget) ? initialTarget : '')
    setBusy(false)
    setError('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  const submit = async () => {
    if (!canConfirm || busy) return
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
          <Button
            variant="primary"
            onClick={submit}
            loading={busy}
            disabled={!canConfirm}
            data-testid={`${testId}-confirm`}
          >
            {confirmLabel}
          </Button>
          <Button onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
        </>
      }
    >
      <div className="space-y-3" data-testid={testId}>
        {documents.length === 0 ? (
          <p className="text-sm text-ui-text-3">{t('spec.picker.noneWritable')}</p>
        ) : (
          <Field label={t('spec.picker.target')}>
            <Select
              value={destination ? target : ''}
              disabled={busy}
              onChange={(e) => setTarget(e.target.value)}
              data-testid={`${testId}-select`}
            >
              <option value="">{t('spec.picker.choose')}</option>
              {documents.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code} — {d.title}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {transfer && destination && node && (
          <div
            role="status"
            data-testid="transfer-impact"
            className="space-y-1 rounded-md bg-ui-surface-2 p-3 text-sm text-ui-text-2 [overflow-wrap:anywhere]"
          >
            <p className="font-semibold text-ui-text">
              {[t('spec.kind.' + node.kind), itemCode].filter(Boolean).join(' · ')}
            </p>
            <p>
              {t('spec.s.sourceDocument')} · {transfer.source.code} — {transfer.source.title}
            </p>
            <p>
              {t('spec.s.moveTo')} · {destination.code} — {destination.title}
            </p>
            <p>{t('spec.s.theItemLeavesTheSourceDocument')}</p>
          </div>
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
  startWithTerms = false,
  onClose,
  projectId,
  doc,
  members = [],
  documents = [],
  onSaved,
  // K1-F3: onaylı belgenin durumu buradan değiştirilemez (409 DOCUMENT_APPROVED); verilirse yeniden
  // açma yolu sunulur.
  onReopen,
  managed = false,
  // Süreçteki dokümanın başlıktaki aşaması. Verilmezse satırın kendi aşaması gösterilir.
  stage = null,
  waiting = doc?.waiting,
  readOnly: locked = false,
  notice = '',
}) {
  const { t } = useLang()
  const auth = useSafeAuth()
  const { projectAccess, currentUser } = auth
  const [tool, setTool] = useState(null)
  const owner = !!currentUser?.id && doc?.ownerId === currentUser.id
  const readOnly = locked || Boolean(currentUser?.id && !owner)
  const canTransfer =
    !locked &&
    (owner
      ? doc.rights?.canTransferOwnership !== false
      : !managed && canLeadTransferOwnership(doc, projectId, auth))
  const toolScope = JSON.stringify([projectId, doc?.id, doc?.ownerId, currentUser?.id])
  const [approvedBlock, setApprovedBlock] = useState(false)
  // PY / proje teknik yürütücüsü / yönetici: belgenin gizlilik sınıfını değiştirebilir.
  const canClassify = Boolean(projectAccess?.canClassify)
  const policy = useDocumentClasses(projectId)
  const choices = clearanceChoices(doc?.clearanceLevel).filter(
    (level) => !policy || policy.levels.includes(level) || level === doc?.clearanceLevel,
  )
  const [f, setF] = useState({})
  const [propertiesEdited, setPropertiesEdited] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!open || !doc) return
    setF({
      classifyReason: '',
      clearanceLevel: doc.clearanceLevel ?? 1,
      title: doc.title || '',
      cloudUrl: doc.cloudUrl || '',
      stockNumber: doc.stockNumber || '',
      status: doc.status || 'draft',
      description: doc.description || '',
      parentDocumentId: doc.parentDocumentId || '',
    })
    setError('')
    setPropertiesEdited(false)
    setApprovedBlock(false)
    setBusy(false)
    setTool(
      startWithTerms && owner && !locked && !doc.cloudUrl && !doc.narrativeLocked
        ? { mode: 'terms', scope: toolScope }
        : null,
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, doc?.id, startWithTerms])
  const set = (k) => (e) => {
    setPropertiesEdited(true)
    setF((s) => ({ ...s, [k]: e.target.value }))
  }
  const levelChanged = canClassify && Number(f.clearanceLevel) !== Number(doc?.clearanceLevel ?? 1)
  const numbering = useCmsNumber({
    open: open && !readOnly && !doc?.cloudUrl,
    projectId,
    doc,
    level: f.clearanceLevel ?? doc?.clearanceLevel,
  })
  const submit = async () => {
    if (readOnly || (doc?.cloudUrl ? !cloudAddress(f.cloudUrl) : !numbering.canSave)) return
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
      if (doc.cloudUrl) {
        if (f.cloudUrl !== doc.cloudUrl) body.cloudUrl = cloudAddress(f.cloudUrl).href
      } else Object.assign(body, numbering.body)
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
  if (
    open &&
    tool?.scope === toolScope &&
    (tool.mode === 'transfer' ? canTransfer : owner && !locked)
  )
    return (
      <DocumentOwnerTools
        key={toolScope + tool.mode}
        doc={doc}
        projectId={projectId}
        mode={tool.mode}
        onBack={() => setTool(null)}
        onSaved={(glossary) => {
          setTool(null)
          if (glossary)
            onSaved?.(undefined, {
              glossary,
              keepOpen: propertiesEdited || numbering.number !== numbering.initial,
            })
          else onSaved?.()
        }}
      />
    )
  return (
    <Modal
      open={open}
      onClose={busy ? () => {} : onClose}
      title={windowTitle(t('spec.props.title'))}
      subtitle={doc?.code}
      maxWidth="max-w-lg"
      persistent
      footer={
        <>
          <Button
            variant="primary"
            onClick={submit}
            loading={busy}
            disabled={
              readOnly ||
              (doc?.cloudUrl ? !cloudAddress(f.cloudUrl) : !numbering.canSave) ||
              !f.title?.trim() ||
              (levelChanged && (f.classifyReason || '').replace(/[^\p{L}\p{N}]/gu, '').length < 3)
            }
            data-testid="props-save"
          >
            {t('spec.edit.save')}
          </Button>
          <Button onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
        </>
      }
    >
      {(owner || canTransfer) && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-ui-surface-2 p-2 text-sm">
          <span className="mr-auto truncate font-semibold">
            {doc.ownerName ||
              (owner && currentUser.name) ||
              members?.find((member) => member.id === doc.ownerId)?.name ||
              t(doc.ownerId ? 'spec.owner.unknown' : 'spec.owner.unassigned')}
          </span>
          {owner && !doc.cloudUrl && (
            <Button
              size="sm"
              disabled={locked || busy || doc.narrativeLocked || levelChanged}
              onClick={() => setTool({ mode: 'terms', scope: toolScope })}
            >
              {t('spec.s.abbreviations')}
            </Button>
          )}
          {canTransfer && (
            <Button
              size="sm"
              disabled={busy}
              onClick={() => setTool({ mode: 'transfer', scope: toolScope })}
            >
              {t('spec.s.transferOwnership')}
            </Button>
          )}
          {owner && !doc.cloudUrl && levelChanged && (
            <p className="w-full text-xs text-ui-warn" role="status">
              {t('spec.s.saveTheNewClassificationBeforeEditing')}
            </p>
          )}
        </div>
      )}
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
        {doc?.cloudUrl ? (
          <CloudLinkField
            value={f.cloudUrl || ''}
            onChange={set('cloudUrl')}
            disabled={busy || readOnly}
          />
        ) : (
          <>
            <CmsDocumentNumber
              model={numbering}
              disabled={busy || readOnly}
              testId="props-documentNumber"
            />
            <Field
              label={t('spec.field.stockNumber')}
              help={t('spec.field.stockNumber.help') + t('spec.s.aStockNumberDoesNotLink')}
            >
              <Input
                value={f.stockNumber || ''}
                onChange={set('stockNumber')}
                maxLength={120}
                data-testid="props-stockNumber"
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('spec.field.version')} help={t('spec.field.version.help')}>
                <span className="text-sm tabular-nums">
                  {doc ? versionNumber(doc.versionLabel) : ''}
                </span>
              </Field>
              {managed ? (
                <Field label={t('spec.field.status')}>
                  <span
                    className="inline-flex min-h-8 items-center"
                    data-testid="props-approval-state"
                  >
                    <StageBadge doc={stage ? { milestone: stage } : doc} />
                  </span>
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
          </>
        )}
        {waiting && waiting.on !== 'owner' && (
          <Field label={t('spec.props.waiting')}>
            <div className="text-sm" data-testid="props-waiting">
              <WaitingOn waiting={waiting} />
            </div>
          </Field>
        )}
        {open && <DocumentCatalogItems projectId={projectId} doc={doc} />}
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
        {!canClassify && isValidClearanceLevel(doc?.clearanceLevel) && (
          <Field label={t('spec.field.clearance')} help={t('spec.field.clearance.readOnly')}>
            <span className="text-sm" data-testid="props-clearance-value">
              {clearanceDisplay(doc.clearanceLevel, t)}
            </span>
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
