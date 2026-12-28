// ============================================================================
//  FileField.jsx — Yerel dosya girdisinin yerine gecen, TEMALI dosya secici.
//  Tarayicinin "Choose File / No file chosen" yazisi arayuz dilini izlemez ve
//  koyu temada beyaz kalir; burada gercek <input type="file"> gorsel olarak
//  gizlenir (erisilebilir, odaklanabilir, testlerce ayni sekilde bulunur),
//  secim dugmesi ve dosya adi i18n ile gosterilir.
// ============================================================================
import { useId, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { formatBytes } from '../../utils/formatBytes.js'
import { IconUpload } from './Icons.jsx'

function FileLabel({ file, lang }) {
  return (
    <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
      <bdi className="min-w-0 break-all">{file.name}</bdi>
      <span className="whitespace-nowrap text-xs">{formatBytes(file.size, lang)}</span>
    </span>
  )
}

export default function FileField({
  accept,
  selectedFiles,
  onChange,
  ariaLabel,
  testId,
  inputRef,
  multiple = false,
  disabled = false,
  className = '',
}) {
  const { lang, t } = useLang()
  const [picked, setFiles] = useState([])
  const files = selectedFiles ?? picked
  const [expanded, setExpanded] = useState(false)
  const listId = useId()
  return (
    <div className={`flex min-w-0 max-w-full flex-wrap items-center gap-3 ${className}`}>
      <label className="btn-secondary cursor-pointer focus-within:ring-2 focus-within:ring-brand-500/50 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60">
        <IconUpload size={16} />
        <span>{multiple ? t('file.chooseMany') : t('file.choose')}</span>
        <input
          ref={inputRef}
          type="file"
          className="sr-only"
          accept={accept}
          multiple={multiple}
          disabled={disabled}
          aria-label={ariaLabel}
          data-testid={testId}
          onChange={(e) => {
            setFiles(Array.from(e.target.files || [], ({ name, size }) => ({ name, size })))
            setExpanded(false)
            onChange?.(e)
          }}
        />
      </label>
      <div
        className="min-w-0 text-sm text-ui-text-2"
        title={files.map((file) => file.name).join(', ') || undefined}
      >
        {files.length === 0 && t('file.none')}
        {files.length === 1 && <FileLabel file={files[0]} lang={lang} />}
        {files.length > 1 && (
          <button
            type="button"
            className="ui-focus rounded underline underline-offset-2"
            aria-expanded={expanded}
            aria-controls={listId}
            onClick={() => setExpanded((previous) => !previous)}
          >
            {t('file.many', { n: files.length })}
          </button>
        )}
      </div>
      {files.length > 1 && (
        <ul id={listId} hidden={!expanded} className="w-full space-y-1 text-sm text-ui-text-2">
          {files.map((file, index) => (
            <li key={index}>
              <FileLabel file={file} lang={lang} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
