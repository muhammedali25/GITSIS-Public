// ============================================================================
//  exportRun.js — Belge çıktısını çalıştırır: şablon + profil (13 §3), HTML yeni sekmede, DOCX, XLSX ve PDF indirilir.
//  Başarıda hangi şablonun kullanıldığı (`X-Template-Source`) bildirimle gösterilir; hata bildirimi
//  kodludur (INVALID_PROFILE, ...). Sekme tıklama sırasında (await'ten ÖNCE) açılır.
// ============================================================================
import { saveBlob } from '../../utils/download.js'
import { emitNotice } from '../../utils/notify.js'
import { exportErrorKey, withNoScriptCsp } from '../../utils/documentView.js'
import { exportDocumentWithProfile } from '../../services/templateService.js'
import { TPL_ERROR_CODES } from '../../utils/templateUtils.js'
import { reviewWord } from './wordReview.jsx'
import { exportedTemplateLabel, exportedVersion } from './exportTemplate.js'

const ERROR_KEYS = {
  TDK_SOURCE: 'tpl.err.TDK_SOURCE',
  EXPORT_SOURCE_CHANGED: 'exportUx.sourceChanged',
  QDMS_FILE_MISMATCH: 'exportUx.fileMismatch',
}

/** Hata -> kısa kullanıcı metni (kodluysa şablon/profil metni, değilse çıktı hata anahtarı). */
export function exportErrorText(err, t) {
  if (Object.hasOwn(ERROR_KEYS, err?.code ?? '')) return t(ERROR_KEYS[err.code])
  if (err?.code && TPL_ERROR_CODES.includes(err.code)) return t(`tpl.err.${err.code}`)
  if (err?.status === 400 && err?.message) return err.message
  return t(exportErrorKey(err))
}

/**
 * @param opts { projectId, documentId?, baselineId?, format, overrides?, template?, profile?, nativeSpreadsheet? }
 * @returns {Promise<{ filename, templateSource, templateVersion } | null>} Hata veya incelemede seçenekleri açık tutar.
 */
export async function runDocumentExport(
  { projectId, nativeSpreadsheet, ...rest },
  t,
  review,
  onDownloadProgress,
) {
  const html = rest.format === 'html'
  const win = html ? window.open('', '_blank') : null
  try {
    const r = onDownloadProgress
      ? await exportDocumentWithProfile(projectId, rest, { onDownloadProgress })
      : await exportDocumentWithProfile(projectId, rest)
    if (html) {
      const text = withNoScriptCsp(await r.blob.text())
      const out = new Blob([text], { type: 'text/html;charset=utf-8' })
      if (win) {
        const url = URL.createObjectURL(out)
        win.location.href = url
        setTimeout(() => URL.revokeObjectURL(url), 120000)
      } else {
        saveBlob(out, r.filename)
        emitNotice('docView.export.popupBlocked', 'info')
      }
    } else if (rest.format === 'pdf') {
      saveBlob(r.blob, r.filename)
      emitNotice('spec.export.pdfDone', 'success', { file: r.filename })
    } else if (rest.format === 'xlsx') {
      saveBlob(r.blob, r.filename)
      const key = nativeSpreadsheet
        ? 'exportUx.spreadsheetDone'
        : rest.template === 'tdk14b'
          ? 'tpl.export.tdk14bMatrixDone'
          : 'spec.export.xlsxDone'
      emitNotice(key, 'success', { file: r.filename })
    } else {
      if (!(await reviewWord(r, t, undefined, review))) return null
      saveBlob(r.blob, r.filename)
      emitNotice('tpl.export.done', 'success', {
        file: r.filename,
        template: exportedTemplateLabel(r, t),
      })
    }
    return {
      filename: r.filename,
      templateSource: r.templateSource,
      templateVersion: exportedVersion(r),
    }
  } catch (err) {
    win?.close()
    emitNotice('toast.raw', 'error', { text: exportErrorText(err, t) })
    return null
  }
}
