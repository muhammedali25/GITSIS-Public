// ============================================================================
//  QuickAdd.jsx — Hızlı "yeni gereksinim" kutusu (3.5.7 + O-3): bir tablonun ya da belgenin
//  SONUNDA tek satır. Gereksinim metnini yaz, Enter ekler, odak kutuda kalır, sıradaki yazılır.
//    types: çağıranın izin denetiminden geçen tipler.
//  Esc kutuyu temizler. Türkçe/IME girişte (composition) Enter eklemez.
// ============================================================================
import { useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import useDataModel from '../../hooks/useDataModel.js'
import { Button, Input } from '../ui/index.js'
import { IconPlus } from './Icons.jsx'

export default function QuickAdd({
  types = [],
  onCreate,
  errorText = (e) => e?.message || '',
  hint = null,
  disabled = false,
  className = '',
}) {
  const { t } = useLang()
  const inputRef = useRef(null)
  const { model } = useDataModel()
  const type = model.authoringType('requirement')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [added, setAdded] = useState('')

  if (!type || !types.includes(type)) return null

  const submit = async () => {
    const description = text.trim()
    if (!description || busy || disabled) return
    setBusy(true)
    setError('')
    try {
      const res = await onCreate({ type, description })
      setText('')
      setAdded(t('qa.added', { code: res?.code || '' }).trim())
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
      // Odak kutuda kalır: sıradaki madde hemen yazılabilir.
      requestAnimationFrame(() => inputRef.current?.focus())
    }
  }
  const onKeyDown = (e) => {
    if (e.key === 'Enter' && !e.nativeEvent?.isComposing) {
      e.preventDefault()
      submit()
    } else if (e.key === 'Escape') {
      setText('')
      setError('')
    }
  }

  return (
    <div
      data-testid="quick-add"
      data-unsaved-draft={text.length > 0 || busy ? 'true' : undefined}
      className={`rounded-md border border-dashed border-ui-field bg-ui-surface px-2.5 py-2 ${className}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <IconPlus size={14} className="shrink-0 text-ui-text-3" />
        <Input
          ref={inputRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          disabled={disabled}
          placeholder={t('qa.placeholder')}
          aria-label={t('qa.label')}
          className="min-w-[220px] flex-1"
          data-testid="quick-add-input"
        />
        <Button
          size="md"
          onClick={submit}
          loading={busy}
          disabled={!text.trim() || disabled}
          data-testid="quick-add-submit"
        >
          {t('qa.add')}
        </Button>
      </div>
      <p className="mt-1 text-[11px] text-ui-text-3">
        {t('qa.hint')}
        {hint ? ` · ${hint}` : ''}
      </p>
      {error && (
        <p
          role="alert"
          data-testid="quick-add-error"
          className="mt-1 text-xs font-medium text-ui-err"
        >
          {error}
        </p>
      )}
      <p role="status" aria-live="polite" data-testid="quick-add-added" className="sr-only">
        {added}
      </p>
    </div>
  )
}
