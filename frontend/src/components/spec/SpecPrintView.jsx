// ============================================================================
//  SpecPrintView.jsx — Belge sayfasından "Yazdır / PDF olarak kaydet". Ekrandaki düzenleyici (rozetler,
//  menüler, paneller) yazdırılmaz: belgenin TEMİZ bir kopyası gövdeye eklenir ve yalnız o basılır.
//    - başlık bloğu: kod / belge no, ad, sürüm, yazdırma zamanı
//    - numaralı maddeler: bölüm numarası + başlık, gereksinim / test kodu + adı + zengin metin
//      (tablolar ve görseller okuma çizimiyle — RichContent; görseller yüklenince yazdırılır)
//    - gizlilik şeridi üstte ve altta. thead/tfoot tekrarı tarayıcıya bağlıdır.
//  Stil: styles/editor-plus.css (`html.ep-printing`). Yazdırma bitince (afterprint) `onDone`.
// ============================================================================
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLang } from '../../context/LanguageContext.jsx'
import { useDocumentWindow } from '../../context/DocumentWindow.jsx'
import { useRichProject } from '../../context/RichTextContext.js'
import { preparePrintContent, printImageJob } from './printImages.js'
import { HeadingDirectory } from './WritingLayout.jsx'
import Modal from '../common/Modal.jsx'
import RichContent from '../rich/RichContent.jsx'
import { clearanceDisplay, MIN_CLEARANCE_LEVEL } from '../../utils/clearance.js'
import { revisionText } from '../../utils/docRevision.js'
import { formatDateTime } from '../../utils/format.js'
import '../../styles/editor-plus.css'

const IMAGE_WAIT_MS = 2500
const POLL_MS = 100

/** Belgedeki en yüksek gizlilik seviyesi (belge, düğümler, maddeler). */
export function printClearance(doc, nodes) {
  let lvl = Number(doc?.clearanceLevel) || MIN_CLEARANCE_LEVEL
  for (const n of nodes || [])
    lvl = Math.max(
      lvl,
      Number(n.clearanceLevel) || 0,
      Number(n.requirement?.clearanceLevel) || 0,
      Number(n.testCase?.clearanceLevel) || 0,
    )
  return lvl
}

function Banner({ text }) {
  return (
    <div className="ep-print-banner" data-testid="print-banner">
      {text}
    </div>
  )
}

function PrintNode({ node, html, t }) {
  const depth = Math.min(Number(node.depth) || 0, 4)
  if (node.kind === 'heading') {
    const H = `h${Math.min(2 + depth, 6)}`
    return (
      <H className={`ep-print-h ep-print-h${depth}`}>
        {node.number && <span className="ep-print-num">{node.number}</span>}
        {node.heading}
      </H>
    )
  }
  if (node.kind === 'text' || node.kind === 'clause')
    return (
      <div className="ep-print-block">
        {node.clauseNo && <span className="ep-print-code">{node.clauseNo}</span>}
        <RichContent html={html || ''} plain glossary={false} />
      </div>
    )
  const row = node.kind === 'requirement' ? node.requirement : node.testCase
  if (!row) return null
  const steps = node.kind === 'testItem' ? row.steps || [] : []
  return (
    <div className="ep-print-block ep-print-item">
      <p className="ep-print-title">
        <span className="ep-print-code">{row.text_id}</span>
        {row.title}
      </p>
      <RichContent html={html || ''} plain glossary={false} />
      {steps.length > 0 && (
        <ol className="ep-print-steps">
          {steps.map((s, i) => (
            <li key={i}>
              {s.action}
              {s.expected ? ` — ${t('tv.step.expected')}: ${s.expected}` : ''}
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

export default function SpecPrintView({ doc, nodes, onDone, showToc = false }) {
  const { paused } = useDocumentWindow()
  const { t, lang } = useLang()
  const ref = useRef(null)
  const doneRef = useRef(onDone)
  const cancelRef = useRef(null)
  doneRef.current = onDone
  const projectId = useRichProject()
  const [attempt, setAttempt] = useState(0)
  const [failure, setFailure] = useState(null)
  const [loaded, setLoaded] = useState(0)
  const content = useMemo(() => preparePrintContent(nodes), [nodes])
  const level = printClearance(doc, nodes)
  // Türkçe büyük harf (i → İ) arayüz dilinin yerel ayarıyla.
  const banner = t('ep.print.banner', {
    level: clearanceDisplay(level, t).toLocaleUpperCase(lang === 'en' ? 'en-US' : 'tr-TR'),
  })
  const printedAt = useMemo(() => formatDateTime(new Date().toISOString()), [])

  useEffect(() => {
    if (paused) {
      doneRef.current?.()
      return
    }
    const root = document.documentElement
    const job = printImageJob(ref.current, content, projectId)
    let stop = false
    let timer
    let lastProgress = Date.now()
    let previous = 0
    const clean = () => {
      stop = true
      clearTimeout(timer)
      window.removeEventListener('afterprint', finish)
      root.classList.remove('ep-printing')
      job.stop()
    }
    const finish = () => {
      if (stop) return
      clean()
      doneRef.current?.()
    }
    cancelRef.current = () => {
      clean()
      doneRef.current?.()
    }
    const fail = (key) => {
      clean()
      setFailure(key)
    }
    const tick = () => {
      if (stop) return
      const status = job.status()
      if (status.error) return fail(status.error)
      if (status.loaded > previous) {
        previous = status.loaded
        lastProgress = Date.now()
        setLoaded(previous)
      }
      if (!status.ready) {
        if (Date.now() - lastProgress >= IMAGE_WAIT_MS) return fail('exportUx.printTimeout')
        timer = setTimeout(tick, POLL_MS)
        return
      }
      if (typeof window.print !== 'function') return fail('exportUx.printFailed')
      root.classList.add('ep-printing')
      window.addEventListener('afterprint', finish)
      try {
        window.print()
        if (!stop) timer = setTimeout(finish, 0)
      } catch {
        fail('exportUx.printFailed')
      }
    }
    setLoaded(0)
    setFailure(null)
    if (!content.error && !content.count && !content.references) root.classList.add('ep-printing')
    timer = setTimeout(tick, POLL_MS)
    return clean
  }, [attempt, content, projectId, paused])

  if (paused) return null
  return createPortal(
    <>
      {(failure || content.count > 0 || content.references) && (
        <Modal
          open
          persistent
          title={t('ep.print.action')}
          onClose={() => cancelRef.current?.()}
          maxWidth="max-w-lg"
          footer={
            <>
              {failure && !content.error && failure !== 'exportUx.printLimit' && (
                <button
                  type="button"
                  className="btn-primary"
                  data-testid="print-retry"
                  onClick={() => setAttempt((n) => n + 1)}
                >
                  {t('exportUx.retry')}
                </button>
              )}
              <button
                className="btn-secondary"
                type="button"
                data-testid="print-cancel"
                onClick={() => cancelRef.current?.()}
              >
                {t('chain.cmp.cancel')}
              </button>
            </>
          }
        >
          <p className="mb-2 text-sm">{t('exportUx.pdf')}</p>
          {failure ? (
            <p role="alert" className="text-sm font-semibold text-ui-err">
              {t(failure)}
            </p>
          ) : (
            <p role="status" className="text-sm text-ui-text-2">
              {t('exportUx.preparing', { loaded, count: content.count })}
            </p>
          )}
        </Modal>
      )}
      <div key={attempt} ref={ref} className="ep-print" data-testid="spec-print" aria-hidden="true">
        <table className="ep-print-frame">
          <thead>
            <tr>
              <td>
                <Banner text={banner} />
              </td>
            </tr>
          </thead>
          <tfoot>
            <tr>
              <td>
                <Banner text={banner} />
              </td>
            </tr>
          </tfoot>
          <tbody>
            <tr>
              <td>
                <header className="ep-print-head">
                  <p className="ep-print-code">
                    {[doc.documentNumber, doc.code].filter(Boolean).join(' · ')}
                  </p>
                  <h1>{doc.title}</h1>
                  <p className="ep-print-meta">{t('exportUx.printScope')}</p>
                  <p className="ep-print-meta">
                    {[revisionText(doc, t), t('ep.print.printed', { date: printedAt })]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </header>
                {!content.error && showToc && <HeadingDirectory nodes={nodes} print />}
                {!content.error &&
                  (nodes || []).map((n) => (
                    <PrintNode key={n.id} node={n} html={content.html.get(n.id)} t={t} />
                  ))}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </>,
    document.body,
  )
}
