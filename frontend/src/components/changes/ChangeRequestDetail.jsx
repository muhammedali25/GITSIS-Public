// ============================================================================
//  ChangeRequestDetail.jsx — Talep ayrıntısı: başlık + durum, sıranın kimde olduğu, karar formu ve
//  eylem çubuğu (allowedActions). Altında sekmeler: Genel, Kapsam, Etki analizi, Karar, Uygulama,
//  Tartışma, Geçmiş. Sekme URL'dedir.
// ============================================================================
import { useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button, EmptyState, SkeletonRows, Tabs, tabPanelProps } from '../ui/index.js'
import { IconArrowLeft } from '../common/Icons.jsx'
import DiscussionTab from '../review/DiscussionTab.jsx'
import { errorText } from '../../utils/errors.js'
import { PriorityChip, StatusChip } from './CrBadges.jsx'
import CrActionBar from './CrActionBar.jsx'
import CrDecisionForm from './CrDecisionForm.jsx'
import CrTabGeneral from './CrTabGeneral.jsx'
import CrTabScope from './CrTabScope.jsx'
import CrTabImpact from './CrTabImpact.jsx'
import CrTabDecision from './CrTabDecision.jsx'
import CrTabImplementation from './CrTabImplementation.jsx'
import CrTabHistory from './CrTabHistory.jsx'
import { FormExportButton } from './CrExportMenu.jsx'
import useChangeRequest from './useChangeRequest.js'
import { CR_TABS, canDecide, turnText } from './crUtils.js'

export default function ChangeRequestDetail({
  projectId,
  crId,
  tab,
  onTab,
  onBack,
  onNavigate,
  onOpenSuspects,
}) {
  const { t } = useLang()
  const { cr, loading, error, reload, apply } = useChangeRequest(projectId, crId)
  const [editing, setEditing] = useState(false)
  const tabsRef = useRef(null)
  if (loading && !cr) return <SkeletonRows rows={6} label={t('app.loading')} />
  if (error && !cr)
    return (
      <EmptyState
        title={errorText(error, t)}
        action={<Button onClick={onBack}>{t('cr.back')}</Button>}
      />
    )
  if (!cr) return null
  const active = CR_TABS.includes(tab) ? tab : 'general'
  const tabs = CR_TABS.map((k) => ({
    key: k,
    label:
      k === 'scope'
        ? `${t('cr.tab.scope')} (${cr.targets.length + (cr.hiddenTargets || 0)})`
        : k === 'discussion'
          ? `${t('cr.tab.discussion')}${cr.threadCount ? ` (${cr.threadCount})` : ''}`
          : t(`cr.tab.${k}`),
  }))
  const setTab = (k) => {
    setEditing(false)
    onTab(k)
  }
  const turn = turnText(cr, t)
  // Yanıtı bekleyen talep eden: kararı kendisi vermiyor ve verebilecek biri var.
  const awaitsReply =
    turn && cr.roles?.requester && !canDecide(cr) && (!cr.deciders || cr.deciders.length > 0)
  return (
    <div className="space-y-3" data-testid="cr-detail" data-status={cr.status}>
      <div>
        <div className="gx-page-bar">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onBack}
              aria-label={t('cr.back')}
              title={t('cr.back')}
              className="ui-focus -ml-1.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ui-text-2 hover:bg-ui-surface-3 hover:text-ui-text"
              data-testid="cr-back"
            >
              <IconArrowLeft size={16} />
            </button>
            <span
              className="shrink-0 whitespace-nowrap font-mono text-sm font-bold text-ui-accent-soft-fg"
              data-testid="cr-code"
            >
              {cr.code}
            </span>
            <h1 className="min-w-0 flex-1 py-0.5 text-base font-bold tracking-tight text-ui-text">
              {cr.title}
            </h1>
          </div>
          <span className="flex items-center gap-2">
            <StatusChip status={cr.status} />
            <PriorityChip priority={cr.priority} />
          </span>
          <span className="ml-auto">
            <FormExportButton projectId={projectId} cr={cr} />
          </span>
        </div>
        {turn && (
          <p className="mt-2 flex flex-wrap gap-x-3 text-[13px] text-ui-text" data-testid="cr-turn">
            <span className="font-semibold">{turn}</span>
            {awaitsReply && <span className="text-ui-text-2">{t('cr.turn.notify')}</span>}
          </p>
        )}
      </div>
      <CrDecisionForm
        projectId={projectId}
        cr={cr}
        onApply={apply}
        onReload={reload}
        onImpact={() => {
          setTab('impact')
          // Sekme formun altındadır: küçük ekranda açıldığı görünsün.
          tabsRef.current?.scrollIntoView?.({ block: 'start' })
        }}
      />
      <CrActionBar
        projectId={projectId}
        cr={cr}
        onApply={apply}
        onReload={reload}
        onTab={setTab}
        onEdit={() => {
          onTab('general')
          setEditing(true)
        }}
        onDeleted={onBack}
        onOpenSuspects={onOpenSuspects}
      />
      <div ref={tabsRef} className="scroll-mt-4">
        <Tabs
          tabs={tabs}
          value={active}
          onChange={setTab}
          ariaLabel={t('cr.tabs')}
          idPrefix="cr-tabs"
          testIdPrefix="cr-tab-"
        />
      </div>
      <div {...tabPanelProps('cr-tabs', active)}>
        {active === 'general' && (
          <CrTabGeneral
            projectId={projectId}
            cr={cr}
            editing={editing}
            onEditDone={() => setEditing(false)}
            onApply={apply}
          />
        )}
        {active === 'scope' && (
          <CrTabScope projectId={projectId} cr={cr} onApply={apply} onNavigate={onNavigate} />
        )}
        {active === 'impact' && (
          <CrTabImpact projectId={projectId} cr={cr} onReload={reload} onNavigate={onNavigate} />
        )}
        {active === 'decision' && <CrTabDecision cr={cr} />}
        {active === 'implementation' && (
          <CrTabImplementation
            projectId={projectId}
            cr={cr}
            onOpenSuspects={onOpenSuspects}
            onNavigate={onNavigate}
          />
        )}
        {active === 'discussion' && (
          <DiscussionTab
            entityType="changeRequest"
            entityId={cr.id}
            fields={[]}
            onChange={() => {}}
          />
        )}
        {active === 'history' && <CrTabHistory cr={cr} />}
      </div>
    </div>
  )
}
