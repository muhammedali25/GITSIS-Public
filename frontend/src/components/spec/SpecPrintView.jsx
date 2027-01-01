// ============================================================================
//  SpecPrintView.jsx — Belge sayfasından "Yazdır / PDF olarak kaydet". Ekrandaki düzenleyici (rozetler,
//  menüler, paneller) yazdırılmaz: belgenin TEMİZ bir kopyası gövdeye eklenir ve yalnız o basılır.
//    - başlık bloğu: kod / belge no, ad, sürüm, yazdırma zamanı
//    - numaralı maddeler: bölüm numarası + başlık, gereksinim / test kodu + adı + zengin metin
//      (tablolar ve görseller okuma çizimiyle — RichContent; görseller yüklenince yazdırılır)
//    - gizlilik şeridi üstte ve altta. thead/tfoot tekrarı tarayıcıya bağlıdır.
//    - basılacak dereceyi sunucu hesaplar ve yazdırmayı kaydeder. Geçerli yanıt gelmeden yazdırılmaz.
//  Stil: styles/editor-plus.css (`html.ep-printing`). Yazdırma bitince (afterprint) `onDone`.
// ============================================================================
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { windowTitle } from '../../utils/uiHeading.js'
import ReferenceList, { referenceHeading } from './writing/ReferenceList.jsx'
import DocumentAppendices, { appendixHeading } from './writing/DocumentAppendices.jsx'
import { createPortal } from 'react-dom'
import { useLang } from '../../context/LanguageContext.jsx'
import { useDocumentWindow } from '../../context/DocumentWindow.jsx'
import { useRichProject } from '../../context/RichTextContext.js'
import { preparePrintContent, printImageJob } from './printImages.js'
import { attachStepFields } from './tadSteps.js'
import { TadText } from './TadText.jsx'
import { isTadRich, tadHtml } from './tadText.js'
import { HeadingDirectory } from './WritingLayout.jsx'
import Modal from '../common/Modal.jsx'
import RichContent from '../rich/RichContent.jsx'
import { useExportAccess } from '../templates/ExportChoices.jsx'
import { post } from '../../services/apiClient.js'
import {
  clearanceDisplay,
  isValidClearanceLevel,
  MIN_CLEARANCE_LEVEL,
} from '../../utils/clearance.js'
import { revisionText } from '../../utils/docRevision.js'
import { formatDocumentDateTime, stripHtml } from '../../utils/format.js'
import { titleRepeatsText } from '../../../../backend/src/itemTitle.js'
import '../../styles/editor-plus.css'
import '../../styles/print-guard.css'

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

// Include the exact TAD fields being printed in the same image budget and
// authenticated image job as the description. No duplicate image fetches.
export function prepareTadPrint(nodes, directory) {
  const parts = [...(nodes || [])]
  for (const node of nodes || []) {
    if (node.kind !== 'testItem' || !node.testCase) continue
    const row = node.testCase
    const add = (key, value) => {
      if (isTadRich(value))
        parts.push({ id: node.id + '/tad/' + key, kind: 'text', body: tadHtml(value) })
    }
    for (const { key } of directory?.cases.get(node.id)?.children || [])
      add(key, key === 'preconditions' ? row.preconditions : row.attributes?.[key])
    row.steps?.forEach((step, i) => {
      add('action/' + i, step.action)
      add('expected/' + i, step.expected)
    })
  }
  return preparePrintContent(parts)
}

export function DocumentReadingNode({ node, html, t, sections, printHtml }) {
  const depth = Math.min(Number(node.depth) || 0, 4)
  if (node.kind === 'heading') {
    const H = `h${Math.min(2 + depth, 6)}`
    return (
      <H className={`ep-print-h ep-print-h${depth}`}>
        {node.number && <span className="ep-print-num">{node.number}</span>}
        <span data-anchor-field="heading">{node.heading}</span>
      </H>
    )
  }
  if (node.kind === 'text' || node.kind === 'clause')
    return (
      <div className="ep-print-block">
        {node.attributes?.sourceRemoved && (
          <p>
            <em>{t('spec.src.leftover.print')}</em>
          </p>
        )}
        {node.clauseNo && <span className="ep-print-code">{node.clauseNo}</span>}
        <div data-anchor-field="body">
          <RichContent html={html || ''} plain glossary={false} />
        </div>
      </div>
    )
  const row = node.kind === 'requirement' ? node.requirement : node.testCase
  if (!row) return null
  const steps = node.kind === 'testItem' ? row.steps || [] : []
  const field = (key, value) => {
    const prepared = printHtml?.get(node.id + '/tad/' + key)
    return prepared === undefined ? (
      <TadText value={value} />
    ) : (
      <RichContent html={prepared} plain glossary={false} />
    )
  }
  const stepText = (step, i) => (
    <>
      {field('action/' + i, step.action)}
      {step.expected && (
        <>
          {' — '}
          {t('tv.step.expected')}: {field('expected/' + i, step.expected)}
        </>
      )}
    </>
  )
  if (sections) {
    const items = attachStepFields(steps, row.attributes)
    return (
      <>
        <DocumentReadingNode node={sections.item} t={t} />
        <span className="ep-print-code">{row.text_id}</span>
        <RichContent html={html || ''} plain glossary={false} />
        {sections.children.map((section) => {
          const { key } = section
          const text = key === 'preconditions' ? row.preconditions : row.attributes?.[key]
          return (
            <Fragment key={key}>
              <DocumentReadingNode node={section} t={t} />
              {text && field(key, text)}
              {key === 'tad_refs' && row.attributes?.tad_addressed && (
                <p className="whitespace-pre-wrap">{row.attributes.tad_addressed}</p>
              )}
              {key === 'tad_procedure' && items.length > 0 && (
                <ol className="ep-print-steps">
                  {items.map((step, i) => (
                    <li key={i}>
                      {stepText(step, i)}
                      {step.tad_steprefs && ' · ' + step.tad_steprefs}
                    </li>
                  ))}
                </ol>
              )}
            </Fragment>
          )
        })}
      </>
    )
  }
  return (
    <div className="ep-print-block ep-print-item">
      <p className="ep-print-title">
        <span className="ep-print-code">{row.text_id}</span>
        {!titleRepeatsText(row.title, stripHtml(row.description)) && (
          <span data-anchor-field="title">{row.title}</span>
        )}
      </p>
      <div data-anchor-field="description">
        <RichContent html={html || ''} plain glossary={false} />
      </div>
      {steps.length > 0 && (
        <ol className="ep-print-steps">
          {steps.map((s, i) => (
            <li key={i}>{stepText(s, i)}</li>
          ))}
        </ol>
      )}
    </div>
  )
}

export default function SpecPrintView({
  doc,
  nodes,
  directory,
  traceMatrix,
  traceHeading,
  onDone,
}) {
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
  // Sunucunun damgası: { level, text }. Proje yoksa (yalıtılmış bileşen) istek yapılmaz.
  const [stamp, setStamp] = useState(null)
  const [asking, setAsking] = useState(false)
  const { testsDenied } = useExportAccess()
  const content = useMemo(() => prepareTadPrint(nodes, directory), [nodes, directory])
  const level = printClearance(doc, nodes)
  const referenceId = referenceHeading(doc, nodes)
  const appendixId = appendixHeading(nodes)
  // Türkçe büyük harf (i → İ) arayüz dilinin yerel ayarıyla.
  // İki dereceden yükseği basılır.
  const banner =
    stamp?.level >= level
      ? stamp.text
      : t('ep.print.banner', {
          level: clearanceDisplay(level, t).toLocaleUpperCase(lang === 'en' ? 'en-US' : 'tr-TR'),
        })
  const printedAt = useMemo(() => formatDocumentDateTime(new Date().toISOString()), [])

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
    let marked = !projectId
    const askMark = async () => {
      try {
        if (!doc?.id) throw new Error('document')
        const mark = await post(
          `/projects/${encodeURIComponent(projectId)}/export/document/print`,
          {
            documentId: doc.id,
            include: testsDenied ? 'links' : 'tests,links',
            lang,
          },
        )
        if (stop) return
        if (!isValidClearanceLevel(mark?.marking) || !mark.markText) throw new Error('marking')
        marked = true
        setStamp({ level: Number(mark.marking), text: String(mark.markText) })
        setAsking(false)
        // Damga çizildikten sonra yazdırılır.
        timer = setTimeout(tick, POLL_MS)
      } catch {
        if (!stop) fail('exportUx.markingFailed')
      }
    }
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
      setAsking(false)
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
      // Görseller hazır olmadan sorulmaz: basılmayan doküman yazdırıldı diye kaydedilmesin.
      if (!marked) {
        setAsking(true)
        askMark()
        return
      }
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
    setStamp(null)
    setAsking(false)
    if (marked && !content.error && !content.count && !content.references)
      root.classList.add('ep-printing')
    timer = setTimeout(tick, POLL_MS)
    return clean
  }, [attempt, content, projectId, paused, doc?.id, lang, testsDenied])

  if (paused) return null
  return createPortal(
    <>
      {(failure || asking || content.count > 0 || content.references) && (
        <Modal
          open
          persistent
          keepOpen={!failure && !asking}
          title={windowTitle(t('ep.print.action'))}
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
              {asking
                ? t('exportUx.markingAsk')
                : t('exportUx.preparing', { loaded, count: content.count })}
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
                {!content.error && <HeadingDirectory nodes={directory?.rows ?? nodes} print />}
                {!content.error &&
                  (nodes || []).map((n) => (
                    <Fragment key={n.id}>
                      <DocumentReadingNode
                        node={n}
                        html={content.html.get(n.id)}
                        printHtml={content.html}
                        t={t}
                        sections={directory?.cases.get(n.id)}
                      />
                      {referenceId === n.id && <ReferenceList rows={doc.linkedReferences} />}
                      {traceHeading === n.id && traceMatrix}
                      {appendixId === n.id && <DocumentAppendices rows={doc.linkedReferences} />}
                    </Fragment>
                  ))}
                {!content.error && !referenceId && <ReferenceList rows={doc.linkedReferences} />}
                {!content.error && !traceHeading && traceMatrix}
                {!content.error && !appendixId && (
                  <DocumentAppendices rows={doc.linkedReferences} standalone />
                )}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </>,
    document.body,
  )
}
