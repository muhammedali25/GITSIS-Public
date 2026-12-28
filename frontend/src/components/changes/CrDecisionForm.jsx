// ============================================================================
//  CrDecisionForm.jsx — Karar formu: kabul, ret ya da erteleme ile zorunlu gerekçe. `decide` eylemi
//  izinliyse talep başlığının hemen altında çizilir. "Kabul et" seçilince kayıtlı etki analizi yoksa
//  kendiliğinden alınır. Parola gerekirse (`SIGNATURE_REQUIRED` ya da "e-imza ile") SignatureModal
//  açılır; parola yalnız orada yaşar.
// ============================================================================
import Mark from '../common/Mark.jsx'
import { useEffect, useRef, useState } from 'react'
import SignatureModal from '../common/SignatureModal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { Button, Select } from '../ui/index.js'
import { explicitSubmit } from '../ui/explicitSubmit.js'
import { decideChangeRequest, runCrImpactAnalysis } from '../../services/changeService.js'
import { listMembers } from '../../services/dataService.js'
import { errorText } from '../../utils/errors.js'
import { canDecide, crErrorText, isStale, noItemAffected, reasonOk } from './crUtils.js'

// Sunucudaki karar ve seçenekte yazan söz.
const CHOICES = [
  ['approved', 'accept'],
  ['rejected', 'refuse'],
  ['deferred', 'defer'],
]
const NO_ANALYSIS = { busy: false, error: '', summary: null }
const link =
  'ui-focus rounded font-semibold text-ui-accent-soft-fg underline-offset-2 hover:underline'

export default function CrDecisionForm({ projectId, cr, onApply, onReload, onImpact }) {
  const { t } = useLang()
  const { currentUser } = useSafeAuth()
  const open = canDecide(cr)
  const [decision, setDecision] = useState('')
  const [rationale, setRationale] = useState('')
  const [board, setBoard] = useState([])
  const [members, setMembers] = useState([])
  const [withSig, setWithSig] = useState(false)
  const [sigOpen, setSigOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [analysis, setAnalysis] = useState(NO_ANALYSIS)
  // Çift tıklama ve seçimi değiştirip geri gelme ikinci karar ya da ikinci analiz yazmaz.
  const sending = useRef(false)
  const analysing = useRef(false)

  useEffect(() => {
    if (!open) return
    listMembers(projectId)
      .then((r) => setMembers(Array.isArray(r) ? r : r?.data || []))
      .catch(() => setMembers([]))
  }, [open, projectId])

  const saved = cr.impactAnalyses?.[0]
  const summary = saved?.summary ?? analysis.summary
  const analysed = Boolean(saved || cr.hiddenImpactAnalyses > 0 || analysis.summary)
  const message = (err) => crErrorText(err, t) || errorText(err, t)

  const analyse = async () => {
    if (analysing.current) return
    analysing.current = true
    setAnalysis({ ...NO_ANALYSIS, busy: true })
    try {
      const snapshot = await runCrImpactAnalysis(projectId, cr.id, {})
      await onReload()
      setAnalysis({ ...NO_ANALYSIS, summary: snapshot?.summary || {} })
    } catch (err) {
      setAnalysis({ ...NO_ANALYSIS, error: message(err) })
      if (isStale(err)) await onReload()
    } finally {
      analysing.current = false
    }
  }
  const choose = (value) => {
    setDecision(value)
    setError('')
    if (value === 'approved' && !analysed) analyse()
  }

  const missing = !decision
    ? t('cr.decision.needChoice')
    : !rationale.trim()
      ? t('cr.decision.needReason')
      : !reasonOk(rationale)
        ? t('cr.decision.rationaleShort')
        : ''
  const waiting = decision === 'approved' && !analysed

  const send = async (password) => {
    if (sending.current) return
    sending.current = true
    try {
      const view = await decideChangeRequest(projectId, cr.id, {
        decision,
        rationale: rationale.trim(),
        ...(board.length ? { board } : {}),
        ...(password ? { password } : {}),
        expectedVersion: cr.version,
      })
      onApply(view)
      setSigOpen(false)
      setDecision('')
      setRationale('')
      setBoard([])
      setWithSig(false)
      setAnalysis(NO_ANALYSIS)
    } finally {
      sending.current = false
    }
  }
  // Talep bu arada değiştiyse güncel hâli yüklenir. Seçim ve gerekçe yerinde kalır.
  const fail = async (err) => {
    if (!isStale(err)) return setError(message(err))
    setSigOpen(false)
    const fresh = await onReload()
    setError(fresh ? t('cr.decision.changed') : message(err))
  }
  const submit = async () => {
    if (missing || waiting || sending.current) return
    setError('')
    if (withSig) return setSigOpen(true)
    setBusy(true)
    try {
      await send()
    } catch (err) {
      if (err?.code === 'SIGNATURE_REQUIRED') setSigOpen(true)
      else await fail(err)
    } finally {
      setBusy(false)
    }
  }
  const sign = async (password) => {
    try {
      await send(password)
    } catch (err) {
      if (!isStale(err)) throw err
      await fail(err)
    }
  }

  if (!open)
    return error && rationale.trim() ? (
      <div
        role="alert"
        data-testid="cr-decision-kept"
        className="max-w-3xl space-y-1 rounded-lg border border-ui-line bg-ui-surface-2 p-3 text-[13px] text-ui-text"
      >
        <p className="font-medium text-ui-err">{t('cr.decision.kept')}</p>
        <p className="whitespace-pre-line break-words">{rationale}</p>
      </div>
    ) : null

  const memberName = (m) => m.name || m.username || m.userId || m.id
  const memberId = (m) => m.userId || m.id
  const affected =
    summary?.nodes > 0
      ? t('cr.decision.affected', { n: summary.nodes })
      : noItemAffected(summary) && !cr.hiddenTargets
        ? t('cr.impact.empty')
        : ''
  const analysisLine = analysis.busy ? (
    <span role="status">{t('cr.decision.analysing')}</span>
  ) : analysis.error ? (
    <>
      <span role="alert" className="font-medium text-ui-err">
        {analysis.error}
      </span>{' '}
      <button type="button" className={link} onClick={analyse} data-testid="cr-decision-retry">
        {t('app.retry')}
      </button>
    </>
  ) : (
    analysed && (
      <>
        {affected && <span role="status">{affected} </span>}
        <button type="button" className={link} onClick={onImpact} data-testid="cr-decision-impact">
          {t('cr.tab.impact')}
        </button>
      </>
    )
  )
  return (
    <>
      <form
        {...explicitSubmit(submit)}
        aria-label={t('cr.decision.form')}
        className="space-y-3 rounded-xl border border-ui-line bg-ui-surface shadow-e1 p-4"
        data-testid="cr-decision-form"
      >
        <fieldset>
          <legend className="mb-1 text-xs font-semibold text-ui-text-2">
            {t('cr.decision.label')}
          </legend>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {CHOICES.map(([value, word]) => (
              <label key={value} className="flex w-fit items-center gap-2 text-[13px] text-ui-text">
                <input
                  type="radio"
                  name="cr-decision"
                  checked={decision === value}
                  onChange={() => choose(value)}
                  data-testid={`cr-decision-${value}`}
                />
                {t(`cr.decision.${word}`)}
              </label>
            ))}
          </div>
          {decision === 'approved' && analysisLine && (
            <p
              id="cr-decision-analysis"
              className="mt-1 text-xs text-ui-text-2"
              data-testid="cr-decision-analysis"
            >
              {analysisLine}
            </p>
          )}
        </fieldset>
        <div>
          <label htmlFor="cr-rationale" className="mb-1 block text-xs font-semibold text-ui-text-2">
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
        <details>
          <summary className="ui-focus w-fit cursor-pointer rounded text-xs font-semibold text-ui-text-2">
            {t('cr.wizard.more')}
          </summary>
          <div className="mt-2 space-y-3">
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
                        <Mark>×</Mark>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <label className="flex w-fit items-center gap-2 text-[13px] text-ui-text">
              <input
                type="checkbox"
                checked={withSig}
                onChange={(e) => setWithSig(e.target.checked)}
                data-testid="cr-decision-sign"
              />
              {t('cr.decision.signWith')}
            </label>
          </div>
        </details>
        {error && (
          <p
            role="alert"
            data-testid="cr-decision-error"
            className="text-[13px] font-medium text-ui-err"
          >
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="submit"
            variant="soft"
            loading={busy}
            disabled={Boolean(missing) || waiting}
            aria-describedby={
              missing ? 'cr-decision-why' : waiting ? 'cr-decision-analysis' : undefined
            }
            data-testid="cr-decision-submit"
          >
            {t('cr.decision.submit')}
          </Button>
          {missing && (
            <p
              id="cr-decision-why"
              className="text-xs text-ui-text-2"
              data-testid="cr-decision-why"
            >
              {missing}
            </p>
          )}
        </div>
      </form>
      <SignatureModal
        open={sigOpen}
        signer={currentUser?.name || currentUser?.username || ''}
        record={`${cr.code} · ${cr.title}`}
        meaning={`change_request_${decision}`}
        meaningLabel={decision ? t(`cr.decision.meaning.${decision}`) : ''}
        title={t('cr.decision.signTitle')}
        formatError={message}
        onCancel={() => setSigOpen(false)}
        onSubmit={sign}
      />
    </>
  )
}
