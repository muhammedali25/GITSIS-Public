// ============================================================================
//  HazardMitigationsTab.jsx — Tehlike paneli › Önlemler (17 §5): bağlı gereksinim / testler; doğrulama durumu
//  bağlı gereksinimin doğrulama ekseninden TÜRETİLİR (elle yazılmaz); emniyet gereksinimi ölçütü ayarlıysa ve
//  önlem bunu karşılamıyorsa uyarı simgesi. "Gereksinim bağla" (önlem) / "İlgili öğe bağla" (gereksinim ya da test);
//  bağı kaldırmak gerekçe ister. `locked` iken bağ eklenmez / kaldırılmaz (409 HAZARD_LOCKED).
// ============================================================================
import { useEffect, useMemo, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, Button } from '../ui/index.js'
import Modal from '../common/Modal.jsx'
import ReasonModal from '../common/ReasonModal.jsx'
import HazardItemPicker from './HazardItemPicker.jsx'
import { VerificationBadge } from './hazardBadges.jsx'
import { hazardErrorText } from './hazardErrors.js'
import * as hs from '../../services/hazardService.js'
import { typeLabel } from '../../utils/valueLabels.js'
import { auditValueLabel } from '../../utils/serverText.js'

function LinkDialog({ open, hazard, projectId, existing, onClose, onDone, actionScope }) {
  const { t } = useLang()
  const [kind, setKind] = useState('mitigation')
  const [picked, setPicked] = useState(null)
  const [rationale, setRationale] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!open) return
    setKind('mitigation')
    setPicked(null)
    setRationale('')
    setError('')
    setBusy(false)
  }, [open])
  if (!open) return null
  const submit = async () => {
    const scope = actionScope()
    setBusy(true)
    setError('')
    try {
      await hs.addLink(
        projectId,
        hazard.id,
        {
          entityType: picked.entityType,
          entityId: picked.id,
          kind: picked.entityType === 'testcase' ? 'related' : kind,
          rationale: rationale.trim(),
        },
        scope,
      )
      if (scope.signal.aborted) return
      await onDone()
      if (!scope.signal.aborted) onClose()
    } catch (err) {
      if (scope.signal.aborted) return
      setError(hazardErrorText(err, t, t('form.saveError')))
      setBusy(false)
    }
  }
  const isTest = picked?.entityType === 'testcase'
  return (
    <Modal
      persistent
      open
      onClose={busy ? () => {} : onClose}
      title={t('hz.link.title')}
      subtitle={`${hazard.code} — ${hazard.title}`}
      footer={
        <>
          <Button
            variant="primary"
            onClick={submit}
            loading={busy}
            disabled={!picked}
            data-testid="hazard-link-confirm"
          >
            {t('hz.link.confirm')}
          </Button>
          <Button onClick={onClose} disabled={busy}>
            {t('form.cancel')}
          </Button>
        </>
      }
    >
      <div className="space-y-3" data-testid="hazard-link-dialog">
        {picked ? (
          <p className="flex items-center gap-2 rounded-md bg-ui-surface-2 px-2 py-1.5 text-[13px]">
            <span className="whitespace-nowrap font-mono text-xs font-bold text-ui-accent-soft-fg">
              {picked.code}
            </span>
            <span className="min-w-0 flex-1 truncate">{picked.title}</span>
            <button
              type="button"
              className="ui-focus text-xs font-semibold text-ui-accent-soft-fg hover:underline"
              onClick={() => setPicked(null)}
            >
              {t('hz.link.change')}
            </button>
          </p>
        ) : (
          <HazardItemPicker includeTests exclude={existing} onPick={setPicked} />
        )}
        {picked && (
          <fieldset className="space-y-1" disabled={isTest}>
            <legend className="text-xs font-semibold text-ui-text-2">{t('hz.link.kind')}</legend>
            {hs.LINK_KINDS.map((k) => (
              <label key={k} className="flex items-start gap-2 text-[13px]">
                <input
                  type="radio"
                  name="hazard-link-kind"
                  checked={(isTest ? 'related' : kind) === k}
                  onChange={() => setKind(k)}
                  disabled={isTest && k === 'mitigation'}
                  data-testid={`hazard-link-kind-${k}`}
                  className="mt-0.5"
                />
                <span>
                  <span className="font-semibold text-ui-text">{t(`hz.link.kind.${k}`)}</span>
                  <span className="block text-[12px] text-ui-text-3">
                    {t(`hz.link.kind.${k}.hint`)}
                  </span>
                </span>
              </label>
            ))}
            {isTest && <p className="text-[12px] text-ui-text-3">{t('hz.link.testRelatedOnly')}</p>}
          </fieldset>
        )}
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('hz.link.rationale')}
          </span>
          <textarea
            rows={2}
            maxLength={2000}
            value={rationale}
            onChange={(e) => setRationale(e.target.value)}
            data-testid="hazard-link-rationale"
            className="ui-focus w-full rounded-md border border-ui-field bg-ui-surface px-2.5 py-1.5 text-[13px] text-ui-text"
          />
        </label>
        {error && (
          <p
            role="alert"
            className="text-[13px] font-medium text-ui-err"
            data-testid="hazard-link-error"
          >
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}

export default function HazardMitigationsTab({
  hazard,
  settings,
  projectId,
  canEdit,
  locked,
  onChanged,
  onOpenItem,
  actionScope,
}) {
  const { t } = useLang()
  const [linkOpen, setLinkOpen] = useState(false)
  const [remove, setRemove] = useState(null)
  const links = useMemo(() => (hazard.links || []).filter((link) => !link.redacted), [hazard.links])
  const linksPartial = hazard.linksPartial || links.length !== (hazard.links || []).length
  const existing = useMemo(
    () => new Set(links.map((l) => `${l.entityType}:${l.entityId}`)),
    [links],
  )
  const criteria = Boolean(
    settings?.safetyRequirementTypes?.length || settings?.safetyRequirementAttribute,
  )
  const editable = canEdit && !locked

  return (
    <div className="space-y-3" data-testid="hazard-mitigations">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[13px] text-ui-text-2">
          <span className="font-semibold">{t('hz.mit.overall')}</span>
          <VerificationBadge
            state={linksPartial ? 'restricted' : hazard.mitigationVerification}
            data-testid="hazard-mit-verification"
          />
          {!linksPartial && (
            <span className="text-ui-text-3">{t('hz.mit.count', { n: hazard.mitigations })}</span>
          )}
        </div>
        {editable && (
          <Button
            size="sm"
            variant="primary"
            onClick={() => setLinkOpen(true)}
            data-testid="hazard-link-add"
          >
            {t('hz.link.add')}
          </Button>
        )}
      </div>
      {locked && (
        <p role="note" className="text-[12px] text-ui-warn" data-testid="hazard-links-locked">
          <span aria-hidden="true">🔒 </span>
          {t('hz.link.locked')}
        </p>
      )}
      <p className="text-[12px] text-ui-text-3">{t('hz.mit.derived')}</p>
      {linksPartial && (
        <p role="note" className="text-[12px] text-ui-text-3" data-testid="hazard-link-redacted">
          {t('hz.link.partial')}
        </p>
      )}
      {links.length === 0 && !linksPartial ? (
        <p className="text-[13px] text-ui-text-3" data-testid="hazard-links-empty">
          {t('hz.mit.empty')}
        </p>
      ) : links.length > 0 ? (
        <div className="overflow-x-auto rounded-md border border-ui-line">
          <table className="w-full text-[13px]" data-testid="hazard-links">
            <caption className="sr-only">{t('hz.tab.mitigations')}</caption>
            <thead className="bg-ui-surface-2 text-left text-[11px] uppercase tracking-wide text-ui-text-3">
              <tr>
                <th className="px-3 py-1.5">{t('hz.link.col.kind')}</th>
                <th className="px-3 py-1.5">{t('hz.link.col.item')}</th>
                <th className="px-3 py-1.5">{t('hz.link.col.verification')}</th>
                <th className="px-3 py-1.5">
                  <span className="sr-only">{t('hz.link.col.actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ui-line">
              {links.map((l) => {
                const notSafety =
                  criteria &&
                  l.kind === 'mitigation' &&
                  l.entityType === 'requirement' &&
                  l.safetyRequirement === false
                return (
                  <tr key={l.id} data-testid="hazard-link-row" data-kind={l.kind}>
                    <td className="px-3 py-1.5">
                      <Badge tone={l.kind === 'mitigation' ? 'accent' : 'neutral'}>
                        {t(`hz.link.kind.${l.kind}`)}
                      </Badge>
                    </td>
                    <td className="px-3 py-1.5">
                      {l.missing ? (
                        <span className="text-ui-text-3">{t('hz.link.missing')}</span>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="ui-focus text-left hover:underline"
                            onClick={() => onOpenItem?.(l)}
                            data-testid="hazard-link-open"
                          >
                            <span className="whitespace-nowrap font-mono text-xs font-bold text-ui-accent-soft-fg">
                              {l.code}
                            </span>{' '}
                            <span className="text-ui-text">{l.title}</span>
                          </button>
                          <span className="block text-[11px] text-ui-text-3">
                            {typeLabel(l.type, t)}
                            {l.entityType === 'testcase' ? ` · ${t('hz.link.test')}` : ''}
                          </span>
                        </>
                      )}
                      {l.rationale && (
                        <span className="block text-[12px] text-ui-text-2">{l.rationale}</span>
                      )}
                      {notSafety && (
                        <span
                          className="mt-0.5 inline-flex items-center gap-1 text-[12px] font-medium text-ui-warn"
                          data-testid="hazard-link-not-safety"
                        >
                          <span aria-hidden="true">▲</span>
                          {t('hz.link.notSafety')}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-1.5">
                      {l.entityType === 'requirement' && l.verification ? (
                        <VerificationBadge state={l.verification} />
                      ) : l.verificationStatus ? (
                        <Badge tone="neutral">
                          {auditValueLabel(
                            'testcase',
                            'verificationStatus',
                            l.verificationStatus,
                            t,
                          )}
                        </Badge>
                      ) : (
                        <span className="text-ui-text-3">—</span>
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      {editable && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setRemove(l)}
                          data-testid="hazard-link-remove"
                          aria-label={t('hz.link.removeFor', { code: l.code || t('hz.link.item') })}
                        >
                          {t('hz.link.remove')}
                        </Button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : null}
      <LinkDialog
        open={linkOpen}
        hazard={hazard}
        projectId={projectId}
        existing={existing}
        onClose={() => setLinkOpen(false)}
        onDone={onChanged}
        actionScope={actionScope}
      />
      <ReasonModal
        open={Boolean(remove)}
        onClose={() => setRemove(null)}
        onConfirm={async (reason) => {
          const scope = actionScope()
          await hs.removeLink(projectId, hazard.id, remove.id, reason, scope)
          if (scope.signal.aborted) return
          await onChanged()
          if (!scope.signal.aborted) setRemove(null)
        }}
        title={t('hz.link.removeTitle')}
        itemLabel={remove?.code || ''}
        warning={t('hz.link.removeWarn')}
        confirmLabel={t('hz.link.remove')}
        tone="danger"
      />
    </div>
  )
}
