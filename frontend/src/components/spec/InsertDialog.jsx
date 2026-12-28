// ============================================================================
//  InsertDialog.jsx — Belgeye gereksinim / test maddesi ekleme:
//  Tür, etkin proje modelinden okunur. Üst belge veya geçmiş kayıtlar tür belirlemez.
//  `onSubmit(body)` düğüm gövdesini (kind, requirement/requirementId/testCaseId) alır ve
//  oluşturmayı çağıranın yapmasını bekler; hata fırlatırsa burada gösterilir.
// ============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Modal from '../common/Modal.jsx'
import QualityTextarea from '../quality/QualityTextarea.jsx'
import RichTextEditor from '../common/RichTextEditor.jsx'
import { isBlankHtml } from '../../utils/richDom.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button, Field, Input, SearchInput, Select } from '../ui/index.js'
import { listUnfiled, specErrorText } from '../../services/specDocumentsService.js'
import { tdk28Groups } from '../../services/wordCoverService.js'
import { getDisplayLabel } from '../../utils/format.js'
import { foldLoose } from '../../utils/search.js'
import { nativeDocumentFormat } from '../../utils/documentView.js'
import useDataModel from '../../hooks/useDataModel.js'
import useUnsavedGuard from '../../hooks/useUnsavedGuard.jsx'
import StepsEditor from '../tests/StepsEditor.jsx'
import { stepAttributes } from './tadSteps.js'
import TadSections from './TadSections.jsx'
import { tadLinkConflict, tadLinkError, tadRefreshMessage } from './tadRequirements.js'
import PlannedMethodsField from './PlannedMethodsField.jsx'
import { insertTypesFor } from './documentModel.js'
import {
  DEFAULT_VERIFICATION_METHOD,
  VERIFICATION_METHODS,
  verificationMethodLabel,
  stepsFromForm,
} from '../../utils/testVerification.js'
import DynamicAttributeFields, {
  defaultAttributeValues,
} from '../common/DynamicAttributeFields.jsx'
import { useApp } from '../../context/AppContext.jsx'

const tadGroupLabel = (node) => {
  const category = node.attributes?.tadCategory
  return [node.number, category?.role === 'cases' && category.code, node.heading]
    .filter(Boolean)
    .join(' · ')
}

function PickList({ rows, value, onChange, render, empty }) {
  return rows.length === 0 ? (
    <p className="py-3 text-sm text-ui-text-3" role="status">
      {empty}
    </p>
  ) : (
    <ul
      role="listbox"
      className="max-h-64 overflow-y-auto rounded-md border border-ui-line"
      data-testid="pick-list"
    >
      {rows.map((r) => (
        <li key={r.id} role="option" aria-selected={value === r.id}>
          <label
            className={`flex cursor-pointer items-center gap-2 border-b border-ui-line px-2.5 py-1.5 text-[13px] last:border-b-0 ${
              value === r.id ? 'bg-ui-accent-soft' : 'hover:bg-ui-surface-2'
            }`}
          >
            <input
              type="radio"
              name="pick"
              checked={value === r.id}
              onChange={() => onChange(r.id)}
            />
            {render(r)}
          </label>
        </li>
      ))}
    </ul>
  )
}

export default function InsertDialog(props) {
  // A workbook has no editable document nodes or cover numbering policy.
  if (nativeDocumentFormat(props.doc) === 'xlsx') return null
  return <ItemInsertDialog {...props} />
}

function ItemInsertDialog({
  tadNumber,
  tadGroups = [],
  tadParentId,
  onTadGroupChange,
  open,
  mode,
  onClose,
  onSubmit,
  projectId,
  doc,
  testCases = [],
  methods = [],
  can = null,
}) {
  const { t, lang } = useLang()
  const app = useApp()
  const attributeDefs = app?.attributeDefs
  const { model } = useDataModel()
  const isCategory = mode === 'tad-category'
  const isTest = mode === 'testItem-new' || mode === 'testItem'
  const tadForm =
    mode === 'testItem-new' &&
    Boolean(tadNumber || doc?.purposeKey === 'tdk21' || doc?.type?.role === 'test-description')
  const [uploads, setUploads] = useState(0)
  const needsCategory =
    isTest && tadGroups.length > 0 && !tadGroups.some((g) => g.id === tadParentId)
  const isNew = mode === 'requirement-new' || mode === 'testItem-new'
  const entity = isTest ? 'test' : 'requirement'
  const [type] = insertTypesFor(doc?.type, entity, { model, can: isNew ? can : null })
  const readable = Boolean(type && (!can || can('read', model.componentOf(type))))
  const [stepRows, setStepRows] = useState([])
  const [preconditions, setPreconditions] = useState('')
  const [tad, setTad] = useState({})
  const [tadLinks, setTadLinks] = useState()
  const [tadRefresh, setTadRefresh] = useState(0)
  const [vMethod, setVMethod] = useState(DEFAULT_VERIFICATION_METHOD)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [attrs, setAttrs] = useState({})
  const [method, setMethod] = useState('')
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState('')
  const [unfiled, setUnfiled] = useState({ rows: [], next: null, total: 0, loading: false })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [pristine, setPristine] = useState(null)
  const isRequirement = mode === 'requirement-new'
  const [groupOptions, setGroupOptions] = useState(null)
  const [tdk28Group, setTdk28Group] = useState('')
  const draft = JSON.stringify([method, attrs, tdk28Group])
  const dirty =
    (isCategory && Boolean(title)) ||
    (isRequirement && Boolean(title || description || (pristine && draft !== pristine))) ||
    (mode === 'testItem-new' &&
      Boolean(
        uploads ||
        title ||
        description ||
        preconditions ||
        tadLinks ||
        Object.values(tad).some(Boolean) ||
        stepRows.some((s) => s.action || s.expected),
      ))
  const { requestClose, dialog } = useUnsavedGuard({ open, dirty, onClose })

  useEffect(() => {
    if (!open) return
    setStepRows([])
    setPreconditions('')
    setTad({})
    setTadLinks(undefined)
    setVMethod(DEFAULT_VERIFICATION_METHOD)
    setTitle('')
    setDescription('')
    const defaults = defaultAttributeValues(attributeDefs || [], 'requirement')
    setPristine(JSON.stringify(['', defaults, '']))
    setAttrs(defaults)
    setMethod('')
    setQuery('')
    setPicked('')
    setError('')
    setBusy(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode])

  const documentId = doc?.id
  const latestDoc = useRef(doc)
  latestDoc.current = doc
  useEffect(() => {
    setGroupOptions(null)
    setTdk28Group('')
    if (!open || !isRequirement || !readable) return
    let active = true
    void tdk28Groups(projectId, latestDoc.current).then((options) => {
      if (active) setGroupOptions(options)
    })
    return () => {
      active = false
    }
  }, [open, isRequirement, readable, projectId, documentId])

  const loadUnfiled = async (cursor) => {
    setUnfiled((u) => ({ ...u, loading: true }))
    try {
      const res = await listUnfiled(projectId, { limit: 200, ...(cursor ? { cursor } : {}) })
      setUnfiled((u) => ({
        rows: cursor ? [...u.rows, ...(res.data || [])] : res.data || [],
        next: res.nextCursor || null,
        total: res.total ?? 0,
        loading: false,
      }))
    } catch (err) {
      setError(specErrorText(err, t))
      setUnfiled((u) => ({ ...u, loading: false }))
    }
  }
  useEffect(() => {
    if (open && readable && mode === 'requirement-existing') loadUnfiled(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, readable, projectId])

  const rows = useMemo(() => {
    if (!readable) return []
    const q = foldLoose(query)
    const base = mode === 'testItem' ? testCases : unfiled.rows
    return base
      .filter((r) => !r.type || r.type === type)
      .filter((r) => !q || foldLoose(`${r.text_id} ${getDisplayLabel(r).text}`).includes(q))
      .slice(0, 400)
  }, [mode, query, testCases, unfiled.rows, readable, type])

  const body = () => {
    if (isCategory) return { title: title.trim() }
    if (mode === 'requirement-new')
      return {
        kind: 'requirement',
        ...(groupOptions && tdk28Group ? { tdk28Group } : {}),
        requirement: {
          type,
          title: title.trim(),
          ...(description.trim() ? { description: description.trim() } : {}),
          ...(Object.keys(attrs).length ? { attributes: attrs } : {}),
          ...(method ? { plannedVerificationMethod: method } : {}),
        },
      }
    if (mode === 'requirement-existing') return { kind: 'requirement', requirementId: picked }
    if (mode === 'testItem-new') {
      const { steps } = stepsFromForm(stepRows)
      // Pasted library images inherit the document level. Keep the original
      // creation default for cases without a document-scoped image.
      const hasImage =
        tadForm &&
        doc?.clearanceLevel > 1 &&
        [
          description,
          preconditions,
          ...Object.values(tad),
          ...steps.flatMap((s) => [s.action, s.expected]),
        ].some((text) => /<img\b[^>]*\bdata-file-id=/i.test(text))
      return {
        kind: 'testItem',
        testCase: {
          type,
          title: title.trim(),
          ...(hasImage ? { clearanceLevel: doc.clearanceLevel } : {}),
          ...(description.trim() ? { description: description.trim() } : {}),
          verificationMethod: vMethod,
          ...(preconditions.trim() ? { preconditions: preconditions.trim() } : {}),
          ...(tadNumber
            ? {
                attributes: Object.fromEntries(
                  Object.entries(stepAttributes(tad, stepRows)).filter(([, v]) => v.trim()),
                ),
                ...(tadLinks?.add.length ? { tadLinks: { add: tadLinks.add } } : {}),
              }
            : {}),
          ...(steps.length ? { steps } : {}),
        },
      }
    }
    return { kind: 'testItem', testCaseId: picked }
  }
  const asksDetails =
    Boolean(groupOptions) ||
    (attributeDefs || []).some(
      (d) => d.required && d.defaultValue == null && ['requirement', 'both'].includes(d.entityType),
    )
  const stepsError = mode === 'testItem-new' ? stepsFromForm(stepRows).error : null
  const noTypes = !isCategory && !readable
  // Yeni kayıt: metin ya da başlık (testte en az bir adım da) yeter; tamamen boş kayıt olmaz.
  const hasContent =
    Boolean(title.trim() || (tadForm ? !isBlankHtml(description) : description.trim())) ||
    (mode === 'testItem-new' && Boolean(stepsFromForm(stepRows).steps?.length))
  const ready = isCategory
    ? Boolean(title.trim())
    : !noTypes &&
      !needsCategory &&
      !uploads &&
      (!tadForm ||
        (preconditions.length <= 10000 && Object.values(tad).every((s) => s.length <= 20000))) &&
      (isNew ? hasContent && !stepsError : rows.some((r) => r.id === picked))

  const textRef = useRef(null)
  const titleRef = useRef(null)
  const focusFirst = useCallback(() => {
    const target = tadForm
      ? textRef.current?.querySelector('[contenteditable="true"]')
      : titleRef.current?.querySelector('input')
    target?.focus({ preventScroll: true })
  }, [tadForm])
  useEffect(() => {
    if (open && tadForm) focusFirst()
  }, [open, tadForm, focusFirst])
  const submit = async ({ another = false } = {}) => {
    if (!ready || busy) return
    setBusy(true)
    setError('')
    try {
      await onSubmit(body(), another ? { keepOpen: true } : undefined)
      if (another) {
        setPristine(draft)
        // "Ekle ve yenisini ekle": tip, yöntem ve öznitelikler kalır; metin + başlık sıfırlanır.
        setTitle('')
        setDescription('')
        setStepRows([])
        setPreconditions('')
        setTad({})
        setTadLinks(undefined)
        setTadRefresh((n) => n + 1)
        setBusy(false)
        requestAnimationFrame(focusFirst)
      }
    } catch (err) {
      if (tadNumber && mode === 'testItem-new' && tadLinkConflict(err?.code)) {
        setTadRefresh((n) => n + 1)
        setError(tadRefreshMessage(lang))
      } else setError((tadNumber && tadLinkError(err?.code, t)) || specErrorText(err, t))
      setBusy(false)
    }
  }

  // Satır içi kutuyla aynı sıra: Başlık (odak burada), Metin. TAD formunda önce metin gelir.
  const titleField = (
    <div ref={titleRef}>
      <Field label={t('form.titleLabel')}>
        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={500}
          autoFocus={!tadForm}
          data-testid="insert-title"
        />
      </Field>
    </div>
  )
  const contentFields = (rows) => (
    <>
      {!tadForm && titleField}
      {tadForm ? (
        <div ref={textRef}>
          <span className="mb-1 block text-xs font-semibold text-ui-text-2">{t('form.desc')}</span>
          <RichTextEditor
            value={description}
            onChange={(html) => setDescription(isBlankHtml(html) ? '' : html)}
            onUploadDelta={setUploads}
            minHeight={96}
            ariaLabel={t('form.desc')}
            testId="insert-description"
            quality={{ itemType: type, entityType: 'testcase' }}
            selectionTools
          />
        </div>
      ) : (
        <Field label={t('form.desc')}>
          <QualityTextarea
            entityType={mode === 'testItem-new' ? 'testcase' : 'requirement'}
            itemType={type}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={rows}
            className="ui-focus w-full rounded-md border border-ui-field bg-ui-surface px-2.5 py-1.5 text-[13px] text-ui-text"
            data-testid="insert-description"
          />
        </Field>
      )}
      {tadForm && titleField}
      {!hasContent && (
        <p className="text-xs text-ui-text-3" data-testid="insert-need-content">
          {t(mode === 'testItem-new' ? 'test.fill' : 'form.fillAll')}
        </p>
      )}
    </>
  )

  const titleKey = {
    'requirement-new': 'spec.insert.newReq',
    'requirement-existing': 'spec.insert.existingReq',
    testItem: 'spec.insert.testItem',
    'testItem-new': 'spec.insert.newTest',
  }[mode]
  let dialogTitle = t(titleKey || 'spec.insert.menu')
  if (isCategory) dialogTitle = t('spec.s.addCategory')
  if (tadNumber && isTest) {
    if (isNew) dialogTitle = t('spec.s.newTestCase')
    dialogTitle = tadNumber + ' · ' + dialogTitle
  }
  const form = (
    <Modal
      open={open}
      onClose={busy ? () => {} : requestClose}
      title={dialogTitle}
      maxWidth={tadNumber && mode === 'testItem-new' ? 'max-w-3xl' : 'max-w-lg'}
      persistent
      footer={
        <>
          <Button
            variant="primary"
            onClick={() => submit()}
            loading={busy}
            disabled={!ready}
            data-testid="insert-submit"
          >
            {t('spec.insert.add')}
          </Button>
          {isNew && (
            <Button
              onClick={() => submit({ another: true })}
              disabled={!ready || busy}
              data-testid="insert-submit-another"
            >
              {t('spec.insert.addAnother')}
            </Button>
          )}
          <Button onClick={requestClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
        </>
      }
    >
      <div
        className="space-y-3"
        data-testid="insert-dialog"
        data-mode={mode}
        data-unsaved-draft={dirty || undefined}
        inert={busy ? '' : undefined}
      >
        {noTypes && (
          <p role="status" className="text-sm text-ui-warn" data-testid="insert-no-types">
            {t('spec.insert.noTypes')}
          </p>
        )}
        {isTest && (tadGroups.length > 1 || needsCategory) && (
          <Field label={t('spec.s.testCategory')}>
            <Select
              value={needsCategory ? '' : tadParentId}
              onChange={(e) => onTadGroupChange(e.target.value)}
              disabled={busy}
            >
              {needsCategory && (
                <option value="" disabled>
                  {t('spec.s.chooseACategory')}
                </option>
              )}
              {tadGroups.map((group) => (
                <option key={group.id} value={group.id}>
                  {tadGroupLabel(group)}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {isTest && !needsCategory && tadGroups.length === 1 && (
          <p className="text-sm font-semibold text-ui-text [overflow-wrap:anywhere]">
            {tadGroupLabel(tadGroups[0])}
          </p>
        )}
        {isCategory ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
          >
            <Field
              label={t('spec.s.categoryTitleLabel')}
              help={t('spec.s.addsANewCategoryUnderTest')}
            >
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={450}
                autoFocus
                required
                data-testid="insert-title"
              />
            </Field>
          </form>
        ) : needsCategory ? null : mode === 'testItem-new' ? (
          <>
            {doc?.purposeKey === 'tdk21' && (
              <p className="text-sm text-ui-text-2">
                {t('spec.s.allSevenSectionsAndTheProcedure')}
              </p>
            )}
            {contentFields(3)}
            <Field label={t('tbl2.f.verificationMethod')}>
              <Select
                value={vMethod}
                onChange={(e) => setVMethod(e.target.value)}
                data-testid="insert-vmethod"
              >
                {VERIFICATION_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {verificationMethodLabel(m, t)}
                  </option>
                ))}
              </Select>
            </Field>
            <TadSections
              number={tadNumber}
              rich={tadForm}
              language={doc?.purposeLanguage}
              attributes={tad}
              stepRows={stepRows}
              preconditions={preconditions}
              onUploadDelta={setUploads}
              projectId={projectId}
              documentId={documentId}
              testType={type}
              tadLinks={tadLinks}
              onTadLinksChange={tadNumber ? setTadLinks : undefined}
              tadRefresh={tadRefresh}
              onChange={(key, value) =>
                key === 'preconditions'
                  ? setPreconditions(value)
                  : setTad((current) => ({ ...current, [key]: value }))
              }
            >
              <div>
                <span className="mb-1 block text-xs font-semibold text-ui-text-2">
                  {t('tbl2.test.steps')}
                </span>
                <StepsEditor
                  projectId={projectId}
                  rows={stepRows}
                  onChange={setStepRows}
                  rich={tadForm}
                  onUploadDelta={setUploads}
                />
                {stepsError && (
                  <p role="alert" className="mt-1 text-xs text-ui-err">
                    {t(stepsError.key, { n: stepsError.n })}
                  </p>
                )}
              </div>
            </TadSections>
          </>
        ) : mode === 'requirement-new' ? (
          <>
            {contentFields(5)}
            {/* Kapalıyken de bağlı kalır. Zorunlu alan ya da grup seçimi varsa açık gelir. */}
            <details
              key={asksDetails ? 'open' : 'closed'}
              open={asksDetails}
              className="rounded-md border border-ui-line px-3"
              data-testid="insert-details"
            >
              <summary className="ui-focus cursor-pointer py-2 text-[13px] font-semibold text-ui-text">
                {t('spec.insert.details')}
              </summary>
              <div className="space-y-3 pb-3">
                {groupOptions && (
                  <Field label={t('spec.s.tdk28RequirementGroup')}>
                    <Select value={tdk28Group} onChange={(e) => setTdk28Group(e.target.value)}>
                      <option value="">
                        {t('spec.s.documentDefault')} · {groupOptions.defaultCode}
                      </option>
                      {groupOptions.groups.map((g) => (
                        <option key={g.code} value={g.code}>
                          {g.code} · {g[lang]}
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
                <Field label={t('spec.method.label')}>
                  <PlannedMethodsField
                    value={method}
                    onChange={setMethod}
                    methods={methods}
                    testId="insert-method"
                  />
                </Field>
                <DynamicAttributeFields
                  entityType="requirement"
                  values={attrs}
                  onChange={(key, value) => setAttrs((a) => ({ ...a, [key]: value }))}
                />
              </div>
            </details>
          </>
        ) : (
          <>
            <SearchInput
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('spec.insert.search')}
              aria-label={t('spec.insert.search')}
              autoFocus
            />
            <PickList
              rows={rows}
              value={picked}
              onChange={setPicked}
              empty={unfiled.loading ? t('app.loading') : t('spec.insert.noRows')}
              render={(r) => (
                <>
                  <span className="font-mono text-xs font-semibold text-ui-accent-soft-fg">
                    {r.text_id}
                  </span>
                  <span className="min-w-0 flex-1 truncate">
                    {r.title || r.description ? getDisplayLabel(r).text : ''}
                  </span>
                </>
              )}
            />
            {mode === 'requirement-existing' && unfiled.next && (
              <Button size="sm" onClick={() => loadUnfiled(unfiled.next)} loading={unfiled.loading}>
                {t('spec.more')}
              </Button>
            )}
          </>
        )}
        {error && (
          <p
            role="alert"
            data-testid="insert-error"
            className="rounded-md bg-ui-err-bg px-3 py-2 text-xs text-ui-err"
          >
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
  return (
    <>
      {form}
      {dialog}
    </>
  )
}
