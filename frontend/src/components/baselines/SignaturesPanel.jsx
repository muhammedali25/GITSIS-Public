// ============================================================================
//  SignaturesPanel.jsx — Sürümün onayı ve imza durumu tablosu: anlam, kişi, karar, açıklama, zaman,
//  geçerlilik.
//  Bekleyen imzacı satırında "İmzala" (kendi satırın); proje liderinde imzacı ekleme / imzalamamış
//  imzacıyı kaldırma (gerekçeli). Eksik zorunlu anlam uyarısı gösterilir.
// ============================================================================
import Mark from '../common/Mark.jsx'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useApp } from '../../context/AppContext.jsx'
import { Badge, Button } from '../ui/index.js'
import ReasonModal from '../common/ReasonModal.jsx'
import { formatDateTime } from '../../utils/format.js'
import {
  addSignatories,
  getSignatureRoles,
  removeSignatory,
} from '../../services/docBaselineService.js'
import { SignatureStatusBadge } from './BaselineList.jsx'
import BaselineSignDialog from './BaselineSignDialog.jsx'
import SignatoryPicker from './SignatoryPicker.jsx'
import {
  DECISION_GLYPH,
  DECISION_TONE,
  approvalText,
  baselineErrorText,
  missingMeaningNames,
  pendingSignaturesOf,
} from './baselineUtils.js'

export default function SignaturesPanel({
  projectId,
  docId,
  baseline,
  onChanged,
  autoSign = false,
  readOnly = false,
}) {
  const { t, lang } = useLang()
  const { currentUser, isProjectLead, can } = useAuth()
  // V4: imzacı atama proje lideri ya da `manage_baselines` izniyle (sunucudaki kapıyla aynı).
  const canAssign = !readOnly && Boolean(isProjectLead || can?.('manage_baselines'))
  const { assignees = [] } = useApp()
  const [signOpen, setSignOpen] = useState(false)
  const [removeTarget, setRemoveTarget] = useState(null)
  const [adding, setAdding] = useState(false)
  const [roles, setRoles] = useState([])
  const [picked, setPicked] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const safety = baseline?.kind === 'safety'
  const approval = baseline?.approval
  // Süreçte onaylanan sürüme imzacı eklenmediyse eksik bir şey yoktur.
  const unsignedApproval = Boolean(approval) && !baseline.signatories?.length
  const mine = useMemo(
    () => pendingSignaturesOf(baseline, currentUser?.id),
    [baseline, currentUser],
  )
  const autoDone = useRef(false)

  // Derin bağdan (?sign=1) gelindiyse ve imzam bekleniyorsa imza penceresi açılır.
  useEffect(() => {
    if (!readOnly && autoSign && mine.length && !autoDone.current) {
      autoDone.current = true
      setSignOpen(true)
    }
  }, [autoSign, mine.length, readOnly])

  useEffect(() => {
    if (!adding || roles.length) return
    getSignatureRoles(projectId)
      .then((r) => setRoles(r.roles || []))
      .catch((e) => setError(baselineErrorText(e, t)))
  }, [adding, roles.length, projectId, t])

  if (!baseline) return null
  const nameOf = (id) => {
    const m = assignees.find((a) => a.id === id)
    return m?.name || m?.username || id
  }

  const addSelected = async () => {
    if (!picked.length) return
    setBusy(true)
    setError('')
    try {
      const res = await addSignatories(projectId, docId, baseline.id, picked)
      setPicked([])
      setAdding(false)
      onChanged?.(res)
    } catch (e) {
      setError(baselineErrorText(e, t))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="sig-h" data-testid="signatures-panel" className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id="sig-h" className="text-sm font-bold text-ui-text">
          {t('bl.sig.title')}
        </h3>
        <SignatureStatusBadge summary={baseline.signature} approval={approval} />
        <span className="flex-1" />
        {!readOnly && mine.length > 0 && (
          <Button
            size="sm"
            variant="soft"
            onClick={() => setSignOpen(true)}
            data-testid="sign-open"
          >
            {t('bl.act.sign')}
          </Button>
        )}
        {canAssign && !safety && (
          <Button size="sm" onClick={() => setAdding((a) => !a)} data-testid="signatory-add-toggle">
            {t('bl.sig.addSignatory')}
          </Button>
        )}
      </div>
      {safety && <p className="text-[13px] text-ui-text-3">{t('bl.sig.safetyNote')}</p>}
      {approval && (
        <div className="text-[13px] text-ui-text-2" data-testid="sig-approval">
          <p>{approvalText(approval, t)}</p>
          {approval.publishedBy && (
            <p>{t('bl.approval.published', { name: approval.publishedBy })}</p>
          )}
        </div>
      )}
      {baseline.signature?.missingMeanings?.length > 0 && !unsignedApproval && (
        <p className="text-[13px] text-ui-warn" data-testid="sig-missing">
          !{' '}
          {t('bl.sig.missing', {
            list: missingMeaningNames(baseline.signature, lang, baseline.signatories).join(', '),
          })}
        </p>
      )}
      {error && (
        <p role="alert" className="text-[13px] font-medium text-ui-err" data-testid="sig-error">
          {error}
        </p>
      )}
      {canAssign && adding && (
        <div
          className="rounded-md border border-ui-line bg-ui-surface-2 p-3"
          data-testid="sig-add-form"
        >
          <SignatoryPicker
            roles={roles}
            members={assignees}
            value={picked}
            onChange={setPicked}
            existing={(baseline.signatories || []).map((s) => ({
              userId: s.userId,
              meaning: s.meaning,
            }))}
          />
          <div className="mt-2 flex gap-2">
            <Button
              size="sm"
              variant="primary"
              disabled={!picked.length}
              loading={busy}
              onClick={addSelected}
              data-testid="sig-add-submit"
            >
              {t('bl.sig.addSubmit')}
            </Button>
            <Button size="sm" onClick={() => setAdding(false)}>
              {t('form.cancel')}
            </Button>
          </div>
        </div>
      )}
      {(baseline.signatories || []).length === 0 ? (
        <p className="text-[13px] text-ui-text-3" data-testid="sig-empty">
          {t(unsignedApproval ? 'bl.sig.noneApproved' : 'bl.sig.noSignatories')}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-md border border-ui-line">
          <table className="w-full text-[13px]" data-testid="signature-table">
            <caption className="sr-only">{t('bl.sig.title')}</caption>
            <thead className="bg-ui-surface-2 text-xs text-ui-text-2">
              <tr>
                {['meaning', 'person', 'decision', 'comment', 'time'].map((k) => (
                  <th key={k} scope="col" className="px-3 py-1.5 text-left font-semibold">
                    {t(`bl.sig.col.${k}`)}
                  </th>
                ))}
                <th scope="col" className="px-3 py-1.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-ui-line">
              {baseline.signatories.map((s) => {
                const sig = s.signature
                return (
                  <tr
                    key={s.id}
                    data-testid={`sig-row-${s.id}`}
                    data-signed={s.signed ? 'true' : 'false'}
                  >
                    <th scope="row" className="px-3 py-1.5 text-left font-semibold text-ui-text">
                      {s.meaningLabel || s.meaning}
                      {s.required && <span className="ml-1 text-ui-text-3">*</span>}
                    </th>
                    <td className="px-3 py-1.5">{s.userName || nameOf(s.userId)}</td>
                    <td className="px-3 py-1.5">
                      {sig ? (
                        <span className="inline-flex flex-wrap items-center gap-1">
                          <Badge
                            tone={DECISION_TONE[sig.decision]}
                            glyph={DECISION_GLYPH[sig.decision]}
                          >
                            {t(`bl.sig.decision.${sig.decision}`)}
                          </Badge>
                          {sig.valid === false && (
                            <Badge tone="err" glyph="✕" title={t('bl.sig.invalidHint')}>
                              {t('bl.sig.invalid')}
                            </Badge>
                          )}
                        </span>
                      ) : (
                        <Badge tone="warn" glyph="…">
                          {t('bl.sig.awaiting')}
                        </Badge>
                      )}
                    </td>
                    <td className="max-w-[260px] px-3 py-1.5 text-ui-text-2">
                      {sig?.comment || '—'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-ui-text-2">
                      {sig ? formatDateTime(sig.signedAt) : '—'}
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      {canAssign && !s.signed && !safety && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setRemoveTarget(s)}
                          data-testid={`sig-remove-${s.id}`}
                          aria-label={t('bl.sig.remove', { name: s.userName || nameOf(s.userId) })}
                        >
                          <Mark>×</Mark>
                        </Button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <BaselineSignDialog
        open={!readOnly && signOpen}
        projectId={projectId}
        docId={docId}
        baseline={baseline}
        meanings={mine}
        onClose={() => setSignOpen(false)}
        onSigned={(res) => {
          setSignOpen(false)
          onChanged?.(res)
        }}
      />
      <ReasonModal
        open={canAssign && Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        tone="primary"
        title={t('bl.sig.removeTitle')}
        itemLabel={
          removeTarget ? `${removeTarget.meaningLabel} · ${removeTarget.userName || ''}` : ''
        }
        hint={t('bl.sig.removeHint')}
        confirmLabel={t('bl.sig.removeConfirm')}
        onConfirm={async (reason) => {
          const res = await removeSignatory(projectId, docId, baseline.id, removeTarget.id, reason)
          setRemoveTarget(null)
          onChanged?.(res)
        }}
      />
    </section>
  )
}
