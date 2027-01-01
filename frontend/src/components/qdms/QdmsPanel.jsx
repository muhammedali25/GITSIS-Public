import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { canExportStructured } from '../../utils/documentOwnership.js'
import { useMemo, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useConfirm } from '../../hooks/useDialogs.jsx'
import { qdmsText } from '../../i18n/qdms.js'
import { formatDateTime } from '../../utils/format.js'
import { IconRefresh, IconShield } from '../common/Icons.jsx'
import LocalReviewPanel, { PreviewWorkflow } from './LocalReviewPanel.jsx'
import Modal from '../common/Modal.jsx'
import { Button } from '../ui/index.js'
import { BetaLabel, IntegrationPreview } from '../integrations/IntegrationPreview.jsx'
import { nodeTitleOf } from '../spec/documentModel.js'
import Participants, { field } from './Participants.jsx'
import WorkflowActions from './WorkflowActions.jsx'
import { qdmsPolicy } from './useQdmsWorkflow.js'
import WorkflowHandoff, { LocalHandoff } from './WorkflowHandoff.jsx'
import OutcomeIcon from '../ui/OutcomeIcon.jsx'
import useOutcomeSignal from '../ui/useOutcomeSignal.js'

export function QdmsPreview() {
  const { lang } = useLang()
  const q = qdmsText(lang)
  return (
    <div className="border-t border-ui-line pt-3">
      <IntegrationPreview
        title="QDMS · Nextcloud"
        hint={q('preview')}
        actions={['assign', 'reviewAction', 'controlAction', 'submit', 'approve', 'library'].map(q)}
        testId="qdms-preview"
      />
    </div>
  )
}

function Status({ data, policy, q }) {
  const step = {
    inactive: -1,
    draft: 0,
    review: 1,
    review_closed: 1,
    control: 2,
    control_closed: 2,
    preparing: 3,
    approval: 3,
    approved: 3,
    publishing: 4,
    published: 4,
  }[data.stage]
  const facts = [
    ['revision', data.revision],
    ['task', data.taskId],
    ['deadline', data.deadlineAt && formatDateTime(data.deadlineAt)],
    ['version', data.versionLabel],
    ['Baseline', data.baselineId],
    ['destination', data.storagePath || data.destination],
    ['SHA-256', data.fileHash],
  ]
  return (
    <section className="space-y-3">
      <ol aria-label={q('title')} className="grid grid-cols-5 gap-1">
        {['draft', 'review', 'control', 'approval', 'published'].map((key, i) => (
          <li
            key={key}
            aria-current={i === step ? 'step' : undefined}
            className={`border-t-4 pt-1 text-xs [overflow-wrap:anywhere] ${i <= step ? 'border-ui-accent' : 'border-ui-line'} ${i === step ? 'font-bold text-ui-text' : 'text-ui-text-2'}`}
          >
            {q(key)}
          </li>
        ))}
      </ol>
      <div role="status">
        <strong className="text-base">{q(data.stage)}</strong>
        <p className="mt-1 flex items-center gap-1 text-ui-text-2">
          {data.managed && <OutcomeIcon an="kilit" state={Boolean(policy.locked)} size={14} />}
          {q(!data.managed ? 'activation' : policy.locked ? 'locked' : 'owner')}
        </p>
      </div>
      {data.managed && (
        <dl className="flex flex-wrap gap-x-6 gap-y-2 rounded-lg bg-ui-surface-2 p-3">
          {facts.map(
            ([key, value]) =>
              value != null &&
              value !== '' && (
                <div key={key} className="min-w-0">
                  <dt className="text-xs text-ui-text-2">{q(key)}</dt>
                  <dd className="font-semibold tabular-nums [overflow-wrap:anywhere]">{value}</dd>
                </div>
              ),
          )}
        </dl>
      )}
      {['review', 'control'].includes(data.stage) && Date.parse(data.deadlineAt) <= Date.now() && (
        <p role="status">{q('awaiting')}</p>
      )}
      {!data.enabled ? (
        <p role="status">{q('disabled')}</p>
      ) : (
        !data.ready && (
          <p role="status" className="rounded-lg bg-ui-warn-bg p-3">
            {q('missing')} {(data.missing || []).join(', ')}
          </p>
        )
      )}
    </section>
  )
}

const movesStage = new Set(['review', 'control', 'submit', 'approve', 'publish'])

function WorkflowBody({
  workflow,
  projectId,
  doc,
  nodes,
  selectedId,
  editing,
  onChanged,
  office,
  officeChanged,
  q,
  close,
}) {
  const { data, userId, busy, refreshing, unavailable, error, refresh } = workflow
  const [held, setHeld] = useState(false)
  const auth = useSafeAuth()
  const policy = qdmsPolicy(data, userId, doc.ownerId)
  const [body, setBody] = useState('')
  const [target, setTarget] = useState('')
  const [draft, setDraft] = useState(null)
  const { ask, dialog } = useConfirm()
  const [done, setDone] = useState(false)
  const [downloaded, fireDownloaded] = useOutcomeSignal()
  const [refreshed, fireRefreshed] = useOutcomeSignal()
  const connected = !unavailable && data?.enabled === true && data?.ready === true
  const disabled = Boolean(busy || refreshing || unavailable || !connected)
  const blockLabel = (node) =>
    [node?.number, node && nodeTitleOf(node)].filter(Boolean).join(' · ') || q('block')
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes])
  const selected = byId.get(selectedId)
  const validComment = body.trim() && body.length <= 2000 && (!target || target === selected?.id)
  async function run(action, payload) {
    if (disabled) return false
    setDone(false)
    setHeld(false)
    // Değişikliği olmayan dosya düzenleyicisi, aşama değişmeden önce kapatılır.
    if (office && !officeChanged && movesStage.has(action) && (await office.release()) === false) {
      setHeld(true)
      return false
    }
    const ok = await workflow.run(action, payload)
    if (ok) {
      setDone(action)
      if (action === 'retry' && data.pendingAction === 'participants') setDraft(null)
      if (!['file', 'comment'].includes(action)) onChanged?.()
    }
    return ok
  }
  const dirty = Boolean(body || draft)
  return (
    <Modal
      open
      persistent
      guarded
      dirty={dirty}
      maxWidth="max-w-3xl"
      title={q('title')}
      subtitle={[doc.code, doc.title].filter(Boolean).join(' · ')}
      onClose={async () => {
        if (busy) return
        if (!dirty || (await ask({ message: q('unsaved'), confirmLabel: q('discard') }))) close()
      }}
    >
      <div className="space-y-4 text-[13px] text-ui-text" aria-busy={Boolean(busy || refreshing)}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            size="sm"
            onClick={() => {
              setDone(false)
              void refresh(true)?.then((dto) => fireRefreshed(Boolean(dto)))
            }}
            disabled={Boolean(busy)}
            loading={refreshing}
          >
            <OutcomeIcon an="yenile" signal={refreshed} size={14} />
            {q('refresh')}
          </Button>
          {data?.rights?.canDownload && canExportStructured(doc, projectId, auth) && (
            <Button
              size="sm"
              disabled={disabled}
              onClick={async () => {
                if (await run('file')) fireDownloaded()
              }}
            >
              <OutcomeIcon an="indir" signal={downloaded} size={14} />
              {q('file')}
            </Button>
          )}
        </div>
        <div aria-live="polite">
          {held && (
            <p role="alert" className="rounded-lg bg-ui-err-bg p-3 text-ui-err">
              {q('localEditorActive')}
            </p>
          )}
          {unavailable || (error && !(error === 'retryHint' && data?.pendingAction)) ? (
            <p role="alert" className="rounded-lg bg-ui-err-bg p-3 text-ui-err">
              {q(unavailable ? 'unavailable' : error)}
            </p>
          ) : (
            done && (
              <p role="status">
                {done === 'approve' && <OutcomeIcon an="imza" state playOnMount className="mr-1" />}
                {q('done')}
              </p>
            )
          )}
        </div>
        {data && (
          <>
            <Status data={data} policy={policy} q={q} />
            {connected && <WorkflowHandoff workflow={workflow} q={q} />}
            {!connected && <QdmsPreview />}
            {data.managed && connected && (
              <WorkflowActions
                key={[data.stage, data.revision, data.pendingAction, data.requiresSignature].join(
                  '/',
                )}
                {...{ data, policy, projectId, doc, q, run }}
                editing={editing || Boolean(draft && !data.pendingAction)}
                onSave={
                  office && officeChanged ? () => office.save().then(() => refresh(true)) : null
                }
                disabled={disabled || !data.ready}
              />
            )}
            {!data.managed && policy.manage && editing && <p role="status">{q('finish')}</p>}
            <Participants
              {...{ data, policy, q, run, draft, setDraft }}
              disabled={disabled || Boolean(data.pendingAction) || (!data.managed && editing)}
            />
            {data.managed && (
              <section className="space-y-3">
                <h3 className="font-semibold">
                  {q('comments')} ({data.comments.length})
                </h3>
                {policy.comment && connected && (
                  <form
                    className="space-y-2"
                    onSubmit={async (e) => {
                      e.preventDefault()
                      if (!validComment || !qdmsPolicy(data, userId, doc.ownerId).comment) return
                      const payload = { body: body.trim(), ...(target && { nodeId: target }) }
                      if (await run('comment', payload)) setBody('')
                    }}
                  >
                    <label className="block font-semibold">
                      {q('target')}
                      <select
                        className={field}
                        value={target}
                        disabled={Boolean(busy)}
                        onChange={(e) => setTarget(e.target.value)}
                      >
                        <option value="">{q('document')}</option>
                        {selected && (
                          <option value={selected.id}>
                            {q('block')} · {blockLabel(selected)}
                          </option>
                        )}
                        {target && target !== selected?.id && (
                          <option value={target} disabled>
                            {q('blockMissing')}
                          </option>
                        )}
                      </select>
                    </label>
                    <label className="block font-semibold">
                      {q('comment')}
                      <textarea
                        className={field}
                        value={body}
                        disabled={Boolean(busy)}
                        rows={3}
                        required
                        maxLength={2000}
                        onChange={(e) => setBody(e.target.value)}
                      />
                    </label>
                    <div className="flex items-center justify-between">
                      <span className="text-xs tabular-nums text-ui-text-2">
                        {body.length} / 2000
                      </span>
                      <Button type="submit" variant="primary" disabled={disabled || !validComment}>
                        {q('add')}
                      </Button>
                    </div>
                  </form>
                )}
                {!data.comments.length && <p className="text-ui-text-2">{q('noComments')}</p>}
                <ol className="divide-y divide-ui-line">
                  {data.comments.map((c) => (
                    <li key={c.id} className="space-y-1 py-2 [overflow-wrap:anywhere]">
                      <div className="flex flex-wrap items-baseline gap-2 text-xs text-ui-text-2">
                        <strong className="text-ui-text">{c.authorName}</strong>
                        <span>{q(c.stage)}</span>
                        <span className="rounded bg-ui-surface-2 px-2 py-0.5">
                          {!c.nodeId
                            ? q('document')
                            : byId.has(c.nodeId)
                              ? blockLabel(byId.get(c.nodeId))
                              : q('blockMissing')}
                        </span>
                        <time className="ml-auto" dateTime={c.createdAt}>
                          {formatDateTime(c.createdAt)}
                        </time>
                      </div>
                      <p className="whitespace-pre-wrap">{c.body}</p>
                    </li>
                  ))}
                </ol>
              </section>
            )}
          </>
        )}
      </div>
      {dialog}
    </Modal>
  )
}

export default function QdmsPanel(props) {
  const { lang } = useLang()
  const q = qdmsText(lang)
  const { data, unavailable, scope, refresh } = props.workflow
  const [opened, setOpened] = useState(null)
  const connected = !unavailable && data?.enabled === true && data?.ready === true
  if (props.previewStage && props.previewStage !== 'draft' && !data?.managed && !unavailable)
    return (
      <PreviewWorkflow
        q={q}
        stage={props.previewStage}
        onExit={props.onExitPreview}
        doc={props.doc}
      />
    )
  if (data?.local)
    return (
      <LocalHandoff.Provider value={props.workflow}>
        <LocalReviewPanel key={scope} {...props} q={q} />
      </LocalHandoff.Provider>
    )
  if (
    data?.legacy ||
    (!data && !unavailable) ||
    (data?.stage === 'inactive' && !data.enabled && !unavailable)
  )
    return null
  // Süreç bilgisi hiç alınamadıysa dış bağlantı düğmesi değil, yeniden deneme gösterilir.
  if (unavailable && !data)
    return (
      <Button
        size="sm"
        variant="ghost"
        title={q('processUnavailable')}
        data-testid="process-retry"
        onClick={() => void refresh(true)}
      >
        <IconRefresh size={14} /> {q('processRetry')}
      </Button>
    )
  // Existing processes retain access to local history and the lock even if the connection is off.
  if (!connected && !data?.managed && opened !== scope) {
    return (
      <button
        type="button"
        disabled
        title={q(unavailable ? 'unavailable' : 'betaHint')}
        aria-label={q('title') + ' · Beta'}
        data-testid="qdms-beta"
        className="inline-flex min-h-7 cursor-not-allowed items-center gap-1.5 rounded-md border border-dashed border-ui-line px-2 text-xs font-semibold text-ui-text-2"
      >
        <IconShield size={15} /> QDMS <BetaLabel />
      </button>
    )
  }
  return (
    <>
      <Button
        size="sm"
        aria-haspopup="dialog"
        aria-expanded={opened === scope}
        aria-label={q(connected ? 'title' : 'timeline')}
        data-gate-free=""
        data-testid="qdms-open"
        onClick={() => {
          setOpened(scope)
          void refresh(true)
        }}
      >
        <IconShield size={15} /> {connected ? 'QDMS' : q('timeline')}
        {data?.managed && <span className="hidden xl:inline">· {q(data.stage)}</span>}
      </Button>
      {opened === scope && (
        <WorkflowBody key={scope} {...props} q={q} close={() => setOpened(null)} />
      )}
    </>
  )
}
