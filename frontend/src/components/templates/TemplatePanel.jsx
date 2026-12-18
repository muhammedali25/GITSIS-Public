// ============================================================================
//  TemplatePanel.jsx — Belge tipinin Word şablonu (13 §1): geçerli şablon (yüklenen sürüm ya da
//  yerleşik), sürükle-bırak yükleme + doğrulama raporu, sürüm listesi (etkinleştir / yerleşiğe dön /
//  indir), başlangıç şablonu, yer tutucu başvurusu ve örnek belgeyle önizleme dışa aktarma.
//  Yükleme, sürüm etkinleştirme ve yerleşiğe dönme proje lideri + manage_documents ister
//  (sunucu yine denetler); doğrulama, indirme ve önizleme her üye içindir.
// ============================================================================
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, Button, EmptyState, Select } from '../ui/index.js'
import ReasonModal from '../common/ReasonModal.jsx'
import { CLEARANCE_LEVELS, clearanceDisplay } from '../../utils/clearance.js'
import { saveBlob } from '../../utils/download.js'
import { emitNotice } from '../../utils/notify.js'
import { formatDateTime } from '../../utils/format.js'
import * as svc from '../../services/templateService.js'
import { listSpecDocuments } from '../../services/specDocumentsService.js'
import { reportSummary, tplErrorText } from '../../utils/templateUtils.js'
import FileDrop from './FileDrop.jsx'
import ValidationReport from './ValidationReport.jsx'
import PlaceholderHelp from './PlaceholderHelp.jsx'
import { reviewWord } from './wordReview.jsx'

const EXT_RE = /\.(docx|dotx)$/i

export default function TemplatePanel({ projectId, typeKey, typeName, canUpload = false }) {
  const { t, lang } = useLang()
  const [data, setData] = useState(null) // { source, active, versions }
  const [error, setError] = useState('')
  const [file, setFile] = useState(null)
  const [report, setReport] = useState(null)
  const [reportTitle, setReportTitle] = useState('')
  const [validating, setValidating] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [sampling, setSampling] = useState(false)
  const [note, setNote] = useState('')
  const [level, setLevel] = useState('1')
  const [openReport, setOpenReport] = useState(null) // sürüm no
  const [reason, setReason] = useState(null) // { kind: 'activate'|'reset', version? }
  const [docs, setDocs] = useState([])
  const [docId, setDocId] = useState('')
  const [previewBusy, setPreviewBusy] = useState(false)
  const [previewInfo, setPreviewInfo] = useState(null)
  const [starterLang, setStarterLang] = useState(lang === 'en' ? 'en' : 'tr')

  const load = useCallback(async () => {
    try {
      setData(await svc.getTemplate(projectId, typeKey))
    } catch (e) {
      setData({ source: 'builtin', active: null, versions: [] })
      setError(tplErrorText(e, t))
    }
  }, [projectId, typeKey, t])
  useEffect(() => {
    load()
  }, [load])
  useEffect(() => {
    let off = false
    Promise.resolve(listSpecDocuments(projectId, { typeKey }))
      .then((r) => !off && setDocs(Array.isArray(r) ? r : r?.data || []))
      .catch(() => {})
    return () => {
      off = true
    }
  }, [projectId, typeKey])

  const active = data?.active || null
  const versions = useMemo(
    () => [...(data?.versions || [])].sort((a, b) => b.version - a.version),
    [data],
  )

  const pick = async (f) => {
    setError('')
    setReport(null)
    if (!EXT_RE.test(f.name)) {
      setFile(null)
      setError(t('tpl.err.TEMPLATE_INVALID'))
      return
    }
    setFile(f)
    setValidating(true)
    try {
      const r = await svc.validateTemplate(projectId, typeKey, f)
      setReport(r)
      setReportTitle(t('tpl.report.titleFor', { name: f.name }))
    } catch (e) {
      if (e?.data?.report) {
        setReport(e.data.report)
        setReportTitle(t('tpl.report.titleFor', { name: f.name }))
      }
      setError(tplErrorText(e, t))
    } finally {
      setValidating(false)
    }
  }

  const upload = async () => {
    setUploading(true)
    setError('')
    try {
      const r = await svc.uploadTemplate(projectId, typeKey, file, {
        note: note.trim(),
        clearanceLevel: level,
      })
      emitNotice('tpl.uploaded', 'success', { v: r?.template?.version ?? '' })
      setReport(r?.report || report)
      setReportTitle(t('tpl.report.titleFor', { name: file.name }))
      setFile(null)
      setNote('')
      await load()
    } catch (e) {
      if (e?.data?.report) setReport(e.data.report)
      setError(tplErrorText(e, t))
    } finally {
      setUploading(false)
    }
  }

  const download = async (fn, ...args) => {
    setError('')
    try {
      const { blob, filename } = await fn(projectId, ...args)
      saveBlob(blob, filename)
    } catch (e) {
      setError(tplErrorText(e, t))
    }
  }

  const confirmReason = async (text) => {
    if (reason.kind === 'activate')
      await svc.activateTemplate(projectId, typeKey, reason.version, text)
    else await svc.resetTemplate(projectId, typeKey, text)
    setReason(null)
    emitNotice(reason.kind === 'activate' ? 'tpl.activated' : 'tpl.resetDone', 'success')
    await load()
  }

  const preview = async () => {
    setPreviewBusy(true)
    setError('')
    setPreviewInfo(null)
    try {
      const r = await svc.exportDocumentWithProfile(projectId, {
        documentId: docId,
        format: 'docx',
      })
      if (await reviewWord(r, t)) {
        saveBlob(r.blob, r.filename)
        setPreviewInfo({ filename: r.filename, source: r.templateSource })
      }
    } catch (e) {
      setError(tplErrorText(e, t))
    } finally {
      setPreviewBusy(false)
    }
  }

  const canSubmit = canUpload && file && report && reportSummary(report).ok && !validating

  return (
    <div className="space-y-4" data-testid="template-panel">
      {error && (
        <p
          role="alert"
          data-testid="template-error"
          className="rounded-md bg-ui-err-bg px-3 py-2 text-[13px] font-medium text-ui-err"
        >
          {error}
        </p>
      )}

      <section
        aria-labelledby="tpl-cur-h"
        className="rounded-lg border border-ui-line bg-ui-surface p-3"
      >
        <h3 id="tpl-cur-h" className="text-[13px] font-bold text-ui-text">
          {t('tpl.current.title')}
        </h3>
        {data === null ? (
          <p className="text-[13px] text-ui-text-3">{t('chain.loading')}</p>
        ) : (
          <div className="mt-1.5 flex flex-wrap items-center gap-2" data-testid="template-current">
            {active ? (
              <>
                <Badge tone="ok">{t('tpl.current.uploaded', { v: active.version })}</Badge>
                <span className="text-[13px] font-semibold text-ui-text">{active.fileName}</span>
                <span className="text-[12px] text-ui-text-3">
                  {formatDateTime(active.createdAt)}
                </span>
              </>
            ) : (
              <>
                <Badge tone="neutral">{t('tpl.current.builtin')}</Badge>
                <span className="text-[12px] text-ui-text-3">{t('tpl.current.builtinHint')}</span>
              </>
            )}
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-end gap-2">
          {active && (
            <Button
              size="sm"
              onClick={() => download(svc.downloadTemplate, typeKey, active.version)}
              data-testid="template-download"
            >
              {t('tpl.current.download')}
            </Button>
          )}
          <Button
            size="sm"
            onClick={() => download(svc.downloadDefaultTemplate, starterLang)}
            data-testid="template-download-default"
          >
            {t('tpl.current.downloadDefault')}
          </Button>
          <div>
            <label
              htmlFor="starter-lang"
              className="mb-0.5 block text-[11px] font-semibold text-ui-text-3"
            >
              {t('tpl.starter.lang')}
            </label>
            <Select
              id="starter-lang"
              value={starterLang}
              onChange={(e) => setStarterLang(e.target.value)}
              className="!h-[26px] !w-24 !text-xs"
            >
              <option value="tr">Türkçe</option>
              <option value="en">English</option>
            </Select>
          </div>
          <Button
            variant="primary"
            size="sm"
            onClick={() => download(svc.downloadStarterTemplate, starterLang)}
            data-testid="template-starter"
          >
            {t('tpl.starter.download')}
          </Button>
          {active && canUpload && (
            <Button
              size="sm"
              variant="danger"
              className="ml-auto"
              onClick={() => setReason({ kind: 'reset' })}
              data-testid="template-reset"
            >
              {t('tpl.current.reset')}
            </Button>
          )}
        </div>
        <p className="mt-2 text-[12px] text-ui-text-3">{t('tpl.starter.hint')}</p>
      </section>

      <PlaceholderHelp />

      <section
        aria-labelledby="tpl-up-h"
        className="space-y-3 rounded-lg border border-ui-line bg-ui-surface p-3"
      >
        <h3 id="tpl-up-h" className="text-[13px] font-bold text-ui-text">
          {t('tpl.upload.title')}
        </h3>
        <FileDrop
          accept=".docx,.dotx"
          label={t('tpl.upload.drop')}
          hint={t('tpl.upload.hint')}
          fileName={file?.name}
          busy={validating || uploading || sampling}
          onFile={pick}
          testId="template-drop"
        />
        <div aria-live="polite">
          {validating && <p className="text-[13px] text-ui-text-3">{t('tpl.upload.validating')}</p>}
        </div>
        {report && <ValidationReport report={report} title={reportTitle} />}
        {file && report?.ok && !validating && (
          <Button
            type="button"
            size="sm"
            loading={sampling}
            disabled={sampling || uploading}
            onClick={async () => {
              setSampling(true)
              try {
                await download(svc.previewTemplate, typeKey, file, lang)
              } finally {
                setSampling(false)
              }
            }}
            data-testid="template-sample"
          >
            {t('transfer.sample')}
          </Button>
        )}
        {file && report && (
          <div className="grid gap-3 border-t border-ui-line pt-3 md:grid-cols-[1fr_220px_auto] md:items-end">
            <div>
              <label htmlFor="tpl-note" className="mb-1 block text-xs font-semibold text-ui-text-2">
                {t('tpl.upload.note')}
              </label>
              <input
                id="tpl-note"
                value={note}
                maxLength={300}
                onChange={(e) => setNote(e.target.value)}
                className="ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2.5 text-[13px] text-ui-text"
              />
            </div>
            <div>
              <label
                htmlFor="tpl-level"
                className="mb-1 block text-xs font-semibold text-ui-text-2"
              >
                {t('tpl.upload.clearance')}
              </label>
              <Select id="tpl-level" value={level} onChange={(e) => setLevel(e.target.value)}>
                {CLEARANCE_LEVELS.map((l) => (
                  <option key={l} value={l}>
                    {clearanceDisplay(l, t)}
                  </option>
                ))}
              </Select>
            </div>
            <Button
              variant="primary"
              loading={uploading}
              disabled={!canSubmit}
              onClick={upload}
              data-testid="template-upload"
            >
              {t('tpl.upload.submit')}
            </Button>
          </div>
        )}
        {file && report && !reportSummary(report).ok && (
          <p className="text-[12px] text-ui-err" data-testid="template-blocked">
            {t('tpl.upload.blocked')}
          </p>
        )}
        {!canUpload && <p className="text-[12px] text-ui-text-3">{t('tpl.upload.leadOnly')}</p>}
      </section>

      <section
        aria-labelledby="tpl-ver-h"
        className="rounded-lg border border-ui-line bg-ui-surface p-3"
      >
        <h3 id="tpl-ver-h" className="mb-2 text-[13px] font-bold text-ui-text">
          {t('tpl.versions.title')}
        </h3>
        {versions.length === 0 ? (
          <EmptyState title={t('tpl.versions.empty')} hint={t('tpl.versions.emptyHint')} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-[13px]">
              <caption className="sr-only">{t('tpl.versions.title')}</caption>
              <thead className="bg-ui-surface-2 text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
                <tr>
                  <th scope="col" className="px-2 py-1.5">
                    {t('tpl.versions.col.version')}
                  </th>
                  <th scope="col" className="px-2 py-1.5">
                    {t('tpl.versions.col.file')}
                  </th>
                  <th scope="col" className="px-2 py-1.5">
                    {t('tpl.versions.col.state')}
                  </th>
                  <th scope="col" className="px-2 py-1.5">
                    {t('tpl.versions.col.report')}
                  </th>
                  <th scope="col" className="px-2 py-1.5">
                    {t('tpl.versions.col.note')}
                  </th>
                  <th scope="col" className="px-2 py-1.5">
                    {t('tpl.versions.col.date')}
                  </th>
                  <th scope="col" className="px-2 py-1.5">
                    <span className="sr-only">{t('tpl.versions.col.actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {versions.map((v) => {
                  const s = reportSummary(v.report)
                  return (
                    <tr
                      key={v.id || v.version}
                      data-testid="version-row"
                      data-version={v.version}
                      className="border-t border-ui-line align-top"
                    >
                      <td className="px-2 py-1.5 font-mono font-semibold">v{v.version}</td>
                      <td className="px-2 py-1.5">{v.fileName}</td>
                      <td className="px-2 py-1.5">
                        {v.isActive ? (
                          <Badge tone="ok">{t('tpl.versions.active')}</Badge>
                        ) : (
                          <Badge tone="neutral">{t('tpl.versions.inactive')}</Badge>
                        )}
                      </td>
                      <td className="px-2 py-1.5 text-[12px] text-ui-text-2">
                        {t('tpl.versions.reportLine', {
                          w: s.warnings,
                          p: (v.placeholders || []).length,
                        })}
                      </td>
                      <td className="px-2 py-1.5 text-[12px] text-ui-text-2">{v.note || '—'}</td>
                      <td className="px-2 py-1.5 text-[12px] text-ui-text-3">
                        {formatDateTime(v.createdAt)}
                      </td>
                      <td className="px-2 py-1.5">
                        <span className="inline-flex flex-wrap justify-end gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-expanded={openReport === v.version}
                            onClick={() =>
                              setOpenReport(openReport === v.version ? null : v.version)
                            }
                            data-testid="version-report"
                          >
                            {t('tpl.versions.showReport')}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => download(svc.downloadTemplate, typeKey, v.version)}
                            data-testid="version-download"
                          >
                            {t('tpl.versions.download')}
                          </Button>
                          {canUpload && !v.isActive && (
                            <Button
                              size="sm"
                              onClick={() => setReason({ kind: 'activate', version: v.version })}
                              data-testid="version-activate"
                            >
                              {t('tpl.versions.activate')}
                            </Button>
                          )}
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {versions
              .filter((v) => v.version === openReport)
              .map((v) => (
                <div key={v.version} className="mt-2" data-testid="version-report-body">
                  <ValidationReport
                    report={v.report}
                    title={t('tpl.report.titleFor', { name: `v${v.version} — ${v.fileName}` })}
                  />
                </div>
              ))}
          </div>
        )}
      </section>

      <section
        aria-labelledby="tpl-prev-h"
        className="rounded-lg border border-ui-line bg-ui-surface p-3"
      >
        <h3 id="tpl-prev-h" className="text-[13px] font-bold text-ui-text">
          {t('tpl.preview.title')}
        </h3>
        <p className="text-[12px] text-ui-text-3">
          {t('tpl.preview.hint', { name: typeName || typeKey })}
        </p>
        {docs.length === 0 ? (
          <p className="mt-2 text-[12px] text-ui-text-3" data-testid="preview-none">
            {t('tpl.preview.none')}
          </p>
        ) : (
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <div>
              <label
                htmlFor="tpl-prev-doc"
                className="mb-1 block text-xs font-semibold text-ui-text-2"
              >
                {t('tpl.preview.doc')}
              </label>
              <Select
                id="tpl-prev-doc"
                value={docId}
                onChange={(e) => setDocId(e.target.value)}
                className="!w-72"
                data-testid="preview-doc"
              >
                <option value="">{t('tpl.preview.pick')}</option>
                {docs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.title}
                  </option>
                ))}
              </Select>
            </div>
            <Button
              variant="primary"
              disabled={!docId}
              loading={previewBusy}
              onClick={preview}
              data-testid="preview-run"
            >
              {t('tpl.preview.run')}
            </Button>
          </div>
        )}
        <div aria-live="polite">
          {previewInfo && (
            <p className="mt-2 text-[13px] text-ui-ok" data-testid="preview-result">
              {t('tpl.preview.done', {
                file: previewInfo.filename,
                template: previewInfo.source ? t(`tpl.source.${previewInfo.source}`) : '—',
              })}
            </p>
          )}
        </div>
      </section>

      <ReasonModal
        open={Boolean(reason)}
        onClose={() => setReason(null)}
        onConfirm={confirmReason}
        tone={reason?.kind === 'reset' ? 'danger' : 'primary'}
        title={
          reason?.kind === 'reset'
            ? t('tpl.reason.resetTitle')
            : t('tpl.reason.activateTitle', { v: reason?.version ?? '' })
        }
        warning={
          reason?.kind === 'reset' ? t('tpl.reason.resetBody') : t('tpl.reason.activateBody')
        }
        hint={t('tpl.reason.hint')}
        confirmLabel={
          reason?.kind === 'reset' ? t('tpl.current.reset') : t('tpl.versions.activate')
        }
      />
    </div>
  )
}
