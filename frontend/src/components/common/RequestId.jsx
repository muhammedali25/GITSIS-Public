// ============================================================================
//  RequestId.jsx — Hata govdesindeki `requestId` (X-Request-Id) icin kucuk,
//  kopyalanabilir "Hata kodu: …" etiketi. Kullanici destege bu kodu iletir.
// ============================================================================
import { useEffect, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'

export default function RequestId({ id, className = '' }) {
  if (!id) return null
  return <RequestCode key={id} id={id} className={className} />
}

function RequestCode({ id, className }) {
  const { t } = useLang()
  const [feedback, setFeedback] = useState(null)
  useEffect(() => {
    if (!feedback?.copied) return
    const timer = setTimeout(() => setFeedback(null), 1500)
    return () => clearTimeout(timer)
  }, [feedback])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(String(id))
      setFeedback({ copied: true })
    } catch {
      setFeedback({ copied: false })
    }
  }
  return (
    <span
      data-testid="request-id"
      className={`mt-1 inline-flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] opacity-80 ${className}`}
    >
      <span className="select-all font-mono [overflow-wrap:anywhere]">
        {t('err.requestId', { id })}
      </span>
      <button
        type="button"
        onClick={copy}
        aria-label={t('err.requestIdCopyAria', { id })}
        data-testid="request-id-copy"
        className="rounded border border-current px-1 py-0 text-[10px] font-semibold underline-offset-2 hover:underline"
      >
        {feedback?.copied ? t('err.requestIdCopied') : t('err.requestIdCopy')}
      </button>
      {feedback?.copied === false && (
        <span role="status" className="basis-full">
          {t('ux262.a.copyFallback')}
        </span>
      )}
    </span>
  )
}
