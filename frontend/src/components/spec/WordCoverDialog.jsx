import { useEffect, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { formatDate } from '../../utils/format.js'
import useUnsavedGuard from '../../hooks/useUnsavedGuard.jsx'
import {
  coverDraft,
  coverFields,
  getWordCover,
  hasReportPeriod,
  numberingKind,
  resolveCover,
  saveWordCover,
} from '../../services/wordCoverService.js'
import { emitNotice } from '../../utils/notify.js'
import Modal from '../common/Modal.jsx'
import { Button, Field, Input, Select } from '../ui/index.js'
import { BoundCoverFields, NumberingFields, TemplateFields } from './WordCoverFields.jsx'
import { RevisionSummary, SavedContent } from './CoverRevision.jsx'
import { translate } from '../../i18n/translate.js'
import { windowTitle } from '../../utils/uiHeading.js'

function coverError(error, view, stale, en, t) {
  if (!view)
    return translate('spec.s.coverDetailsAreUnavailableForThis', undefined, en ? 'en' : 'tr')
  if (stale) return translate('spec.s.theDocumentOrYourAccessChanged', undefined, en ? 'en' : 'tr')
  if (error.code === 'TDK28_INVALID') return t('tpl.err.TDK28_INVALID')
  if (error.code === 'WORD_COVER_PERIOD')
    return translate('spec.s.checkTheReportingPeriodDates', undefined, en ? 'en' : 'tr')
  if (error.code === 'WORD_COVER_FORMAT') return t('tpl.err.TDK_SOURCE')
  if (error.code === 'WORD_COVER_INVALID')
    return translate('spec.s.checkTheCoverFieldValues', undefined, en ? 'en' : 'tr')
  return error.message || translate('spec.s.coverDetailsUnavailable', undefined, en ? 'en' : 'tr')
}

function signerNames(ids, members) {
  return (ids || [])
    .filter(Boolean)
    .map((id) => members?.find((m) => m.id === id || m.userId === id)?.name)
    .filter(Boolean)
    .join(', ')
}

function CoverFacts({ doc, view, process, members, editNumber }) {
  const { t } = useLang()
  // Only use participants already visible to this reader. Never infer signatures from a role.
  const managed = process?.managed || doc.rights?.qdmsManaged
  const approvers = managed
    ? process?.approvalSummary?.approverName || signerNames([process?.approverId], process?.members)
    : signerNames(doc.approverIds, members)
  const date = view.configurationDate && new Date(view.configurationDate)
  const facts = [
    [t('spec.s.project'), view.projectName],
    [t('spec.s.documentTitleLabel'), view.documentTitle],
    [t('spec.s.officialDocumentNo'), view.documentNumber, editNumber],
    [t('spec.s.preparedByOwner'), doc.ownerName],
    [t('spec.s.assignedReviewer'), signerNames(process?.reviewerIds, process?.members)],
    [t('spec.s.assignedController'), signerNames(process?.controllerIds, process?.members)],
    [t('spec.s.assignedApprover'), approvers],
    [
      t('spec.s.version'),
      process?.versionLabel || view.savedContent?.versionLabel || doc.versionLabel,
    ],
    [
      t('spec.s.configurationDate'),
      date && Number.isFinite(date.getTime())
        ? formatDate(date, { timeZone: 'Europe/Istanbul' })
        : view.savedContent?.status === 'draft'
          ? t('spec.s.pendingInDraft')
          : null,
    ],
  ]
  return (
    <dl className="grid gap-3 rounded-lg border border-ui-line bg-ui-surface-2 p-3 sm:grid-cols-3">
      {facts.map(([label, value, edit]) => (
        <div className="min-w-0" key={label}>
          <dt className="text-xs text-ui-text-3">{label}</dt>
          <dd className="break-words text-[13px] font-medium text-ui-text">
            {value || '—'}
            {edit && (
              <button type="button" className="ui-focus block text-xs underline" onClick={edit}>
                {t('spec.props.title')}
              </button>
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
}

export default function WordCoverDialog({
  projectId,
  doc,
  process,
  members,
  readOnly = false,
  onClose,
  onProperties,
  actor,
  suggestedFormat,
  suggestedLanguage,
  onSaved,
}) {
  const { lang, t } = useLang()
  const en = lang === 'en'
  const documentId = doc.id
  const purpose = doc.type?.authoringPurpose
  const purposeKey = doc.purposeKey
  const [drafts, setDrafts] = useState({})
  const [view, setView] = useState(null)
  const [form, setForm] = useState(null)
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)
  const request = useRef(null)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    request.current = signal
    setView(null)
    setForm(null)
    setSaving(false)
    setError(null)
    setDrafts({})
    getWordCover(projectId, documentId, {
      signal,
      expectedActorId: actor,
    }).then(
      (response) => {
        if (signal.aborted) return
        const data = resolveCover(response, purposeKey)
        if (!data) {
          setError({ status: 404 })
          return
        }
        const kind = numberingKind(data, purpose)
        const initial = coverDraft(data, kind)
        // A suggestion is only a draft in the dialog. Never substitute it
        // for a saved format or reinterpret language-specific cover data.
        const draft = { ...initial }
        if (
          data.canEdit &&
          !readOnly &&
          !data.purposeKey &&
          !initial.format &&
          data.formats.includes(suggestedFormat) &&
          !Object.keys(data.wordCover.details || {}).length
        ) {
          draft.format = suggestedFormat
          if (
            ['tr', 'en'].includes(suggestedLanguage) &&
            !initial.documentTitle &&
            !initial.projectName
          )
            draft.language = suggestedLanguage
        }
        setView({ ...data, kind, initial, presented: draft })
        setForm(draft)
      },
      (err) => {
        if (!signal.aborted) setError(err || { status: 500 })
      },
    )
    return () => {
      controller.abort()
    }
  }, [
    projectId,
    documentId,
    purpose,
    purposeKey,
    retry,
    actor,
    suggestedFormat,
    suggestedLanguage,
    readOnly,
  ])

  const canEdit = view?.canEdit && !readOnly
  const value = form && JSON.stringify(form)
  const dirty = form && value !== JSON.stringify(view.initial)
  // An untouched suggestion can be saved or dismissed without a discard prompt.
  const edited = dirty && value !== JSON.stringify(view.presented)
  const pending = Boolean(edited || saving || Object.keys(drafts).length)
  const { requestClose, dialog } = useUnsavedGuard({ open: true, dirty: pending, onClose })
  const incompatible = form?.format && !view.formats.includes(form.format)
  const invalidPeriod = form?.format === 'tdk38' && !hasReportPeriod(form.details)
  const invalidCode =
    form?.numbering?.mode === 'tdk28' &&
    form.numbering.level === 'component' &&
    !/^[A-Z0-9]{1,16}$/.test(form.numbering.componentCode)
  const stale = error?.status === 409 || error?.status === 403
  const disabled = !dirty || incompatible || stale || invalidPeriod || invalidCode
  const update = (patch) => {
    if (!canEdit || saving || stale) return
    setForm({ ...form, ...patch })
    setError(null)
  }
  const change = (key) => (event) => update({ [key]: event.target.value })
  const changeFormat = ({ target: { value: format } }) => {
    if (!form.details) return update({ format })
    // Keep unsaved text when switching back, but never submit another template's values.
    const initialDetails = (key) => (key === view.initial.format ? view.initial.details : {})
    const next = { ...drafts }
    if (JSON.stringify(form.details) !== JSON.stringify(initialDetails(form.format)))
      next[form.format] = form.details
    const details = next[format] || initialDetails(format)
    delete next[format]
    setDrafts(next)
    update({ format, details })
  }
  const save = async () => {
    if (!canEdit || disabled || saving) return
    const signal = request.current
    if (!signal || signal.aborted) return
    setSaving(true)
    try {
      await saveWordCover(
        projectId,
        documentId,
        view.revision,
        form,
        actor ? { expectedActorId: actor } : undefined,
      )
      if (signal.aborted) return
      emitNotice('toast.raw', 'success', {
        text: t('spec.s.coverDetailsSaved'),
      })
      onClose()
      onSaved?.({ format: form.format, language: form.language })
    } catch (err) {
      if (signal.aborted) return
      setError(err)
      setSaving(false)
    }
  }
  const fields = [
    ['contractName', t('spec.s.contractName'), 300],
    ['contractNumber', t('spec.s.contractNumber'), 100],
    ['cdrl', t('spec.s.cdrlDeliverableNo'), 100],
  ]
  if (form?.format === 'tdk22') fields.push(['reportNumber', t('spec.s.tdk22ReportNo'), 100])
  if (form?.language === 'en') {
    fields.push(
      ['projectName', t('spec.s.englishProjectName'), 300, view.projectName],
      ['documentTitle', t('spec.s.englishTitleLabel'), 300, view.documentTitle],
    )
  }

  const modal = (
    <Modal
      open
      persistent
      guarded
      dirty={pending}
      onClose={() => !saving && requestClose()}
      title={windowTitle(t('spec.s.coverDetails'))}
      subtitle={doc.code}
      maxWidth="max-w-3xl"
      footer={
        <>
          {canEdit && (
            <Button variant="primary" loading={saving} disabled={disabled} onClick={save}>
              {t('spec.s.save')}
            </Button>
          )}
          {!view && error && (
            <Button onClick={() => setRetry((n) => n + 1)}>{t('spec.s.retry2')}</Button>
          )}
          <Button disabled={saving} onClick={requestClose}>
            {t(pending ? 'common.cancel' : 'common.close')}
          </Button>
        </>
      }
    >
      <div
        className="space-y-4 text-[13px] text-ui-text-2"
        data-unsaved-draft={pending}
        data-gate-free=""
      >
        {!view && !error && <p role="status">{t('spec.s.loading')}</p>}
        {view && form && (
          <>
            <CoverFacts
              doc={doc}
              view={view}
              process={process}
              members={members}
              editNumber={canEdit && !pending && !stale && onProperties}
            />
            <SavedContent saved={view.savedContent} />
            {suggestedFormat && canEdit && !view.purposeKey && (
              <p className="rounded-md bg-ui-accent-soft p-2 text-ui-accent-soft-fg">
                {t('spec.s.saveUpdatesTheCoverReviewThe')}
              </p>
            )}
            {!canEdit && (
              <p role="status">
                {view.reason === 'WORD_COVER_SETUP'
                  ? t('spec.s.savingRequiresADatabaseUpdate')
                  : t('spec.s.onlyTheProjectLeadOrDocument')}
              </p>
            )}
            <fieldset disabled={!canEdit || saving || stale} className="grid gap-3 sm:grid-cols-2">
              {view.purposeKey ? (
                <BoundCoverFields format={form.format} language={form.language} />
              ) : (
                <>
                  <Field
                    label={t('spec.s.documentLanguage')}
                    help={t('spec.s.independentOfTheInterfaceLanguage')}
                  >
                    <Select value={form.language} onChange={change('language')}>
                      <option value="tr">Türkçe</option>
                      <option value="en">English</option>
                    </Select>
                  </Field>
                  <Field
                    label={t('spec.s.configurationOutputTemplate')}
                    className="min-w-0"
                    help={
                      !view.formats.length
                        ? t('spec.s.noCompatibleTemplateAvailable')
                        : form.format && !incompatible && t(`tpl.source.${form.format}.hint`)
                    }
                    error={incompatible && t('spec.s.selectACompatibleTemplateOrClear')}
                  >
                    <Select
                      value={form.format}
                      title={
                        form.format && !incompatible ? t(`tpl.source.${form.format}`) : undefined
                      }
                      onChange={changeFormat}
                    >
                      <option value="">{t('spec.s.defaultWordProfile')}</option>
                      {incompatible && (
                        <option disabled value={form.format}>
                          {form.format}
                        </option>
                      )}
                      {view.formats.map((key) => (
                        <option key={key} value={key}>
                          {t(`tpl.source.${key}`)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </>
              )}
              {fields.map(([key, label, maxLength, fallback]) => (
                <Field key={key} label={label}>
                  <Input
                    value={form[key] || ''}
                    onChange={change(key)}
                    maxLength={maxLength}
                    placeholder={fallback || t('spec.s.optional')}
                  />
                </Field>
              ))}
              {Object.keys(drafts).length > 0 && (
                <p role="status" className="text-xs text-ui-warn sm:col-span-2">
                  {t('spec.s.otherTemplatesHaveUnsavedEditsSwitch')}
                </p>
              )}
              {view.savedContent?.versionLabel &&
                (form.format || form.changeSummary) &&
                !incompatible && (
                  <RevisionSummary
                    key={JSON.stringify([
                      projectId,
                      documentId,
                      actor,
                      view.revision,
                      form.language,
                      form.format,
                    ])}
                    projectId={projectId}
                    documentId={documentId}
                    language={form.language}
                    canEdit={canEdit && !stale}
                    value={form.changeSummary}
                    onChange={(changeSummary) => update({ changeSummary })}
                  />
                )}
              {form.details && !incompatible && (
                <TemplateFields
                  key={form.format}
                  format={form.format}
                  fields={coverFields(view, form.format)}
                  details={form.details}
                  invalidPeriod={invalidPeriod}
                  onChange={(details) => update({ details })}
                />
              )}
              {form.numbering && (
                <NumberingFields
                  view={view}
                  kind={view.kind}
                  value={form.numbering}
                  invalidCode={invalidCode}
                  onChange={(numbering) => update({ numbering })}
                />
              )}
            </fieldset>
            <p className="text-xs text-ui-text-3">
              {t('spec.s.wordDownloadsAutomaticallyUseTheSaved')}
            </p>
          </>
        )}
        {error && (
          <p role="alert" className="text-ui-err">
            {coverError(error, view, stale, en, t)}
          </p>
        )}
      </div>
    </Modal>
  )
  return (
    <>
      {modal}
      {dialog}
    </>
  )
}
