import { useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { getWordCover, resolveCover } from '../../services/wordCoverService.js'
import { nativeDocumentFormat } from '../../utils/documentView.js'
import {
  canDownloadDocument,
  downloadBlockReason,
  downloadBlockText,
} from '../../utils/documentOwnership.js'
import { emitNotice } from '../../utils/notify.js'
import { savePdf, useExportAccess } from '../templates/ExportChoices.jsx'

/**
 * Dokümanın "PDF olarak kaydet" işi. Çıktı menüsü ve Ctrl+P aynı işi çağırır.
 * PDF hizmeti kapalıysa, dokümanı indirebilen kişide yazdırma görünümü açılır (`print`).
 */
export default function usePdfOutput({ projectId, doc, officeAvailable, onPrint }) {
  const { t, lang } = useLang()
  const auth = useSafeAuth()
  const { denied } = useExportAccess()
  const [down, setDown] = useState(false)
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const native = nativeDocumentFormat(doc)
  const free = Boolean(native) || doc?.type?.authoringPurpose === 'text'
  const off = down || officeAvailable === false
  const block =
    denied && !native
      ? { key: 'exportUx.denied' }
      : downloadBlockReason(doc, projectId, auth, 'pdf')
  const print = Boolean(off && !free && onPrint && canDownloadDocument(doc, projectId, auth))
  const reason = block ? downloadBlockText(t, block) : off && !print ? t('exportUx.pdfOff') : ''
  const say = (text) => text && emitNotice('toast.raw', 'info', { text })
  const run = async () => {
    if (running.current) return
    if (block || reason) return say(reason)
    if (print) return onPrint()
    running.current = true
    setBusy(true)
    try {
      const opts = { documentId: doc.id }
      if (native) opts.overrides = { lang }
      else if (!free) {
        // Word ile aynı kurumsal şablon kullanılır.
        const cover = resolveCover(
          await getWordCover(projectId, doc.id).catch(() => null),
          doc.purposeKey,
        )
        const template = cover?.wordCover?.format
        if (!cover || (template && !cover.formats.includes(template)))
          return say(t('exportUx.coverFailed'))
        if (template) opts.template = template
      }
      if ((await savePdf(projectId, opts, t)).off) setDown(true)
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  return { blocked: Boolean(block), off, print, reason, busy, run }
}
