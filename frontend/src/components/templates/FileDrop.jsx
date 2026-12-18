// ============================================================================
//  FileDrop.jsx — Sürükle-bırak dosya alanı (erişilebilir: gerçek <input type="file"> etiketli ve
//  klavyeyle odaklanır; "Dosya seç" düğmesi onu açar). Tek dosya alır; `onFile(file)` çağrılır.
// ============================================================================
import { useId, useRef, useState } from 'react'
import { Button } from '../ui/index.js'
import { useLang } from '../../context/LanguageContext.jsx'

export default function FileDrop({
  accept,
  label,
  hint,
  fileName,
  busy = false,
  disabled = false,
  onFile,
  testId = 'file-drop',
  compact = false,
}) {
  const { t } = useLang()
  const id = useId()
  const ref = useRef(null)
  const [over, setOver] = useState(false)
  const take = (f) => {
    if (f && !disabled) onFile?.(f)
  }
  return (
    <div
      data-testid={testId}
      onDragEnter={(e) => {
        e.preventDefault()
        if (!disabled) setOver(true)
      }}
      onDragOver={(e) => {
        e.preventDefault()
        if (!disabled) setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        take(e.dataTransfer?.files?.[0])
      }}
      className={`flex flex-col items-center gap-1.5 rounded-lg border-2 border-dashed px-4 text-center transition-colors ${
        compact ? 'py-3' : 'py-5'
      } ${over ? 'border-ui-accent bg-ui-accent-soft' : 'border-ui-field bg-ui-surface-2'} ${
        disabled ? 'opacity-60' : ''
      }`}
    >
      <label htmlFor={id} className="text-[13px] font-semibold text-ui-text">
        {label}
      </label>
      {hint && <p className="text-xs text-ui-text-3">{hint}</p>}
      <input
        ref={ref}
        id={id}
        type="file"
        accept={accept}
        disabled={disabled}
        className="sr-only"
        data-testid={`${testId}-input`}
        onChange={(e) => {
          take(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      <Button
        size="sm"
        loading={busy}
        disabled={disabled}
        onClick={() => ref.current?.click()}
        data-testid={`${testId}-pick`}
      >
        {t('tpl.file.pick')}
      </Button>
      {fileName && (
        <p data-testid={`${testId}-name`} className="text-xs font-semibold text-ui-text-2">
          {fileName}
        </p>
      )}
    </div>
  )
}
