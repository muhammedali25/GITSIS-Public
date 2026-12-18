// Seçimler yalnız bu çıktıya uygulanır. Belge veya baseline değişirse eski profil taşınmaz.
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import Modal from '../common/Modal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, Button } from '../ui/index.js'
import * as svc from '../../services/templateService.js'
import { listAttributes } from '../../services/dataService.js'
import { EXPORT_INCLUDES } from '../../utils/documentView.js'
import { INCLUDE_KEYS, validateProfileForm } from '../../utils/templateUtils.js'
import ExportPageFields from './ExportPageFields.jsx'
import { ProfileFields } from './ExportProfileForm.jsx'
import { ExportFormats, ExportSummary, PlainOptions, useExportAccess } from './ExportChoices.jsx'
import { exportForm, plainOverrides, runOptionsExport, wordOverrides } from './exportOptions.js'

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

function Options({
  onClose,
  projectId,
  documentId,
  documentCode,
  baselineId = null,
  typeKey,
  onTable,
}) {
  const { t, lang } = useLang()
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
  const [busy, setBusy] = useState(false)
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
  const invalidOverride = overrides.watermarkText === '' || overrides.columns?.length === 0
  const report = active?.report
  const invalidTemplate =
    report?.hasContentPlaceholder === false ||
    [report?.errors, report?.warnings].some((rows) =>
      rows?.some((row) => row.code === 'NO_CONTENT_PLACEHOLDER'),
    )
  const blocked =
    denied ||
    missing ||
    busy ||
    (templated && (loading || (templateMode === 'auto' && !state?.template) || invalidTemplate)) ||
    (editing && (!form || !state?.profile || invalidOverride || Object.keys(errors).length > 0))
  const omittedColumns =
    form?.layout === 'table' && ['code', 'title', 'text'].some((key) => !form.columns.includes(key))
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

  const run = async () => {
    if (blocked) return
    setBusy(true)
    try {
      const request = {
        projectId,
        documentId,
        baselineId,
        format,
        template: docx ? templateMode : undefined,
        profile: templated && !useProfile ? false : undefined,
        overrides: templated ? overrides : plainOverrides(include, language, testsDenied),
      }
      const result = await runOptionsExport(request, changedPage, t)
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
      maxWidth="max-w-4xl"
      title={t('tpl.export.title')}
      help={t('tpl.export.sub')}
      footer={
        <>
          <Button
            variant="primary"
            loading={busy}
            disabled={Boolean(blocked)}
            onClick={run}
            data-testid="export-options-run"
          >
            {busy ? t('docView.export.busy') : t('tpl.export.run')}
          </Button>
          <Button disabled={busy} onClick={onClose}>
            {t('chain.cmp.cancel')}
          </Button>
        </>
      }
    >
      <fieldset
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
        >
          {missing && <p role="alert">{t('exportUx.missing')}</p>}
          {baselineId && <p>{t('exportUx.frozen')}</p>}
          {templated && !baselineId && <p>{t('exportUx.matrixScope')}</p>}
          <p>{t('exportUx.limits')}</p>
          <p>{t('exportUx.history')}</p>
        </ExportSummary>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <ExportFormats prefix="export" format={format} setFormat={setFormat} />
            {onTable && !baselineId && (
              <button
                type="button"
                className="btn-secondary mt-2"
                onClick={() => {
                  onClose()
                  onTable()
                }}
              >
                {t('spec.export.xlsxTable')}
              </button>
            )}
          </div>
          {docx && (
            <fieldset>
              <legend className="mb-1 text-xs font-semibold text-ui-text-2">
                {t('tpl.export.template')}
              </legend>
              {['auto', 'default', 'none'].map((m) => (
                <label key={m} className="flex items-start gap-2 py-0.5 text-[13px]">
                  <input
                    type="radio"
                    name="exp-template"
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
          )}
        </div>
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
                  attrs={state?.attrs}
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
            <p className="text-xs text-ui-text-2">
              {t(docx ? 'exportUx.legacy' : 'tpl.export.htmlNote')}
            </p>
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
      </fieldset>
    </Modal>
  )
}
