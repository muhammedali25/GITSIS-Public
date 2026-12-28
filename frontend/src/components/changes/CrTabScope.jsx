// ============================================================================
//  CrTabScope.jsx — "Kapsam": hedef öğeler (amaçlanan değişiklik, bağlı öneri, hedef durumu), ekleme /
//  çıkarma / muaf tutma (gerekçeli) ve kapsam genişletme (uygulama aşamasında gerekçe zorunlu).
// ============================================================================
import { useEffect, useState } from 'react'
import ReasonModal from '../common/ReasonModal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, Button, Select } from '../ui/index.js'
import { addCrTargets, removeCrTarget, updateCrTarget } from '../../services/changeService.js'
import { listProposals } from '../../services/discussionService.js'
import { crErrorText } from './crUtils.js'
import ItemPicker from './ItemPicker.jsx'
import { useCrItemCode } from './useCrItemCode.jsx'

const TARGET_TONE = { pending: 'neutral', implemented: 'ok', waived: 'warn' }

export default function CrTabScope({ projectId, cr, onApply, onNavigate }) {
  const { t } = useLang()
  const renderCode = useCrItemCode(projectId, onNavigate, cr.targets, 'scope')
  const [adding, setAdding] = useState([])
  const [dialog, setDialog] = useState(null) // { kind: 'waive'|'remove'|'extend', target? }
  const [error, setError] = useState('')
  const [proposals, setProposals] = useState({})
  const roles = cr.roles || {}
  const implementing = ['approved', 'in_implementation'].includes(cr.status)
  const canEditScope =
    (cr.status === 'draft' && (roles.requester || roles.manager)) ||
    (['submitted', 'in_analysis'].includes(cr.status) && roles.manager) ||
    (implementing && (roles.owner || roles.manager))
  const canTarget = implementing && (roles.owner || roles.manager)
  const needsReasonOnAdd = cr.status !== 'draft'

  useEffect(() => {
    if (!canTarget) return
    let alive = true
    Promise.all(
      cr.targets
        .filter((x) => x.visible !== false && x.entityType !== 'documentNode')
        .map((x) =>
          listProposals(projectId, {
            entityType: x.entityType,
            entityId: x.entityId,
            status: 'open',
          })
            .then((r) => [x.id, r?.data || r || []])
            .catch(() => [x.id, []]),
        ),
    ).then((pairs) => alive && setProposals(Object.fromEntries(pairs)))
    return () => {
      alive = false
    }
  }, [canTarget, cr.targets, projectId])

  const run = async (fn) => {
    setError('')
    try {
      onApply(await fn())
    } catch (err) {
      setError(crErrorText(err, t))
      throw err
    }
  }
  const submitAdd = async (reason) => {
    await run(() =>
      addCrTargets(projectId, cr.id, {
        targets: adding.map((a) => ({
          entityType: a.entityType,
          entityId: a.entityId,
          ...(a.intendedChange.trim() ? { intendedChange: a.intendedChange.trim() } : {}),
        })),
        ...(reason ? { reason } : {}),
      }),
    )
    setAdding([])
    setDialog(null)
  }
  const th = 'whitespace-nowrap px-3 py-2 font-semibold first:pl-4'
  return (
    <div className="space-y-3" data-testid="cr-scope">
      {cr.hiddenTargets > 0 && (
        <p className="text-[13px] text-ui-text-2" data-testid="cr-hidden-targets">
          <span aria-hidden="true">🔒 </span>
          {t('cr.targets.hidden', { n: cr.hiddenTargets })}
        </p>
      )}
      <div className="overflow-x-auto rounded-xl border border-ui-line bg-ui-surface shadow-e1">
        <table className="w-full min-w-[900px] text-left text-[13px]">
          <caption className="sr-only">{t('cr.tab.scope')}</caption>
          <thead className="border-b border-ui-line bg-ui-surface-2 text-[11px] uppercase tracking-wide text-ui-text-3">
            <tr>
              <th scope="col" className={th}>
                {t('ie.col.code')}
              </th>
              <th scope="col" className={th}>
                {t('ie.col.title')}
              </th>
              <th scope="col" className={th}>
                {t('cr.targets.intendedCol')}
              </th>
              <th scope="col" className={th}>
                {t('cr.targets.proposal')}
              </th>
              <th scope="col" className={th}>
                {t('cr.col.status')}
              </th>
              <th scope="col" className={th}>
                {t('cr.targets.versions')}
              </th>
              <th scope="col" className={th}>
                <span className="sr-only">{t('suspect.clear')}</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ui-line">
            {cr.targets.length === 0 && (
              <tr>
                <td colSpan={7} className="px-3 py-4 text-ui-text-3">
                  {t('cr.targets.empty')}
                </td>
              </tr>
            )}
            {cr.targets.map((x) => (
              <tr key={x.id} data-testid={`cr-target-${x.id}`} className="align-top">
                <td className="py-2.5 pl-4 pr-3 font-mono text-xs font-semibold leading-6 text-ui-accent-soft-fg">
                  {renderCode(x)}
                  {x.scopeExtension && (
                    <Badge tone="warn" glyph="+" className="ml-1" data-testid={`cr-ext-${x.id}`}>
                      {t('cr.targets.extension')}
                    </Badge>
                  )}
                </td>
                <td className="px-3 py-3 leading-5 text-ui-text">{x.title}</td>
                <td className="px-3 py-3 leading-5 text-ui-text-2">{x.intendedChange || '—'}</td>
                <td className="px-3 py-1.5 leading-8">
                  {canTarget && (proposals[x.id] || []).length > 0 ? (
                    <Select
                      value={x.proposalId || ''}
                      aria-label={t('cr.targets.linkProposal', { code: x.code })}
                      data-testid={`cr-proposal-${x.id}`}
                      onChange={(e) =>
                        run(() =>
                          updateCrTarget(projectId, cr.id, x.id, {
                            proposalId: e.target.value || null,
                          }),
                        ).catch(() => {})
                      }
                    >
                      <option value="">—</option>
                      {(proposals[x.id] || []).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code}
                        </option>
                      ))}
                    </Select>
                  ) : x.proposalId ? (
                    <Badge tone="info">{t('cr.targets.linked')}</Badge>
                  ) : (
                    '—'
                  )}
                </td>
                <td className="px-3 py-3 leading-5">
                  <Badge tone={TARGET_TONE[x.status] || 'neutral'}>
                    {t(`cr.target.${x.status}`)}
                  </Badge>
                  {x.waivedReason && (
                    <p className="mt-1 text-[11px] text-ui-text-3">{x.waivedReason}</p>
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-3 leading-5 tabular-nums text-ui-text-2">
                  v{x.baseVersion ?? '?'} →{' '}
                  {x.implementedVersion != null ? `v${x.implementedVersion}` : '—'}
                </td>
                <td className="py-2.5 pl-3 pr-2">
                  <div className="flex justify-end gap-1">
                    {canTarget && x.status === 'pending' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setDialog({ kind: 'waive', target: x })}
                        data-testid={`cr-waive-target-${x.id}`}
                      >
                        {t('cr.targets.waive')}
                      </Button>
                    )}
                    {canEditScope && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="gx-remove-target"
                        onClick={() => setDialog({ kind: 'remove', target: x })}
                        data-testid={`cr-remove-target-${x.id}`}
                      >
                        {t('cr.targets.removeBtn')}
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {error && (
        <p
          role="alert"
          data-testid="cr-scope-error"
          className="text-[13px] font-medium text-ui-err"
        >
          {error}
        </p>
      )}
      {canEditScope && (
        <section
          className="space-y-3 rounded-xl border border-ui-line bg-ui-surface shadow-e1 p-4"
          data-testid="cr-scope-add"
        >
          <h3 className="text-sm font-semibold text-ui-text">
            {implementing ? t('cr.scope.extend') : t('cr.targets.add')}
          </h3>
          {implementing && <p className="text-xs text-ui-text-3">{t('cr.scope.extendHelp')}</p>}
          <ItemPicker
            value={adding}
            onChange={setAdding}
            exclude={cr.targets.map((x) => `${x.entityType}:${x.entityId}`)}
          />
          {adding.length > 0 && (
            <Button
              variant="soft"
              onClick={() =>
                needsReasonOnAdd ? setDialog({ kind: 'extend' }) : submitAdd('').catch(() => {})
              }
              data-testid="cr-scope-add-submit"
            >
              {implementing ? t('cr.scope.extendBtn') : t('cr.scope.addBtn')}
            </Button>
          )}
        </section>
      )}
      <ReasonModal
        open={Boolean(dialog)}
        onClose={() => setDialog(null)}
        title={dialog ? t(`cr.scope.${dialog.kind}.title`) : ''}
        itemLabel={dialog?.target ? `${dialog.target.code} · ${dialog.target.title}` : cr.code}
        hint={dialog ? t(`cr.scope.${dialog.kind}.hint`) : ''}
        placeholder={t('cr.reason.placeholder')}
        confirmLabel={dialog ? t(`cr.scope.${dialog.kind}.confirm`) : ''}
        tone={dialog?.kind === 'remove' ? 'danger' : 'primary'}
        onConfirm={async (reason) => {
          if (dialog.kind === 'waive')
            await run(() =>
              updateCrTarget(projectId, cr.id, dialog.target.id, { status: 'waived', reason }),
            )
          else if (dialog.kind === 'remove')
            await run(() => removeCrTarget(projectId, cr.id, dialog.target.id, reason))
          else await submitAdd(reason)
          setDialog(null)
        }}
      />
    </div>
  )
}
