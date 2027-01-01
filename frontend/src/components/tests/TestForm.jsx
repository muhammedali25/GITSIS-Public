// ============================================================================
//  TestForm.jsx  —  Test senaryosu olustur / duzenle formu.
//    - Alan ARTIK ELLE girilir. Bir gereksinime Verifies bagi kurmak bu
//      degeri OTOMATIK doldurmaz (bir test birden fazla gereksinimi
//      dogrulayabilir; otomatik kopyalama anlamsizdir).
//    - Test SONUCU (Passed/Failed/In Review) burada ELLE girilmez: her yeni
//      test 'In Review' baslar, sonucunu SADECE tablodaki Onay/Reddet
//      aksiyonlari belirler (bkz. TestCases.jsx) — tek editorun formdan
//      sessizce "Passed" yazip bagli gereksinimi dogrulanmis saymasi
//      onlenir; sonuc daima onay yetkisi olan biri(leri) uzerinden gecer.
//    - Oncelik, DAL ve projeye ozel her turlu ek oznitelik artik sabit
//      degil: Oznitelik Yoneticisi'nde tanimlanan semaya gore
//      DynamicAttributeFields tarafindan otomatik olarak gosterilir.
//    - text_id SUNUCUDA uretilir.
// ============================================================================
import { useEffect, useId, useRef, useState } from 'react'
import Modal from '../common/Modal.jsx'
import QualityTextarea from '../quality/QualityTextarea.jsx'
import RichTextEditor from '../common/RichTextEditor.jsx'
import { TadTextEditor } from '../spec/TadText.jsx'
import { hasRichDefinition, isTadField, isTadRich } from '../spec/tadText.js'
import { cleanEditorHtml } from '../../utils/richDom.js'
import { isRichValue } from '../quality/qualityUtils.js'
import { usePrompt } from '../../hooks/useDialogs.jsx'
import useUnsavedGuard from '../../hooks/useUnsavedGuard.jsx'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import TextIdField from '../common/TextIdField.jsx'
import { textIdChange } from '../../utils/textIdChange.js'
import { IconPlus } from '../common/Icons.jsx'
import AssigneePicker from '../common/AssigneePicker.jsx'
import ChangeNoteField from '../common/ChangeNoteField.jsx'
import ChangeLinkField, { NO_CR, withCrBody } from '../changes/ChangeLinkField.jsx'
import useChangeRequired from '../changes/useChangeRequired.jsx'
import ImpactPreviewPanel from '../impact/ImpactPreviewPanel.jsx'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { assigneeIdsOf } from '../../utils/assignees.js'
import useDataModel from '../../hooks/useDataModel.js'
import { descriptionForTextarea, stripHtml } from '../../utils/format.js'
import StepsEditor from './StepsEditor.jsx'
import {
  VERIFICATION_METHODS,
  DEFAULT_VERIFICATION_METHOD,
  stepsToForm,
  stepsFromForm,
} from '../../utils/testVerification.js'
import DynamicAttributeFields, {
  defaultAttributeValues,
} from '../common/DynamicAttributeFields.jsx'
import { normalizeField } from '../../utils/valueLabels.js'

export default function TestForm({ open, onClose, editing, onCreated }) {
  const { addTestCase, editTestCase, fields, addField, attributeDefs, personnel, projectId } =
    useApp()
  const { can } = useSafeAuth()
  const { t } = useLang()
  const uid = useId()
  const { ask: askPrompt, dialog: promptDialog } = usePrompt()
  const baseline = useRef('')
  const { model } = useDataModel()
  const type = model.authoringType('test', can)
  const canSave = Boolean(editing || type)
  const EMPTY = {
    title: '',
    description: '',
    field: '',
    // Coklu atama: sirali personel id listesi (ilk eleman birincil sorumlu).
    assigneeIds: [],
    verificationMethod: DEFAULT_VERIFICATION_METHOD,
    preconditions: '',
  }

  const [stepRows, setStepRows] = useState([])
  const [uploads, setUploads] = useState(0)
  const richTest = Boolean(hasRichDefinition(editing))
  const richDescription = richTest || isRichValue(editing?.description)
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
    let nextSteps
    let nextAttrs
    if (editing) {
      nextForm = {
        text_id: editing.text_id,
        title: editing.title || '',
        description: richDescription
          ? editing.description || ''
          : descriptionForTextarea(editing.description),
        field: editing.field || '',
        assigneeIds: assigneeIdsOf(editing),
        verificationMethod: editing.verificationMethod || DEFAULT_VERIFICATION_METHOD,
        preconditions: editing.preconditions || '',
      }
      nextSteps = stepsToForm(editing.steps)
      nextAttrs = editing.attributes || {}
    } else {
      nextForm = EMPTY
      nextSteps = []
      nextAttrs = defaultAttributeValues(attributeDefs, 'testcase')
    }
    setForm(nextForm)
    setStepRows(nextSteps)
    setCustomAttrs(nextAttrs)
    baseline.current = JSON.stringify([nextForm, nextSteps, nextAttrs])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing])

  const dirty =
    open && (uploads > 0 || JSON.stringify([form, stepRows, customAttrs]) !== baseline.current)
  const richBlocked =
    uploads > 0 ||
    (richTest &&
      (form.preconditions.length > 10000 ||
        Object.entries(customAttrs).some(
          ([k, v]) => isTadField(k) && isTadRich(v) && v.length > 20000,
        )))
  const { requestClose, dialog: guardDialog } = useUnsavedGuard({ open, dirty, onClose })

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))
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
          : err.message || t('form.saveError'),
      )
    }
  }

  // Düzenleme gövdesi: kaydetme ve "Etkiyi göster" önizlemesi aynı gövdeyi kullanır.
  const buildBody = () => ({
    ...textIdChange(editing?.text_id, form.text_id),
    steps: stepsFromForm(stepRows).steps || [],
    verificationMethod: form.verificationMethod,
    preconditions: form.preconditions,
    title: form.title,
    description: form.description,
    field: form.field || null,
    assigneeIds: form.assigneeIds,
    attributes: customAttrs,
  })
  const { guard: crGuard, dialog: crDialog } = useChangeRequired({
    projectId,
    entityType: 'testcase',
    entityId: editing?.id,
  })

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!canSave || saving || richBlocked) return
    // Baslik ARTIK ZORUNLU DEGIL — bos birakilirsa listelerde tanim baslik
    // yerine (kalin + ortalanmis) gosterilir.
    const parsed = stepsFromForm(stepRows)
    if (parsed.error) {
      setError(t(parsed.error.key, { n: parsed.error.n }))
      return
    }
    // YENI test: baslik, aciklama ya da en az bir adim olmali (UI-09).
    if (
      !isEdit &&
      !form.title.trim() &&
      !stripHtml(form.description || '').trim() &&
      parsed.steps.length === 0
    ) {
      setError(t('test.fill'))
      return
    }
    setError('')
    setSaving(true)
    try {
      const payload = {
        ...textIdChange(editing?.text_id, form.text_id),
        steps: parsed.steps,
        verificationMethod: form.verificationMethod,
        preconditions: form.preconditions,
        title: form.title,
        description: form.description,
        field: form.field || null,
        // Bos liste = tum atamalari kaldir (bkz. backend/src/assignees.js).
        assigneeIds: form.assigneeIds,
        attributes: customAttrs,
      }
      if (isEdit)
        await crGuard(
          (cr) =>
            editTestCase(
              editing.id,
              withCrBody(
                {
                  ...payload,
                  ...(changeNote.trim() ? { changeNote: changeNote.trim() } : {}),
                  ...(cosmetic ? { cosmetic: true } : {}),
                },
                cr,
              ),
            ),
          crLink,
        )
      else {
        const added = await addTestCase({ ...payload, type })
        onCreated?.(added)
      }
      onClose()
    } catch (err) {
      setError(
        err.code === 'VERSION_CONFLICT'
          ? t('form.versionConflict')
          : err.message || t('form.saveError'),
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      persistent
      open={open}
      onClose={requestClose}
      title={t(isEdit ? 'test.editTitle' : 'test.newTitle')}
      subtitle={isEdit ? editing?.text_id : t('test.fill')}
      footer={
        <>
          <button
            type="submit"
            form="test-form"
            disabled={saving || !canSave || richBlocked}
            className="btn-primary disabled:opacity-60"
          >
            {saving ? t('form.saving') : isEdit ? t('form.saveChanges') : t('form.createTest')}
          </button>
          <button type="button" onClick={requestClose} className="btn-secondary">
            {t('form.cancel')}
          </button>
        </>
      }
    >
      <form id="test-form" onSubmit={handleSubmit} className="space-y-4">
        <TextIdField original={editing?.text_id} value={form.text_id} onChange={set('text_id')} />
        {error && (
          <div
            role="alert"
            data-testid="form-error"
            className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
          >
            {error}
          </div>
        )}

        <div>
          <label className="label" htmlFor={`${uid}-desc`}>
            {t('form.desc')}
          </label>
          {richDescription ? (
            <RichTextEditor
              inputId={`${uid}-desc`}
              ariaLabel={t('form.desc')}
              value={cleanEditorHtml(form.description)}
              onChange={(description) => setForm((f) => ({ ...f, description }))}
              onUploadDelta={setUploads}
              itemClearance={editing?.clearanceLevel}
              minHeight={96}
              quality={{ itemType: editing.type, entityType: 'testcase', entityId: editing.id }}
            />
          ) : (
            <QualityTextarea
              entityType="testcase"
              itemType={isEdit ? editing.type : type}
              entityId={editing?.id}
              autoFocus={!isEdit}
              id={`${uid}-desc`}
              className="input min-h-[96px] resize-y"
              value={form.description}
              onChange={set('description')}
              placeholder={t('test.descPh')}
            />
          )}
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
            placeholder={t('test.titlePh')}
          />
        </div>

        {/* Dogrulama yontemi, on kosullar ve adimlar: bunlari duzenlemek oylari
            sifirlar ve onceki kosumlari "eski" (stale) yapar. */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="label" htmlFor="tc-method">
              {t('tv.method')}
            </label>
            <select
              id="tc-method"
              className="input"
              value={form.verificationMethod}
              onChange={set('verificationMethod')}
            >
              {VERIFICATION_METHODS.map((m) => (
                <option key={m} value={m}>
                  {t(`tv.method.${m}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="tc-preconditions">
              {t('tv.preconditions')}
            </label>
            {richTest ? (
              <TadTextEditor
                id="tc-preconditions"
                label={t('tv.preconditions')}
                value={form.preconditions}
                onChange={(preconditions) => setForm((f) => ({ ...f, preconditions }))}
                onUploadDelta={setUploads}
                itemClearance={editing?.clearanceLevel}
                limit={10000}
              />
            ) : (
              <textarea
                id="tc-preconditions"
                className="input min-h-[42px] resize-y"
                value={form.preconditions}
                maxLength={10000}
                onChange={set('preconditions')}
                placeholder={t('tv.preconditionsPh')}
              />
            )}
          </div>
        </div>
        <div>
          <span className="label" id={`${uid}-steps-label`}>
            {t('tv.steps')}
          </span>
          <StepsEditor
            rich={richTest}
            onUploadDelta={setUploads}
            itemClearance={editing?.clearanceLevel}
            projectId={projectId}
            entityId={isEdit ? editing?.id : undefined}
            rows={stepRows}
            onChange={setStepRows}
          />
          {isEdit && (
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              {t('tv.editResetNote')}
            </p>
          )}
        </div>

        {/* Alan (dinamik). Test Sonucu artik burada degil — bkz. TestCases.jsx
            tablosundaki Onay/Reddet aksiyonlari. */}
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
          <select id={`${uid}-field`} className="input" value={form.field} onChange={set('field')}>
            <option value="">{t('form.fieldNone')}</option>
            {fields.map((f) => (
              <option key={f.id} value={f.name}>
                {normalizeField(f.name)}
              </option>
            ))}
          </select>
        </div>

        {/* Sorumlu personel(ler) — sozlukteki "Assigned To" bagindan
            bagimsizdir. Bir teste BIRDEN FAZLA kisi atanabilir; sira
            anlamlidir (ilk kisi birincil sorumlu). */}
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

        {/* Oznitelikler: Priority (varsayilan gelir, silinebilir) ve projeye
            ozel her turlu ek alan — Oznitelik Yoneticisi'nden tanimlanir. */}
        <DynamicAttributeFields
          entityType="testcase"
          renderText={
            richTest
              ? (def, id, value) =>
                  isTadField(def.key) && isTadRich(editing.attributes?.[def.key]) ? (
                    <TadTextEditor
                      id={id}
                      label={def.label}
                      value={value}
                      onChange={(next) => setCustomAttr(def.key, next)}
                      onUploadDelta={setUploads}
                      itemClearance={editing.clearanceLevel}
                      limit={20000}
                    />
                  ) : null
              : undefined
          }
          values={customAttrs}
          onChange={setCustomAttr}
        />
        {isEdit && <ChangeNoteField value={changeNote} onChange={setChangeNote} />}
        {isEdit && projectId && (
          <>
            <ChangeLinkField
              projectId={projectId}
              entityType="testcase"
              entityId={editing.id}
              value={crLink}
              onChange={setCrLink}
            />
            <ImpactPreviewPanel
              projectId={projectId}
              entityType="testcase"
              entityId={editing.id}
              getChanges={buildBody}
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
