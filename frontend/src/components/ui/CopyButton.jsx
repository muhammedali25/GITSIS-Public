import { useCopyReceipt } from '../common/ButtonMotions.jsx'
import { useEffect, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { IconCopy } from '../common/Icons.jsx'
import { Button } from './Button.jsx'
import './copyButton.css'

// A resolved promise alone is not a receipt. Some callers handle a denied
// clipboard permission themselves and return false or undefined.
export default function CopyButton({ onCopy, onResult, children, iconOnly = false, ...rest }) {
  const { lang } = useLang()
  const [state, setState] = useState('idle')
  const ref = useRef(null)
  useCopyReceipt(ref, state)
  const pending = useRef(false)
  const reset = useRef(null)
  useEffect(
    () => () => {
      clearTimeout(reset.current)
    },
    [],
  )

  const copy = async (event) => {
    if (pending.current) return
    pending.current = true
    const button = event.currentTarget
    clearTimeout(reset.current)
    setState('pending')
    let ok = false
    try {
      ok = (await onCopy()) === true
    } catch {
      // Never expose the clipboard value or the browser error in the UI.
    } finally {
      pending.current = false
    }
    if (!button.isConnected) return
    setState(ok ? 'success' : 'error')
    reset.current = setTimeout(() => setState('idle'), 1550)
    onResult?.(ok)
  }

  const en = lang === 'en'
  const labels = {
    pending: en ? 'Copying…' : 'Kopyalanıyor…',
    success: en ? 'Copied' : 'Kopyalandı',
    error: en ? 'Copy failed' : 'Kopyalanamadı',
  }
  const feedback = labels[state]
  return (
    <Button
      {...rest}
      ref={ref}
      data-oa9-copy=""
      onClick={copy}
      actionIcon={<IconCopy size={16} />}
      actionState={state}
      data-copied={state === 'success' || undefined}
      title={feedback || rest.title}
    >
      <span
        className={iconOnly ? 'sr-only' : 'gx-copy-label'}
        aria-live="polite"
        aria-atomic="true"
      >
        {iconOnly ? (
          feedback || children
        ) : (
          <>
            <span aria-hidden={Boolean(feedback)}>{children}</span>
            {Object.entries(labels).map(([key, label]) => (
              <span key={key} aria-hidden={state !== key} data-label={label}>
                {state === key ? label : null}
              </span>
            ))}
          </>
        )}
      </span>
    </Button>
  )
}
