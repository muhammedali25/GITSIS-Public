// ============================================================================
//  HazardPanel.jsx — Tehlike ayrıntı paneli (17 §3, §12.3): başlık + durum + geçiş düğmeleri; sekmeler
//  Genel · Risk · Önlemler · Kabul · Etki · Geçmiş. Güncelleme `expectedVersion` ile gider (409
//  VERSION_CONFLICT yeniden yükletir). Kilitli durumlarda (kabul edilmiş / kapalı / geçersiz) alanlar salt
//  okunur ve nedeni yazılır. Yazma yetkisi sunucunun `canEdit` bildirimidir; güvenlik sınırı sunucudadır.
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import useHazardModule from '../../hooks/useHazardModule.js'
import { Button, Tabs, tabPanelProps } from '../ui/index.js'
import ReasonModal from '../common/ReasonModal.jsx'
import { HazardStatusBadge, RiskChip } from './hazardBadges.jsx'
import HazardTransitions from './HazardTransitions.jsx'
import HazardGeneralTab from './HazardGeneralTab.jsx'
import HazardRiskTab from './HazardRiskTab.jsx'
import HazardMitigationsTab from './HazardMitigationsTab.jsx'
import HazardAcceptanceTab from './HazardAcceptanceTab.jsx'
import HazardImpactTab from './HazardImpactTab.jsx'
import HazardHistoryTab from './HazardHistoryTab.jsx'
import HazardEvidenceTab from './HazardEvidenceTab.jsx'
import DiscussionTab from '../review/DiscussionTab.jsx'
import useRoleNames from './useRoleNames.js'
import useHazardActionScope from './useHazardActionScope.js'
import { hazardErrorText } from './hazardErrors.js'
import * as hs from '../../services/hazardService.js'
import { itemLocation } from '../impact/impactNav.js'

export const PANEL_TABS = [
  'general',
  'risk',
  'mitigations',
  'acceptance',
  'impact',
  'discussion',
  'evidence',
  'history',
]

export default function HazardPanel({
  hazardId,
  initialTab = 'general',
  onChanged,
  onClose,
  onDeleted,
  onNavigate,
}) {
  const { t } = useLang()
  const app = useApp()
  const projectId = app.projectId
  const { currentUser } = useAuth()
  const actionScope = useHazardActionScope(currentUser.id, projectId, hazardId)
  const { settings } = useHazardModule()
  const { roleName } = useRoleNames()
  const [state, setState] = useState({ loading: true, error: '', hazard: null })
  const [tab, setTab] = useState(PANEL_TABS.includes(initialTab) ? initialTab : 'general')
  const [notice, setNotice] = useState('')
  const [delOpen, setDelOpen] = useState(false)

  const load = useCallback(async () => {
    const scope = actionScope()
    try {
      const hazard = await hs.getHazard(projectId, hazardId, scope)
      if (scope.signal.aborted) return null
      setState({ loading: false, error: '', hazard })
      return hazard
    } catch (err) {
      if (scope.signal.aborted) return null
      setState({ loading: false, error: hazardErrorText(err, t, t('hz.loadError')), hazard: null })
      return null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, hazardId, actionScope])

  useEffect(() => {
    setState({ loading: true, error: '', hazard: null })
    setNotice('')
    load()
  }, [load])

  const { hazard } = state
  if (state.loading) return <p className="p-3 text-sm text-ui-text-3">{t('app.loading')}</p>
  if (state.error)
    return (
      <p role="alert" className="p-3 text-sm text-ui-err" data-testid="hazard-load-error">
        {state.error}
      </p>
    )
  if (!hazard) return null

  const changed = async () => {
    const scope = actionScope()
    setNotice('')
    await load()
    if (!scope.signal.aborted) await onChanged?.()
  }
  const patch = async (body) => {
    const scope = actionScope()
    try {
      await hs.updateHazard(
        projectId,
        hazard.id,
        { ...body, expectedVersion: hazard.version },
        scope,
      )
    } catch (err) {
      if (scope.signal.aborted) return
      if (err?.code === 'VERSION_CONFLICT') {
        setNotice(t('form.versionConflict'))
        await load()
        return
      }
      throw err
    }
    if (!scope.signal.aborted) await changed()
  }
  const openItem = (l) => {
    const loc = itemLocation({ entityType: l.entityType, id: l.entityId, type: l.type }, app)
    if (loc) onNavigate?.(loc.page, loc.search)
  }
  const canEdit = Boolean(hazard.canEdit)
  const locked = Boolean(hazard.locked)
  const tabs = [
    { key: 'general', label: t('hz.tab.general') },
    { key: 'risk', label: t('hz.tab.risk') },
    {
      key: 'mitigations',
      label: `${t('hz.tab.mitigations')} (${(hazard.links || []).filter((link) => !link.redacted).length})`,
    },
    { key: 'acceptance', label: t('hz.tab.acceptance') },
    { key: 'impact', label: t('hz.tab.impact') },
    { key: 'discussion', label: t('hz.tab.discussion') },
    { key: 'evidence', label: t('hz.tab.evidence') },
    { key: 'history', label: t('hz.tab.history') },
  ]

  return (
    <div className="space-y-3" data-testid="hazard-panel" data-status={hazard.status}>
      <div className="flex flex-wrap items-center gap-2">
        <span
          className="rounded bg-ui-accent-soft px-1.5 py-0.5 font-mono text-xs font-bold text-ui-accent-soft-fg"
          data-testid="hazard-code"
        >
          {hazard.code}
        </span>
        <h2
          className="min-w-0 flex-1 [overflow-wrap:anywhere] text-base font-bold text-ui-text"
          title={hazard.title}
        >
          {hazard.title}
        </h2>
        <HazardStatusBadge status={hazard.status} data-testid="hazard-status-badge" />
        {onClose && (
          <Button size="sm" onClick={onClose} data-testid="hazard-panel-close">
            {t('common.close')}
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ui-text-2">
        <span className="inline-flex items-center gap-1.5">
          {t('hz.risk.initial')}: <RiskChip risk={hazard.initial} settings={settings} />
        </span>
        <span className="inline-flex items-center gap-1.5">
          {t('hz.risk.residual')}: <RiskChip risk={hazard.residual} settings={settings} />
        </span>
        {canEdit && hazard.status === 'draft' && (
          <button
            type="button"
            className="ui-focus ml-auto font-semibold text-ui-err hover:underline"
            onClick={() => setDelOpen(true)}
            data-testid="hazard-delete"
          >
            {t('hz.delete')}
          </button>
        )}
      </div>
      <HazardTransitions
        hazard={hazard}
        projectId={projectId}
        canEdit={canEdit}
        onChanged={changed}
        actionScope={actionScope}
      />
      {notice && (
        <p role="alert" className="text-[13px] font-medium text-ui-err" data-testid="hazard-notice">
          {notice}
        </p>
      )}
      <Tabs
        idPrefix="hazard"
        ariaLabel={t('hz.title')}
        value={tab}
        onChange={setTab}
        testIdPrefix="hazard-tab-"
        className="overflow-x-auto"
        tabs={tabs}
      />
      <div {...tabPanelProps('hazard', tab)}>
        {tab === 'general' && (
          <HazardGeneralTab
            hazard={hazard}
            settings={settings}
            canEdit={canEdit}
            locked={locked}
            onSave={patch}
          />
        )}
        {tab === 'risk' && (
          <HazardRiskTab
            hazard={hazard}
            settings={settings}
            projectId={projectId}
            canAssess={canEdit && !locked}
            onChanged={changed}
            actionScope={actionScope}
          />
        )}
        {tab === 'mitigations' && (
          <HazardMitigationsTab
            hazard={hazard}
            settings={settings}
            projectId={projectId}
            canEdit={canEdit}
            locked={locked}
            onChanged={changed}
            onOpenItem={openItem}
            actionScope={actionScope}
          />
        )}
        {tab === 'acceptance' && (
          <HazardAcceptanceTab
            hazard={hazard}
            settings={settings}
            projectId={projectId}
            roleName={roleName}
            onChanged={changed}
            actionScope={actionScope}
          />
        )}
        {tab === 'impact' && (
          <HazardImpactTab hazard={hazard} projectId={projectId} onNavigate={onNavigate} />
        )}
        {tab === 'discussion' && (
          <DiscussionTab
            entityType="hazard"
            entityId={hazard.id}
            fields={{ title: hazard.title, description: hazard.description }}
            actionScope={actionScope}
          />
        )}
        {tab === 'evidence' && (
          <HazardEvidenceTab
            projectId={projectId}
            hazard={hazard}
            editable={canEdit && !locked}
            actionScope={actionScope}
          />
        )}
        {tab === 'history' && (
          <HazardHistoryTab hazardId={hazard.id} projectId={projectId} version={hazard.version} />
        )}
      </div>
      <ReasonModal
        open={delOpen}
        onClose={() => setDelOpen(false)}
        onConfirm={async (reason) => {
          const scope = actionScope()
          await hs.deleteHazard(projectId, hazard.id, reason, scope)
          if (scope.signal.aborted) return
          setDelOpen(false)
          await onDeleted?.(hazard)
        }}
        title={t('hz.delete.title')}
        itemLabel={`${hazard.code} — ${hazard.title}`}
        warning={t('hz.delete.warn')}
        confirmLabel={t('hz.delete')}
      />
    </div>
  )
}
