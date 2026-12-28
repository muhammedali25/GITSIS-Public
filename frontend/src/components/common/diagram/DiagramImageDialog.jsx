import { useRef, useState } from 'react'
import Modal from '../Modal.jsx'
import { useT } from '../../rich/useT.js'
import { useDiagramText } from './useDiagramText.js'
import { useDiagramPreviews } from './useDiagramPreviews.js'
import { windowTitle } from '../../../utils/uiHeading.js'

export function previewSource(image) {
  const src = image.getAttribute('src') || ''
  if (src.startsWith('blob:')) return src
  return !image.hasAttribute('data-file-id') && /^data:image\/png;base64,/i.test(src) ? src : null
}

export default function DiagramImageDialog({ image, source, editing, close, save }) {
  const t = useDiagramText()
  const richText = useT()
  const [alt, setAlt] = useState(image.alt)
  const preview = useRef(null)
  const src = previewSource(image)
  useDiagramPreviews(preview, !editing && Boolean(src), source)
  return (
    <Modal
      open
      title={windowTitle(t(editing ? 'editAlt' : 'largeView'))}
      maxWidth={editing ? 'max-w-md' : 'max-w-6xl'}
      persistent={editing}
      onClose={close}
      footer={
        editing && (
          <>
            <button type="button" className="btn-primary" onClick={() => save(alt.trim())}>
              {t('saveAlt')}
            </button>
            <button type="button" className="btn-secondary" onClick={close}>
              {t('cancel')}
            </button>
          </>
        )
      }
    >
      {editing ? (
        <label className="grid gap-2 text-sm">
          {t('alt')}
          <input
            className="ui-focus rounded-md border border-ui-line bg-ui-surface p-2 text-ui-text"
            maxLength={300}
            value={alt}
            onChange={(event) => setAlt(event.target.value)}
          />
        </label>
      ) : src ? (
        <img
          ref={preview}
          src={src}
          className="mx-auto max-h-[75dvh] w-full object-contain"
          alt={image.alt || t('diagram')}
        />
      ) : (
        <p>{richText('rich.image.unavailable')}</p>
      )}
    </Modal>
  )
}
