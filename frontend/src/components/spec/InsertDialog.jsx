// ============================================================================
//  InsertDialog.jsx — Belgeye gereksinim / test maddesi ekleme:
//  Tür, etkin proje modelinden okunur. Üst belge veya geçmiş kayıtlar tür belirlemez.
//  `onSubmit(body)` düğüm gövdesini (kind, requirement/requirementId/testCaseId) alır ve
//  oluşturmayı çağıranın yapmasını bekler; hata fırlatırsa burada gösterilir.
// ============================================================================
import { useEffect, useMemo, useRef, useState } from 'react'
import Modal from '../common/Modal.jsx'
import QualityTextarea from '../quality/QualityTextarea.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button, Field, Input, SearchInput, Select } from '../ui/index.js'
import { listUnfiled, specErrorText } from '../../services/specDocumentsService.js'
import { getWordCover, numberingKind } from '../../services/wordCoverService.js'
import { getDisplayLabel } from '../../utils/format.js'
import { nativeDocumentFormat } from '../../utils/documentView.js'
import useDataModel from '../../hooks/useDataModel.js'
import useUnsavedGuard from '../../hooks/useUnsavedGuard.jsx'
import StepsEditor from '../tests/StepsEditor.jsx'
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

const fold = (s) => String(s || '').toLocaleLowerCase('tr')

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
  const isTest = mode === 'testItem-new' || mode === 'testItem'
  const isNew = mode === 'requirement-new' || mode === 'testItem-new'
  const entity = isTest ? 'test' : 'requirement'
  const [type] = insertTypesFor(doc?.type, entity, { model, can: isNew ? can : null })
  const readable = Boolean(type && (!can || can('read', model.componentOf(type))))
  const [stepRows, setStepRows] = useState([])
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
  const dirty = isRequirement && Boolean(title || description || (pristine && draft !== pristine))
  const { requestClose, dialog } = useUnsavedGuard({ open, dirty, onClose })

  useEffect(() => {
    if (!open) return
    setStepRows([])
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
  const purpose = doc?.type?.authoringPurpose
  const office = doc?.nativeWord || (purpose === 'text' && doc?.officeAvailable)
  useEffect(() => {
    setGroupOptions(null)
    setTdk28Group('')
    if (!open || !isRequirement || !readable || !projectId || !documentId || office) return
    let active = true
    getWordCover(projectId, documentId).then(
      (view) => {
        const policy = view?.wordCover?.numbering
        if (!active || policy?.mode !== 'tdk28' || numberingKind(view, purpose) !== 'requirement')
          return
        const groups = view.numberingGroups?.[policy.level]
        if (groups?.length) setGroupOptions({ groups, defaultCode: policy.group })
      },
      () => {
        // No access or older API. Omit the override and let the server number the item.
      },
    )
    return () => {
      active = false
    }
  }, [open, isRequirement, readable, projectId, documentId, purpose, office])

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
    const q = fold(query)
    const base = mode === 'testItem' ? testCases : unfiled.rows
    return base
      .filter((r) => !r.type || r.type === type)
      .filter((r) => !q || fold(`${r.text_id} ${getDisplayLabel(r).text}`).includes(q))
      .slice(0, 400)
  }, [mode, query, testCases, unfiled.rows, readable, type])

  const body = () => {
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
      return {
        kind: 'testItem',
        testCase: {
          type,
          title: title.trim(),
          ...(description.trim() ? { description: description.trim() } : {}),
          verificationMethod: vMethod,
          ...(steps.length ? { steps } : {}),
        },
      }
    }
    return { kind: 'testItem', testCaseId: picked }
  }
  const stepsError = mode === 'testItem-new' ? stepsFromForm(stepRows).error : null
  const noTypes = !readable
  // Yeni kayıt: metin ya da başlık (testte en az bir adım da) yeter; tamamen boş kayıt olmaz.
  const hasContent =
    Boolean(title.trim() || description.trim()) ||
    (mode === 'testItem-new' && Boolean(stepsFromForm(stepRows).steps?.length))
  const ready = !noTypes && (isNew ? hasContent && !stepsError : rows.some((r) => r.id === picked))

  const textRef = useRef(null)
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
        setBusy(false)
        requestAnimationFrame(() => textRef.current?.focus())
      }
    } catch (err) {
      setError(specErrorText(err, t))
      setBusy(false)
    }
  }

  // Metin ana içeriktir: önce o (odak burada), sonra isteğe bağlı başlık.
  const contentFields = (rows) => (
    <>
      <Field label={t('form.desc')}>
        <QualityTextarea
          ref={textRef}
          entityType={mode === 'testItem-new' ? 'testcase' : 'requirement'}
          itemType={type}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={rows}
          autoFocus
          className="ui-focus w-full rounded-md border border-ui-field bg-ui-surface px-2.5 py-1.5 text-[13px] text-ui-text"
          data-testid="insert-description"
        />
      </Field>
      <Field label={t('form.titleLabel')}>
        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={500}
          data-testid="insert-title"
        />
      </Field>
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
  const form = (
    <Modal
      open={open}
      onClose={busy ? () => {} : requestClose}
      title={t(titleKey || 'spec.insert.menu')}
      maxWidth="max-w-lg"
      persistent
      footer={
        <>
          <Button onClick={requestClose} disabled={busy}>
            {t('common.cancel')}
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
          <Button
            variant="primary"
            onClick={() => submit()}
            loading={busy}
            disabled={!ready}
            data-testid="insert-submit"
          >
            {t('spec.insert.add')}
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
        {mode === 'testItem-new' ? (
          <>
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
            <div>
              <span className="mb-1 block text-xs font-semibold text-ui-text-2">
                {t('tbl2.test.steps')}
              </span>
              <StepsEditor projectId={projectId} rows={stepRows} onChange={setStepRows} />
              {stepsError && (
                <p role="alert" className="mt-1 text-xs text-ui-err">
                  {t(stepsError.key, { n: stepsError.n })}
                </p>
              )}
            </div>
          </>
        ) : mode === 'requirement-new' ? (
          <>
            {contentFields(5)}
            {groupOptions && (
              <Field label={lang === 'en' ? 'TDK 28 requirement group' : 'TDK 28 gereksinim grubu'}>
                <Select value={tdk28Group} onChange={(e) => setTdk28Group(e.target.value)}>
                  <option value="">
                    {lang === 'en' ? 'Document default' : 'Doküman varsayılanı'} ·{' '}
                    {groupOptions.defaultCode}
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
