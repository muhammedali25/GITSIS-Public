// ============================================================================
//  LoadError.jsx — U37: tek, küçük hata bileşeni. Sade dilde ne olduğu (plainErrorText), varsa
//  "Yeniden dene" düğmesi ve destek için istek kimliği (seçilebilir metin). Ham sunucu metni gösterilmez.
//  İçeriğin yerine geçtiğinde (`fill`, yeniden denenebiliyorsa kendiliğinden) boş durumla aynı
//  düzendedir ve kartın ortasında durur; yoksa içeriğin üstünde tek satırlık nottur.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import { plainErrorText } from '../../utils/errors.js'
import { Button } from '../ui/index.js'
import { IconAlert } from './Icons.jsx'

export default function LoadError({
  error,
  onRetry = null,
  title = null,
  testId = 'load-error',
  fill = Boolean(onRetry),
}) {
  const { t } = useLang()
  if (!error) return null
  const text = plainErrorText(error, t)
  const request = error.requestId && (
    <p data-testid={`${testId}-request`} className="select-all font-mono text-xs text-ui-text-3">
      {t('err.requestId', { id: error.requestId })}
    </p>
  )
  if (!fill)
    return (
      <div
        role="alert"
        data-testid={testId}
        className="m-3 flex flex-col items-start gap-1 rounded-xl bg-ui-err-bg px-4 py-3 text-[13px] text-ui-err"
      >
        {title && <p className="font-semibold">{title}</p>}
        <p data-testid={`${testId}-text`}>{text}</p>
        {request}
      </div>
    )
  return (
    <div
      role="alert"
      data-testid={testId}
      className="flex min-h-full flex-col items-center justify-center gap-2 px-6 py-10 text-center"
    >
      <span aria-hidden="true" className="text-ui-err">
        <IconAlert size={32} />
      </span>
      {title && <p className="text-[15px] font-semibold text-ui-text">{title}</p>}
      <p
        data-testid={`${testId}-text`}
        className={title ? 'text-[13px] text-ui-text-2' : 'text-[15px] font-semibold text-ui-text'}
      >
        {text}
      </p>
      {request}
      {onRetry && (
        <Button onClick={onRetry} data-testid={`${testId}-retry`} className="mt-1">
          {t('eksikD.retry')}
        </Button>
      )}
    </div>
  )
}
