// ============================================================================
//  LinkRationaleField.jsx — D1: bağ gerekçesi alanı (isteğe bağlı, en çok 2000 karakter).
//  Bağ kurma formları (LinkAddForm, LinkDropDialog) ve bağ ayrıntısı (LinkDetailDialog) aynı alanı
//  kullanır. Sunucu kuralı: POST /links, POST /links/bulk { rationale }, PATCH /links/:id.
// ============================================================================
import { useId } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'

/** Sunucudaki LINK_RATIONALE_MAX ile aynı. */
export const LINK_RATIONALE_MAX = 2000

export default function LinkRationaleField({
  value,
  onChange,
  disabled = false,
  // Uçlardan biri gözden geçirmeye gönderilmiş dokümandaysa sunucu gerekçe ister.
  required = false,
  testId,
  initialFocus = false,
}) {
  const { t } = useLang()
  const id = useId()
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-xs font-semibold text-ui-text-2">
        {t(required ? 'lw.dlg.rationaleRequired' : 'ekf.link.rationale')}
      </label>
      <textarea
        id={id}
        data-modal-initial-focus={initialFocus ? '' : undefined}
        rows={2}
        value={value}
        maxLength={LINK_RATIONALE_MAX}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        aria-describedby={`${id}-hint`}
        aria-required={required || undefined}
        data-testid={testId}
        className="ui-focus w-full rounded-md border border-ui-field bg-ui-surface p-2 text-[13px] text-ui-text"
      />
      <p id={`${id}-hint`} className="text-xs text-ui-text-3">
        {t(required ? 'lw.dlg.rationaleRequiredHint' : 'ekf.link.rationaleHint', {
          max: LINK_RATIONALE_MAX,
        })}
      </p>
    </div>
  )
}
