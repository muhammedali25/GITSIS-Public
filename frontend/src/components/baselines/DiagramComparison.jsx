import { useDiagramPreviews } from '../common/diagram/useDiagramPreviews.js'
import { useEffect, useMemo, useState, useRef } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useRichProject } from '../../context/RichTextContext.js'
import { fetchRichImage } from '../../services/qualityService.js'
import { decodeHtmlEntities } from '../../utils/format.js'

const FILE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const PNG = /^data:image\/png;base64,([A-Za-z0-9+/=\s]+)$/i
const labels = {
  tr: { added: 'Diyagram Eklendi', removed: 'Diyagram Kaldırıldı', changed: 'Diyagram Değişti' },
  en: { added: 'Diagram Added', removed: 'Diagram Removed', changed: 'Diagram Changed' },
}

function changeKind(before, after) {
  if (!before.length && !after.length) return null
  if (!before.length) return 'added'
  if (!after.length) return 'removed'
  return 'changed'
}

// Text-only endpoints split the [▧1 …] marker across equal/insert/delete operations.
// The numbers identify distinct diagrams within this comparison, never library IDs.
export function DiagramNotice({ ops, before, after, fallback = null }) {
  const { lang } = useLang()
  const side = (skip, text) => {
    const value = ops?.length
      ? ops
          .filter((op) => op.op !== skip)
          .map((op) => op.text)
          .join('')
      : String(text ?? '')
    return value.match(/\[▧\d+(?= |\])/g) || []
  }
  const left = side('ins', before)
  const right = side('del', after)
  if (left.join() === right.join()) return fallback
  return (
    <p className="my-1 text-xs font-semibold text-ui-accent-soft-fg">
      {labels[lang][changeKind(left, right)]}
    </p>
  )
}

// Read only the image fields from the server's serialized HTML. Never mount snapshot
// markup, follow an arbitrary URL or reconstruct a denied preview from the editor model.
function diagrams(html) {
  if (typeof html !== 'string' || !html.includes('data-gitsis-diagram=')) return []
  const result = []
  for (const [tag] of html.matchAll(/<img\s[^<>]*>/gi)) {
    if (!/\sdata-gitsis-diagram="[A-Za-z0-9_-]{1,65536}"/.test(tag)) continue
    const id = /\sdata-file-id="([^"]*)"/.exec(tag)?.[1]
    const src = /\sdata-file-id\b/i.test(tag) ? null : /\ssrc="([^"]*)"/.exec(tag)?.[1]
    const png = src && PNG.exec(src)?.[1].replace(/\s/g, '')
    const alt = /\salt="([^"]*)"/.exec(tag)?.[1]
    const source = /\sdata-gitsis-diagram="([A-Za-z0-9_-]{1,65536})"/.exec(tag)?.[1]
    result.push({
      source,
      tag,
      alt: decodeHtmlEntities(alt || ''),
      fileId: id && FILE_ID.test(id) ? id : null,
      inline: png?.startsWith('iVBORw0KGgo') ? `data:image/png;base64,${png}` : null,
    })
  }
  return result
}

function changedDiagrams(from, to) {
  const left = diagrams(from)
  const right = diagrams(to)
  let start = 0
  while (left[start] && left[start].tag === right[start]?.tag) start++
  while (left.length > start && right.length > start && left.at(-1).tag === right.at(-1).tag) {
    left.pop()
    right.pop()
  }
  return [left.slice(start), right.slice(start)]
}

function Preview({ image, projectId, label }) {
  const { t } = useLang()
  const [url, setUrl] = useState(undefined)
  const [failed, setFailed] = useState(null)
  const { fileId, inline, alt } = image
  useEffect(() => {
    if (!fileId || !projectId) return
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
  }, [fileId, projectId])

  const src = projectId && (fileId ? url : inline)
  const preview = useRef(null)
  useDiagramPreviews(
    preview,
    Boolean(projectId && src && failed !== src && image.source),
    image.source,
  )
  if (src === undefined) return <p role="status">{t('app.loading')}</p>
  if (!src || failed === src) return <p>{t('rich.image.unavailable')}</p>
  return (
    <img
      ref={preview}
      src={src}
      alt={alt ? label + ' · ' + alt : label}
      className="block h-auto max-w-full rounded border border-ui-line"
      onError={() => setFailed(src)}
    />
  )
}

function Edition({ images, label, projectId }) {
  const { t } = useLang()
  const [shown, setShown] = useState(2)
  return (
    <figure className="min-w-0 space-y-2 rounded-md border border-ui-line bg-ui-surface p-2">
      <figcaption className="font-semibold text-ui-text">{label}</figcaption>
      {!images.length && <p>{t('review.redline.empty')}</p>}
      {images.slice(0, shown).map((image, i) => (
        <Preview
          key={`${projectId}:${image.fileId}:${i}`}
          image={image}
          projectId={projectId}
          label={label}
        />
      ))}
      {images.length > shown && (
        <button
          type="button"
          className="ui-focus rounded px-2 py-1 font-semibold text-ui-accent-soft-fg"
          onClick={() => setShown((n) => n + 2)}
        >
          {t('docHistory.more')} ({shown} / {images.length})
        </button>
      )}
    </figure>
  )
}

export default function DiagramComparison({ from, to, projectId }) {
  const { t, lang } = useLang()
  const active = useRichProject()
  const [left, right] = useMemo(() => changedDiagrams(from, to), [from, to])
  const kind = changeKind(left, right)
  if (!kind) return null
  const scope = active && active === projectId ? active : null
  const title = labels[lang][kind]
  return (
    <section aria-label={title} className="mt-2 space-y-1.5 text-xs text-ui-text-2">
      <p className="font-semibold text-ui-accent-soft-fg">{title}</p>
      <div className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr))]">
        <Edition images={left} label={t('review.redline.before')} projectId={scope} />
        <Edition images={right} label={t('review.redline.after')} projectId={scope} />
      </div>
    </section>
  )
}
