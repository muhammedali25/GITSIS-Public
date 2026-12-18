// ============================================================================
//  ChangeNoteField.jsx — Kaydederken isteğe bağlı "değişiklik notu" (O-4). Kapalı bir bağlantı
//  olarak başlar ("Değişiklik notu ekle"); açılınca tek satırlık bir metin alanı verir.
//  Not geçmiş satırına ve değişiklik geçmişine (AuditLog.reason) yazılır; boşsa gönderilmez.
//  `variant`: 'form' (klasik .input) | 'ui' (iç bileşen paketi, şartname bloğu).
// ============================================================================
import { useId, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'

export const CHANGE_NOTE_MAX = 500

export default function ChangeNoteField({
  value,
  onChange,
  variant = 'form',
  disabled = false,
  // Politika notu zorunlu kılıyorsa (14 §11.2): alan açık başlar ve etiket "zorunlu" der.
  required = false,
}) {
  const { t } = useLang()
  const id = useId()
  const [open, setOpen] = useState(value || required ? 'initial' : null)
  if (!open && !required)
    return (
      <button
        type="button"
        onClick={() => setOpen('manual')}
        data-testid="change-note-open"
        className="ui-focus self-start rounded text-xs font-semibold text-ui-accent-soft-fg hover:underline"
      >
        + {t('note.add')}
      </button>
    )
  const cls =
    variant === 'ui'
      ? 'ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2.5 text-[13px] text-ui-text placeholder:text-ui-text-3 disabled:opacity-60'
      : 'input'
  return (
    <div data-testid="change-note-field">
      <label
        htmlFor={id}
        className={variant === 'ui' ? 'mb-1 block text-xs font-semibold text-ui-text-2' : 'label'}
      >
        {required ? t('p6.note.labelRequired') : t('note.label')}
      </label>
      <input
        id={id}
        autoFocus={open === 'manual' && !disabled}
        className={cls}
        value={value}
        disabled={disabled}
        maxLength={CHANGE_NOTE_MAX}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t('note.placeholder')}
        data-testid="change-note-input"
        aria-required={required || undefined}
      />
    </div>
  )
}
