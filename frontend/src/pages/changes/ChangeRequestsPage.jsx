import HeadingHelp from '../../components/common/HeadingHelp.jsx'
// ============================================================================
//  ChangeRequestsPage.jsx — "Değişiklik Talepleri": liste (süzgeçler URL'de), yeni talep sihirbazı,
//  ayrıntı. URL: /p/:id/change-requests?cr=<talep>&tab=<sekme>&status=&q=… ; `?new=1` (+ köken ve
//  hedef ön dolumu: originKind, originRef, originFindingId, originTestRunId, targetType, targetId).
// ============================================================================
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button } from '../../components/ui/index.js'
import { IconPlus } from '../../components/common/Icons.jsx'
import { PANEL_SECTION_ICONS } from '../../components/common/actionIcons.js'
import ChangeRequestList from '../../components/changes/ChangeRequestList.jsx'
import ChangeRequestWizard from '../../components/changes/ChangeRequestWizard.jsx'
import ChangeRequestDetail from '../../components/changes/ChangeRequestDetail.jsx'
import { ChangeLogDialog } from '../../components/changes/CrExportMenu.jsx'
import { filtersFromParams, prefillFromParams } from '../../components/changes/crUtils.js'
import { emitNotice } from '../../utils/notify.js'

export default function ChangeRequestsPage({ onNavigate }) {
  const { t } = useLang()
  const { projectId } = useApp()
  const { can, isProjectLead } = useAuth()
  const [params, setParams] = useSearchParams()
  const [reloadKey, setReloadKey] = useState(0)
  const [logOpen, setLogOpen] = useState(false)
  const crId = params.get('cr')
  const wizardOpen = params.get('new') === '1'
  const filters = filtersFromParams(params)
  const canCreate = Boolean(
    can('write') || can('manage_documents') || can('manage_change_requests') || isProjectLead,
  )

  const patch = (fn, replace = false) =>
    setParams(
      (p) => {
        const x = new URLSearchParams(p)
        fn(x)
        return x
      },
      { replace },
    )
  const openCr = (id, tab) =>
    patch((x) => {
      for (const k of [
        'new',
        'targetType',
        'targetId',
        'originKind',
        'originRef',
        'originFindingId',
        'originTestRunId',
        'title',
        'targets',
      ])
        x.delete(k)
      x.set('cr', id)
      if (tab && tab !== 'general') x.set('tab', tab)
      else x.delete('tab')
    })
  const back = () =>
    patch((x) => {
      x.delete('cr')
      x.delete('tab')
    })
  const setFilters = (f) =>
    patch((x) => {
      const set = (k, v) => (v ? x.set(k, v) : x.delete(k))
      set('status', f.status)
      set('q', f.q)
      set('owner', f.ownerId)
      set('priority', f.priority)
      set('category', f.category)
      set('mine', f.mine ? '1' : '')
      set('open', f.open ? '1' : '')
    }, true)
  const create = () => patch((x) => x.set('new', '1'))
  const closeWizard = () =>
    patch((x) => {
      for (const k of [
        'new',
        'targetType',
        'targetId',
        'originKind',
        'originRef',
        'originFindingId',
        'originTestRunId',
        'title',
        'targets',
      ])
        x.delete(k)
    })

  return (
    <div className="space-y-3" data-testid="change-requests-page">
      {!crId && (
        <div className="gx-page-bar">
          <HeadingHelp title={t('cr.title')} help={t('cr.sub')}>
            <h1 className="text-base font-bold tracking-tight text-ui-text">{t('cr.title')}</h1>
          </HeadingHelp>
          <div className="ml-auto flex items-center gap-2">
            <Button onClick={() => setLogOpen(true)} data-testid="cr-open-log" data-icon-only="">
              <PANEL_SECTION_ICONS.timeline size={16} />
              <span className="max-sm:sr-only">{t('cr.log.open')}</span>
            </Button>
            {canCreate && (
              <Button variant="soft" onClick={create} data-testid="cr-new" data-icon-only="">
                <IconPlus size={16} />
                <span className="max-sm:sr-only">{t('cr.new')}</span>
              </Button>
            )}
          </div>
        </div>
      )}
      {crId ? (
        <ChangeRequestDetail
          key={`${projectId}:${crId}`}
          projectId={projectId}
          onNavigate={onNavigate}
          crId={crId}
          tab={params.get('tab') || 'general'}
          onTab={(k) =>
            patch((x) => {
              if (k === 'general') x.delete('tab')
              else x.set('tab', k)
            }, true)
          }
          onBack={back}
          onOpenSuspects={() => onNavigate?.('suspect')}
        />
      ) : (
        <ChangeRequestList
          projectId={projectId}
          filters={filters}
          onFilters={setFilters}
          onOpen={openCr}
          canCreate={canCreate}
          onCreate={create}
          reloadKey={reloadKey}
        />
      )}
      <ChangeRequestWizard
        open={wizardOpen}
        onClose={closeWizard}
        projectId={projectId}
        prefill={wizardOpen ? prefillFromParams(params) : null}
        onCreated={(cr) => {
          setReloadKey((k) => k + 1)
          emitNotice('cr.created', 'success', { code: cr.code })
          openCr(cr.id)
        }}
      />
      <ChangeLogDialog open={logOpen} onClose={() => setLogOpen(false)} projectId={projectId} />
    </div>
  )
}
