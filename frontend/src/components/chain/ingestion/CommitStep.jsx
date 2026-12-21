// ============================================================================
//  CommitStep.jsx — Adım 3: kesinleştirme. Yeni belge: tip, başlık, kod, sürüm, gizlilik;
//  revizyon: aynı belge güncellenir. Karar verilmemişler için mod ve oluşacakların özeti.
// ============================================================================
import { useEffect, useMemo, useRef, useState } from 'react'
import { Badge, Button } from '../../ui/index.js'
import { useLang } from '../../../context/LanguageContext.jsx'
import * as chain from '../../../services/chainService.js'
import { useDocumentClasses } from '../../../context/documentClassification.js'
import { clearanceChoices, clearanceDisplay } from '../../../utils/clearance.js'
import { buildCommitPayload, chainErrorText, commitPlan, titleFromFileName } from '../chainUtils.js'
import { ErrorBanner } from '../ChainUi.jsx'
import RichIngestionNotice from './RichIngestionNotice.jsx'
import TransferCheck, { sourceNumbers } from './TransferCheck.jsx'
import CmsDocumentNumber, { useCmsNumber } from '../../spec/CmsDocumentNumber.jsx'
import AppendTarget from './AppendTarget.jsx'
import PictureChoices from './PictureChoices.jsx'
import { isTestTarget, newImportTargets } from './SourceStep.jsx'

const MODES = ['clause', 'suggested', 'skip']
const STATUS_DELAYS = [0, 5000, 15000, 30000, 50000]

function countTestChanges(candidates, blockedTotal) {
  let selected = 0
  let blocked = 0
  let partial = false
  for (const { diff, decision } of candidates) {
    if (diff?.status === 'blocked') blocked++
    if (diff?.status === 'changed' && decision === 'requirement') selected++
    if (decision !== 'requirement') partial = true
  }
  blocked = Math.max(blocked, blockedTotal ?? 0)
  return { selected, blocked, partial: partial || blocked > 0 }
}

export default function CommitStep({ projectId, proposal, onBack, onDone }) {
  const { t, lang } = useLang()
  const en = lang === 'en'
  const [fresh, setFresh] = useState(null)
  const flaggedTest =
    proposal.summary?.testRevision === true || fresh?.summary?.testRevision === true
  const revision = Boolean(proposal.previousDocumentId) || flaggedTest
  const [{ types, onDemand }, setTargets] = useState(() => newImportTargets(null))
  const [testTarget, setTestTarget] = useState(null)
  const testRevision =
    flaggedTest ||
    (revision &&
      (proposal.previousDocumentIsTest ??
        (testTarget?.projectId === projectId && testTarget?.id === proposal.previousDocumentId)))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [attempt, setAttempt] = useState(null)
  const checking = attempt !== null && attempt < STATUS_DELAYS.length
  const busy = saving || checking
  const scope = useRef(null)
  const done = useRef(onDone)
  useEffect(() => {
    done.current = onDone
  }, [onDone])
  const [typeState, setTypeState] = useState('loading')
  const [typeRetry, setTypeRetry] = useState(0)
  const [review, setReview] = useState(null)
  const [edits, setEdits] = useState([])
  const [appendRequested, setAppend] = useState(false)
  const append = !testRevision && appendRequested
  const [target, setTarget] = useState(null)
  const [retry, setRetry] = useState(0)
  // Belge, kaynak dosyasından düşük etiketli olamaz (sunucu da yükseltir): alt sınırın altı sunulmaz.
  const floorLevel = Math.min(Math.max(Number(proposal.clearanceLevel) || 1, 1), 5)
  const policy = useDocumentClasses(projectId)
  const choices = clearanceChoices(floorLevel).filter(
    (level) => level >= floorLevel && (!policy || policy.levels.includes(level)),
  )
  const preferred = Math.max(floorLevel, policy?.defaultLevel ?? 1)
  const [form, setForm] = useState({
    typeKey: '',
    title: titleFromFileName(proposal.sourceFileName),
    code: '',
    versionLabel: '',
    clearanceLevel: String(choices.find((level) => level >= preferred) ?? choices[0] ?? ''),
    undecided: 'clause',
    createChangeRequest: false,
  })
  const set = (k, v) => {
    if (k === 'undecided') setEdits([])
    setReview(null)
    setForm((f) => ({ ...f, [k]: v }))
  }

  useEffect(() => {
    scope.current = {}
    setAttempt(null)
    setSaving(false)
    return () => {
      scope.current = null
    }
  }, [projectId, proposal.id])

  // Only read the saved outcome. Never replay an uncertain write.
  useEffect(() => {
    if (!checking) return
    let live = true
    const timer = setTimeout(async () => {
      let p
      try {
        p = await chain.getIngestion(projectId, proposal.id)
      } catch {
        if (live) setAttempt(STATUS_DELAYS.length)
        return
      }
      if (!live) return
      if (!p || p.id !== proposal.id || (p.projectId && p.projectId !== projectId)) {
        setAttempt(STATUS_DELAYS.length)
        return
      }
      if (p.status === 'committed' && p.targetDocumentId && p.summary?.receipt) {
        const { commit, receipt } = p.summary
        const isRevision = commit?.new != null
        done.current({
          documentId: p.targetDocumentId,
          undoId: p.undoId,
          undoneAt: p.summary.undoneAt,
          code: p.targetDocumentCode || '—',
          fileName: p.sourceFileName,
          receipt,
          pending: ['receiptOnly'],
          appended: Boolean(p.previousDocumentId && commit?.headings != null),
          ...(isRevision ? { revision: commit } : { created: commit }),
        })
        return
      }
      setAttempt(p.status === 'draft' ? attempt + 1 : STATUS_DELAYS.length)
    }, STATUS_DELAYS[attempt])
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [attempt, checking, projectId, proposal.id])

  useEffect(() => {
    let live = true
    setFresh(null)
    setEdits([])
    setReview(null)
    chain
      .getIngestion(projectId, proposal.id)
      .then((p) => {
        if (!live) return
        if (p?.status === 'committed') setAttempt(0)
        else setFresh(p)
      })
      .catch((e) => live && setError(chainErrorText(e, t)))
    return () => {
      live = false
    }
  }, [projectId, proposal.id, t])

  // Older resumed drafts can lack both the server flag and the SourceStep hint.
  // Identify the existing target without changing it.
  useEffect(() => {
    const id = proposal.previousDocumentId
    if (!id || flaggedTest || proposal.previousDocumentIsTest != null) return
    let live = true
    Promise.resolve()
      .then(() => chain.listSpecDocuments(projectId))
      .then(({ data }) => {
        if (!live) return
        const doc = data.find((item) => item.id === id)
        setTestTarget(isTestTarget(doc?.type) ? { projectId, id } : null)
      })
      .catch(() => {
        if (live) setTestTarget(null)
      })
    return () => {
      live = false
    }
  }, [projectId, proposal.previousDocumentId, proposal.previousDocumentIsTest, flaggedTest])

  useEffect(() => {
    if (revision) return
    let live = true
    setTypeState('loading')
    setTargets(newImportTargets(null))
    chain
      .listDocumentTypes(projectId)
      .then((r) => {
        if (!live) return
        if (!Array.isArray(r?.types)) {
          setTypeState('failed')
          return
        }
        const targets = newImportTargets(r.types)
        const eligible = targets.types
        setTargets(targets)
        setTypeState('ready')
        setForm((f) => ({
          ...f,
          typeKey:
            eligible.find((x) => x.key === f.typeKey)?.key ||
            eligible.find((x) => !['system', 'subsystem'].includes(x.role))?.key ||
            eligible[0]?.key ||
            '',
        }))
      })
      .catch(() => {
        if (live) setTypeState('failed')
      })
    return () => {
      live = false
    }
  }, [projectId, proposal.id, revision, typeRetry])

  const cands = useMemo(() => fresh?.candidates || [], [fresh])
  const blockedTotal = (fresh?.summary?.diff ?? proposal.summary?.diff)?.blocked
  const changes = useMemo(
    () => (testRevision ? countTestChanges(cands, blockedTotal) : null),
    [testRevision, cands, blockedTotal],
  )
  const undecided = testRevision ? 'skip' : form.undecided
  const undecidedCount = testRevision ? 0 : cands.filter((c) => !c.decision).length
  const type = types.find((x) => x.key === form.typeKey)
  const classAllowed = choices.includes(Number(form.clearanceLevel))
  const numbering = useCmsNumber({
    open: !revision && classAllowed,
    projectId,
    level: form.clearanceLevel,
    shortCode: type?.shortCode,
  })
  const suggestions = useMemo(
    () => (revision ? [] : sourceNumbers(proposal.sourceFileName, cands)),
    [proposal.sourceFileName, cands, revision],
  )
  const transfer = fresh?.summary?.transfer
  const basePlan = transfer?.modes?.[undecided]
  const pictureEdits = !revision || append ? edits : []
  const excluded = pictureEdits.filter((e) => e.exclude).length
  const leaving = new Map()
  const receiving = new Set()
  for (const e of pictureEdits) {
    if (e.to) receiving.add(e.to)
    if (e.to || e.exclude) leaving.set(e.id, (leaving.get(e.id) || 0) + 1)
  }
  let removedTables = 0
  let blockedByEmpty = false
  const keepCandidate = (c) => {
    if (!c.imageOnly || !leaving.has(c.id) || leaving.get(c.id) !== c.rich?.images) return true
    removedTables += c.rich.tables || 0
    if (receiving.has(c.id)) return true
    if ((c.decision || (undecided === 'suggested' && c.classification)) === 'requirement')
      blockedByEmpty = true
    return false
  }
  const visibleCandidates = leaving.size ? cands.filter(keepCandidate) : cands
  const plan = testRevision ? null : commitPlan(visibleCandidates, undecided)
  if (plan) plan.skipped += cands.length - visibleCandidates.length
  if (!revision && type?.nodeKinds?.includes('text') && !type.nodeKinds.includes('clause')) {
    plan.texts += plan.clauses
    plan.clauses = 0
  }
  if (plan && leaving.size && !plan.requirements && !plan.texts && !plan.clauses)
    blockedByEmpty = true
  const selected = basePlan && {
    ...basePlan,
    images: basePlan.images - excluded,
    tables: basePlan.tables - removedTables,
    excludedTables: basePlan.excludedTables + removedTables,
    excludedImages: basePlan.excludedImages + excluded,
    requiresReview: basePlan.requiresReview || excluded > 0 || removedTables > 0,
    movedImages: pictureEdits.filter((e) => e.to).length,
  }
  const reviewKey = JSON.stringify([
    projectId,
    proposal.id,
    fresh?.version,
    form,
    append,
    target,
    numbering.number,
    pictureEdits,
  ])
  const accepted = review === reviewKey
  const ambiguous = revision && !testRevision && !append && fresh?.summary?.diff?.ambiguous > 0
  const version = fresh?.version ?? proposal.version
  const invalidTestTarget =
    testRevision &&
    (!proposal.previousDocumentId ||
      version == null ||
      (fresh?.previousDocumentId && fresh.previousDocumentId !== proposal.previousDocumentId))
  const noTestChanges = testRevision && changes.selected === 0
  // Unmatched target tests or source references outside the selected rows
  // also keep the existing file, even when every visible change is selected.
  const partialTest =
    testRevision && (changes.partial || (fresh?.summary?.diff ?? proposal.summary?.diff)?.partial)
  const noType = !revision && typeState === 'ready' && !types.length && !onDemand
  const emptySelection =
    fresh &&
    (!revision || append) &&
    plan.headings + plan.requirements + plan.texts + plan.clauses === 0
  const blocked =
    (!revision && !classAllowed) ||
    attempt !== null ||
    invalidTestTarget ||
    noTestChanges ||
    emptySelection ||
    blockedByEmpty ||
    ambiguous ||
    (selected?.requiresReview && !accepted) ||
    (append && target?.documentId !== proposal.previousDocumentId) ||
    (!revision &&
      (typeState !== 'ready' || !numbering.canSave || !form.title.trim() || (!type && !onDemand)))
  const codePreview = form.code.trim() || (type?.shortCode ? `${type.shortCode}` : '—')
  const heading = testRevision
    ? en
      ? 'Test revision'
      : 'Test Revizyonu'
    : revision
      ? t('transfer.mode')
      : en
        ? 'Create a requirements document'
        : 'Yeni Gereksinim Dokümanı Oluştur'
  const summaryRows = testRevision
    ? [
        [
          'test-selected',
          'accent',
          en ? 'Selected changes' : 'Seçilen Değişiklikler',
          changes.selected,
        ],
        ['test-blocked', 'warn', en ? 'Blocked tests' : 'Engellenen Testler', changes.blocked],
      ]
    : [
        ['headings', 'violet'],
        ['requirements', 'accent'],
        ['texts', 'info'],
        ['clauses', 'warn'],
        ['skipped', 'neutral'],
      ].map(([key, tone]) => [key, tone, t(`chain.ing.commit.n.${key}`), plan[key]])

  const submit = async () => {
    if (blocked || busy || !fresh) return
    const current = scope.current
    setSaving(true)
    setError('')
    try {
      // A test revision updates only explicitly selected rows. A partial review
      // leaves the document's source and version label unchanged on the server.
      const fields = testRevision
        ? { undecided, versionLabel: partialTest ? undefined : form.versionLabel }
        : append
          ? { undecided }
          : { ...form, typeKey: type?.key }
      const body = buildCommitPayload(fields, { revision, version })
      if (!revision) Object.assign(body, numbering.body)
      if (selected?.requiresReview) body.confirmTextFallback = accepted
      if (append) body.append = target
      if (pictureEdits.length) body.pictureEdits = pictureEdits
      const res = await chain.commitIngestion(projectId, proposal.id, body)
      if (current === scope.current) onDone(res)
    } catch (e) {
      if (current !== scope.current) return
      if (
        ['ECONNABORTED', 'ETIMEDOUT', 'ERR_NETWORK', 'INGESTION_NOT_DRAFT'].includes(e?.code) ||
        [408, 502, 503, 504].includes(e?.status)
      ) {
        setAttempt(0)
        return
      }
      if (append && e?.code === 'VERSION_CONFLICT') {
        setTarget(null)
        setRetry((n) => n + 1)
      }
      setReview(null)
      setError(
        e?.code === 'TRANSFER_REVIEW_REQUIRED'
          ? t('transfer.blocked')
          : numbering.error(e) || chainErrorText(e, t, t('chain.ing.commit.failed')),
      )
    } finally {
      if (current === scope.current) setSaving(false)
    }
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 px-4 py-4">
      <ErrorBanner onDismiss={() => setError('')}>{error}</ErrorBanner>
      {!revision && typeState === 'loading' && <p role="status">{t('transfer.typeLoading')}</p>}
      {!revision && typeState === 'failed' && (
        <div role="alert" className="text-sm text-ui-err">
          {t('transfer.typeFailure')}{' '}
          <Button onClick={() => setTypeRetry((n) => n + 1)}>{t('transfer.retry')}</Button>
        </div>
      )}
      {!testRevision && (
        <RichIngestionNotice summary={(fresh ?? proposal).summary} revision={revision && !append} />
      )}
      {noType && (
        <ErrorBanner>
          {en
            ? 'No requirements document type is available. In Settings › Document types, enable source imports for a requirements type.'
            : 'Uygun gereksinim dokümanı tipi yok. Ayarlar › Doküman Tipleri bölümünde bir gereksinim tipi için “Kaynak dosyadan içe aktarım”ı açın.'}
        </ErrorBanner>
      )}
      <fieldset
        disabled={busy || attempt !== null}
        className="grid min-w-0 gap-4 md:grid-cols-[1fr_320px]"
      >
        <section className="space-y-3 rounded-lg border border-ui-line bg-ui-surface p-4">
          <h2 className="text-[13px] font-bold text-ui-text">{heading}</h2>
          {testRevision ? (
            <div className="space-y-2 text-[13px] text-ui-text-2">
              <p>
                {en
                  ? 'Only the selected changes will be applied to existing tests. Blocked tests will stay unchanged.'
                  : 'Yalnızca seçilen değişiklikler mevcut testlere uygulanır. Engellenen testler değişmeden kalır.'}
              </p>
              {fresh && invalidTestTarget ? (
                <p role="alert">{t('chain.err.REVISION_TARGET_CHANGED')}</p>
              ) : fresh && noTestChanges ? (
                <p role="alert" className="text-ui-warn">
                  {en
                    ? 'Go back and select at least one changed test to continue.'
                    : 'Devam etmek için önceki adımda değişen testlerden en az birini seçin.'}
                </p>
              ) : fresh && partialTest ? (
                <p>
                  {en
                    ? 'Some rows are excluded. The source file and version label will stay unchanged.'
                    : 'Bazı satırlar dışarıda kaldığı için kaynak dosya ve sürüm etiketi değişmez.'}
                </p>
              ) : null}
            </div>
          ) : revision ? (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-3 text-[13px] text-ui-text">
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="target-mode"
                    disabled={busy}
                    checked={!append}
                    onChange={() => {
                      setReview(null)
                      setTarget(null)
                      setAppend(false)
                    }}
                  />
                  {t('transfer.revise')}
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="target-mode"
                    disabled={busy}
                    checked={append}
                    onChange={() => {
                      setReview(null)
                      setAppend(true)
                    }}
                  />
                  {t('transfer.append')}
                </label>
              </div>
              {append ? (
                <AppendTarget
                  key={retry}
                  projectId={projectId}
                  documentId={proposal.previousDocumentId}
                  onChange={setTarget}
                  busy={busy}
                />
              ) : (
                <>
                  {ambiguous && (
                    <p role="alert" className="text-sm text-ui-err">
                      {t('chain.err.REVISION_AMBIGUOUS')}
                    </p>
                  )}
                  <p className="rounded-md bg-ui-info-bg px-3 py-2 text-[13px] text-ui-info">
                    {t('chain.ing.commit.revisionNote')}
                  </p>
                  <p
                    className="rounded-md bg-ui-surface-2 px-3 py-2 text-[12px] text-ui-text-2"
                    data-testid="commit-removal-note"
                  >
                    {t('tpl.diff.removedNote')}
                  </p>
                  <label className="flex items-start gap-2 text-[13px] text-ui-text">
                    <input
                      type="checkbox"
                      checked={form.createChangeRequest}
                      onChange={(e) => set('createChangeRequest', e.target.checked)}
                      data-testid="commit-create-cr"
                      className="mt-0.5"
                    />
                    <span>
                      <span className="font-semibold">{t('tpl.commit.createCr')}</span>
                      <span className="block text-[12px] text-ui-text-3">
                        {t('tpl.commit.createCrHint')}
                      </span>
                    </span>
                  </label>
                  {fresh && (
                    <p className="text-xs text-ui-text-2">
                      {t('transfer.fixedThreshold', {
                        value: fresh?.summary?.diff?.similarityThreshold ?? 0.6,
                      })}
                    </p>
                  )}
                </>
              )}
            </div>
          ) : (
            <>
              {typeState === 'ready' && types.length > 0 && (
                <div>
                  <label
                    htmlFor="c-type"
                    className="mb-1 block text-xs font-semibold text-ui-text-2"
                  >
                    {t('chain.ing.commit.type')}
                  </label>
                  <select
                    id="c-type"
                    value={form.typeKey}
                    onChange={(e) => set('typeKey', e.target.value)}
                    className="ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] text-ui-text"
                  >
                    {types.map((x) => (
                      <option key={x.key} value={x.key}>
                        {x.name} ({x.shortCode})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label
                  htmlFor="c-title"
                  className="mb-1 block text-xs font-semibold text-ui-text-2"
                >
                  {t('chain.ing.commit.docTitle')}
                </label>
                <input
                  id="c-title"
                  value={form.title}
                  maxLength={300}
                  onChange={(e) => set('title', e.target.value)}
                  className="ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2.5 text-[13px] text-ui-text"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="c-code"
                    className="mb-1 block text-xs font-semibold text-ui-text-2"
                  >
                    {t('chain.ing.commit.code')}
                  </label>
                  <input
                    id="c-code"
                    value={form.code}
                    maxLength={40}
                    onChange={(e) => set('code', e.target.value)}
                    placeholder={type?.shortCode || ''}
                    className="ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2.5 font-mono text-[13px] text-ui-text"
                  />
                  <p className="mt-1 text-[11px] text-ui-text-3">
                    {t('chain.ing.commit.codePreview')}:{' '}
                    <span
                      data-testid="code-preview"
                      className="font-mono font-semibold text-ui-text-2"
                    >
                      {codePreview}
                    </span>
                  </p>
                </div>
                <div>
                  <label
                    htmlFor="c-clear"
                    className="mb-1 block text-xs font-semibold text-ui-text-2"
                  >
                    {t('chain.ing.commit.clearance')}
                  </label>
                  <select
                    id="c-clear"
                    disabled={!choices.length || busy}
                    value={classAllowed ? form.clearanceLevel : ''}
                    onChange={(e) => set('clearanceLevel', e.target.value)}
                    className="ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] text-ui-text"
                  >
                    {!classAllowed && (
                      <option disabled value="">
                        {t('docClass.choose')}
                      </option>
                    )}
                    {choices.map((l) => (
                      <option key={l} value={l}>
                        {clearanceDisplay(l, t)}
                      </option>
                    ))}
                  </select>
                  {!choices.length && (
                    <p className="mt-1 text-xs text-ui-err" role="alert">
                      {t('docClass.noImport')}
                    </p>
                  )}
                  {floorLevel > 1 && (
                    <p className="mt-1 text-xs text-ui-text-3" data-testid="commit-clearance-floor">
                      {t('classification.floor', {
                        level: clearanceDisplay(floorLevel, t),
                      })}
                    </p>
                  )}
                </div>
              </div>
              <CmsDocumentNumber model={numbering} disabled={busy} testId="ingestion-cms-number" />
              {suggestions
                .filter(
                  (n) =>
                    n !== numbering.number && (!numbering.cms || n.slice(3, 7) === numbering.code),
                )
                .map((number) => (
                  <Button
                    key={number}
                    variant="ghost"
                    disabled={busy || numbering.busy || numbering.failed}
                    onClick={() => numbering.change(number)}
                  >
                    {t('transfer.found', { number })}
                  </Button>
                ))}
            </>
          )}
          {!append && (!testRevision || (fresh && !partialTest && !noTestChanges)) && (
            <div>
              <label htmlFor="c-ver" className="mb-1 block text-xs font-semibold text-ui-text-2">
                {t('chain.ing.commit.version')}
              </label>
              <input
                id="c-ver"
                value={form.versionLabel}
                maxLength={40}
                onChange={(e) => set('versionLabel', e.target.value)}
                placeholder="v1.0"
                className="ui-focus h-8 w-40 rounded-md border border-ui-field bg-ui-surface px-2.5 text-[13px] text-ui-text"
              />
            </div>
          )}
          {!testRevision && (
            <fieldset>
              <legend className="mb-1 text-xs font-semibold text-ui-text-2">
                {t('chain.ing.commit.undecided', { n: undecidedCount })}
              </legend>
              <div className="space-y-1">
                {MODES.map((m) => (
                  <label key={m} className="flex items-start gap-2 text-[13px] text-ui-text">
                    <input
                      type="radio"
                      name="undecided"
                      value={m}
                      checked={form.undecided === m}
                      onChange={() => set('undecided', m)}
                      className="mt-0.5"
                    />
                    <span>
                      <span className="font-semibold">{t(`chain.ing.commit.mode.${m}`)}</span>
                      <span className="block text-[12px] text-ui-text-3">
                        {t(`chain.ing.commit.mode.${m}.hint`)}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {!!basePlan?.images && (!revision || append) && (
            <PictureChoices
              key={form.undecided}
              projectId={projectId}
              draft={fresh}
              mode={form.undecided}
              edits={edits}
              onChange={(items) => {
                setReview(null)
                setEdits(items)
              }}
              busy={busy}
            />
          )}
        </section>

        <aside
          className="h-fit space-y-2 rounded-lg border border-ui-line bg-ui-surface p-4"
          data-testid="commit-summary"
        >
          <h2 className="text-[13px] font-bold text-ui-text">
            {testRevision
              ? en
                ? 'Revision summary'
                : 'Revizyon Özeti'
              : t(revision && !append ? 'transfer.choices' : 'chain.ing.commit.willCreate')}
          </h2>
          <dl className="space-y-1 text-[13px]">
            {summaryRows.map(([k, tone, label, count]) => (
              <div key={k} className="flex items-center justify-between">
                <dt className="text-ui-text-2">{label}</dt>
                <dd>
                  <Badge tone={tone} data-testid={`plan-${k}`}>
                    {fresh ? count : '…'}
                  </Badge>
                </dd>
              </div>
            ))}
          </dl>
          {blockedByEmpty && <p role="alert">{t('transfer.emptyPicture')}</p>}
          {emptySelection && !blockedByEmpty && <p role="alert">{t('transfer.emptySelection')}</p>}
          <TransferCheck
            plan={selected}
            source={transfer?.source}
            busy={busy}
            checked={accepted}
            onCheck={(ok) => setReview(ok ? reviewKey : null)}
          />
          <p className="border-t border-ui-line pt-2 text-[12px] text-ui-text-3">
            {t('chain.ing.commit.atomic')}
          </p>
        </aside>
      </fieldset>
      {busy && (
        <p role="status">
          {t(checking ? 'transfer.checkingCommit' : 'transfer.committing')}
          {checking &&
            ' ' + t('transfer.statusProbe', { n: attempt + 1, total: STATUS_DELAYS.length })}
        </p>
      )}
      {attempt !== null && !checking && (
        <div role="alert">
          {t('transfer.uncertainCommit')}{' '}
          <Button onClick={() => setAttempt(0)}>{t('transfer.queryCommit')}</Button>
        </div>
      )}
      <div className="flex items-center justify-between">
        <Button disabled={busy} onClick={onBack}>
          {t('chain.ing.back')}
        </Button>
        <Button
          variant="primary"
          size="lg"
          loading={busy}
          disabled={busy || blocked || !fresh}
          onClick={submit}
          data-testid="commit-btn"
        >
          {append
            ? t('transfer.append')
            : testRevision
              ? en
                ? 'Apply test revision'
                : 'Test Revizyonunu Uygula'
              : revision
                ? t('chain.ing.commit.doRevision')
                : en
                  ? t('chain.ing.commit.do')
                  : 'Dokümanı Oluştur'}
        </Button>
      </div>
    </div>
  )
}
