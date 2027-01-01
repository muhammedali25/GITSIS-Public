// ============================================================================
//  ComplianceRowEditor.jsx — Bir müşteri maddesinin uyum kaydını (durum, gerekçe, açıklama, sorumlu)
//  düzenleyen satır içi form. Uyum matrisi sayfası ve Bağ matrisi aynı formu kullanır.
//    * `draft` verilirse (kural hatası ya da sürüm çakışması sonrası) kullanıcının girdiği değerlerle açılır
//    * sunucu hatası ilgili alanın altında gösterilir (FIELD_OF_ERROR); bilinmeyen hata formun altında
//    * Esc vazgeçer, Ctrl/Cmd+Enter kaydeder; değişmiş form `data-unsaved-draft` taşır
//  Kayıt çağıran taraftadır (`onSave({ status, justification, remark, responsibleId })`).
// ============================================================================
import { useEffect, useRef, useState } from 'react'
import { Button } from '../../ui/index.js'
import { ConfirmModal } from '../../common/ConfirmModal.jsx'
import { COMPLIANCE_STATUS_KEYS, chainErrorText } from '../../chain/chainUtils.js'
import { complianceErrorField } from './complianceErrors.js'
import SearchSelect from '../../common/SearchSelect.jsx'

const FIELD_CLASS = 'ui-focus mt-0.5 w-full rounded border bg-ui-surface px-2 py-1 text-[13px]'
const SELECT_CLASS =
  'ui-focus mt-0.5 h-8 w-full rounded border border-ui-field bg-ui-surface px-1.5 text-[13px] font-normal text-ui-text'

export default function ComplianceRowEditor({
  row,
  members = [],
  labelOf,
  error,
  draft,
  busy = false,
  onSave,
  onCancel,
  t,
}) {
  const c = row.compliance || {}
  const [status, setStatus] = useState(draft?.status ?? c.status)
  const [justification, setJustification] = useState(
    draft?.justification ?? (c.justification || ''),
  )
  const [remark, setRemark] = useState(draft?.remark ?? (c.remark || ''))
  // Taslakta `responsibleId: null` "sorumluyu kaldır" niyetidir; satırdaki değere geri düşülmez.
  const [responsibleId, setResponsibleId] = useState(() =>
    draft && 'responsibleId' in draft ? draft.responsibleId || '' : c.responsibleId || '',
  )
  const errField = complianceErrorField(error)
  const jRef = useRef(null)
  const rRef = useRef(null)
  useEffect(() => {
    if (errField === 'remark') rRef.current?.focus()
    else jRef.current?.focus()
  }, [errField])
  const dirty =
    status !== c.status ||
    justification !== (c.justification || '') ||
    remark !== (c.remark || '') ||
    (responsibleId || '') !== (c.responsibleId || '')
  const [askDiscard, setAskDiscard] = useState(false)
  // Değişmiş taslak sormadan atılmaz: Esc / Vazgeç önce onay ister.
  const cancel = () => {
    if (dirty && !busy) setAskDiscard(true)
    else onCancel()
  }
  const submit = () => {
    if (busy) return
    onSave({ status, justification, remark, responsibleId: responsibleId || null })
  }
  const id = row.requirementId
  return (
    <div
      data-testid="compliance-editor"
      data-unsaved-draft={dirty || busy ? 'true' : undefined}
      className="grid gap-2 rounded-md border border-ui-accent/50 bg-ui-surface p-2 md:grid-cols-[150px_1fr_1fr_160px]"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          if (!askDiscard) cancel()
        }
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit()
      }}
    >
      <label className="text-xs font-semibold text-ui-text-2">
        {t('chain.cmp.col.status')}
        <select value={status} onChange={(e) => setStatus(e.target.value)} className={SELECT_CLASS}>
          {COMPLIANCE_STATUS_KEYS.map((k) => (
            <option key={k} value={k}>
              {labelOf(k)}
            </option>
          ))}
        </select>
      </label>
      <div>
        <label className="text-xs font-semibold text-ui-text-2" htmlFor={`j-${id}`}>
          {t('chain.cmp.col.justification')}
        </label>
        <textarea
          id={`j-${id}`}
          ref={jRef}
          rows={2}
          maxLength={5000}
          value={justification}
          onChange={(e) => setJustification(e.target.value)}
          aria-invalid={errField === 'justification' || undefined}
          aria-describedby={errField === 'justification' ? `je-${id}` : undefined}
          className={`${FIELD_CLASS} text-ui-text ${
            errField === 'justification' ? 'border-ui-err' : 'border-ui-field'
          }`}
        />
        {errField === 'justification' && (
          <p
            id={`je-${id}`}
            role="alert"
            data-testid="err-justification"
            className="text-xs font-medium text-ui-err"
          >
            {chainErrorText(error, t)}
          </p>
        )}
      </div>
      <div>
        <label className="text-xs font-semibold text-ui-text-2" htmlFor={`r-${id}`}>
          {t('chain.cmp.col.remark')}
        </label>
        <textarea
          id={`r-${id}`}
          ref={rRef}
          rows={2}
          maxLength={5000}
          value={remark}
          onChange={(e) => setRemark(e.target.value)}
          aria-invalid={errField === 'remark' || undefined}
          aria-describedby={errField === 'remark' ? `re-${id}` : undefined}
          className={`${FIELD_CLASS} text-ui-text ${
            errField === 'remark' ? 'border-ui-err' : 'border-ui-field'
          }`}
        />
        {errField === 'remark' && (
          <p
            id={`re-${id}`}
            role="alert"
            data-testid="err-remark"
            className="text-xs font-medium text-ui-err"
          >
            {chainErrorText(error, t)}
          </p>
        )}
      </div>
      <label className="text-xs font-semibold text-ui-text-2">
        {t('chain.cmp.col.responsible')}
        <SearchSelect
          value={responsibleId}
          onChange={(e) => setResponsibleId(e.target.value)}
          className={SELECT_CLASS}
        >
          <option value="">—</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name || m.username}
            </option>
          ))}
        </SearchSelect>
      </label>
      {error && !errField && (
        <p
          role="alert"
          data-testid="err-general"
          className="text-xs font-medium text-ui-err md:col-span-4"
        >
          {chainErrorText(error, t)}
        </p>
      )}
      <div className="flex gap-2 md:col-span-4">
        <Button
          size="sm"
          variant="primary"
          onClick={submit}
          loading={busy}
          disabled={busy}
          data-testid="editor-save"
        >
          {t('chain.cmp.save')}
        </Button>
        <Button size="sm" variant="ghost" onClick={cancel} data-testid="editor-cancel">
          {t('chain.cmp.cancel')}
        </Button>
      </div>
      <ConfirmModal
        open={askDiscard}
        title={t('unsaved.title')}
        message={t('unsaved.message')}
        confirmLabel={t('unsaved.discard')}
        cancelLabel={t('unsaved.keep')}
        onConfirm={() => {
          setAskDiscard(false)
          onCancel()
        }}
        onClose={() => setAskDiscard(false)}
      />
    </div>
  )
}
