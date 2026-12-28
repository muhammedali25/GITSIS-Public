import { useLang } from '../../context/LanguageContext.jsx'
import { formatDate, localDay } from '../../utils/format.js'
import { counted } from '../../utils/serverText.js'

// Dokümanın kimde beklediği.
// Alan yalnız sahibe, katılımcılara ve dokümanları yönetenlere döner. Yoksa sayı ve tarih de yazılmaz.
export default function WaitingOn({ waiting }) {
  const { t } = useLang()
  if (!waiting) return '—'
  const { names = [], count = 0 } = waiting
  const who =
    waiting.on === 'publisher'
      ? t('spec.waiting.publisher')
      : !names.length
        ? t('spec.waiting.count', { n: count })
        : count > names.length
          ? t('spec.waiting.more', { names: names.join(', '), n: count - names.length })
          : names.join(', ')
  // Süre yalnız gözden geçirme ve kontrol turunda işler.
  const due = waiting.on === 'participants' && waiting.dueAt
  const late =
    due && waiting.overdue
      ? Math.round((Date.parse(localDay()) - Date.parse(localDay(due))) / 86400000)
      : null
  return (
    <>
      {who}
      {due && (
        <span className="block text-xs text-ui-text-3">
          {t('spec.waiting.due', { date: formatDate(due) })}
        </span>
      )}
      {late != null && (
        <span className="block text-xs font-semibold text-ui-err">
          {late > 0 ? counted(t, 'spec.waiting.late', late) : t('spec.waiting.lateToday')}
        </span>
      )}
    </>
  )
}
