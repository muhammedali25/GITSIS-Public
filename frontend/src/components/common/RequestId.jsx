import { useCopyReceipt } from './ButtonMotions.jsx'
// ============================================================================
//  RequestId.jsx — Hata govdesindeki `requestId` (X-Request-Id) icin kucuk,
//  kopyalanabilir "Hata kodu: …" etiketi. Kullanici destege bu kodu iletir.
// ============================================================================
import ActionMark from '../ui/ActionMark.jsx'
import { IconCopy } from './Icons.jsx'
import { useEffect, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'

export default function RequestId({ id, className = '' }) {
  if (!id) return null
  return <RequestCode key={id} id={id} className={className} />
}

function RequestCode({ id, className }) {
  const { t } = useLang()
  const [state, setState] = useState('idle')
  const ref = useRef(null)
  useCopyReceipt(ref, state)
  useEffect(() => {
    if (state !== 'success') return
    const timer = setTimeout(() => setState('idle'), 1550)
    return () => clearTimeout(timer)
  }, [state])

  const copy = async () => {
    if (state === 'pending') return
    setState('pending')
    try {
      await navigator.clipboard.writeText(String(id))
      setState('success')
    } catch {
      setState('error')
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
        aria-busy={state === 'pending' || undefined}
        disabled={state === 'pending'}
        data-action-state={state}
        data-measure={t('err.requestIdCopied')}
        aria-label={t('err.requestIdCopyAria', { id })}
        ref={ref}
        data-oa9-copy=""
        data-testid="request-id-copy"
        className="gx-press gx-request-copy inline-grid items-center gap-x-1 rounded border border-current px-1 py-0 text-[10px] font-semibold underline-offset-2 hover:underline"
      >
        <ActionMark state={state}>
          <IconCopy size={15} />
        </ActionMark>
        <span data-oa9-copy-label="" aria-live="polite">
          {state === 'success' ? t('err.requestIdCopied') : t('err.requestIdCopy')}
        </span>
      </button>
      {state === 'error' && (
        <span role="status" className="basis-full">
          {t('ux262.a.copyFallback')}
        </span>
      )}
    </span>
  )
}
