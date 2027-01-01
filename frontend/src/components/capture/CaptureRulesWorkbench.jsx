// ============================================================================
//  CaptureRulesWorkbench.jsx — Bir kural setini düzenle + dene (13 §5): ad / açıklama / müşteri, düzenleyici,
//  canlı deneme bölmesi, yeni sürüm olarak kaydet (not, expectedVersion), yeni kural seti olarak kaydet,
//  JSON dışa/içe aktar (düzenleyiciye yükler), sürümden yükleme ve müşteri belgesine bağlama.
//  Sihirbazdaki pencerede ve "Yakalama kuralları" sayfasında aynı bileşen kullanılır.
// ============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, Button, Select } from '../ui/index.js'
import { saveBlob } from '../../utils/download.js'
import { emitNotice } from '../../utils/notify.js'
import { formatDateTime } from '../../utils/format.js'
import * as svc from '../../services/templateService.js'
import { listSpecDocuments } from '../../services/specDocumentsService.js'
import { listAttributes } from '../../services/dataService.js'
import {
  buildRuleExport,
  cleanRules,
  detectTableHeaders,
  emptyRules,
  parseRuleExport,
  rulesEqual,
  rulesProblems,
  safeFileName,
  tplErrorText,
  withRuleDefaults,
} from '../../utils/templateUtils.js'
import CaptureRuleEditor from './CaptureRuleEditor.jsx'
import CaptureRuleTester from './CaptureRuleTester.jsx'

const inputCls =
  'ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2.5 text-[13px] text-ui-text disabled:opacity-60'

export default function CaptureRulesWorkbench({
  projectId,
  ruleSet = null, // { id, name, description, customer, version, rules, versions, usedBy }
  canEdit = false,
  documents = [],
  sourceDocumentId: sourceProp = '',
  onSourceChange,
  previousDocumentId = '',
  onSaved,
  presets = null,
}) {
  const { t } = useLang()
  const fileRef = useRef(null)
  const [name, setName] = useState(ruleSet?.name || '')
  const [description, setDescription] = useState(ruleSet?.description || '')
  const [customer, setCustomer] = useState(ruleSet?.customer || '')
  const [rules, setRules] = useState(() => withRuleDefaults(ruleSet?.rules || emptyRules()))
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [localSource, setLocalSource] = useState(sourceProp)
  const [text, setText] = useState('')
  const [attrKeys, setAttrKeys] = useState([])
  const [customerDocs, setCustomerDocs] = useState([])
  const [attachPick, setAttachPick] = useState('')
  const source = onSourceChange ? sourceProp : localSource
  const setSource = onSourceChange || setLocalSource

  // Seçili kural seti değişince form yeniden kurulur.
  const baseId = ruleSet?.id || null
  const baseVersion = ruleSet?.version || null
  useEffect(() => {
    setName(ruleSet?.name || '')
    setDescription(ruleSet?.description || '')
    setCustomer(ruleSet?.customer || '')
    setRules(withRuleDefaults(ruleSet?.rules || emptyRules()))
    setNote('')
    setError('')
    // ruleSet nesnesi kimlik + sürüm değişince yeniden kurulur
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseId, baseVersion])

  useEffect(() => {
    let off = false
    Promise.resolve(listAttributes(projectId, 'requirement'))
      .then((r) => {
        const rows = Array.isArray(r) ? r : r?.data || []
        if (!off) setAttrKeys(rows.map((a) => a.key))
      })
      .catch(() => {})
    Promise.resolve(listSpecDocuments(projectId, { role: 'customer' }))
      .then((r) => !off && setCustomerDocs(Array.isArray(r) ? r : r?.data || []))
      .catch(() => {})
    return () => {
      off = true
    }
  }, [projectId])

  const tableHeaders = useMemo(() => detectTableHeaders(text), [text])
  const problems = useMemo(() => rulesProblems(rules), [rules])
  const dirty =
    !ruleSet ||
    !rulesEqual(rules, ruleSet.rules) ||
    name.trim() !== (ruleSet.name || '') ||
    description !== (ruleSet.description || '') ||
    customer !== (ruleSet.customer || '')
  const canSave = canEdit && name.trim() && problems.length === 0 && dirty

  const body = () => ({
    name: name.trim(),
    description: description.trim(),
    customer: customer.trim(),
    rules: cleanRules(rules),
  })

  const save = async (asNew = false) => {
    setBusy(true)
    setError('')
    try {
      let rs
      if (ruleSet && !asNew) {
        rs = await svc.updateRuleSet(projectId, ruleSet.id, {
          ...body(),
          ...(note.trim() ? { note: note.trim() } : {}),
          expectedVersion: ruleSet.version,
        })
      } else {
        rs = await svc.createRuleSet(projectId, body())
      }
      emitNotice('tpl.cap.saved', 'success', { v: rs?.version ?? 1 })
      setNote('')
      onSaved?.(rs, { asNew })
    } catch (e) {
      setError(tplErrorText(e, t))
    } finally {
      setBusy(false)
    }
  }

  const download = async () => {
    setError('')
    try {
      if (ruleSet && !dirty) {
        const r = await svc.exportRuleSet(projectId, ruleSet.id)
        saveBlob(r.blob, r.filename)
      } else {
        const json = buildRuleExport({
          name: name.trim() || 'kurallar',
          description,
          customer,
          version: ruleSet?.version || 1,
          rules,
        })
        saveBlob(new Blob([json], { type: 'application/json' }), `${safeFileName(name)}.json`)
      }
    } catch (e) {
      setError(tplErrorText(e, t))
    }
  }

  const loadJson = async (file) => {
    if (!file) return
    setError('')
    try {
      const j = parseRuleExport(await file.text())
      setRules(withRuleDefaults(j.rules))
      if (!ruleSet) {
        if (j.name) setName(String(j.name))
        setDescription(String(j.description || ''))
        setCustomer(String(j.customer || ''))
      }
      emitNotice('tpl.cap.jsonLoaded', 'info')
    } catch (e) {
      setError(tplErrorText(e, t))
    }
  }

  const loadVersion = async (v) => {
    setError('')
    try {
      const r = await svc.getRuleSetVersion(projectId, ruleSet.id, v)
      setRules(withRuleDefaults(r.rules))
      setNote(t('tpl.cap.restoredNote', { v }))
    } catch (e) {
      setError(tplErrorText(e, t))
    }
  }

  const attach = async (docId, ruleSetId) => {
    setError('')
    try {
      await svc.attachRuleSet(projectId, docId, ruleSetId)
      emitNotice(ruleSetId ? 'tpl.cap.attached' : 'tpl.cap.detached', 'success')
      onSaved?.(ruleSet, { refresh: true })
      setAttachPick('')
    } catch (e) {
      setError(tplErrorText(e, t))
    }
  }

  const onTextLoaded = useCallback((s) => setText(s), [])

  return (
    <div className="space-y-3" data-testid="capture-workbench">
      {error && (
        <p
          role="alert"
          data-testid="workbench-error"
          className="rounded-md bg-ui-err-bg px-3 py-2 text-[13px] font-medium text-ui-err"
        >
          {error}
        </p>
      )}
      <div className="grid gap-3 md:grid-cols-[1.1fr_1.4fr_1fr]">
        <div>
          <label htmlFor="rs-name" className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('tpl.cap.name')} <span className="text-ui-err">*</span>
          </label>
          <input
            id="rs-name"
            value={name}
            maxLength={120}
            disabled={!canEdit}
            onChange={(e) => setName(e.target.value)}
            data-testid="rs-name"
            className={inputCls}
          />
        </div>
        <div>
          <label htmlFor="rs-desc" className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('tpl.cap.description')}
          </label>
          <input
            id="rs-desc"
            value={description}
            maxLength={500}
            disabled={!canEdit}
            onChange={(e) => setDescription(e.target.value)}
            className={inputCls}
          />
        </div>
        <div>
          <label htmlFor="rs-customer" className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('tpl.cap.customer')}
          </label>
          <input
            id="rs-customer"
            value={customer}
            maxLength={120}
            disabled={!canEdit}
            onChange={(e) => setCustomer(e.target.value)}
            className={inputCls}
          />
        </div>
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <CaptureRuleEditor
          rules={rules}
          onChange={setRules}
          presets={presets}
          disabled={!canEdit}
          tableHeaders={tableHeaders}
          attributeKeys={attrKeys}
        />
        <CaptureRuleTester
          projectId={projectId}
          rules={rules}
          documents={documents}
          sourceDocumentId={source}
          onSourceChange={setSource}
          previousDocumentId={previousDocumentId}
          onTextLoaded={onTextLoaded}
        />
      </div>

      <div className="flex flex-wrap items-end gap-2 rounded-lg border border-ui-line bg-ui-surface p-3">
        <div className="min-w-[220px] flex-1">
          <label htmlFor="rs-note" className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('tpl.cap.versionNote')}
          </label>
          <input
            id="rs-note"
            value={note}
            maxLength={300}
            disabled={!canEdit || !ruleSet}
            onChange={(e) => setNote(e.target.value)}
            data-testid="rs-note"
            className={inputCls}
          />
        </div>
        <Button
          variant="primary"
          disabled={!canSave || busy}
          loading={busy}
          onClick={() => save(false)}
          data-testid="rs-save"
        >
          {ruleSet ? t('tpl.cap.saveVersion') : t('tpl.cap.saveNew')}
        </Button>
        {ruleSet && (
          <Button
            disabled={!canEdit || !name.trim() || problems.length > 0 || busy}
            onClick={() => save(true)}
            data-testid="rs-save-as"
          >
            {t('tpl.cap.saveAs')}
          </Button>
        )}
        <Button onClick={download} data-testid="rs-export">
          {t('tpl.cap.exportJson')}
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          className="sr-only"
          aria-label={t('tpl.cap.importJson')}
          data-testid="rs-import-input"
          onChange={(e) => {
            loadJson(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        <Button
          disabled={!canEdit}
          onClick={() => fileRef.current?.click()}
          data-testid="rs-import"
        >
          {t('tpl.cap.importJson')}
        </Button>
        {dirty && ruleSet && (
          <Badge tone="warn" data-testid="rs-dirty">
            {t('tpl.cap.unsaved')}
          </Badge>
        )}
        {problems.length > 0 && (
          <span
            role="alert"
            className="text-[12px] font-medium text-ui-err"
            data-testid="rs-problems"
          >
            {t('tpl.cap.problems', { n: problems.length })}
          </span>
        )}
      </div>

      {ruleSet && (
        <div className="grid gap-3 md:grid-cols-2">
          <section
            className="rounded-lg border border-ui-line bg-ui-surface p-3"
            data-testid="rs-versions"
          >
            <h3 className="mb-1.5 text-[13px] font-bold text-ui-text">{t('tpl.cap.versions')}</h3>
            <ul className="max-h-40 space-y-1 overflow-auto text-[12px]">
              {(ruleSet.versions || []).map((v) => (
                <li key={v.version} className="flex items-center gap-2">
                  <span className="w-8 font-mono font-semibold">v{v.version}</span>
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere] text-ui-text-2">
                    {v.note || '—'}
                  </span>
                  <span className="text-ui-text-3">{formatDateTime(v.createdAt)}</span>
                  {v.version !== ruleSet.version && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={!canEdit}
                      onClick={() => loadVersion(v.version)}
                    >
                      {t('tpl.cap.loadVersion')}
                    </Button>
                  )}
                  {v.version === ruleSet.version && <Badge tone="ok">{t('tpl.cap.current')}</Badge>}
                </li>
              ))}
            </ul>
          </section>
          <section
            className="rounded-lg border border-ui-line bg-ui-surface p-3"
            data-testid="rs-attach"
          >
            <h3 className="mb-1.5 text-[13px] font-bold text-ui-text">
              {t('tpl.cap.attach.title')}
            </h3>
            <p className="mb-1.5 text-[12px] text-ui-text-3">{t('tpl.cap.attach.hint')}</p>
            <ul className="mb-2 space-y-1 text-[12px]">
              {(ruleSet.usedBy || []).length === 0 && (
                <li className="text-ui-text-3">{t('tpl.cap.attach.none')}</li>
              )}
              {(ruleSet.usedBy || []).map((d) => (
                <li key={d.id} className="flex items-center gap-2">
                  <span className="font-mono font-semibold">{d.code}</span>
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{d.title}</span>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={!canEdit}
                    onClick={() => attach(d.id, null)}
                  >
                    {t('tpl.cap.attach.remove')}
                  </Button>
                </li>
              ))}
            </ul>
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <label htmlFor="rs-attach-doc" className="sr-only">
                  {t('tpl.cap.attach.pick')}
                </label>
                <Select
                  id="rs-attach-doc"
                  value={attachPick}
                  disabled={!canEdit}
                  onChange={(e) => setAttachPick(e.target.value)}
                  data-testid="rs-attach-select"
                >
                  <option value="">{t('tpl.cap.attach.pick')}</option>
                  {customerDocs
                    .filter((d) => d.captureRuleSetId !== ruleSet.id)
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} — {d.title}
                      </option>
                    ))}
                </Select>
              </div>
              <Button
                disabled={!canEdit || !attachPick}
                onClick={() => attach(attachPick, ruleSet.id)}
                data-testid="rs-attach-do"
              >
                {t('tpl.cap.attach.do')}
              </Button>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
