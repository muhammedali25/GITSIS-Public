// ============================================================================
//  AiSuggestPanel.jsx — Yerel model önerisi (14 §9, §13.4). Yalnız `GET /ai/health` başarılıysa görünür
//  (model hiçbir işlev için zorunlu değildir). Öneri ASLA öğeye yazılmaz: kelime farkıyla gösterilir ve
//  dönen `proposal` gövdesi olduğu gibi `POST /proposals` ile değişiklik önerisine çevrilir (normal
//  akış, dört göz). `split` önerileri yeni gereksinim formunu doldurur; `verification` yöntem + ölçüt.
//  503 AI_DISABLED ve 403 AI_CLEARANCE ileti olarak gösterilir.
// ============================================================================
import { useEffect, useMemo, useState } from 'react'
import { Button } from '../ui/index.js'
import RequirementForm from '../requirements/RequirementForm.jsx'
import useDataModel from '../../hooks/useDataModel.js'
import { useT } from '../rich/useT.js'
import { useLangOptional } from '../../context/LanguageContext.jsx'
import { plannedMethodsLabel } from '../../utils/plannedMethods.js'
import { pingEngine } from '../../services/aiEngineService.js'
import { aiAssist } from '../../services/qualityService.js'
import { createProposal } from '../../services/discussionService.js'
import { wordDiff } from '../review/wordDiff.js'
import { plainOfHtml } from '../../utils/richDom.js'
import { errorText } from '../../utils/errors.js'

function DiffView({ before, after }) {
  const d = useMemo(() => wordDiff(before, after), [before, after])
  return (
    <p
      className="whitespace-pre-wrap rounded-md border border-ui-line bg-ui-surface-2 px-3 py-2 text-[13px] leading-relaxed"
      data-testid="ai-diff"
    >
      {d.ops.map((o, i) =>
        o.op === 'eq' ? (
          <span key={i}>{o.text}</span>
        ) : o.op === 'ins' ? (
          <ins key={i} className="bg-ui-ok-bg text-ui-ok no-underline">
            {o.text}
          </ins>
        ) : (
          <del key={i} className="bg-ui-err-bg text-ui-err">
            {o.text}
          </del>
        ),
      )}
    </p>
  )
}

export default function AiSuggestPanel({
  projectId,
  entityType,
  id,
  version,
  row = null,
  currentHtml = '',
  findingIds = [],
  onProposalCreated,
}) {
  const t = useT()
  const lang = useLangOptional()?.lang
  const { model } = useDataModel()
  const [available, setAvailable] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const [rationale, setRationale] = useState({})
  const [sent, setSent] = useState({})
  const [draft, setDraft] = useState(null)

  // Sağlık yoklaması: başarısızsa panel hiç çizilmez.
  useEffect(() => {
    let alive = true
    setAvailable(false)
    if (!projectId) return undefined
    Promise.resolve()
      .then(() => pingEngine(projectId))
      .then((r) => alive && setAvailable(r?.ok !== false))
      .catch(() => alive && setAvailable(false))
    return () => {
      alive = false
    }
  }, [projectId])

  if (!available) return null

  const run = async (task) => {
    setBusy(task)
    setError('')
    setResult(null)
    setSent({})
    try {
      const body = { task, entityType, id }
      if (task === 'rewrite' && findingIds.length) body.findingIds = findingIds
      setResult(await aiAssist(projectId, body))
    } catch (e) {
      setError(
        e?.code === 'AI_DISABLED'
          ? t('aiq.err.disabled')
          : e?.code === 'AI_CLEARANCE'
            ? t('aiq.err.clearance')
            : e?.code === 'AI_BRIDGE_ERROR'
              ? t('aiq.err.bridge')
              : errorText(e, t, t('aiq.err.generic')),
      )
    } finally {
      setBusy('')
    }
  }

  const send = async (key, proposal) => {
    setBusy(`send-${key}`)
    setError('')
    try {
      const body = { ...proposal, rationale: (rationale[key] ?? proposal.rationale ?? '').trim() }
      const created = await createProposal(projectId, body)
      setSent((s) => ({ ...s, [key]: created }))
      onProposalCreated?.(created)
    } catch (e) {
      setError(errorText(e, t, t('aiq.err.generic')))
    } finally {
      setBusy('')
    }
  }

  const before = plainOfHtml(currentHtml)
  const sugg = result?.suggestions || []
  return (
    <section
      aria-label={t('aiq.title')}
      data-testid="ai-suggest"
      className="space-y-2 rounded-lg border border-ui-line bg-ui-surface-2 p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
          {t('aiq.title')}
        </h4>
        <span className="text-xs text-ui-text-3">{t('aiq.local')}</span>
        <span className="flex-1" />
        <Button
          size="sm"
          onClick={() => run('rewrite')}
          loading={busy === 'rewrite'}
          disabled={Boolean(busy)}
          data-testid="ai-rewrite"
        >
          {t('aiq.rewrite')}
        </Button>
        {entityType === 'requirement' && (
          <Button
            size="sm"
            onClick={() => run('split')}
            loading={busy === 'split'}
            disabled={Boolean(busy)}
            data-testid="ai-split"
          >
            {t('aiq.split')}
          </Button>
        )}
        <Button
          size="sm"
          onClick={() => run('verification')}
          loading={busy === 'verification'}
          disabled={Boolean(busy)}
          data-testid="ai-verification"
        >
          {t('aiq.verification')}
        </Button>
      </div>
      <p className="text-xs text-ui-text-3">{t('aiq.neverWrites')}</p>
      {error && (
        <p
          role="alert"
          data-testid="ai-error"
          className="rounded-md bg-ui-err-bg px-3 py-2 text-[13px] text-ui-err"
        >
          {error}
        </p>
      )}

      {result?.task === 'rewrite' &&
        sugg.map((s, i) => (
          <div key={i} className="space-y-2" data-testid="ai-suggestion">
            <DiffView before={before} after={s.text} />
            {s.proposal ? (
              sent[i] ? (
                <p role="status" className="text-[13px] text-ui-ok" data-testid="ai-sent">
                  ✓ {t('aiq.sent')}
                </p>
              ) : (
                <>
                  <label className="block text-xs font-semibold text-ui-text-2">
                    {t('aiq.rationale')}
                    <textarea
                      rows={2}
                      value={rationale[i] ?? s.proposal.rationale ?? ''}
                      onChange={(e) => setRationale((r) => ({ ...r, [i]: e.target.value }))}
                      data-testid="ai-rationale"
                      className="mt-1 w-full rounded-md border border-ui-field bg-ui-surface px-2 py-1 text-[13px]"
                    />
                  </label>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => send(i, s.proposal)}
                    loading={busy === `send-${i}`}
                    data-testid="ai-send"
                  >
                    {t('aiq.sendProposal')}
                  </Button>
                </>
              )
            ) : null}
          </div>
        ))}

      {result?.task === 'split' && (
        <ol className="space-y-1.5" data-testid="ai-split-list">
          {sugg.map((s, i) => (
            <li
              key={i}
              className="flex items-start gap-2 rounded-md border border-ui-line bg-ui-surface px-3 py-2 text-[13px]"
            >
              <span className="min-w-0 flex-1">{s.text}</span>
              <Button
                size="sm"
                onClick={() => setDraft({ description: s.text })}
                data-testid="ai-split-new"
              >
                {t('aiq.newRequirement')}
              </Button>
            </li>
          ))}
        </ol>
      )}

      {result?.task === 'verification' &&
        sugg.map((s, i) => (
          <div key={i} className="space-y-1 text-[13px]" data-testid="ai-verification-result">
            <p>
              <span className="font-semibold">{t('aiq.method')}:</span>{' '}
              {plannedMethodsLabel(s.plannedVerificationMethod, lang) || '—'}
            </p>
            {s.rationale && <p className="text-ui-text-2">{s.rationale}</p>}
            {s.acceptanceCriteria?.length > 0 && (
              <ul className="list-disc pl-5 text-ui-text-2">
                {s.acceptanceCriteria.map((c, j) => (
                  <li key={j}>{c}</li>
                ))}
              </ul>
            )}
            {s.proposal &&
              (sent[i] ? (
                <p role="status" className="text-ui-ok" data-testid="ai-sent">
                  ✓ {t('aiq.sent')}
                </p>
              ) : (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => send(i, s.proposal)}
                  loading={busy === `send-${i}`}
                  data-testid="ai-send"
                >
                  {t('aiq.sendProposal')}
                </Button>
              ))}
          </div>
        ))}
      {result && sugg.length === 0 && (
        <p className="text-[13px] text-ui-text-3" data-testid="ai-none">
          {t('aiq.none')}
        </p>
      )}
      {result &&
        version != null &&
        result.baseVersion != null &&
        result.baseVersion !== version && (
          <p className="text-xs text-ui-warn">{t('aiq.outdated')}</p>
        )}

      <RequirementForm
        open={Boolean(draft)}
        onClose={() => setDraft(null)}
        initialValues={
          draft
            ? { description: draft.description, type: row?.type, parentId: row?.parentId || null }
            : null
        }
        pageConfig={{
          typeOptions: model.reqTypes(),
          lockedType: null,
          addLabel: t('aiq.newRequirement'),
        }}
      />
    </section>
  )
}
