import HeadingHelp from '../../../components/common/HeadingHelp.jsx'
// ============================================================================
//  IntegrationsTab.jsx — Proje ayarları › "Bağlantılar" (Adım 11, 18 §4, §11): projenin OpenProject
//  bağlamaları. Her üye okur (salt okunur); bağlama oluşturma / düzenleme / sınama / "şimdi çek" /
//  pasifleştirme / kaldırma ve iş kuyruğu YALNIZ proje lideridir (güvenlik sınırı sunucudur). Bağlama yokken
//  hiçbir dış çağrı yapılmaz. Dış çağrı yalnız "Bağlamayı sına" ve işlenen kuyruk işlerindedir.
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../../../context/AuthContext.jsx'
import { useApp } from '../../../context/AppContext.jsx'
import { useLang } from '../../../context/LanguageContext.jsx'
import { Badge, Button, EmptyState } from '../../../components/ui/index.js'
import ReasonModal from '../../../components/common/ReasonModal.jsx'
import BindingEditor from './BindingEditor.jsx'
import JobQueue from './JobQueue.jsx'
import {
  deleteBinding,
  listBindableEndpoints,
  listBindings,
  refreshLinks,
  updateBinding,
} from '../../../services/integrationService.js'
import { invalidateIntegrationBindings } from '../../../hooks/useIntegrationBindings.js'
import { integrationErrorText, originOf } from '../../../utils/integrationUtils.js'
import { formatDateTime } from '../../../utils/format.js'
import { clearanceDisplay } from '../../../utils/clearance.js'

export default function IntegrationsTab() {
  const { t } = useLang()
  const { projectId } = useApp()
  const { isProjectLead } = useAuth()
  const lead = Boolean(isProjectLead)
  const [st, setSt] = useState({ loading: true, bindings: [], endpoints: [], error: '' })
  const [edit, setEdit] = useState(null) // null | 'new' | binding
  const [toggle, setToggle] = useState(null)
  const [del, setDel] = useState(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const b = await listBindings(projectId)
      let endpoints = []
      if (lead) {
        try {
          endpoints = (await listBindableEndpoints(projectId))?.data || []
        } catch {
          endpoints = []
        }
      }
      setSt({ loading: false, bindings: b?.data || [], endpoints, error: '' })
    } catch (e) {
      setSt({
        loading: false,
        bindings: [],
        endpoints: [],
        error: integrationErrorText(e, t, t('int.bind.loadError')),
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, lead])
  useEffect(() => {
    load()
  }, [load])

  const changed = async () => {
    invalidateIntegrationBindings(projectId)
    await load()
  }
  const pull = async (b) => {
    setError('')
    setNotice('')
    try {
      await refreshLinks(projectId, { bindingId: b.id })
      setNotice(t('int.bind.pullQueued'))
    } catch (e) {
      setError(integrationErrorText(e, t, t('form.saveError')))
    }
  }

  if (st.loading) return <p className="text-sm text-ui-text-3">{t('app.loading')}</p>
  if (st.error)
    return (
      <p role="alert" className="text-sm text-ui-err" data-testid="int-error">
        {st.error}
      </p>
    )
  const epById = new Map(st.endpoints.map((e) => [e.id, e]))

  return (
    <div className="space-y-4" data-testid="integrations-tab">
      <section className="card p-4 space-y-2" aria-labelledby="int-h">
        <div className="flex flex-wrap items-center gap-2">
          <HeadingHelp title={t('int.bind.title')} help={t('int.bind.intro')}>
            <h2 id="int-h" className="text-sm font-bold text-ui-text">
              {t('int.bind.title')}
            </h2>
          </HeadingHelp>
          {!lead && (
            <Badge tone="neutral" data-testid="int-readonly">
              {t('int.bind.readOnly')}
            </Badge>
          )}
          {lead && (
            <div className="ml-auto">
              <Button
                variant="soft"
                disabled={st.endpoints.length === 0}
                onClick={() => setEdit('new')}
                data-testid="bind-add"
              >
                {t('int.bind.add')}
              </Button>
            </div>
          )}
        </div>
        {lead && st.endpoints.length === 0 && (
          <p className="text-[12px] text-ui-warn" data-testid="bind-no-endpoints">
            {t('int.bind.noEndpoints')}
          </p>
        )}
        {notice && (
          <p role="status" className="text-[13px] font-medium text-ui-ok" data-testid="bind-notice">
            {notice}
          </p>
        )}
        {error && (
          <p
            role="alert"
            className="text-[13px] font-medium text-ui-err"
            data-testid="bind-op-error"
          >
            {error}
          </p>
        )}
      </section>

      {st.bindings.length === 0 ? (
        <section className="card p-5" data-testid="bind-empty">
          <EmptyState title={t('int.bind.empty')} hint={t('int.bind.emptyHint')} />
        </section>
      ) : (
        <ul className="space-y-3" aria-label={t('int.bind.list')}>
          {st.bindings.map((b) => {
            const ceiling = epById.get(b.endpointId)?.effectiveMaxClearance
            const m = b.mapping || {}
            return (
              <li key={b.id} className="card p-4 space-y-2" data-testid="bind-row" data-id={b.id}>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="min-w-0 truncate text-sm font-bold text-ui-text">
                    {b.endpoint?.name || '—'}
                  </h3>
                  <Badge tone="neutral">OpenProject</Badge>
                  <Badge
                    tone={b.isActive ? 'ok' : 'neutral'}
                    glyph={b.isActive ? '●' : '○'}
                    data-testid="bind-active-badge"
                  >
                    {b.isActive ? t('int.ep.stateActive') : t('int.ep.statePassive')}
                  </Badge>
                  {b.endpoint && !b.endpoint.isActive && (
                    <Badge tone="warn" glyph="!">
                      {t('int.bind.endpointPassive')}
                    </Badge>
                  )}
                </div>
                <dl className="grid gap-x-4 gap-y-1 text-[13px] sm:grid-cols-2">
                  <div className="flex gap-1">
                    <dt className="font-semibold text-ui-text-2">
                      {t('int.bind.externalProject')}:
                    </dt>
                    <dd data-testid="bind-ext">
                      {b.externalProjectName ? `${b.externalProjectName} ` : ''}
                      <span className="font-mono text-[12px]">({b.externalProjectId})</span>
                    </dd>
                  </div>
                  <div className="flex gap-1">
                    <dt className="font-semibold text-ui-text-2">{t('int.bind.direction')}:</dt>
                    <dd data-testid="bind-dir">{t(`int.bind.dir.${b.direction}`)}</dd>
                  </div>
                  <div className="flex gap-1">
                    <dt className="font-semibold text-ui-text-2">{t('int.bind.origin')}:</dt>
                    <dd className="break-all font-mono text-[12px]">
                      {originOf(b.endpoint?.baseUrl) || '—'}
                    </dd>
                  </div>
                  <div className="flex gap-1">
                    <dt className="font-semibold text-ui-text-2">{t('int.bind.lastPulled')}:</dt>
                    <dd>
                      {b.lastPulledAt ? formatDateTime(b.lastPulledAt) : t('int.bind.neverPulled')}
                    </dd>
                  </div>
                  {ceiling != null && (
                    <div className="flex gap-1 sm:col-span-2">
                      <dt className="font-semibold text-ui-text-2">
                        {t('int.bind.ceilingLabel')}:
                      </dt>
                      <dd data-testid="bind-ceiling">
                        {clearanceDisplay(ceiling, t)}
                        <span className="ml-1 text-[12px] text-ui-text-3">
                          {t('int.bind.ceilingNote')}
                        </span>
                      </dd>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-1 sm:col-span-2">
                    <dt className="font-semibold text-ui-text-2">{t('int.bind.mapSummary')}:</dt>
                    <dd className="flex flex-wrap gap-1" data-testid="bind-map-summary">
                      <Badge tone="neutral">
                        {t('int.bind.mapTypes', {
                          n: Object.keys(m.requirementTypes || {}).length,
                        })}
                      </Badge>
                      <Badge tone="neutral">
                        {t('int.bind.mapStatuses', {
                          n: Object.keys(m.statusSuggestions || {}).length,
                        })}
                      </Badge>
                      {m.commentOnChange && <Badge tone="info">{t('int.bind.mapComment')}</Badge>}
                      {m.pullIntervalMinutes && (
                        <Badge tone="neutral">
                          {t('int.bind.mapInterval', { n: m.pullIntervalMinutes })}
                        </Badge>
                      )}
                    </dd>
                  </div>
                </dl>
                {lead && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button size="sm" onClick={() => setEdit(b)} data-testid="bind-edit">
                      {t('int.bind.edit')}
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => pull(b)}
                      disabled={!b.isActive}
                      data-testid="bind-pull"
                    >
                      {t('int.bind.pull')}
                    </Button>
                    <Button size="sm" onClick={() => setToggle(b)} data-testid="bind-toggle">
                      {b.isActive ? t('int.ep.deactivate') : t('int.ep.activate')}
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => setDel(b)}
                      data-testid="bind-delete"
                    >
                      {t('int.bind.delete')}
                    </Button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {lead && st.bindings.length > 0 && <JobQueue projectId={projectId} />}

      {edit && (
        <BindingEditor
          key={edit === 'new' ? 'new' : edit.id}
          projectId={projectId}
          binding={edit === 'new' ? null : edit}
          endpoints={st.endpoints}
          onClose={() => setEdit(null)}
          onSaved={async (saved, info) => {
            await changed()
            if (info?.conflict) return
            setNotice(info?.created ? t('int.bind.created') : t('int.bind.saved'))
            // Oluşturulunca eşleme için düzenleme hemen açılır (sına → eşle).
            setEdit(info?.created && saved ? saved : null)
          }}
        />
      )}
      <ReasonModal
        open={Boolean(toggle)}
        onClose={() => setToggle(null)}
        onConfirm={async (reason) => {
          try {
            await updateBinding(projectId, toggle.id, {
              version: toggle.version,
              isActive: !toggle.isActive,
              reason,
            })
          } catch (e) {
            if (e?.code === 'VERSION_CONFLICT') await load()
            throw e
          }
          setNotice(toggle.isActive ? t('int.bind.deactivated') : t('int.bind.activated'))
          setToggle(null)
          await changed()
        }}
        title={toggle?.isActive ? t('int.bind.deactivateTitle') : t('int.bind.activateTitle')}
        itemLabel={toggle ? `${toggle.endpoint?.name} → ${toggle.externalProjectId}` : ''}
        hint={t('int.bind.toggleHint')}
        confirmLabel={toggle?.isActive ? t('int.ep.deactivate') : t('int.ep.activate')}
        tone="primary"
      />
      <ReasonModal
        open={Boolean(del)}
        onClose={() => setDel(null)}
        onConfirm={async (reason) => {
          await deleteBinding(projectId, del.id, reason)
          setNotice(t('int.bind.deleted'))
          setDel(null)
          await changed()
        }}
        title={t('int.bind.deleteTitle')}
        itemLabel={del ? `${del.endpoint?.name} → ${del.externalProjectId}` : ''}
        warning={t('int.bind.deleteWarning')}
        confirmLabel={t('int.bind.delete')}
      />
    </div>
  )
}
