import HeadingHelp from '../components/common/HeadingHelp.jsx'
// frontend/src/pages/TraceabilityImportPage.jsx
import { useRef, useState } from 'react'
import FileField from '../components/common/FileField.jsx'
import { useProject } from '../context/ProjectContext.jsx'
import { useApp } from '../context/AppContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import { upload } from '../services/apiClient'
import { importReqIF } from '../services/dataService'
import { useSafeAuth } from '../hooks/useSafeAuth.js'
import useDataModel from '../hooks/useDataModel.js'
import { takeHandedFile } from '../utils/importHandoff.js'
import ImportFlowBar from '../components/importHub/ImportFlowBar.jsx'
import ReqifSummary, { reqifMessage } from '../components/doors/ReqifSummary.jsx'

const REQIF_EXTENSIONS = ['.reqif', '.reqifz', '.xml']
const EXCEL_EXTENSIONS = ['.xlsx']

function isReqifFile(fileName) {
  return REQIF_EXTENSIONS.some((ext) => fileName.endsWith(ext))
}
function isExcelFile(fileName) {
  return EXCEL_EXTENSIONS.some((ext) => fileName.endsWith(ext))
}

/** Sunucu hatasi -> yerel mesaj (413 boyut, 408/504 sure, ag hatasi). */
export function importErrorMessage(err, t) {
  const st = err?.status ?? err?.response?.status
  if (st === 413) return t('timp.errSize')
  if (st === 408 || st === 504 || err?.code === 'ECONNABORTED') return t('timp.errTimeout')
  // apiClient.toError gövdeyi err.data'ya koyar; ham axios hatası için response.data da okunur.
  return err?.data?.error || err?.response?.data?.error || err?.message || t('timp.errNetwork')
}

/** Satır hataları (ör. INVALID_IMPORT_ROWS → details[]); yoksa boş dizi. */
export function importErrorDetails(err) {
  const d = err?.data?.details ?? err?.response?.data?.details
  return Array.isArray(d) ? d.map(String) : []
}

const NO_LOCKED = { count: 0, items: [] }
const lockedLabel = (it) =>
  it?.text_id || it?.externalId || [it?.requirement, it?.test].filter(Boolean).join(' → ')

export function TraceabilityImportPage() {
  const { activeProjectId } = useProject()
  return <ImportForm key={activeProjectId} activeProjectId={activeProjectId} />
}

function ImportForm({ activeProjectId }) {
  const { model } = useDataModel()
  const { refresh } = useApp()
  const { t, lang } = useLang()
  const [preview, setPreview] = useState(null)
  const [summary, setSummary] = useState(null)
  const [previewRequired, setPreviewRequired] = useState(false)
  const fileInputRef = useRef(null)
  // İçe aktar merkezinden devredilen dosya hazır gelir (tek seferlik).
  const [file, setFile] = useState(() => takeHandedFile('traceability'))
  const { can } = useSafeAuth()
  const importType = model.authoringType('requirement', can)
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState(null)
  const [warnings, setWarnings] = useState([])
  // 13 §14.1: kilitli / değişiklik talebi gereken kayıtlar güncellenmez; sayı ve liste (≤100).
  const [blocked, setBlocked] = useState({ count: 0, items: [] })
  // Reddedilen kayıtlar (errors[]) ve kilitli olduğu için atlananlar (skippedLocked[Items]).
  const [rowErrors, setRowErrors] = useState([])
  const [locked, setLocked] = useState(NO_LOCKED)
  // U33: Kesinleştirme hemen yazar ve numaraları emekliye ayırabilir;
  // kullanıcı bunu onaylamadan düğme açılmaz (yeni dosya seçilince onay sıfırlanır).
  const [agreed, setAgreed] = useState(false)

  const resetResult = () => {
    setSummary(null)
    setMessage(null)
    setWarnings([])
    setBlocked({ count: 0, items: [] })
    setRowErrors([])
    setLocked(NO_LOCKED)
  }
  const takeLocked = (result) => ({
    count: Number(result?.skippedLocked) || 0,
    items: Array.isArray(result?.skippedLockedItems) ? result.skippedLockedItems : [],
  })

  const fileName = file ? file.name.toLowerCase() : ''
  const needsAgree = isReqifFile(fileName)

  const handleFileChange = (e) => {
    if (loading) return
    if (e.target.files && e.target.files[0]) {
      setFile(e.target.files[0])
      setPreview(null)
      setPreviewRequired(false)
      setAgreed(false)
      resetResult()
    }
  }

  const handleUpload = async (previewOnly = false) => {
    if (needsAgree && !importType) return
    if (loading || (!previewOnly && needsAgree && (!agreed || (previewRequired && !preview))))
      return
    if (!file) return setMessage({ type: 'error', text: t('timp.errNoFile') })
    if (!activeProjectId) return setMessage({ type: 'error', text: t('timp.errNoProject') })

    setLoading(true)
    resetResult()

    try {
      if (isReqifFile(fileName)) {
        // .reqif / .reqifz (ZIP) / .xml — ikili guvenli multipart yukleme;
        // sikistirilmis .reqifz backend'de imza (magic bytes) ile taninir.
        let result
        if (previewOnly || preview) {
          const body = new FormData()
          body.append('file', file)
          body.append('importType', importType)
          if (previewOnly) {
            setPreviewRequired(true)
            setPreview(null)
            setAgreed(false)
          } else body.append('fingerprint', preview.fingerprint)
          const url = `/projects/${activeProjectId}/traceability/import/reqif`
          result = await upload(previewOnly ? url + '/preview' : url, body, { timeout: 120000 })
          if (previewOnly) {
            if (!result?.fingerprint) throw new Error(t('timp.errNetwork'))
            setPreview(result)
            setWarnings(result.warnings || [])
            setRowErrors(result.errors || [])
            return
          }
        } else result = await importReqIF(activeProjectId, file, importType)

        const stats = result?.stats || {}
        setSummary({
          ...stats,
          ...stats.media,
          parserWarnings: result?.parserWarnings || [],
          warningCount:
            (stats.warningCount || 0) +
            Object.values(result?.parserWarningCounts || {}).reduce((sum, n) => sum + n, 0),
        })
        const created = stats.importedRequirements ?? 0
        const updated = stats.changedRequirements ?? stats.updatedRequirements ?? 0
        const changedTests = stats.changedTestCases ?? stats.updatedTestCases ?? 0
        const retired = stats.retiredRequirements ?? 0
        const linkCount = stats.importedLinks ?? 0
        const skippedLinks = stats.skippedLinks ?? 0

        const parts = [t('timp.partNew', { n: created })]
        if (updated > 0) parts.push(t('timp.partUpdated', { n: updated }))
        if (stats.unchanged)
          parts.push(
            lang === 'en' ? `${stats.unchanged} unchanged` : `${stats.unchanged} değişmedi`,
          )
        if (stats.importedTestCases || changedTests) {
          parts.push(
            lang === 'en'
              ? `${stats.importedTestCases || 0} new tests, ${changedTests} updated tests`
              : `${stats.importedTestCases || 0} yeni test, ${changedTests} güncellenen test`,
          )
        }
        // Kaynak sistemde (DOORS/ReqIF) silinmis olarak isaretlenmis nesneler
        // gorunur bir kayit olarak eklenmez; sadece numaralari (text_id)
        // Gitsis'te gercekten silinmis bir gereksinim gibi emekliye ayrilir.
        if (retired > 0) parts.push(t('timp.partRetired', { n: retired }))
        parts.push(t('timp.partLinks', { n: linkCount }))
        if (skippedLinks > 0) parts.push(t('timp.partSkipped', { n: skippedLinks }))
        const errs = Array.isArray(result?.errors) ? result.errors.map(String) : []
        const lk = takeLocked(result)
        if (lk.count > 0) parts.push(t('tur2.timp.partLocked', { n: lk.count }))
        if (errs.length > 0) parts.push(t('tur2.timp.partRejected', { n: errs.length }))
        // Sunucu "partial" der; eski yanıtlar için atlanan / reddedilen sayısından da çıkarılır.
        const partial =
          result?.partial === true ||
          skippedLinks > 0 ||
          stats.skippedEmpty > 0 ||
          stats.skippedLockedLinks > 0 ||
          result?.parserWarnings?.length > 0 ||
          errs.length > 0 ||
          lk.count > 0 ||
          Number(result?.skippedBlocked) > 0

        setMessage({
          type: partial ? 'warning' : 'success',
          text: t(partial ? 'tur2.timp.reqifPartial' : 'timp.reqifOk', { parts: parts.join(', ') }),
        })
        setWarnings(Array.isArray(result?.warnings) ? result.warnings : [])
        setRowErrors(errs)
        setLocked(lk)
        setBlocked({
          count: Number(result?.skippedBlocked) || 0,
          items: Array.isArray(result?.skippedBlockedItems) ? result.skippedBlockedItems : [],
        })
      } else if (isExcelFile(fileName)) {
        const formData = new FormData()
        formData.append('file', file)

        const result = await upload(`/projects/${activeProjectId}/traceability/import`, formData, {
          timeout: 120000,
        })
        const lk = takeLocked(result)
        setMessage({
          type: lk.count > 0 || result?.skippedUnlinked > 0 ? 'warning' : 'success',
          text:
            result?.skippedUnlinked > 0
              ? t('timp.unlinked', { n: result.skippedUnlinked, imported: result.imported })
              : result?.message || t('timp.excelOk'),
        })
        setLocked(lk)
      } else {
        throw new Error(t(fileName.endsWith('.xls') ? 'timp.saveXlsx' : 'timp.errType'))
      }

      // Dosya secimini sifirla: ayni dosya tekrar secilince onChange tetiklensin.
      setFile(null)
      setPreview(null)
      setPreviewRequired(false)
      setAgreed(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
      // FE-05: ice aktarma gereksinim/bag ekler/gunceller; listeler bayat kalip
      // ayni dosyanin yeniden aktarilarak cift kayda yol acmasin.
      await refresh()
    } catch (err) {
      const code = err?.code || err?.data?.code
      if (code === 'REIMPORT_CHANGED') {
        setPreview(null)
        setAgreed(false)
      }
      const data = err?.data ?? err?.response?.data
      if (isExcelFile(fileName) && Array.isArray(data?.missingCodes) && data.missingCodes.length) {
        setMessage({
          type: 'error',
          text: t('timp.missingCodes', { n: data.invalidCount, shown: data.missingCodes.length }),
        })
        setRowErrors(
          data.missingCodes.map(({ row, requirement, test }) =>
            t('timp.missingRow', {
              row,
              columns: [requirement && t('timp.reqColumn'), test && t('timp.testColumn')]
                .filter(Boolean)
                .join(', '),
            }),
          ),
        )
        return
      }
      const excelError =
        isExcelFile(fileName) &&
        {
          INVALID_FORMAT: 'timp.saveXlsx',
          INVALID_FILE_TYPE: 'timp.saveXlsx',
          NO_IMPORT_LINKS: 'timp.noLinks',
        }[code]
      const errorMsg = excelError
        ? t(excelError)
        : reqifMessage(code, lang) || importErrorMessage(err, t)
      setMessage({ type: 'error', text: errorMsg })
      setRowErrors(importErrorDetails(err))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="p-6 max-w-2xl mx-auto">
      <ImportFlowBar flow="traceability" />
      <div className="gx-page-bar mb-4">
        <HeadingHelp title={t('timp.title')} help={t('timp.intro')}>
          <h1 className="text-base font-bold">{t('timp.title')}</h1>
        </HeadingHelp>
      </div>
      <div
        role="note"
        data-testid="import-writes-now"
        className="mb-6 rounded-md border border-ui-line bg-ui-warn-bg px-4 py-3 text-[13px] text-ui-warn"
      >
        <p className="font-semibold">{t('eksikD.timp.writesNow')}</p>
        <p className="mt-1">{t('eksikD.timp.retire')}</p>
      </div>

      <fieldset
        disabled={loading}
        aria-busy={loading}
        className="min-w-0 border-2 border-dashed border-gray-300 rounded-lg p-5 text-center bg-slate-50 dark:bg-slate-800 dark:border-slate-700"
      >
        <FileField
          inputRef={fileInputRef}
          ariaLabel={t('timp.fileLabel')}
          accept=".xlsx, .reqif, .reqifz, .xml"
          onChange={handleFileChange}
          testId="import-file-input"
          className="mb-4 justify-center"
        />

        {needsAgree && (
          <div className="mb-4">
            <button
              type="button"
              className="rounded-md border border-ui-line px-3 py-2 text-sm font-semibold text-ui-text"
              data-testid="reqif-preview"
              disabled={loading || !importType}
              onClick={() => handleUpload(true)}
            >
              {lang === 'en' ? 'Preview without saving' : 'Kaydetmeden önizle'}
            </button>
            {preview && <ReqifSummary data={preview} preview />}
          </div>
        )}
        {needsAgree && (
          <label className="mb-4 flex items-start gap-2 text-left text-[13px] text-ui-text max-w-md mx-auto">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              data-testid="import-agree"
              className="mt-0.5"
            />
            <span>{t('eksikD.timp.agree')}</span>
          </label>
        )}
        <button
          onClick={() => handleUpload()}
          disabled={
            !file ||
            loading ||
            (needsAgree && (!importType || !agreed || (previewRequired && !preview)))
          }
          className="btn-primary px-6 py-2 rounded-md font-bold disabled:opacity-50"
        >
          {loading ? t('timp.processing') : t('timp.run')}
        </button>
      </fieldset>
      {summary && <ReqifSummary data={summary} />}

      {message && (
        <div
          role={message.type === 'error' ? 'alert' : 'status'}
          data-testid="import-message"
          data-kind={message.type}
          className={`mt-4 p-4 rounded-md text-sm ${
            message.type === 'success'
              ? 'bg-green-100 text-green-800 dark:bg-emerald-950/40 dark:text-emerald-200'
              : message.type === 'warning'
                ? 'bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/30 dark:text-amber-200 dark:border-amber-900/50'
                : 'bg-red-100 text-red-800 dark:bg-rose-950/40 dark:text-rose-200'
          }`}
        >
          {message.text}
        </div>
      )}

      {rowErrors.length > 0 && (
        <div
          role="alert"
          data-testid="import-row-errors"
          className="mt-3 p-4 rounded-md text-sm bg-red-50 text-red-800 border border-red-200 dark:bg-rose-950/30 dark:text-rose-200 dark:border-rose-900/50"
        >
          <p className="font-semibold mb-1">{t('tur2.timp.rejected', { n: rowErrors.length })}</p>
          <ul className="list-disc list-inside space-y-0.5">
            {rowErrors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        </div>
      )}

      {locked.count > 0 && (
        <div
          role="status"
          data-testid="import-skipped-locked"
          className="mt-3 p-4 rounded-md text-sm bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/30 dark:text-amber-200 dark:border-amber-900/50"
        >
          <p className="font-semibold mb-1">{t('tur2.timp.locked', { n: locked.count })}</p>
          {locked.items.length > 0 && (
            <ul className="list-disc list-inside space-y-0.5">
              {locked.items.map((it, i) => (
                <li key={i}>
                  <span className="font-mono font-semibold">{lockedLabel(it)}</span>
                  {it.title ? ` — ${it.title}` : ''}
                  {it.row ? ` · ${t('tur2.timp.row', { n: it.row })}` : ''}
                </li>
              ))}
            </ul>
          )}
          {locked.count > locked.items.length && locked.items.length > 0 && (
            <p className="mt-1 text-xs">
              {t('p7.skipped.more', { n: locked.count - locked.items.length })}
            </p>
          )}
        </div>
      )}

      {blocked.count > 0 && (
        <div
          role="alert"
          data-testid="import-skipped-blocked"
          className="mt-3 p-4 rounded-md text-sm bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/30 dark:text-amber-200 dark:border-amber-900/50"
        >
          <p className="font-semibold mb-1">{t('p7.skipped.title', { n: blocked.count })}</p>
          <p className="mb-1">{t('p7.skipped.hint')}</p>
          <ul className="list-disc list-inside space-y-0.5">
            {blocked.items.map((it, i) => (
              <li key={`${it.text_id || it.externalId}-${i}`} data-code={it.code}>
                <span className="font-mono font-semibold">{it.text_id || it.externalId}</span>
                {it.title ? ` — ${it.title}` : ''} · {t(`p7.blocked.${it.code}`)}
                {it.holder?.name ? ` (${it.holder.name})` : ''}
              </li>
            ))}
          </ul>
          {blocked.count > blocked.items.length && (
            <p className="mt-1 text-xs">
              {t('p7.skipped.more', { n: blocked.count - blocked.items.length })}
            </p>
          )}
        </div>
      )}

      {warnings.length > 0 && (
        <div className="mt-3 p-4 rounded-md text-sm bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/30 dark:text-amber-200 dark:border-amber-900/50">
          <p className="font-semibold mb-1">{t('timp.warnings', { n: warnings.length })}</p>
          <ul className="list-disc list-inside space-y-0.5">
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
