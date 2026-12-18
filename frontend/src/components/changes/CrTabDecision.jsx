// ============================================================================
//  CrTabDecision.jsx — "Karar": karar kaydı (karar, gerekçe, kurul, e-imza) ve — `decide` eylemi
//  izinliyse — karar formu (onay / ret / erteleme, zorunlu gerekçe, kurul üyesi seçici). Parola gerekirse
//  (`SIGNATURE_REQUIRED` ya da "e-imza ile") SignatureModal açılır; parola yalnız orada yaşar.
// ============================================================================
import { useEffect, useState } from 'react'
import SignatureModal from '../common/SignatureModal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { Badge, Button, Select } from '../ui/index.js'
import { CR_DECISIONS, decideChangeRequest } from '../../services/changeService.js'
import { listMembers } from '../../services/dataService.js'
import { errorText } from '../../utils/errors.js'
import { formatDateTime } from '../../utils/format.js'
import { crErrorText, reasonOk } from './crUtils.js'

const DECISION_TONE = { approved: 'ok', rejected: 'err', deferred: 'warn' }

export default function CrTabDecision({ projectId, cr, onApply, onTab }) {
  const { t } = useLang()
  const { currentUser } = useSafeAuth()
  const rec = cr.decisionRecord
  const canDecide = (cr.allowedActions || []).includes('decide')
  const [decision, setDecision] = useState('approved')
  const [rationale, setRationale] = useState('')
  const [board, setBoard] = useState([])
  const [members, setMembers] = useState([])
  const [withSig, setWithSig] = useState(false)
  const [sigOpen, setSigOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const hasAnalysis = (cr.impactAnalyses || []).length > 0

  useEffect(() => {
    if (!canDecide) return
    listMembers(projectId)
      .then((r) => setMembers(Array.isArray(r) ? r : r?.data || []))
      .catch(() => setMembers([]))
  }, [canDecide, projectId])

  const memberName = (m) => m.name || m.username || m.userId || m.id
  const memberId = (m) => m.userId || m.id
  const send = async (password) => {
    const view = await decideChangeRequest(projectId, cr.id, {
      decision,
      rationale: rationale.trim(),
      ...(board.length ? { board } : {}),
      ...(password ? { password } : {}),
      expectedVersion: cr.version,
    })
    onApply(view)
    setSigOpen(false)
    setRationale('')
    setBoard([])
    return view
  }
  const submit = async (e) => {
    e?.preventDefault()
    if (!reasonOk(rationale)) return setError(t('cr.decision.rationaleShort'))
    setError('')
    if (withSig) return setSigOpen(true)
    setBusy(true)
    try {
      await send()
    } catch (err) {
      if (err?.code === 'SIGNATURE_REQUIRED') setSigOpen(true)
      else setError(crErrorText(err, t) || errorText(err, t))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="max-w-3xl space-y-4" data-testid="cr-decision">
      {rec ? (
        <section
          className="rounded-lg border border-ui-line bg-ui-surface p-3"
          data-testid="cr-decision-record"
        >
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={DECISION_TONE[rec.decision] || 'neutral'}>
              {t(`cr.decision.${rec.decision}`)}
            </Badge>
            {rec.signed && (
              <Badge tone="violet" glyph="✎" data-testid="cr-decision-signed">
                {t('cr.decision.signed')}
              </Badge>
            )}
            <span className="text-xs text-ui-text-3">
              {rec.decidedByName} · {formatDateTime(rec.decidedAt)}
            </span>
          </div>
          <p className="mt-2 whitespace-pre-line text-[13px] text-ui-text">{rec.rationale}</p>
          {(rec.board || []).length > 0 && (
            <p className="mt-2 text-xs text-ui-text-2" data-testid="cr-decision-board">
              {t('cr.decision.board')}: {rec.board.map((b) => b.name).join(', ')}
            </p>
          )}
        </section>
      ) : (
        <p className="text-[13px] text-ui-text-3">{t('cr.decision.none')}</p>
      )}

      {canDecide && (
        <form
          onSubmit={submit}
          className="space-y-3 rounded-lg border border-ui-line bg-ui-surface-2 p-3"
          data-testid="cr-decision-form"
        >
          <h3 className="text-sm font-semibold text-ui-text">{t('cr.decision.form')}</h3>
          {!hasAnalysis && (
            <p
              role="status"
              className="text-[13px] font-medium text-ui-warn"
              data-testid="cr-decision-needs-analysis"
            >
              {t('cr.err.IMPACT_ANALYSIS_REQUIRED')}{' '}
              <button type="button" className="underline" onClick={() => onTab('impact')}>
                {t('cr.tab.impact')}
              </button>
            </p>
          )}
          <fieldset>
            <legend className="mb-1 text-xs font-semibold text-ui-text-2">
              {t('cr.decision.label')}
            </legend>
            <div className="flex gap-4">
              {CR_DECISIONS.map((d) => (
                <label key={d} className="flex items-center gap-1.5 text-[13px] text-ui-text">
                  <input
                    type="radio"
                    name="cr-decision"
                    checked={decision === d}
                    onChange={() => setDecision(d)}
                    data-testid={`cr-decision-${d}`}
                  />
                  {t(`cr.decision.${d}`)}
                </label>
              ))}
            </div>
          </fieldset>
          <div>
            <label
              htmlFor="cr-rationale"
              className="mb-1 block text-xs font-semibold text-ui-text-2"
            >
              {t('cr.decision.rationale')}
            </label>
            <textarea
              id="cr-rationale"
              rows={3}
              className="input"
              value={rationale}
              onChange={(e) => setRationale(e.target.value)}
              data-testid="cr-rationale"
            />
          </div>
          <div>
            <label htmlFor="cr-board" className="mb-1 block text-xs font-semibold text-ui-text-2">
              {t('cr.decision.board')}
            </label>
            <Select
              id="cr-board"
              value=""
              onChange={(e) => e.target.value && setBoard((b) => [...b, e.target.value])}
              data-testid="cr-board-add"
            >
              <option value="">{t('cr.decision.boardAdd')}</option>
              {members
                .filter((m) => !board.includes(memberId(m)))
                .map((m) => (
                  <option key={memberId(m)} value={memberId(m)}>
                    {memberName(m)}
                  </option>
                ))}
            </Select>
            {board.length > 0 && (
              <ul className="mt-1 flex flex-wrap gap-1.5" data-testid="cr-board-list">
                {board.map((id) => (
                  <li
                    key={id}
                    className="inline-flex items-center gap-1 rounded-full bg-ui-surface-3 px-2 py-0.5 text-xs"
                  >
                    {memberName(members.find((m) => memberId(m) === id) || { id })}
                    <button
                      type="button"
                      className="min-w-6 ui-focus rounded px-0.5 text-ui-text-3 hover:text-ui-err"
                      aria-label={t('cr.decision.boardRemove')}
                      onClick={() => setBoard((b) => b.filter((x) => x !== id))}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <label className="flex items-center gap-2 text-[13px] text-ui-text">
            <input
              type="checkbox"
              checked={withSig}
              onChange={(e) => setWithSig(e.target.checked)}
              data-testid="cr-decision-sign"
            />
            {t('cr.decision.signWith')}
          </label>
          {error && (
            <p
              role="alert"
              data-testid="cr-decision-error"
              className="text-[13px] font-medium text-ui-err"
            >
              {error}
            </p>
          )}
          <Button
            variant="primary"
            onClick={submit}
            loading={busy}
            data-testid="cr-decision-submit"
          >
            {t('cr.decision.submit')}
          </Button>
        </form>
      )}
      <SignatureModal
        open={sigOpen}
        signer={currentUser?.name || currentUser?.username || ''}
        record={`${cr.code} · ${cr.title}`}
        meaning={`change_request_${decision}`}
        meaningLabel={t(`cr.decision.meaning.${decision}`)}
        title={t('cr.decision.signTitle')}
        formatError={(e) => crErrorText(e, t) || errorText(e, t)}
        onCancel={() => setSigOpen(false)}
        onSubmit={send}
      />
    </div>
  )
}
