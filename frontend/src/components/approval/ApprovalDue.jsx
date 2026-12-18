// ============================================================================
//  ApprovalDue.jsx — 50 madde (31): onay son tarihi.
//    DueTag       "Son tarih: 12 Ara 2026" / gecikmişse "Gecikti · 12 Ara 2026" (İşlerim satırı,
//                 belge onay penceresi). Renk tek başına anlam taşımaz: metin de değişir.
//    DueDateField İsteğe bağlı son tarih (yalnız gün; sunucu günün sonunu kabul eder).
//  Tarih sunucudan ISO gelir; gecikme sunucunun `overdue` alanıdır (saat farkı tartışması yok).
// ============================================================================
import { useId } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import '../../styles/approval-trace.css'
import { formatDate } from '../../utils/format.js'

/**
 * Son tarih GÜNÜ (uygulamanın tarih biçimiyle, `formatDate` gibi). Sunucu yalnız-gün son tarihi
 * `YYYY-MM-DDT23:59:59Z` olarak saklar: yerel saatle biçimlenirse UTC+3'te ertesi gün görünürdü;
 * gün, girişteki `toDateInput` gibi UTC'de okunur.
 */
export function formatDueDay(iso) {
  if (!iso) return '-'
  return formatDate(iso, { timeZone: 'UTC' })
}

export function DueTag({ dueAt, overdue = false, testId = 'due-tag', className = '' }) {
  const { t } = useLang()
  if (!dueAt) return null
  const date = formatDueDay(dueAt)
  return (
    <span
      className={`at-due ${overdue ? 'at-due--late' : ''} ${className}`.trim()}
      data-testid={testId}
      data-overdue={overdue ? 'true' : undefined}
      title={t(overdue ? 'at.due.lateHint' : 'at.due.hint', { date })}
    >
      {t(overdue ? 'at.due.late' : 'at.due.label', { date })}
    </span>
  )
}

/** Bugünün tarihi (YYYY-MM-DD, yerel saat) — girişin alt sınırı. */
export function todayInput(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`
}

/** ISO tarihi giriş biçimine (YYYY-MM-DD, UTC günü: sunucu günün sonunu UTC kabul eder). */
export const toDateInput = (iso) => (iso ? String(new Date(iso).toISOString()).slice(0, 10) : '')

export function DueDateField({ value, onChange, disabled = false, testId = 'due-field' }) {
  const { t } = useLang()
  const id = useId()
  return (
    <label className="at-field" htmlFor={id}>
      {t('at.due.field')}
      <input
        id={id}
        type="date"
        min={todayInput()}
        value={value || ''}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        data-testid={testId}
        className="ui-focus"
      />
    </label>
  )
}
