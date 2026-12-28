import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Modal from '../Modal.jsx'
import { drawDiagram } from './diagramCanvas.js'
import { WIDTH, HEIGHT, encodeDiagram } from './diagramModel.js'
import { useDiagramText } from './useDiagramText.js'
import { windowTitle } from '../../../utils/uiHeading.js'

function failure(error) {
  return ['visioEmpty', 'visioUnsupported', 'visioLimit'].includes(error?.message)
    ? error.message
    : 'visioInvalid'
}

// Convert just the chosen page. The file never leaves the browser. A late
// response from a previous selection must not replace the current drawing.
async function readPage(book, index) {
  const page = book.pages[index]
  const result = book.convertVisioPage(await page.load(), book.masters)
  if (!encodeDiagram(result.model)) throw new Error('visioLimit')
  return { ...result, background: page.background }
}

function Drawing({ result }) {
  const t = useDiagramText()
  const board = useRef(null)
  const { model, warnings, background } = result
  useLayoutEffect(() => {
    const canvas = board.current
    drawDiagram(canvas, model, { dark: Boolean(canvas.closest('.dark')) })
  }, [model])

  const notes = ['approximated', 'skipped', 'labels', 'layout']
    .filter((key) => warnings[key] > 0)
    .map((key) => t('visio_' + key).replace('{n}', String(warnings[key])))
  if (background) notes.push(t('visioBackground'))
  return (
    <>
      <div className="diagram-fit">
        <canvas
          ref={board}
          className="diagram-viewport"
          aria-label={t('visioPage')}
          width={WIDTH * 2}
          height={HEIGHT * 2}
        />
      </div>
      <div role="status" className="visio-summary">
        <strong>
          {t('visioCount').replace('{n}', model.nodes.length).replace('{e}', model.edges.length)}
        </strong>
        {notes.length > 0 && <span className="visio-notes">{notes.join(' · ')}</span>}
      </div>
    </>
  )
}

export default function VisioImport({ file, replacing, onBack, onAccept }) {
  const t = useDiagramText()
  const [book, setBook] = useState(null)
  const [index, setIndex] = useState(0)
  const [page, setPage] = useState(null)
  const [error, setError] = useState('')
  const busy = !page && !error

  useEffect(() => {
    let active = true
    async function open() {
      const [{ openVisio }, { convertVisioPage }] = await Promise.all([
        import('./visioPackage.js'),
        import('./visioPage.js'),
      ])
      if (!active) return
      const data = await openVisio(file)
      if (!data.pages.length) throw new Error('visioEmpty')
      if (active) setBook({ ...data, convertVisioPage })
    }
    open().catch((e) => {
      if (active) setError(failure(e))
    })
    return () => {
      active = false
    }
  }, [file])

  useEffect(() => {
    if (!book) return
    let active = true
    readPage(book, index).then(
      (value) => {
        if (active) setPage(value)
      },
      (e) => {
        if (active) setError(failure(e))
      },
    )
    return () => {
      active = false
    }
  }, [book, index])

  return (
    <Modal
      open
      persistent
      title={windowTitle(t('visioImport'))}
      maxWidth="diagram-dialog"
      onClose={onBack}
      footer={
        <>
          {replacing && page && <span className="visio-replace">{t('visioReplace')}</span>}
          <button
            type="button"
            className="btn-primary"
            disabled={!page}
            onClick={() => onAccept(page.model)}
          >
            {t('visioUse')}
          </button>
          <button type="button" className="btn-secondary" onClick={onBack}>
            {t('cancel')}
          </button>
        </>
      }
    >
      <div className="diagram-tools visio-review" aria-busy={busy}>
        <div className="diagram-bar">
          <span className="visio-file" title={file.name}>
            {file.name}
          </span>
          {book && (
            <label>
              {t('visioPage')}
              <select
                aria-label={t('visioPage')}
                value={index}
                onChange={(e) => {
                  const next = Number(e.target.value)
                  if (next === index) return
                  setPage(null)
                  setError('')
                  setIndex(next)
                }}
              >
                {book.pages.map(({ name }, i) => (
                  <option key={i} value={i}>
                    {i + 1} · {name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {busy && (
          <p role="status" className="visio-status">
            {t('visioOpening')}
          </p>
        )}
        {error && (
          <p role="alert" className="visio-status text-ui-err">
            {t(error)}
          </p>
        )}
        {page && <Drawing result={page} />}
      </div>
    </Modal>
  )
}
