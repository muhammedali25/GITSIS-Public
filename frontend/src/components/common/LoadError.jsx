// ============================================================================
//  LoadError.jsx — U37: tek, küçük hata bileşeni. Sade dilde ne olduğu (plainErrorText), varsa
//  "Yeniden dene" düğmesi ve destek için istek kimliği (seçilebilir metin). Ham sunucu metni gösterilmez.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import { plainErrorText } from '../../utils/errors.js'
import { IconReset } from './Icons.jsx'

export default function LoadError({ error, onRetry = null, title = null, testId = 'load-error' }) {
  const { t } = useLang()
  if (!error) return null
  return (
    <div
      role="alert"
      data-testid={testId}
      className="m-3 flex flex-col items-start gap-2 rounded-md bg-ui-err-bg px-3 py-2.5 text-[13px] text-ui-err"
    >
      {title && <p className="font-semibold">{title}</p>}
      <p data-testid={`${testId}-text`}>{plainErrorText(error, t)}</p>
      {error.requestId && (
        <p data-testid={`${testId}-request`} className="select-all font-mono text-xs opacity-90">
          {t('err.requestId', { id: error.requestId })}
        </p>
      )}
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          data-testid={`${testId}-retry`}
          className="ui-focus inline-flex items-center gap-1.5 rounded-md border border-current px-2 py-1 text-xs font-semibold hover:bg-ui-surface"
        >
          <IconReset size={13} />
          {t('eksikD.retry')}
        </button>
      )}
    </div>
  )
}
