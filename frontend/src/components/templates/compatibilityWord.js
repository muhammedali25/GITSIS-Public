import { exportDocumentWithProfile } from '../../services/templateService.js'
import { getWordCover, hasReportPeriod, resolveCover } from '../../services/wordCoverService.js'
import { saveBlob } from '../../utils/download.js'
import { emitNotice } from '../../utils/notify.js'
import { reviewWord } from './wordReview.jsx'

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

// Always re-read the binding, including on retry. A suggestion or an old
// unbound cover with a matching format is not proof that apply succeeded.
export async function downloadBoundWord(projectId, documentId, template, language, config, t) {
  const { signal } = config
  const view = await getWordCover(projectId, documentId, config)
  if (signal.aborted) return
  const cover = resolveCover(view, template)?.wordCover
  if (!template || view?.purposeKey !== template || !cover || cover.language !== language)
    throw Object.assign(new Error(), { code: 'TDK_SOURCE' })
  if (template === 'tdk38' && !hasReportPeriod(cover.details))
    throw Object.assign(new Error(), { code: 'WORD_COVER_PERIOD' })

  const file = await exportDocumentWithProfile(
    projectId,
    { documentId, format: 'docx', template },
    config,
  )
  if (signal.aborted) return
  const type = file.contentType || file.blob?.type
  const mime = type?.split(';')[0]
  const bundled =
    mime === 'application/zip' &&
    file.headers?.['x-document-bundle'] === 'appendices' &&
    file.filename?.endsWith('.zip')
  if (!file.blob?.size || (mime !== DOCX && !bundled) || file.templateSource !== template)
    throw Object.assign(new Error(), { code: 'TDK_SOURCE' })

  // The common review dialog handles partial/unknown reports and its own
  // explicitly accepted download. Never save a second copy in that case.
  if (!(await reviewWord(file, t, signal)) || signal.aborted) return
  saveBlob(file.blob, file.filename)
  emitNotice('tpl.export.done', 'success', {
    file: file.filename,
    template: t(`tpl.source.${template}`),
  })
}
