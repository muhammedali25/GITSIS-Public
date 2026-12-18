// ============================================================================
//  CellFailure.jsx — Adım 12 (A1): başarısız hücre kaydının hücre içi gösterimi (sözleşme 19 §4.1, §14.2).
//  Kırmızı çerçeve + ileti; yazılan değer KAYBOLMAZ (hücre onu göstermeye devam eder). Koda göre:
//    CHANGE_NOTE_REQUIRED     -> hücrenin altında tek satır not alanı (Enter ile aynı değeri notla yeniden dener)
//    CHANGE_REQUEST_REQUIRED  -> değişiklik talebi seçici (ChangeLinkField; seçim oturum boyunca hatırlanır)
//    VERSION_CONFLICT         -> satır yenilendi, "yeniden dene" yeni sürümle
//    ITEM_LOCKED              -> kimin düzenlediği; kilit kalkınca yeniden denenebilir
//    APPROVAL_LOCKED / WORKFLOW_* / PERMISSION_DENIED -> neden; yeniden denemek anlamsız (yalnız Vazgeç)
//  Durum yalnız renkle verilmez: ✖ simgesi + yazı. Düğmeler klavyeyle erişilir.
// ============================================================================
import { useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import ChangeNoteField from './ChangeNoteField.jsx'
import ChangeLinkField, { NO_CR } from '../changes/ChangeLinkField.jsx'

const NO_RETRY = ['APPROVAL_LOCKED', 'WORKFLOW_LOCKED', 'WORKFLOW_STATE_ROLE', 'PERMISSION_DENIED']

const BTN =
  'ui-focus inline-flex h-6 items-center rounded border px-2 text-[11px] font-semibold disabled:opacity-50'

export default function CellFailure({ err, row, projectId, entityType, onRetry, onDismiss }) {
  const { t } = useLang()
  const [note, setNote] = useState('')
  const [cr, setCr] = useState(NO_CR)
  const kind = err.kind
  const canRetry = !NO_RETRY.includes(err.code)
  const submit = () => {
    if (kind === 'note') onRetry({ changeNote: note.trim() })
    else if (kind === 'cr') onRetry({ ...cr })
    else onRetry({})
  }
  const needsInput = kind === 'note' || kind === 'cr'
  const disabled = (kind === 'note' && !note.trim()) || (kind === 'cr' && !cr.changeRequestId)
  return (
    <div
      role="alert"
      data-testid="cell-error"
      data-kind={kind}
      onKeyDown={(e) => {
        // Not / talep alanında Enter yeniden dener; Esc vazgeçer (hücre klavye modeline taşmasın).
        if (e.key === 'Enter' && needsInput && !disabled && e.target.tagName === 'INPUT') {
          e.preventDefault()
          e.stopPropagation()
          submit()
        } else if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          onDismiss()
        }
      }}
      className="mt-1 space-y-1 rounded border border-ui-err bg-ui-err-bg px-1.5 py-1 text-[11px] font-semibold text-ui-err"
    >
      <div>
        <span aria-hidden="true">✖ </span>
        {err.text}
      </div>
      {kind === 'note' && (
        <div className="font-normal text-ui-text">
          <ChangeNoteField variant="ui" required value={note} onChange={setNote} />
        </div>
      )}
      {kind === 'cr' && (
        <div className="font-normal text-ui-text">
          <ChangeLinkField
            projectId={projectId}
            entityType={entityType}
            entityId={row.id}
            value={cr}
            onChange={setCr}
            required
          />
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        {canRetry && (
          <button
            type="button"
            data-testid="cell-retry"
            disabled={disabled}
            onClick={submit}
            className={`${BTN} border-ui-err bg-ui-surface text-ui-err hover:bg-ui-err-bg`}
          >
            {needsInput ? t('cell.fail.saveWith') : t('cell.fail.retry')}
          </button>
        )}
        <button
          type="button"
          data-testid="cell-dismiss"
          onClick={onDismiss}
          className={`${BTN} border-ui-field bg-ui-surface text-ui-text hover:bg-ui-surface-2`}
        >
          {t('cell.fail.dismiss')}
        </button>
      </div>
    </div>
  )
}
