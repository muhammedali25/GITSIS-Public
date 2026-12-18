// ============================================================================
//  HazardAcceptanceTab.jsx — Tehlike paneli › Kabul (17 §5): kalıntı riskin kabulü. Karşılanmayan koşullar
//  (`acceptance.unmet`) madde madde; kabul edebilecek roller; dört göz ve e-imza bilgisi; `canAccept` ise
//  "Kalıntı riski kabul et" → gerekçe penceresi. İmza gerekiyorsa mevcut imza istemi (`runSignedVote` +
//  SignatureHost; parola burada tutulmaz). Kabul geçmişi: geçerli kabul vurgulanır, düşürülenler "geçersiz".
//  Hatalar: 403 ACCEPTANCE_ROLE (roller), 403 FOUR_EYES, 409 RISK_UNACCEPTABLE, 409 HAZARD_CONDITIONS (unmet).
// ============================================================================
import { useEffect, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, Button } from '../ui/index.js'
import Modal from '../common/Modal.jsx'
import { ClassBadge } from './hazardBadges.jsx'
import { hazardErrorText } from './hazardErrors.js'
import * as hs from '../../services/hazardService.js'
import { runSignedVote } from '../../utils/signedVote.js'
import { formatDateTime } from '../../utils/format.js'

export function AcceptDialog({ open, hazard, projectId, roleName, onClose, onDone, actionScope }) {
  const { t } = useLang()
  const [rationale, setRationale] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!open) return
    setRationale('')
    setError('')
    setBusy(false)
  }, [open])
  if (!open) return null
  const ok = rationale.trim().length >= 3
  const submit = async () => {
    const scope = actionScope()
    setBusy(true)
    setError('')
    try {
      await runSignedVote(
        (body) => hs.acceptRisk(projectId, hazard.id, body, scope),
        { rationale: rationale.trim(), expectedVersion: hazard.version },
        {
          entityType: 'hazard',
          entityId: hazard.id,
          recordLabel: `${hazard.code} — ${hazard.title}`,
          title: t('hz.accept.signTitle'),
          meaningLabel: t('hz.accept.meaning'),
        },
      )
      if (scope.signal.aborted) return
      await onDone()
      if (!scope.signal.aborted) onClose()
    } catch (err) {
      if (scope.signal.aborted) return
      if (err?.code === 'SIGNATURE_CANCELLED') setError(t('signature.cancelled'))
      else setError(hazardErrorText(err, t, t('form.saveError'), { roleName }))
      setBusy(false)
    }
  }
  return (
    <Modal
      persistent
      open
      onClose={busy ? () => {} : onClose}
      title={t('hz.accept.title')}
      subtitle={`${hazard.code} — ${hazard.title}`}
      footer={
        <>
          <Button
            variant="primary"
            onClick={submit}
            loading={busy}
            disabled={!ok}
            data-testid="hazard-accept-confirm"
          >
            {hazard.acceptance?.requiresSignature
              ? t('hz.accept.confirmSign')
              : t('hz.accept.confirm')}
          </Button>
          <Button onClick={onClose} disabled={busy}>
            {t('form.cancel')}
          </Button>
        </>
      }
    >
      <div className="space-y-3" data-testid="hazard-accept-dialog">
        <p className="flex flex-wrap items-center gap-2 text-[13px] text-ui-text-2">
          <span>{t('hz.accept.residual')}:</span>
          {hazard.residual && (
            <>
              <ClassBadge
                classKey={hazard.residual.riskClass}
                acceptability={hazard.residual.acceptability}
                label={hazard.residual.riskClassLabel}
              />
              <span>
                {hazard.residual.severityLabel} × {hazard.residual.probabilityLabel}
              </span>
            </>
          )}
        </p>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('hz.accept.rationale')} *
          </span>
          <textarea
            rows={4}
            maxLength={2000}
            value={rationale}
            onChange={(e) => setRationale(e.target.value)}
            data-testid="hazard-accept-rationale"
            className="ui-focus w-full rounded-md border border-ui-field bg-ui-surface px-2.5 py-1.5 text-[13px] text-ui-text"
          />
          <span className="text-[12px] text-ui-text-3">{t('hz.accept.rationaleHint')}</span>
        </label>
        {hazard.acceptance?.requiresSignature && (
          <p
            role="note"
            className="text-[12px] font-medium text-ui-info"
            data-testid="hazard-accept-sign-note"
          >
            <span aria-hidden="true">✎ </span>
            {t('hz.accept.signNote')}
          </p>
        )}
        {error && (
          <p
            role="alert"
            className="text-[13px] font-medium text-ui-err"
            data-testid="hazard-accept-error"
          >
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}

export default function HazardAcceptanceTab({
  hazard,
  settings,
  projectId,
  roleName = (k) => k,
  onChanged,
  actionScope,
}) {
  const { t } = useLang()
  const [open, setOpen] = useState(false)
  const acc = hazard.acceptance || {}
  const accepted = Boolean(hazard.acceptanceId)
  // Kabul edilmişse koşul listesi anlamsızdır (durum artık "Kabul edildi"); engeller gösterilmez.
  const unmet = accepted ? [] : acc.unmet || []
  const roles = acc.roles || []
  const residualOk = Boolean(hazard.residual)
  return (
    <div className="space-y-3" data-testid="hazard-acceptance">
      {accepted && (
        <p
          role="status"
          data-testid="hazard-accepted-note"
          className="rounded-md border border-ui-ok/40 bg-ui-ok-bg px-3 py-1.5 text-[13px] font-medium text-ui-ok"
        >
          <span aria-hidden="true">✓ </span>
          {t('hz.accept.accepted')}
        </p>
      )}
      <section className="rounded-lg border border-ui-line bg-ui-surface p-3">
        <h3 className="text-[13px] font-bold text-ui-text">{t('hz.accept.conditions')}</h3>
        {accepted ? (
          <p className="mt-1 text-[13px] text-ui-text-3" data-testid="hazard-accept-done">
            {t('hz.accept.done')}
          </p>
        ) : !residualOk && unmet.length === 0 ? (
          <p className="mt-1 text-[13px] text-ui-text-3">{t('hz.accept.noResidual')}</p>
        ) : unmet.length === 0 ? (
          <p className="mt-1 text-[13px] text-ui-ok" data-testid="hazard-accept-ready">
            <span aria-hidden="true">✓ </span>
            {t('hz.accept.ready')}
          </p>
        ) : (
          <ul className="mt-1 space-y-0.5" data-testid="hazard-unmet">
            {unmet.map((k) => (
              <li
                key={k}
                className="flex items-start gap-1.5 text-[13px] text-ui-text"
                data-unmet={k}
              >
                <span aria-hidden="true" className="text-ui-warn">
                  ▲
                </span>
                {t(`hz.unmet.${k}`)}
              </li>
            ))}
          </ul>
        )}
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px] text-ui-text-2">
          <dt className="font-semibold">{t('hz.accept.who')}</dt>
          <dd data-testid="hazard-accept-roles">
            {roles.length ? roles.map(roleName).join(', ') : t('hz.accept.anyManager')}
          </dd>
          <dt className="font-semibold">{t('hz.accept.fourEyes')}</dt>
          <dd>{acc.fourEyes ? t('hz.accept.fourEyesOn') : t('hz.accept.fourEyesOff')}</dd>
          <dt className="font-semibold">{t('hz.accept.signature')}</dt>
          <dd>
            {acc.requiresSignature ? t('hz.accept.signatureOn') : t('hz.accept.signatureOff')}
          </dd>
        </dl>
        {!acc.required && residualOk && unmet.length === 0 && (
          <p className="mt-2 text-[12px] text-ui-text-3">{t('hz.accept.notRequired')}</p>
        )}
        <div className="mt-3">
          {acc.canAccept ? (
            <Button
              variant="primary"
              onClick={() => setOpen(true)}
              data-testid="hazard-accept-open"
            >
              {t('hz.accept.open')}
            </Button>
          ) : (
            <>
              <Button
                disabled
                data-testid="hazard-accept-open"
                aria-describedby="hazard-accept-why"
              >
                {t('hz.accept.open')}
              </Button>
              <p
                id="hazard-accept-why"
                className="mt-1 text-[12px] text-ui-text-3"
                data-testid="hazard-accept-why"
              >
                {unmet.length
                  ? t('hz.accept.whyConditions')
                  : accepted
                    ? t('hz.accept.whyAccepted')
                    : t('hz.accept.whyRole')}
              </p>
            </>
          )}
        </div>
      </section>
      <section>
        <h3 className="mb-1 text-[13px] font-bold text-ui-text">{t('hz.accept.history')}</h3>
        {(hazard.acceptances || []).length === 0 ? (
          <p className="text-[13px] text-ui-text-3" data-testid="hazard-acceptances-empty">
            {t('hz.accept.historyEmpty')}
          </p>
        ) : (
          <ul className="space-y-2" data-testid="hazard-acceptances">
            {[...hazard.acceptances].reverse().map((a) => (
              <li
                key={a.id}
                data-testid="hazard-acceptance-row"
                data-current={a.current ? 'true' : 'false'}
                className={`rounded-lg border p-2 text-[13px] ${
                  a.current
                    ? 'border-ui-ok/50 bg-ui-ok-bg/40'
                    : 'border-ui-line bg-ui-surface text-ui-text-2'
                }`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <ClassBadge classKey={a.riskClass} settings={settings} label={a.riskClassLabel} />
                  {a.current ? (
                    <Badge tone="ok" glyph="✓">
                      {t('hz.accept.current')}
                    </Badge>
                  ) : (
                    <Badge tone="neutral" glyph="○">
                      {t('hz.accept.superseded')}
                    </Badge>
                  )}
                  {a.signed && (
                    <Badge tone="info" glyph="✎">
                      {t('hz.accept.signed')}
                    </Badge>
                  )}
                  <span className="text-[12px] text-ui-text-3">
                    {a.acceptedByName || '—'}
                    {a.roleKey ? ` · ${roleName(a.roleKey)}` : ''} · {formatDateTime(a.createdAt)}
                  </span>
                </div>
                <p className="mt-1 whitespace-pre-wrap text-[13px] text-ui-text">{a.rationale}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
      <AcceptDialog
        open={open}
        hazard={hazard}
        projectId={projectId}
        roleName={roleName}
        onClose={() => setOpen(false)}
        onDone={onChanged}
        actionScope={actionScope}
      />
    </div>
  )
}
