// ============================================================================
//  DocExcelDialog.jsx — Dokümanın Excel tablosu inmeden önce satır sayısı, içerik ve sütun seçimi.
//  Sayıları ve sütunları sunucu verir. Kod ve metin sütunu her dosyada vardır.
// ============================================================================
import { useEffect, useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLang } from '../../context/LanguageContext.jsx'
import { get } from '../../services/apiClient.js'
import { clearanceDisplay, isValidClearanceLevel } from '../../utils/clearance.js'
import { documentFileName } from '../../utils/documentView.js'
import { saveBlob } from '../../utils/download.js'
import { emitNotice } from '../../utils/notify.js'
import Modal from '../common/Modal.jsx'
import { exportFailureText, exportPath, fetchExport } from '../templates/ExportChoices.jsx'
import useTransferProgress from '../../hooks/useTransferProgress.js'
import { Button } from '../ui/index.js'

const FIXED = ['id', 'text']
const count = (n) => (Number.isSafeInteger(n) && n > 0 ? n : 0)

export default function DocExcelDialog({ open, ...props }) {
  if (!open || !props.projectId || !props.doc?.id) return null
  return createPortal(
    <ExcelOptions key={`${props.projectId} ${props.doc.id}`} {...props} />,
    document.body,
  )
}

function ExcelOptions({ projectId, doc, onClose }) {
  const { t, lang } = useLang()
  const reasonId = useId()
  // null: kullanıcı seçmedi. Tabloya girecek satır yoksa içerik kendiliğinden eklenir.
  const [chosen, setChosen] = useState(null)
  const [info, setInfo] = useState(null)
  const [failed, setFailed] = useState(null)
  const [retry, setRetry] = useState(0)
  const [hidden, setHidden] = useState([])
  const [busy, setBusy] = useState(false)
  const transfer = useTransferProgress()

  const rows = count(info?.requirements) + count(info?.tests)
  const contentRows = count(info?.contentRows)
  const content = chosen ?? Boolean(info && !rows && contentRows)
  const request = { documentId: doc.id, format: 'xlsx', overrides: { lang } }
  const path = `${exportPath(projectId, request, { content })}&inspect=rows`

  useEffect(() => {
    let off = false
    setFailed(null)
    get(path)
      .then((data) => {
        if (!off) setInfo({ ...data, path })
      })
      .catch((err) => {
        if (!off) setFailed(err)
      })
    return () => {
      off = true
    }
  }, [path, retry])

  // Derece seçime göre değişir. Eski seçimin yanıtı yeni seçimde kullanılmaz.
  const loading = !failed && info?.path !== path
  const total = rows + (content ? contentRows : 0)
  const reason = loading || failed || total ? null : t(contentRows ? 'xls.none' : 'xls.empty')
  const columns = Array.isArray(info?.columns) ? info.columns : []

  const run = async () => {
    setBusy(true)
    try {
      const picked = columns.map((c) => c.key).filter((key) => !hidden.includes(key))
      const { blob, filename } = await fetchExport(
        projectId,
        hidden.length
          ? { ...request, overrides: { ...request.overrides, columns: picked } }
          : request,
        { content, name: documentFileName(doc, 'xlsx'), onDownloadProgress: transfer.begin() },
      )
      saveBlob(blob, filename)
      emitNotice('spec.export.xlsxDone', 'success', { file: filename })
      onClose()
    } catch (err) {
      emitNotice('toast.raw', 'error', { text: exportFailureText(err, t, 'xlsx') })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={busy ? undefined : onClose}
      maxWidth="max-w-md"
      title={t('xls.title')}
      footer={
        <>
          <Button
            variant="primary"
            loading={busy}
            progress={transfer.progress}
            disabled={loading || Boolean(failed) || !total}
            aria-describedby={reason ? reasonId : undefined}
            onClick={run}
            data-testid="xls-run"
          >
            {t('xls.run')}
          </Button>
          <Button disabled={busy} onClick={onClose}>
            {t('chain.cmp.cancel')}
          </Button>
        </>
      }
    >
      <fieldset disabled={busy} className="min-w-0 space-y-3 text-[13px]" data-testid="xls-dialog">
        <p className="font-semibold text-ui-text">
          {[doc.code, doc.title].filter(Boolean).join(' · ')}
        </p>
        {failed ? (
          <div role="alert" className="flex items-center gap-3 text-ui-err">
            {t('xls.failed')}
            <Button size="sm" onClick={() => setRetry(retry + 1)}>
              {t('exportUx.retry')}
            </Button>
          </div>
        ) : (
          <p id={reasonId} role="status" data-testid="xls-rows">
            {loading ? t('xls.loading') : reason || t('xls.rows', { n: total })}
          </p>
        )}
        {!loading && !failed && total > 0 && isValidClearanceLevel(info.marking) && (
          <p className="text-xs text-ui-text-2" data-testid="xls-marking">
            {t('exportUx.markingLevel', { level: clearanceDisplay(info.marking, t) })}
          </p>
        )}
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={content}
            disabled={!info || !contentRows}
            onChange={(e) => setChosen(e.target.checked)}
            data-testid="xls-content"
          />
          {t('xls.content')}
        </label>
        {columns.length > 0 && (
          <details className="rounded-lg border border-ui-line px-3 py-2" data-testid="xls-columns">
            <summary className="ui-focus cursor-pointer rounded font-semibold text-ui-text">
              {t('xls.columns')}
            </summary>
            <div className="mt-2 grid gap-1 sm:grid-cols-2">
              {columns.map(({ key, label }) => (
                <label key={key} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={!hidden.includes(key)}
                    disabled={FIXED.includes(key)}
                    title={FIXED.includes(key) ? t('xls.fixed') : undefined}
                    onChange={(e) =>
                      setHidden((old) =>
                        e.target.checked ? old.filter((k) => k !== key) : [...old, key],
                      )
                    }
                    data-testid={`xls-column-${key}`}
                  />
                  {label}
                </label>
              ))}
            </div>
          </details>
        )}
      </fieldset>
    </Modal>
  )
}
