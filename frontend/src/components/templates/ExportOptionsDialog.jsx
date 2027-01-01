// Seçimler yalnız bu çıktıya uygulanır. Belge veya baseline değişirse eski profil taşınmaz.
// Görünen seçimler biçim ile kapak, içindekiler ve TASLAK yazısıdır. Ötekiler "Gelişmiş" altındadır.
import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Modal from '../common/Modal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, Button } from '../ui/index.js'
import { Printer } from '../common/ActionScenes.jsx'
import useTransferProgress from '../../hooks/useTransferProgress.js'
import * as svc from '../../services/templateService.js'
import { listAttributes } from '../../services/dataService.js'
import { localizeBuiltinAttributes } from '../../utils/attributeLabels.js'
import { EXPORT_INCLUDES } from '../../utils/documentView.js'
import { INCLUDE_KEYS, validateProfileForm } from '../../utils/templateUtils.js'
import ExportPageFields from './ExportPageFields.jsx'
import { focusExportField, ProfileFields } from './ExportProfileForm.jsx'
import { saveBlob } from '../../utils/download.js'
import { emitNotice } from '../../utils/notify.js'
import {
  exportFailureText,
  ExportFormats,
  exportPath,
  ExportSummary,
  fetchExport,
  PlainOptions,
  savePdf,
  useExportAccess,
  useExportMarking,
} from './ExportChoices.jsx'
import { exportedTemplateLabel } from './exportTemplate.js'
import { exportForm, plainOverrides, runOptionsExport, wordOverrides } from './exportOptions.js'
import { reviewWord } from './wordReview.jsx'

const FORMAT_LABELS = { pdf: 'out.dl.pdf', html: 'out.dl.printView' }
// Genel düzeni değiştirmeyen seçimler. Öteki her seçim yerleşik şablona geçirir.
const KEEPS_LAYOUT = ['watermark', 'watermarkText', 'include', 'lang']

export default function ExportOptionsDialog(props) {
  const { open, projectId, documentId, baselineId, typeKey } = props
  if (!open) return null
  const key = JSON.stringify([projectId, documentId, baselineId, typeKey])
  return createPortal(<Options key={key} {...props} />, document.body)
}

function rebaseForm(previous, base) {
  if (!previous) return { base, form: base }
  const changes = wordOverrides(previous.form, previous.base)
  const form = { ...base }
  // Doğrulanmamış kullanıcı girdisini (ör. boş sayı alanı) dönüştürmeden koru.
  for (const key of Object.keys(changes)) form[key] = previous.form[key]
  if (changes.include) {
    const include = new Set(base.include)
    for (const key of previous.base.include)
      if (!previous.form.include.includes(key)) include.delete(key)
    for (const key of previous.form.include)
      if (!previous.base.include.includes(key)) include.add(key)
    form.include = [...include]
  }
  return { base, form }
}

function Part({ id, label, hint, ...input }) {
  const { t } = useLang()
  const hintId = useId()
  return (
    <div>
      <label className="flex items-center gap-2 py-0.5 text-[13px]">
        <input
          type="checkbox"
          aria-describedby={hint ? hintId : undefined}
          data-testid={`export-part-${id}`}
          {...input}
        />
        {t(label)}
      </label>
      {hint && (
        <p id={hintId} className="pl-6 text-xs text-ui-text-3">
          {t(hint)}
        </p>
      )}
    </div>
  )
}

/** Kapak ya da içindekiler çıkarılmışsa Word dosyasını alır, öteki yol gibi inceletip kaydeder. */
async function runWordParts(projectId, opts, flags, t, review) {
  try {
    const file = await fetchExport(projectId, opts, flags)
    if (!(await reviewWord(file, t, undefined, review))) return null
    saveBlob(file.blob, file.filename)
    emitNotice('tpl.export.done', 'success', {
      file: file.filename,
      template: exportedTemplateLabel(file, t),
    })
    return file
  } catch (err) {
    emitNotice('toast.raw', 'error', { text: exportFailureText(err, t) })
    return null
  }
}

function Options({
  onClose,
  projectId,
  documentId,
  documentCode,
  baselineId = null,
  typeKey,
  officeAvailable,
  initialField,
}) {
  const { t, lang } = useLang()
  const fields = useRef(null)
  const reasonId = useId()
  const [pendingField, setPendingField] = useState(initialField)
  const { denied, testsDenied } = useExportAccess()
  const [state, setState] = useState(null)
  const [draft, setDraft] = useState(() => (typeKey ? null : rebaseForm(null, exportForm())))
  const form = draft?.form
  const setForm = (update) =>
    setDraft((old) => ({ ...old, form: typeof update === 'function' ? update(old.form) : update }))
  const [format, setFormat] = useState('docx')
  const [templateMode, setTemplateMode] = useState('auto')
  const [useProfile, setUseProfile] = useState(true)
  const [include, setInclude] = useState(['tests', 'links'])
  const [language, setLanguage] = useState(lang)
  const [page, setPage] = useState({})
  const [cover, setCover] = useState(true)
  const [toc, setToc] = useState(true)
  const [advanced, setAdvanced] = useState(Boolean(initialField))
  const [pdfOff, setPdfOff] = useState(officeAvailable === false)
  const [busy, setBusy] = useState(false)
  const [printSeq, nextPrint] = useState(0)
  const transfer = useTransferProgress()
  const [retry, setRetry] = useState(0)
  const [loading, setLoading] = useState(Boolean(typeKey))
  const missing = !projectId || !documentId

  useEffect(() => {
    if (denied || missing) return undefined
    let off = false
    setLoading(true)
    Promise.allSettled([
      typeKey ? svc.getExportProfile(projectId, typeKey) : { profile: {} },
      typeKey ? svc.getTemplate(projectId, typeKey) : { active: null },
      listAttributes(projectId, 'requirement'),
    ]).then(([profile, template, attributes]) => {
      if (off) return
      const data = attributes.value
      const rows = Array.isArray(data) ? data : data?.data
      const p = profile.value
      setState({
        profile: p?.profile,
        options: p?.options,
        template: template.value,
        attrs: Array.isArray(rows) ? rows : [],
        attrsFailed: !Array.isArray(rows),
        // Kayıtlı ayarı olan türde sunucu genel düzeni değil, yerleşik şablonu kullanır.
        custom:
          !p?.profile ||
          JSON.stringify(exportForm(p.profile, p.defaults)) !==
            JSON.stringify(exportForm({}, p.defaults)),
      })
      if (p?.profile) setDraft((old) => rebaseForm(old, exportForm(p.profile, p.defaults)))
      setLoading(false)
    })
    return () => {
      off = true
    }
  }, [projectId, typeKey, denied, missing, retry])

  const docx = format === 'docx'
  const templated = docx && templateMode !== 'none'
  const editing = templated && useProfile
  const active = templateMode === 'auto' ? state?.template?.active : null
  const failed = !loading && state && (!state.profile || !state.template || state.attrsFailed)
  const errors = editing && form ? validateProfileForm(form) : {}
  const overrides = editing && form ? wordOverrides(form, draft.base) : {}
  const pageOptions =
    editing && templateMode === 'default' && state?.options?.pageSizes && state.options.orientations
  const changedPage = pageOptions && Object.keys(page).length ? page : null
  const changedCount = Object.keys(overrides).length + Object.keys(changedPage || {}).length
  const uploaded = templateMode === 'auto' && Boolean(active)
  // Sunucu kapağı yalnız genel düzende çıkarabilir. Yerleşik şablonun ilk sayfası sabittir.
  const general =
    editing &&
    templateMode === 'auto' &&
    !active &&
    !baselineId &&
    !state?.custom &&
    Object.keys(overrides).every((key) => KEEPS_LAYOUT.includes(key))
  const sections = page.sections ?? form?.sections
  const tocListed = general || !useProfile || !sections || sections.includes('toc')
  const tocPart = pageOptions
    ? { on: Boolean(sections?.includes('toc')) }
    : { on: toc && tocListed, hint: tocListed ? null : 'tpl.export.tocFixed' }
  // Yerleşik şablonda içindekiler, ek bölümler listesindeki seçimin kendisidir.
  const changeToc = (on) => {
    if (!pageOptions) return setToc(on)
    const next = on ? ['toc', ...(sections || [])] : (sections || []).filter((k) => k !== 'toc')
    const saved = form.sections || []
    const { sections: _old, ...rest } = page
    const same = saved.length === next.length && next.every((k) => saved.includes(k))
    return setPage(same ? rest : { ...rest, sections: next })
  }
  const parts = !templated
    ? { cover: 'exportUx.legacy', toc: 'exportUx.legacy', mark: 'exportUx.legacy' }
    : {
        cover: uploaded
          ? 'tpl.export.byTemplate'
          : general || loading
            ? null
            : 'tpl.export.coverFixed',
        toc: uploaded ? 'tpl.export.byTemplate' : tocPart.hint,
        mark: editing ? null : 'tpl.export.markFixed',
      }
  const invalidOverride = overrides.watermarkText === '' || overrides.columns?.length === 0
  const report = active?.report
  const invalidTemplate =
    report?.hasContentPlaceholder === false ||
    [report?.errors, report?.warnings].some((rows) =>
      rows?.some((row) => row.code === 'NO_CONTENT_PLACEHOLDER'),
    )
  function blocker() {
    if (denied) return ['exportUx.denied']
    if (missing) return ['exportUx.missing']
    if (busy) return ['docView.export.busy']
    if (!templated) return []
    if (loading) return ['exportUx.loading']
    if (templateMode === 'auto' && !state?.template) return ['exportUx.templateFailed', 'template']
    if (invalidTemplate) return ['exportUx.noContent', 'template']
    if (!editing) return []
    if (!form || !state?.profile) return ['exportUx.profileFailed', typeKey && 'profile']
    const first = Object.keys(errors)[0]
    if (first) return [errors[first], first.startsWith('banner.') ? 'profile' : first]
    if (invalidOverride)
      return [
        'exportUx.emptyOverride',
        overrides.columns?.length === 0 ? 'columns' : 'watermarkText',
      ]
    return []
  }
  const [reason, field] = blocker()
  const omittedColumns =
    form?.layout === 'table' && ['code', 'title', 'text'].some((key) => !form.columns.includes(key))
  const target = field || (!reason && editing && omittedColumns ? 'columns' : null)
  // Seçimi değiştiren ya da engelleyen bir ayar kapalı bölümde gizli kalmaz.
  const attention =
    docx &&
    Boolean(
      field ||
      failed ||
      Object.keys(changedPage || {}).some((key) => key !== 'sections') ||
      Object.keys(overrides).some((key) => key !== 'watermark') ||
      !templated ||
      templateMode !== 'auto',
    )
  useEffect(() => {
    if (attention) setAdvanced(true)
  }, [attention])
  useEffect(() => {
    if (!pendingField || busy || loading || denied || missing) return
    if (!advanced) {
      setAdvanced(true)
      return
    }
    focusExportField(fields.current, pendingField)
    setPendingField(null)
  }, [pendingField, advanced, busy, loading, denied, missing])
  const options = {
    ...state?.options,
    bannerPositions: ['header', 'footer', 'both'],
    include: (state?.options?.include || INCLUDE_KEYS).filter(
      (key) => (!baselineId || EXPORT_INCLUDES.includes(key)) && (!testsDenied || key !== 'tests'),
    ),
  }
  const willUse =
    templateMode === 'auto' && !state?.template
      ? t('exportUx.unknown')
      : active
        ? t('tpl.export.uploadedV', { v: active.version })
        : t('tpl.source.builtin')
  const request = {
    projectId,
    documentId,
    baselineId,
    format,
    template: docx ? templateMode : undefined,
    profile: templated && !useProfile ? false : undefined,
    overrides: templated
      ? overrides
      : docx
        ? plainOverrides(include, language, testsDenied)
        : plainOverrides(['tests', 'links'], lang, testsDenied),
  }
  const flags = {
    cover: cover || !general,
    toc: toc || !templated || uploaded || Boolean(pageOptions) || !tocListed,
  }
  // Derece yalnız içeriği değiştiren seçimlerle yeniden sorulur (ör. filigran metniyle değil).
  const marking = useExportMarking(
    denied || missing
      ? null
      : exportPath(projectId, { ...request, overrides: { include: request.overrides.include } }),
  )

  const run = async () => {
    if (reason) return
    setBusy(true)
    if (!docx) nextPrint((n) => n + 1)
    const onDownloadProgress = transfer.begin()
    try {
      const review = templated
        ? { en: lang === 'en', profile: editing, go: setPendingField }
        : undefined
      if (format === 'pdf') {
        const { projectId: pid, ...opts } = request
        const { ok, off } = await savePdf(pid, opts, t, onDownloadProgress)
        if (off) {
          setPdfOff(true)
          setFormat('html')
        }
        if (ok) onClose()
        return
      }
      const result =
        docx && !(flags.cover && flags.toc)
          ? await runWordParts(
              projectId,
              { ...request, overrides: { ...request.overrides, ...changedPage } },
              { ...flags, onDownloadProgress },
              t,
              review,
            )
          : await runOptionsExport(request, changedPage, t, review, onDownloadProgress)
      if (result) onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={busy ? undefined : onClose}
      persistent
      maxWidth="max-w-lg"
      title={t('tpl.export.title')}
      help={t('tpl.export.sub')}
      footer={
        <>
          {reason && (
            <span id={reasonId} className="min-w-0 flex-auto text-xs text-ui-text-2" role="status">
              {t(reason)}
            </span>
          )}
          <Button
            variant="primary"
            loading={busy}
            progress={transfer.progress}
            disabled={Boolean(reason)}
            aria-describedby={reason ? reasonId : undefined}
            onClick={run}
            data-testid="export-options-run"
          >
            {!docx && <Printer serial={printSeq} size={16} />}
            {busy ? t('docView.export.busy') : t('tpl.export.run')}
          </Button>
          {target && (
            <Button onClick={() => setPendingField(target)}>{t('spec.s.goToField')}</Button>
          )}
          <Button disabled={busy} onClick={onClose}>
            {t('chain.cmp.cancel')}
          </Button>
        </>
      }
    >
      <fieldset
        ref={fields}
        className="min-w-0 space-y-4"
        data-testid="export-options-dialog"
        aria-busy={busy}
        disabled={busy || denied || missing}
      >
        <ExportSummary
          scope={[documentCode, t(baselineId ? 'exportUx.baseline' : 'exportUx.live')]
            .filter(Boolean)
            .join(' · ')}
          denied={denied}
          testsDenied={testsDenied}
          marking={marking}
        >
          {missing && <p role="alert">{t('exportUx.missing')}</p>}
          {baselineId && <p>{t('exportUx.frozen')}</p>}
        </ExportSummary>
        <ExportFormats
          prefix="export"
          format={format}
          setFormat={setFormat}
          formats={['docx', pdfOff ? 'html' : 'pdf']}
          labels={FORMAT_LABELS}
        />
        {format === 'html' && (
          <p className="text-xs text-ui-text-2">
            {t('spec.office.cover.pdfOff')} {t('tpl.export.htmlNote')}
          </p>
        )}
        {docx && (
          <fieldset>
            <legend className="mb-1 text-xs font-semibold text-ui-text-2">
              {t('tpl.export.parts')}
            </legend>
            <Part
              id="cover"
              label="tpl.export.cover"
              checked={templated && (cover || !general)}
              disabled={Boolean(parts.cover)}
              hint={parts.cover}
              onChange={(e) => setCover(e.target.checked)}
            />
            <Part
              id="toc"
              label="tpl.export.toc"
              checked={templated && (uploaded || tocPart.on)}
              disabled={Boolean(parts.toc)}
              hint={parts.toc}
              onChange={(e) => changeToc(e.target.checked)}
            />
            <Part
              id="mark"
              label="tpl.export.draftMark"
              checked={templated && (!editing || form?.watermark !== 'never')}
              disabled={Boolean(parts.mark) || !form}
              hint={parts.mark}
              onChange={(e) => {
                const saved = draft.base.watermark
                const on = saved === 'never' ? 'auto' : saved
                setForm((old) => ({ ...old, watermark: e.target.checked ? on : 'never' }))
              }}
            />
          </fieldset>
        )}
        {docx && (
          <details
            className="rounded-lg border border-ui-line px-3 py-2"
            data-testid="export-advanced"
            open={advanced}
            onToggle={(e) => setAdvanced(e.currentTarget.open)}
          >
            <summary className="ui-focus cursor-pointer rounded text-[13px] font-semibold text-ui-text">
              {t('tpl.export.advanced')}
            </summary>
            <div className="mt-3 space-y-4">
              <div className="space-y-1 text-xs text-ui-text-2">
                <p>{t('exportUx.tableFilters')}</p>
                {templated && !baselineId && <p>{t('exportUx.matrixScope')}</p>}
                <p>{t('exportUx.limits')}</p>
                <p>{t('exportUx.history')}</p>
              </div>
              <fieldset>
                <legend className="mb-1 text-xs font-semibold text-ui-text-2">
                  {t('tpl.export.template')}
                </legend>
                {['auto', 'default', 'none'].map((m) => (
                  <label key={m} className="flex items-start gap-2 py-0.5 text-[13px]">
                    <input
                      type="radio"
                      name="exp-template"
                      data-export-field={m === 'default' ? 'template' : undefined}
                      checked={templateMode === m}
                      onChange={() => setTemplateMode(m)}
                      data-testid={`export-template-${m}`}
                      className="mt-0.5"
                    />
                    <span>
                      {t(`tpl.export.template.${m}`)}
                      <span className="block text-[11px] text-ui-text-3">
                        {t(`tpl.export.template.${m}.hint`)}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>
              {templated && !denied && !missing && (
                <>
                  {loading && <p role="status">{t('exportUx.loading')}</p>}
                  {failed && (
                    <div
                      role="alert"
                      className="rounded-md bg-ui-warn-bg px-3 py-2 text-[13px] text-ui-warn"
                      data-testid="export-load-warning"
                    >
                      {!state.profile && <p>{t('exportUx.profileFailed')}</p>}
                      {!state.template && <p>{t('exportUx.templateFailed')}</p>}
                      {state.attrsFailed && <p>{t('exportUx.attrsFailed')}</p>}
                      <button
                        type="button"
                        className="btn-secondary mt-2"
                        onClick={() => setRetry(retry + 1)}
                      >
                        {t('exportUx.retry')}
                      </button>
                    </div>
                  )}
                  {!loading && (
                    <div
                      className="flex flex-wrap items-center gap-2 rounded-md bg-ui-surface-2 px-3 py-2 text-[13px]"
                      data-testid="export-will-use"
                    >
                      <span className="text-ui-text-2">{t('exportUx.expected')}</span>
                      <Badge tone="info">{willUse}</Badge>
                      {active?.fileName && <span className="break-all">{active.fileName}</span>}
                      {changedCount > 0 && (
                        <Badge tone="warn" data-testid="export-override-count">
                          {t('tpl.export.overrides', { n: changedCount })}
                        </Badge>
                      )}
                    </div>
                  )}
                  {invalidTemplate && <p role="alert">{t('exportUx.noContent')}</p>}
                  {typeKey && (
                    <label className="flex items-center gap-2 text-[13px]">
                      <input
                        type="checkbox"
                        checked={!useProfile}
                        data-export-field="profile"
                        onChange={(e) => setUseProfile(!e.target.checked)}
                        data-testid="export-ignore-profile"
                      />
                      {t('tpl.export.ignoreProfile')}
                    </label>
                  )}
                  {useProfile && form && (
                    <>
                      <p className="text-xs text-ui-text-2">{t('exportUx.approximate')}</p>
                      {pageOptions && (
                        <ExportPageFields
                          options={state.options}
                          frozen={Boolean(baselineId)}
                          form={form}
                          page={page}
                          setPage={setPage}
                        />
                      )}
                      {invalidOverride && <p role="alert">{t('exportUx.emptyOverride')}</p>}
                      {form.layout !== 'detailed' && (
                        <p className="text-xs text-ui-warn">{t('exportUx.compact')}</p>
                      )}
                      {omittedColumns && (
                        <p className="text-xs text-ui-warn" role="alert">
                          {t('exportUx.columns')}
                        </p>
                      )}
                      <ProfileFields
                        form={form}
                        setForm={setForm}
                        options={options}
                        attrs={localizeBuiltinAttributes(state?.attrs, t)}
                        errors={errors}
                        scope="export"
                        idp="xo"
                      />
                    </>
                  )}
                </>
              )}
              {!templated && (
                <>
                  <p className="text-xs text-ui-text-2">{t('exportUx.legacy')}</p>
                  <PlainOptions
                    prefix="export"
                    include={include}
                    setInclude={setInclude}
                    language={language}
                    setLanguage={setLanguage}
                    testsDenied={testsDenied}
                  />
                </>
              )}
            </div>
          </details>
        )}
      </fieldset>
    </Modal>
  )
}
