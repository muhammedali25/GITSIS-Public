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

function coverError(error, view, stale, en, t) {
  if (!view)
    return en
      ? 'Cover details are unavailable for this document or your access level.'
      : 'Bu doküman veya erişim düzeyi için kapak bilgileri kullanılamıyor.'
  if (stale)
    return en
      ? 'The document or your access changed. Reopen cover details.'
      : 'Belge veya yetkiniz değişti. Kapak bilgilerini yeniden açın.'
  if (error.code === 'TDK28_INVALID') return t('tpl.err.TDK28_INVALID')
  if (error.code === 'WORD_COVER_PERIOD')
    return en ? 'Check the reporting period dates.' : 'Rapor döneminin tarihlerini kontrol edin.'
  if (error.code === 'WORD_COVER_FORMAT') return t('tpl.err.TDK_SOURCE')
  if (error.code === 'WORD_COVER_INVALID')
    return en ? 'Check the cover field values.' : 'Kapak alanlarındaki değerleri kontrol edin.'
  return error.message || (en ? 'Cover details unavailable.' : 'Kapak bilgilerine erişilemedi.')
}

function signerNames(ids, members) {
  return (ids || [])
    .filter(Boolean)
    .map((id) => members?.find((m) => m.id === id || m.userId === id)?.name)
    .filter(Boolean)
    .join(', ')
}

function CoverFacts({ doc, view, process, members, editNumber }) {
  const { lang, t } = useLang()
  const en = lang === 'en'
  // Only use participants already visible to this reader. Never infer signatures from a role.
  const managed = process?.managed || doc.rights?.qdmsManaged
  const approvers = managed
    ? process?.approvalSummary?.approverName || signerNames([process?.approverId], process?.members)
    : signerNames(doc.approverIds, members)
  const date = view.configurationDate && new Date(view.configurationDate)
  const facts = [
    [en ? 'Project' : 'Proje', view.projectName],
    [en ? 'Document title' : 'Doküman başlığı', view.documentTitle],
    [en ? 'Official document no.' : 'Resmî doküman no', view.documentNumber, editNumber],
    [en ? 'Prepared by (owner)' : 'Hazırlayan (doküman sahibi)', doc.ownerName],
    [en ? 'Reviewer' : 'Gözden geçiren', signerNames(process?.reviewerIds, process?.members)],
    [en ? 'Controller' : 'Kontrol eden', signerNames(process?.controllerIds, process?.members)],
    [en ? 'Approver' : 'Onaylayan', approvers],
    [en ? 'Version' : 'Sürüm', process?.versionLabel || doc.versionLabel],
    [
      en ? 'Configuration date' : 'Konfigürasyon tarihi',
      date && Number.isFinite(date.getTime()) && formatDate(date, { timeZone: 'Europe/Istanbul' }),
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
  const request = useRef(0)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const id = ++request.current
    setView(null)
    setForm(null)
    setSaving(false)
    setError(null)
    setDrafts({})
    getWordCover(projectId, documentId).then(
      (response) => {
        if (id !== request.current) return
        const data = resolveCover(response, purposeKey)
        if (!data) {
          setError({ status: 404 })
          return
        }
        const kind = numberingKind(data, purpose)
        const initial = coverDraft(data, kind)
        setView({ ...data, kind, initial })
        setForm(initial)
      },
      (err) => {
        if (id === request.current) setError(err || { status: 500 })
      },
    )
    return () => {
      request.current++
    }
  }, [projectId, documentId, purpose, purposeKey, retry])

  const canEdit = view?.canEdit && !readOnly
  const dirty = form && JSON.stringify(form) !== JSON.stringify(view.initial)
  const pending = Boolean(dirty || saving || Object.keys(drafts).length)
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
    const id = request.current
    setSaving(true)
    try {
      await saveWordCover(projectId, documentId, view.revision, form)
      if (id !== request.current) return
      emitNotice('toast.raw', 'success', {
        text: en ? 'Cover details saved.' : 'Kapak bilgileri kaydedildi.',
      })
      onClose()
    } catch (err) {
      if (id !== request.current) return
      setError(err)
      setSaving(false)
    }
  }
  const fields = [
    ['contractName', en ? 'Contract name' : 'Sözleşme adı', 300],
    ['contractNumber', en ? 'Contract number' : 'Sözleşme no', 100],
    ['cdrl', en ? 'CDRL / Deliverable no.' : 'SDİL / Çıktı No', 100],
  ]
  if (form?.format === 'tdk22')
    fields.push(['reportNumber', en ? 'TDK 22 report no.' : 'TDK 22 rapor no', 100])
  if (form?.language === 'en') {
    fields.push(
      ['projectName', en ? 'English project name' : 'İngilizce proje adı', 300, view.projectName],
      ['documentTitle', en ? 'English title' : 'İngilizce başlık', 300, view.documentTitle],
    )
  }

  const modal = (
    <Modal
      open
      persistent
      dirty={pending}
      onClose={() => !saving && requestClose()}
      title={en ? 'Cover details' : 'Kapak Bilgileri'}
      subtitle={doc.code}
      maxWidth="max-w-3xl"
      footer={
        <>
          <Button disabled={saving} onClick={requestClose}>
            {t(pending ? 'common.cancel' : 'common.close')}
          </Button>
          {!view && error && (
            <Button onClick={() => setRetry((n) => n + 1)}>{en ? 'Retry' : 'Yeniden dene'}</Button>
          )}
          {canEdit && (
            <Button variant="primary" loading={saving} disabled={disabled} onClick={save}>
              {en ? 'Save' : 'Kaydet'}
            </Button>
          )}
        </>
      }
    >
      <div
        className="space-y-4 text-[13px] text-ui-text-2"
        data-unsaved-draft={pending}
        data-gate-free=""
      >
        {!view && !error && <p role="status">{en ? 'Loading…' : 'Yükleniyor…'}</p>}
        {view && form && (
          <>
            <CoverFacts
              doc={doc}
              view={view}
              process={process}
              members={members}
              editNumber={canEdit && !pending && !stale && onProperties}
            />
            {!canEdit && (
              <p role="status">
                {view.reason === 'WORD_COVER_SETUP'
                  ? en
                    ? 'Saving requires a database update.'
                    : 'Kayıt için veritabanı güncellemesi gerekiyor.'
                  : en
                    ? 'Only the project lead or document owner can edit a writable draft.'
                    : 'Yalnızca proje yürütücüsü veya doküman sahibi düzenlemeye açık taslakta değişiklik yapabilir.'}
              </p>
            )}
            <fieldset disabled={!canEdit || saving || stale} className="grid gap-3 sm:grid-cols-2">
              {view.purposeKey ? (
                <BoundCoverFields format={form.format} language={form.language} />
              ) : (
                <>
                  <Field
                    label={en ? 'Document language' : 'Doküman dili'}
                    help={
                      en ? 'Independent of the interface language.' : 'Arayüz dilinden bağımsızdır.'
                    }
                  >
                    <Select value={form.language} onChange={change('language')}>
                      <option value="tr">Türkçe</option>
                      <option value="en">English</option>
                    </Select>
                  </Field>
                  <Field
                    label={en ? 'Configuration output template' : 'Konfigürasyon çıktı şablonu'}
                    className="min-w-0"
                    help={
                      !view.formats.length
                        ? en
                          ? 'No compatible template available.'
                          : 'Uygun şablon bulunamadı.'
                        : form.format && !incompatible && t(`tpl.source.${form.format}.hint`)
                    }
                    error={
                      incompatible &&
                      (en
                        ? 'Select a compatible template or clear the selection.'
                        : 'Uygun bir şablon seçin veya seçimi kaldırın.')
                    }
                  >
                    <Select
                      value={form.format}
                      title={
                        form.format && !incompatible ? t(`tpl.source.${form.format}`) : undefined
                      }
                      onChange={changeFormat}
                    >
                      <option value="">
                        {en ? 'Default Word profile' : 'Varsayılan Word profili'}
                      </option>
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
                    placeholder={fallback || (en ? 'Optional' : 'İsteğe bağlı')}
                  />
                </Field>
              ))}
              {Object.keys(drafts).length > 0 && (
                <p role="status" className="text-xs text-ui-warn sm:col-span-2">
                  {en
                    ? 'Other templates have unsaved edits. Switch back to review them. Only the selected template’s fields will be saved.'
                    : 'Başka şablonlarda kaydedilmemiş değişiklikler var. İncelemek için o şablona dönün. Yalnızca seçili şablonun alanları kaydedilir.'}
                </p>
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
              {en
                ? 'Word downloads automatically use the saved template. TDK downloads are previews. The official file is generated at configuration.'
                : 'Word çıktısı kayıtlı şablonu otomatik kullanır. İndirilen TDK dosyaları taslak önizlemedir. Resmî dosya konfigürasyon sırasında oluşturulur.'}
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
