import { useId, useLayoutEffect, useRef, useState } from 'react'
import { useT } from './useT.js'

export const ordinaryImage =
  'img[data-file-id]:not([data-gitsis-diagram]),img[src^="data:image/"]:not([data-gitsis-diagram])'

export function MediaProperties({ en, image = false, children, ...props }) {
  const title = image
    ? en
      ? 'Image properties'
      : 'Görsel özellikleri'
    : en
      ? 'Table properties'
      : 'Tablo özellikleri'
  return (
    <div
      role={image ? 'group' : 'toolbar'}
      aria-label={title}
      {...props}
      className="flex min-w-0 flex-wrap items-center gap-1 border-b border-ui-line bg-ui-surface-2 p-1.5 text-xs text-ui-text"
    >
      <span className="mr-1 font-semibold text-ui-text-2">{title}</span>
      {children}
    </div>
  )
}

export function ImageProperties({ en, target, close, apply }) {
  const t = useT()
  const hint = useId()
  const [alt, setAlt] = useState(target.alt)
  const [width, setWidth] = useState(target.width)
  const altInput = useRef(null)
  useLayoutEffect(() => {
    setAlt(target.alt)
    setWidth(target.width)
    if (target.keyboard) altInput.current?.focus()
  }, [target])
  const size = width.trim()
  const valid =
    !size ||
    (/^[1-9]\d{0,3}$/.test(size) && Number(size) <= 4096) ||
    /^(?:[1-9]\d?|100)%$/.test(size)
  const changed = alt !== target.alt || size !== target.width
  const save = () => {
    if (valid && changed) apply(alt, size)
  }
  const field = 'ui-focus h-8 rounded border border-ui-line bg-ui-surface px-2 text-ui-text'
  return (
    <MediaProperties
      image
      en={en}
      data-testid="rte-image-properties"
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Escape' || (event.key === 'Enter' && event.target.tagName === 'INPUT')) {
          event.preventDefault()
          event.stopPropagation()
          if (event.key === 'Escape') close()
          else save()
        }
      }}
    >
      <label className="flex min-w-0 flex-auto flex-wrap items-center gap-1">
        {t('rte.img.alt')}
        <input
          ref={altInput}
          className={field + ' min-w-0 flex-1'}
          value={alt}
          maxLength={300}
          onChange={(event) => setAlt(event.target.value)}
        />
      </label>
      <label className="flex flex-wrap items-center gap-1">
        {en ? 'Width (px or %)' : 'Genişlik (px veya %)'}
        <input
          value={width}
          className={field + ' w-20'}
          maxLength={5}
          placeholder={en ? 'Auto' : 'Otomatik'}
          aria-invalid={!valid}
          aria-describedby={hint}
          onChange={(event) => setWidth(event.target.value)}
        />
      </label>
      <button
        type="button"
        className="ui-focus h-8 rounded bg-ui-accent px-3 text-white disabled:opacity-50"
        disabled={!valid || !changed}
        onClick={save}
      >
        {en ? 'Apply' : 'Uygula'}
      </button>
      <button
        type="button"
        className="ui-focus h-8 rounded px-2 hover:bg-ui-surface-3"
        onClick={close}
      >
        {t('common.cancel')}
      </button>
      <span
        id={hint}
        className={valid ? 'basis-full text-ui-text-2' : 'basis-full text-ui-err'}
        role={valid ? undefined : 'alert'}
      >
        {valid
          ? en
            ? 'Changing the width keeps the original aspect ratio.'
            : 'Genişlik değiştiğinde özgün en boy oranı korunur.'
          : en
            ? 'Enter 1–4096 px or 1–100%.'
            : '1–4096 px veya %1–100 girin.'}
      </span>
    </MediaProperties>
  )
}
