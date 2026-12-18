// ============================================================================
//  ExportModal.jsx  —  Izlenebilirlik disa aktarimi (Excel matris / detayli /
//  ReqIF). Ortak <Modal> uzerinde: ESC, odak tuzagi, aria; metinler i18n;
//  koyu tema; buyuk dosyalar icin uzun zaman asimi; sunucu hata govdesi (blob
//  icindeki JSON) okunup kullaniciya gosterilir.
// ============================================================================
import { useEffect, useRef, useState } from 'react'
import { IconDownload, IconLoader } from '../common/Icons.jsx'
import Modal from '../common/Modal.jsx'
import { http } from '../../services/apiClient.js'
import { useLang } from '../../context/LanguageContext.jsx'

/** Blob govdeli hata yanitindan {error} mesajini okur (yoksa null). */
export async function readBlobError(data) {
  try {
    if (data instanceof Blob) {
      const j = JSON.parse(await data.text())
      return j?.error || null
    }
  } catch {
    /* JSON degil */
  }
  return null
}

const FORMATS = [
  { value: 'matrix', title: 'exp.fmt.matrix', desc: 'exp.fmt.matrixDesc' },
  { value: 'detailed', title: 'exp.fmt.detailed', desc: 'exp.fmt.detailedDesc' },
  { value: 'reqif', title: 'exp.fmt.reqif', desc: 'exp.fmt.reqifDesc' },
]

export function ExportModal({ isOpen, onClose, projectId }) {
  const { t } = useLang()
  const [isLoading, setIsLoading] = useState(false)
  const [exportFormat, setExportFormat] = useState('matrix')
  const [reqifFileFormat, setReqifFileFormat] = useState('reqif')
  const [error, setError] = useState(null)
  const [success, setSuccess] = useState(false)
  const closeTimer = useRef(null)

  useEffect(() => () => clearTimeout(closeTimer.current), [])

  const handleExport = async () => {
    setIsLoading(true)
    setError(null)
    setSuccess(false)

    try {
      let endpoint
      let defaultFilename
      if (exportFormat === 'reqif') {
        const params = new URLSearchParams()
        params.set('format', reqifFileFormat)
        endpoint = `/projects/${projectId}/traceability/export/reqif?${params.toString()}`
        defaultFilename = `Gitsis_Export.${reqifFileFormat}`
      } else {
        endpoint =
          exportFormat === 'matrix'
            ? `/projects/${projectId}/traceability/export/matrix`
            : `/projects/${projectId}/traceability/export/detailed`
        defaultFilename = `Traceability_${new Date().getTime()}.xlsx`
      }

      const response = await http.get(endpoint, {
        responseType: 'blob',
        // Buyuk projelerde disa aktarim varsayilan 20 sn'yi asabilir.
        timeout: 120000,
        validateStatus: (status) => status >= 200 && status < 300,
      })

      const blob = response.data
      const url = window.URL.createObjectURL(blob)

      const contentDisposition = response.headers['content-disposition']
      let filename = defaultFilename
      if (contentDisposition) {
        const match = contentDisposition.match(/filename="([^"]+)"/)
        if (match) filename = match[1]
      }

      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      window.URL.revokeObjectURL(url)
      document.body.removeChild(a)

      setSuccess(true)
      closeTimer.current = setTimeout(() => {
        onClose()
      }, 2000)
    } catch (err) {
      console.error('Export hatası:', err)
      const status = err?.response?.status
      const serverMsg = await readBlobError(err?.response?.data)
      let msg
      if (status === 413) msg = t('exp.errTooLarge')
      else if (status === 408 || status === 504 || err?.code === 'ECONNABORTED')
        msg = t('exp.errTimeout')
      else
        msg =
          serverMsg ||
          (err?.response?.data instanceof Blob ? t('exp.errFailed') : err?.message) ||
          t('exp.errUnknown')
      setError(msg)
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <Modal
      open={Boolean(isOpen)}
      onClose={isLoading ? () => {} : onClose}
      title={t('exp.title')}
      maxWidth="max-w-md"
      footer={
        <>
          <button
            type="button"
            onClick={handleExport}
            disabled={isLoading}
            data-testid="export-run"
            className="btn-primary flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {isLoading ? (
              <>
                <IconLoader size={18} className="animate-spin" />
                {t('exp.running')}
              </>
            ) : (
              <>
                <IconDownload size={18} />
                {t('exp.run')}
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            disabled={isLoading}
            className="btn-secondary disabled:opacity-50"
          >
            {t('common.cancel')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <fieldset>
          <legend className="mb-3 block text-sm font-medium text-slate-700 dark:text-slate-200">
            {t('exp.format')}
          </legend>
          <div className="space-y-2">
            {FORMATS.map((f) => (
              <label
                key={f.value}
                className={
                  'flex cursor-pointer items-center rounded-lg border p-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 ' +
                  (exportFormat === f.value
                    ? 'border-brand-500'
                    : 'border-slate-200 dark:border-slate-700')
                }
              >
                <input
                  type="radio"
                  name="format"
                  value={f.value}
                  checked={exportFormat === f.value}
                  onChange={(e) => setExportFormat(e.target.value)}
                  className="h-4 w-4"
                />
                <span className="ml-3">
                  <span className="font-medium text-slate-800 dark:text-slate-100">
                    {t(f.title)}
                  </span>
                  <span className="block text-xs text-slate-500 dark:text-slate-400">
                    {t(f.desc)}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {exportFormat === 'reqif' && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="exp-file-format" className="label">
                {t('exp.fileFormat')}
              </label>
              <select
                id="exp-file-format"
                value={reqifFileFormat}
                onChange={(e) => setReqifFileFormat(e.target.value)}
                className="input"
              >
                <option value="reqif">{t('exp.fileReqif')}</option>
                <option value="reqifz">{t('exp.fileReqifz')}</option>
              </select>
            </div>
          </div>
        )}

        <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 dark:border-blue-900/50 dark:bg-blue-950/30">
          <p className="text-sm text-blue-800 dark:text-blue-200">
            <strong>{t('exp.tip')}</strong>{' '}
            {exportFormat === 'reqif' ? t('exp.tipReqif') : t('exp.tipExcel')}
          </p>
        </div>

        {error && (
          <div
            role="alert"
            data-testid="export-error"
            className="rounded-lg border border-red-200 bg-red-50 p-3 dark:border-rose-900/50 dark:bg-rose-950/30"
          >
            <p className="text-sm text-red-800 dark:text-rose-200">{error}</p>
          </div>
        )}

        {success && (
          <div
            role="status"
            className="rounded-lg border border-green-200 bg-green-50 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/30"
          >
            <p className="text-sm text-green-800 dark:text-emerald-200">{t('exp.success')}</p>
          </div>
        )}
      </div>
    </Modal>
  )
}
