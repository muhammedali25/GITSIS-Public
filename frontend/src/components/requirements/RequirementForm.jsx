// ============================================================================
//  RequirementForm.jsx  —  Gereksinim olustur / duzenle formu (hiyerarsi).
//  v4 (kurumsal backend):
//    - text_id SUNUCUDA uretilir (olusturmada gosterilmez; duzenlemede
//      salt-okunur).
//    - DURUM elle girilemez: yeni/bagsiz gereksinim daima 'In Review'. Durum
//      yalnizca bagli/dogrulanmis testlerden OTOMATIK (cascade) hesaplanir.
//    - ALAN (Field) DINAMIK: projeye eklenen alanlardan secilir; form icinden
//      yeni alan eklenebilir.
//    - ONCELIK (Priority), DAL Level ve projeye ozel her turlu ek oznitelik
//      artik sabit degil: Oznitelik Yoneticisi'nde tanimlanan semaya gore
//      DynamicAttributeFields tarafindan otomatik olarak gosterilir.
// ============================================================================
import { useEffect, useId, useRef, useState } from 'react'
import Modal from '../common/Modal.jsx'
import QualityTextarea from '../quality/QualityTextarea.jsx'
import { usePrompt } from '../../hooks/useDialogs.jsx'
import useUnsavedGuard from '../../hooks/useUnsavedGuard.jsx'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import TextIdField from '../common/TextIdField.jsx'
import { textIdChange } from '../../utils/textIdChange.js'
import { errorText } from '../../utils/errors.js'
import useDataModel from '../../hooks/useDataModel.js'
import { IconPlus } from '../common/Icons.jsx'
import AssigneePicker from '../common/AssigneePicker.jsx'
import ChangeNoteField from '../common/ChangeNoteField.jsx'
import ChangeLinkField, { NO_CR, withCrBody } from '../changes/ChangeLinkField.jsx'
import useChangeRequired from '../changes/useChangeRequired.jsx'
import ImpactPreviewPanel from '../impact/ImpactPreviewPanel.jsx'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import CmsDocumentSuggest from './CmsDocumentSuggest.jsx'
import { assigneeIdsOf } from '../../utils/assignees.js'
import { hierarchyErrorKey } from '../../utils/hierarchyOps.js'
import { descriptionForTextarea, stripHtml } from '../../utils/format.js'
import { usePlannedMethods } from '../spec/useSpecResources.js'
import PlannedMethodsField from '../spec/PlannedMethodsField.jsx'
import { canonicalPlannedMethods } from '../../utils/plannedMethods.js'
import DynamicAttributeFields, {
  defaultAttributeValues,
} from '../common/DynamicAttributeFields.jsx'
import { normalizeField } from '../../utils/valueLabels.js'

export default function RequirementForm({
  open,
  onClose,
  editing,
  // Dokumandan metin secilerek acildiginda: formu ON-DOLU baslatir ve olusan
  // gereksinimi kaynak pasaja baglar. Kullanici kaydetmeden once metni
  // SERBESTCE degistirebilir — kaydedilen, kullanicinin son hali olur.
  //   { documentId, documentName, start, end, quote, duplicateOf }
  source = null,
  initialValues = null,
}) {
  const { addRequirement, editRequirement, fields, addField, attributeDefs, personnel, projectId } =
    useApp()
  const { can } = useSafeAuth()
  const { t } = useLang()
  const uid = useId()
  const { ask: askPrompt, dialog: promptDialog } = usePrompt()
  // FE-09: acilista alinan degerlerle karsilastirilir; fark varsa form KIRLI.
  const baseline = useRef('')

  const { model } = useDataModel()
  const type = model.authoringType('requirement', can)
  const canSave = Boolean(editing || type)
  const { methods: plannedMethods } = usePlannedMethods()

  const EMPTY = {
    title: '',
    description: '',
    field: '',
    // Coklu atama: sirali personel id listesi (ilk eleman birincil sorumlu).
    assigneeIds: [],
    relatedDocuments: '',
    // Planlanan dogrulama yontemi: '' | T | A | D | I (Asama 1, dogrulama matrisi).
    plannedMethod: '',
  }

  const [form, setForm] = useState(EMPTY)
  const [customAttrs, setCustomAttrs] = useState({})
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [changeNote, setChangeNote] = useState('')
  // Aşama 3: bağlı değişiklik talebi + anlamı değiştirmeyen düzeltme.
  const [crLink, setCrLink] = useState(NO_CR)
  const [cosmetic, setCosmetic] = useState(false)
  const isEdit = Boolean(editing)

  useEffect(() => {
    if (!open) return
    setError('')
    setChangeNote('')
    setCrLink(NO_CR)
    setCosmetic(false)
    let nextForm
    let nextAttrs
    if (editing) {
      nextForm = {
        text_id: editing.text_id,
        title: editing.title || '',
        description: descriptionForTextarea(editing.description),
        field: editing.field || '',
        assigneeIds: assigneeIdsOf(editing),
        relatedDocuments: (editing.relatedDocuments || []).join(', '),
        plannedMethod: canonicalPlannedMethods(editing.plannedVerificationMethod),
      }
      nextAttrs = editing.attributes || {}
    } else {
      nextForm = { ...EMPTY, ...(initialValues || {}) }
      nextAttrs = defaultAttributeValues(attributeDefs, 'requirement')
    }
    setForm(nextForm)
    setCustomAttrs(nextAttrs)
    baseline.current = JSON.stringify([nextForm, nextAttrs])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing])

  const dirty = open && JSON.stringify([form, customAttrs]) !== baseline.current
  const { requestClose, dialog: guardDialog } = useUnsavedGuard({ open, dirty, onClose })

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))

  const apiErrorMessage = (err) =>
    err.code === 'VERSION_CONFLICT'
      ? t('form.versionConflict')
      : hierarchyErrorKey(err.code)
        ? t(hierarchyErrorKey(err.code))
        : err.message || t('form.saveError')
  const setCustomAttr = (key, value) => setCustomAttrs((a) => ({ ...a, [key]: value }))

  // Yeni alan (Field) ekle — dinamik disiplin secenegi.
  const handleAddField = async () => {
    const name = await askPrompt({
      title: t('field.addTitle'),
      label: t('field.addLabel'),
      placeholder: t('field.addPrompt'),
    })
    if (!name || !name.trim()) return
    try {
      const f = await addField(name.trim())
      setForm((prev) => ({ ...prev, field: f.name }))
    } catch (err) {
      setError(
        err.code === 'VERSION_CONFLICT'
          ? t('form.versionConflict')
          : errorText(err, t, t('form.saveError')),
      )
    }
  }

  // Düzenleme gövdesi (not ve talep bağı hariç): kaydetme ve "Etkiyi göster" önizlemesi aynı gövdeyi kullanır.
  const buildEditBody = () => {
    const rest = {
      ...textIdChange(editing?.text_id, form.text_id),
      title: form.title,
      description: form.description,
      field: form.field || null,
      assigneeIds: form.assigneeIds,
      attributes: customAttrs,
      relatedDocuments: form.relatedDocuments
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    }
    if ((form.plannedMethod || '') !== canonicalPlannedMethods(editing?.plannedVerificationMethod))
      rest.plannedVerificationMethod = form.plannedMethod || null
    return rest
  }
  const { guard: crGuard, dialog: crDialog } = useChangeRequired({
    projectId,
    entityType: 'requirement',
    entityId: editing?.id,
  })

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!canSave || saving) return
    // Baslik ARTIK ZORUNLU DEGIL — bos birakilirsa listelerde/agacta
    // aciklama baslik yerine (kalin + ortalanmis) gosterilir. Ancak YENI kayit
    // icin en az biri dolu olmali (UI-09: tamamen bos kayit olusturulamaz).
    if (!isEdit && !form.title.trim() && !stripHtml(form.description || '').trim()) {
      setError(t('form.needContent'))
      return
    }
    setError('')
    setSaving(true)
    try {
      const payload = {
        title: form.title,
        description: form.description,
        type,
        field: form.field || null,
        // Bos liste = tum atamalari kaldir (bkz. backend/src/assignees.js).
        assigneeIds: form.assigneeIds,
        attributes: customAttrs,
        relatedDocuments: form.relatedDocuments
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      }
      if (isEdit) {
        const rest = buildEditBody()
        if (changeNote.trim()) rest.changeNote = changeNote.trim()
        if (cosmetic) rest.cosmetic = true
        // 409 CHANGE_REQUEST_REQUIRED: talep seçtirip AYNI kaydı yeniden dener.
        await crGuard((cr) => editRequirement(editing.id, withCrBody(rest, cr)), crLink)
      } else {
        if (form.plannedMethod) payload.plannedVerificationMethod = form.plannedMethod
        // Kayit MEVCUT addRequirement akisindan gecer (text_id uretimi, audit,
        // cascade aynen calisir); kaynak yalnizca ek alan olarak tasinir.
        await addRequirement(
          source
            ? {
                ...payload,
                sourceDocumentId: source.documentId,
                sourceStart: source.start,
                sourceEnd: source.end,
                sourceQuote: source.quote,
              }
            : payload,
        )
      }
      onClose()
    } catch (err) {
      setError(apiErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      persistent
      open={open}
      onClose={requestClose}
      title={t(isEdit ? 'form.editTitle' : 'form.newTitle')}
      subtitle={isEdit ? editing?.text_id : t('form.fillAll')}
      footer={
        <>
          <button
            type="submit"
            form="req-form"
            disabled={saving || !canSave}
            className="btn-primary disabled:opacity-60"
          >
            {saving ? t('form.saving') : isEdit ? t('form.saveChanges') : t('form.create')}
          </button>
          <button type="button" onClick={requestClose} className="btn-secondary">
            {t('form.cancel')}
          </button>
        </>
      }
    >
      <form id="req-form" onSubmit={handleSubmit} className="space-y-4">
        <TextIdField original={editing?.text_id} value={form.text_id} onChange={set('text_id')} />
        {source && (
          <div className="rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-xs dark:border-brand-900/60 dark:bg-brand-950/40">
            <div className="font-semibold text-brand-800 dark:text-brand-300">
              {t('docsel.sourceLabel', { name: source.documentName })}
            </div>
            <div className="mt-1 line-clamp-3 italic text-slate-600 dark:text-slate-400">
              “{source.quote}”
            </div>
          </div>
        )}
        {source?.duplicateOf && (
          // UYARI, ENGEL DEGIL: ayni pasajdan turetilmis ikinci bir gereksinim
          // mesrudur.
          <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
            {t('docsel.duplicateWarn', { list: source.duplicateOf })}
          </div>
        )}
        {error && (
          <div
            role="alert"
            data-testid="form-error"
            className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
          >
            {error}
          </div>
        )}

        {/* Metin: ana icerik, once o */}
        <div>
          <label className="label" htmlFor={`${uid}-desc`}>
            {t('form.desc')}
          </label>
          <QualityTextarea
            entityType="requirement"
            itemType={isEdit ? editing.type : type}
            entityId={editing?.id}
            autoFocus={!isEdit}
            id={`${uid}-desc`}
            className="input min-h-[96px] resize-y"
            value={form.description}
            onChange={set('description')}
            placeholder={t('form.descPh')}
          />
        </div>

        <div>
          <label className="label" htmlFor={`${uid}-title`}>
            {t('form.titleLabel')}
          </label>
          <input
            id={`${uid}-title`}
            className="input"
            value={form.title}
            onChange={set('title')}
            placeholder={t('form.titlePh')}
          />
        </div>

        {/* Ilgili dokumanlar (etki analizinde gosterilir) */}
        <div>
          <label className="label" htmlFor={`${uid}-docs`}>
            {t('form.relatedDocs')}
          </label>
          <input
            id={`${uid}-docs`}
            className="input"
            value={form.relatedDocuments}
            onChange={set('relatedDocuments')}
            placeholder={t('form.relatedDocsPh')}
          />
          <p className="mt-1 text-[11px] text-slate-400">{t('form.relatedDocsHint')}</p>
          <CmsDocumentSuggest
            projectId={projectId}
            value={form.relatedDocuments}
            onChange={(v) => setForm((f) => ({ ...f, relatedDocuments: v }))}
          />
        </div>

        {/* Planlanan dogrulama yontemi: bir ya da birkac yontem (T, D, A, C, I) */}
        <div data-testid="planned-method-field">
          <span className="label" id={`${uid}-method`}>
            {t('spec.method.label')}
          </span>
          <PlannedMethodsField
            labelledBy={`${uid}-method`}
            value={form.plannedMethod}
            onChange={(next) => setForm((f) => ({ ...f, plannedMethod: next }))}
            methods={plannedMethods}
            testId="form-planned-method"
          />
        </div>

        {/* Alan (dinamik) */}
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <div>
            <label className="label flex items-center justify-between" htmlFor={`${uid}-field`}>
              <span>{t('form.field')}</span>
              <button
                type="button"
                onClick={handleAddField}
                className="inline-flex items-center gap-0.5 text-[11px] font-bold text-brand-600 hover:underline dark:text-brand-400"
                title={t('field.add')}
              >
                <IconPlus size={12} /> {t('field.add')}
              </button>
            </label>
            <select
              id={`${uid}-field`}
              className="input"
              value={form.field}
              onChange={set('field')}
            >
              <option value="">{t('form.fieldNone')}</option>
              {fields.map((f) => (
                <option key={f.id} value={f.name}>
                  {normalizeField(f.name)}
                </option>
              ))}
            </select>
          </div>

          {/* Sorumlu personel(ler). Sozlukteki "Assigned To" BAGI ile
              karistirilmamali: bu alan isin kimde oldugunu tutar. Bir
              gereksinime BIRDEN FAZLA kisi atanabilir; sira anlamlidir. */}
          <div>
            <label className="label" htmlFor={`${uid}-assignee`}>
              {t('form.assignee')}
            </label>
            <AssigneePicker
              id={`${uid}-assignee`}
              personnel={personnel}
              value={form.assigneeIds}
              onChange={(ids) => setForm((f) => ({ ...f, assigneeIds: ids }))}
              component={model.componentOf(editing?.type ?? type)}
            />
          </div>
        </div>

        {/* Oznitelikler: Priority (varsayilan gelir, silinebilir) ve projeye
            ozel her turlu ek alan — Oznitelik Yoneticisi'nden tanimlanir. */}
        <DynamicAttributeFields
          entityType="requirement"
          values={customAttrs}
          onChange={setCustomAttr}
        />
        {isEdit && <ChangeNoteField value={changeNote} onChange={setChangeNote} />}
        {isEdit && projectId && (
          <>
            <ChangeLinkField
              projectId={projectId}
              entityType="requirement"
              entityId={editing.id}
              value={crLink}
              onChange={setCrLink}
            />
            <ImpactPreviewPanel
              projectId={projectId}
              entityType="requirement"
              entityId={editing.id}
              getChanges={buildEditBody}
              cosmetic={cosmetic}
              onCosmetic={setCosmetic}
              canCosmetic={Boolean(can('manage_change_requests'))}
            />
          </>
        )}
      </form>
      {crDialog}
      {promptDialog}
      {guardDialog}
    </Modal>
  )
}
