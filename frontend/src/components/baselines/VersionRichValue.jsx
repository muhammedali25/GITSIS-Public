import { useDiagramPreviews } from '../common/diagram/useDiagramPreviews.js'
import { useEffect, useMemo, useState, useRef } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useRichProject } from '../../context/RichTextContext.js'
import { fetchRichImage } from '../../services/qualityService.js'
import { decodeHtmlEntities } from '../../utils/format.js'
import { showValue } from './baselineUtils.js'

const FILE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// DiagramComparison ile aynı kaynak kuralları. Arşiv HTML'ini DOM'a ekleme,
// dosya erişimi reddedilirse src veya düzenleyici verisine geri dönme.
function snapshot(value) {
  const images = []
  const text = value.replace(/<img\s[^<>]*>/gi, (tag) => {
    if (!/\sdata-gitsis-diagram=/.test(tag)) return tag
    const source = /\sdata-gitsis-diagram="([A-Za-z0-9_-]{1,65536})"/.exec(tag)?.[1]
    const image = { source, alt: decodeHtmlEntities(/\salt="([^"]*)"/.exec(tag)?.[1] || '') }
    if (/\sdata-gitsis-diagram="[A-Za-z0-9_-]{1,65536}"/.test(tag)) {
      if (/\sdata-file-id\b/i.test(tag)) {
        const id = /\sdata-file-id="([^"]*)"/.exec(tag)?.[1]
        if (id && FILE_ID.test(id)) image.fileId = id
      } else {
        const png = /\ssrc="data:image\/png;base64,([A-Za-z0-9+/=\s]+)"/i
          .exec(tag)?.[1]
          .replace(/\s/g, '')
        if (png?.startsWith('iVBORw0KGgo')) image.inline = 'data:image/png;base64,' + png
      }
    }
    images.push(image)
    return ' '
  })
  return { text, images }
}

function VersionImage({ projectId, image, label }) {
  const { t } = useLang()
  const [url, setUrl] = useState(image.inline)
  const { fileId, alt } = image
  useEffect(() => {
    if (!projectId || !fileId) return
    let active = true
    let objectUrl
    fetchRichImage(projectId, fileId)
      .then((blob) => {
        if (!active) return
        if (blob?.type !== 'image/png') return setUrl(null)
        objectUrl = URL.createObjectURL(blob)
        setUrl(objectUrl)
      })
      .catch(() => {
        if (active) setUrl(null)
      })
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [projectId, fileId])

  const preview = useRef(null)
  useDiagramPreviews(preview, Boolean(projectId && url && image.source), image.source)
  if (projectId && fileId && url === undefined) return <p role="status">{t('app.loading')}</p>
  if (!projectId || !url) return <p>{t('rich.image.unavailable')}</p>
  return (
    <img
      ref={preview}
      src={url}
      alt={alt ? label + ' · ' + alt : label}
      className="my-2 block h-auto max-w-full rounded border border-ui-line"
      onError={() => setUrl(null)}
    />
  )
}

export default function VersionRichValue({ value, projectId }) {
  const { t, lang } = useLang()
  const active = useRichProject()
  const scope = active && active === projectId ? active : null
  const { text, images } = useMemo(() => snapshot(value), [value])
  const [shown, setShown] = useState(2)
  return (
    <>
      {showValue(text, images.length ? '' : t('bl.empty'), 600)}
      {images.slice(0, shown).map((image, index) => (
        <VersionImage
          key={[scope, image.fileId, index].join(':')}
          projectId={scope}
          image={image}
          label={lang === 'en' ? 'Diagram' : 'Diyagram'}
        />
      ))}
      {shown < images.length && (
        <button
          type="button"
          className="ui-focus rounded px-2 py-1 text-xs font-semibold text-ui-accent-soft-fg"
          onClick={() => setShown((n) => n + 2)}
        >
          {t('docHistory.more')} ({shown} / {images.length})
        </button>
      )}
    </>
  )
}
