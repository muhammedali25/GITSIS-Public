// ============================================================================
//  WorkflowView.jsx — Seçili yaşam döngüsünün SALT OKUNUR ayrıntısı: şema, durum ve geçiş tabloları.
//  Düzenleme `manage_data_model` ister; yerleşik (henüz projeye alınmamış) tanım da burada gösterilir.
// ============================================================================
import { useLang } from '../../../context/LanguageContext.jsx'
import { Badge } from '../../../components/ui/index.js'
import WorkflowBadge from '../../../components/workflow/WorkflowBadge.jsx'
import { roleDisplayName } from '../../../utils/roles.js'
import { typeLabel } from '../../../utils/valueLabels.js'
import { stateName } from '../../../utils/workflow.js'
import WorkflowDiagram from './WorkflowDiagram.jsx'

export default function WorkflowView({ workflow, counts, model, roles, docTypes }) {
  const { t, lang } = useLang()
  const nameOfState = (k) => {
    const s = workflow.states.find((x) => x.key === k)
    return s ? stateName(s, lang) || k : k
  }
  const roleName = (k) => {
    const r = (roles || []).find((x) => x.key === k)
    return roleDisplayName(k, r?.name, t)
  }
  const typeName = (k) => {
    if (k === 'document:*') return t('wf.edit.docAll')
    if (k.startsWith('document:')) {
      const dt = (docTypes || []).find((x) => x.key === k.slice(9))
      return `${t('wf.edit.kind.document')}: ${(lang === 'en' && dt?.nameEn) || dt?.name || k.slice(9)}`
    }
    return model.customLabelOf?.(k, lang) || typeLabel(k, t)
  }
  return (
    <div className="space-y-3" data-testid="wf-view">
      <WorkflowDiagram workflow={workflow} />
      <div className="text-[13px] text-ui-text-2">
        <span className="font-semibold">{t('wf.edit.appliesTo')}:</span>{' '}
        {workflow.isDefault && workflow.appliesTo.length === 0
          ? t('wf.view.appliesAll')
          : workflow.appliesTo.map(typeName).join(', ') || '—'}
        {workflow.resetState && (
          <>
            {' · '}
            <span className="font-semibold">{t('wf.edit.resetState')}:</span>{' '}
            {nameOfState(workflow.resetState)}
          </>
        )}
      </div>
      <div className="overflow-x-auto rounded-md border border-ui-line">
        <table className="w-full text-[13px]" data-testid="wf-states-table">
          <caption className="sr-only">{t('wf.edit.states')}</caption>
          <thead className="bg-ui-surface-2 text-left text-xs uppercase tracking-wide text-ui-text-3">
            <tr>
              <th className="px-3 py-1.5">{t('wf.edit.stateKey')}</th>
              <th className="px-3 py-1.5">{t('wf.edit.states')}</th>
              <th className="px-3 py-1.5">{t('wf.edit.category')}</th>
              <th className="px-3 py-1.5">{t('wf.view.flags')}</th>
              <th className="px-3 py-1.5 text-right">{t('wf.view.items')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ui-line">
            {workflow.states.map((s) => (
              <tr key={s.key} data-testid={`wf-view-state-${s.key}`}>
                <td className="px-3 py-1.5 font-mono text-xs">{s.key}</td>
                <td className="px-3 py-1.5">
                  <WorkflowBadge state={{ ...s, name: stateName(s, lang) }} />
                </td>
                <td className="px-3 py-1.5">{t(`wf.category.${s.category}`)}</td>
                <td className="px-3 py-1.5">
                  <span className="flex flex-wrap gap-1">
                    {s.initial && <Badge tone="accent">{t('wf.edit.initial')}</Badge>}
                    {s.approval === 'Approved' && <Badge tone="ok">{t('wf.view.byVotes')}</Badge>}
                    {s.locksContent && <Badge tone="warn">{t('wf.edit.locksContent')}</Badge>}
                    {s.requiresApproval && (
                      <Badge tone="info">{t('wf.edit.requiresApproval')}</Badge>
                    )}
                    {(s.requiredFields || []).length > 0 && (
                      <Badge tone="neutral" data-testid={`wf-view-reqfields-${s.key}`}>
                        {t('wf.view.requiredFields', { n: s.requiredFields.length })}
                      </Badge>
                    )}
                    {(s.editRoles || []).length > 0 && (
                      <Badge tone="neutral" data-testid={`wf-view-editroles-${s.key}`}>
                        {t('wf.view.editRoles', { roles: s.editRoles.map(roleName).join(', ') })}
                      </Badge>
                    )}
                  </span>
                </td>
                <td className="px-3 py-1.5 text-right tabular-nums">{counts?.[s.key] ?? 0}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="overflow-x-auto rounded-md border border-ui-line">
        <table className="w-full text-[13px]" data-testid="wf-transitions-table">
          <caption className="sr-only">{t('wf.edit.transitions')}</caption>
          <thead className="bg-ui-surface-2 text-left text-xs uppercase tracking-wide text-ui-text-3">
            <tr>
              <th className="px-3 py-1.5">{t('wf.edit.transitions')}</th>
              <th className="px-3 py-1.5">{t('wf.edit.from')}</th>
              <th className="px-3 py-1.5">{t('wf.edit.to')}</th>
              <th className="px-3 py-1.5">{t('wf.edit.roles')}</th>
              <th className="px-3 py-1.5">{t('wf.view.requirements')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ui-line">
            {workflow.transitions.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-2 text-ui-text-3">
                  {t('wf.view.noTransitions')}
                </td>
              </tr>
            )}
            {workflow.transitions.map((x) => (
              <tr key={x.key} data-testid={`wf-view-transition-${x.key}`}>
                <td className="px-3 py-1.5">
                  <span className="font-semibold">{stateName(x, lang) || x.key}</span>
                  <span className="ml-1 font-mono text-xs text-ui-text-3">{x.key}</span>
                </td>
                <td className="px-3 py-1.5">{x.from.map(nameOfState).join(', ')}</td>
                <td className="px-3 py-1.5">{nameOfState(x.to)}</td>
                <td className="px-3 py-1.5">
                  {x.roles.length ? x.roles.map(roleName).join(', ') : t('wf.view.anyRole')}
                </td>
                <td className="px-3 py-1.5">
                  <span className="flex flex-wrap gap-1">
                    {x.requiresReason && (
                      <Badge tone="neutral">{t('wf.edit.requiresReason')}</Badge>
                    )}
                    {x.requiresSignature && (
                      <Badge tone="ok" glyph="✎">
                        {t('wf.edit.requiresSignature')}
                      </Badge>
                    )}
                    {(x.conditions || []).map((c, i) => (
                      <Badge key={i} tone="info">
                        {t(`wf.cond.${c.kind}`)}
                      </Badge>
                    ))}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {(workflow.automations || []).length > 0 && (
        <div
          className="overflow-x-auto rounded-md border border-ui-line"
          data-testid="wf-automations-view"
        >
          <table className="w-full text-[13px]">
            <caption className="sr-only">{t('wf.edit.automations')}</caption>
            <thead className="bg-ui-surface-2 text-left text-xs uppercase tracking-wide text-ui-text-3">
              <tr>
                <th className="px-3 py-1.5">{t('wf.edit.autoEvent')}</th>
                <th className="px-3 py-1.5">{t('wf.edit.autoFrom')}</th>
                <th className="px-3 py-1.5">{t('wf.edit.autoTo')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ui-line">
              {workflow.automations.map((a, i) => (
                <tr key={i} data-testid={`wf-view-auto-${i}`}>
                  <td className="px-3 py-1.5">{t(`wf.auto.event.${a.event}`)}</td>
                  <td className="px-3 py-1.5">{a.from.map(nameOfState).join(', ')}</td>
                  <td className="px-3 py-1.5">{nameOfState(a.to)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
