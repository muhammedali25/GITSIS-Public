// ============================================================================
//  DataModelTab.jsx — Proje ayarları › "Veri modeli" sekmesi (1b, sözleşme 10).
//  Bölümler (`?section=`): Genel bakış (diyagram) · Madde tipleri · Bağ tipleri · Kurallar ·
//  Kurum profili · Tutarlılık. Okuma herkese açık (salt okunur); düzenleme `manage_data_model` ister.
//  Her değiştiren çağrı yanıtındaki `version`'ı önbelleğe işler ve modeli tazeler (`mutate`).
// ============================================================================
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../../../context/AuthContext.jsx'
import { useLang } from '../../../context/LanguageContext.jsx'
import { useProject } from '../../../context/ProjectContext.jsx'
import { Badge, Tabs, tabPanelProps } from '../../../components/ui/index.js'
import useDataModel from '../../../hooks/useDataModel.js'
import useReadAccessScope from '../../../hooks/useReadAccessScope.js'
import VerificationActivityCatalog from '../../../components/verification/activities/VerificationActivityCatalog.jsx'
import * as svc from '../../../services/dataModelService.js'
import { SectionCard } from './dmShared.jsx'
import ModelDiagram from './ModelDiagram.jsx'
import ItemTypesSection from './ItemTypesSection.jsx'
import LinkTypesSection from './LinkTypesSection.jsx'
import RulesSection from './RulesSection.jsx'
import ProfileDiffSection from './ProfileDiffSection.jsx'
import ConsistencySection from './ConsistencySection.jsx'
import BrokenReferencesCard from './BrokenReferencesCard.jsx'

export const SECTIONS = ['overview', 'itemTypes', 'linkTypes', 'rules', 'profile', 'consistency']

export default function DataModelTab() {
  const { t } = useLang()
  const { can } = useAuth()
  const { activeProjectId: projectId } = useProject()
  const { model, loading, error, afterMutation, reload } = useDataModel()
  const canManage = Boolean(can('manage_data_model'))
  const scope = useReadAccessScope(projectId)
  const canReadCatalog = scope.enabled && can('read')
  const sections = canReadCatalog ? [...SECTIONS, 'verification-activities'] : SECTIONS
  const [params, setParams] = useSearchParams()
  const requested = params.get('section')
  const section = sections.includes(requested) ? requested : 'overview'
  const setSection = (key) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p)
        n.set('section', key)
        return n
      },
      { replace: true },
    )

  // Sunucudan gelen kullanım sayıları model sürümü değişince yenilenir.
  const [usage, setUsage] = useState(null)
  const loadUsage = useCallback(async () => {
    if (!projectId) return
    try {
      setUsage(await svc.getDataModelUsage(projectId))
    } catch {
      setUsage(null)
    }
  }, [projectId])
  useEffect(() => {
    loadUsage()
  }, [loadUsage, model.version])

  /** Değiştiren çağrı: yanıttaki sürüm önbelleğe işlenir, model ve kullanım tazelenir. */
  const mutate = useCallback(
    async (fn) => {
      const res = await fn()
      if (res && res.version !== undefined) await afterMutation(res.version)
      else await reload()
      return res
    },
    [afterMutation, reload],
  )

  const usageOf = useMemo(() => {
    const items = new Map((usage?.itemTypes || []).map((x) => [x.key, x.count]))
    const links = new Map((usage?.linkTypes || []).map((x) => [x.key, x.count]))
    return {
      item: (k) => (items.has(k) ? items.get(k) : null),
      link: (k) => (links.has(k) ? links.get(k) : null),
    }
  }, [usage])

  const ctx = { projectId, model, canManage, usageOf, usage, mutate, loadUsage }

  let body
  switch (section) {
    case 'itemTypes':
      body = <ItemTypesSection {...ctx} />
      break
    case 'linkTypes':
      body = <LinkTypesSection {...ctx} />
      break
    case 'rules':
      body = <RulesSection {...ctx} />
      break
    case 'profile':
      body = <ProfileDiffSection {...ctx} />
      break
    case 'verification-activities':
      body = <VerificationActivityCatalog projectId={projectId} />
      break
    case 'consistency':
      body = (
        <div className="space-y-3">
          <ConsistencySection {...ctx} />
          <BrokenReferencesCard projectId={projectId} />
        </div>
      )
      break
    default:
      body = (
        <div className="space-y-3">
          <SectionCard id="diagram" title={t('dm.diagram.title')} desc={t('dm.diagram.desc')}>
            <div className="mt-3">
              <ModelDiagram model={model} />
            </div>
          </SectionCard>
        </div>
      )
  }

  return (
    <div className="space-y-3" data-testid="datamodel-tab">
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <span className="font-semibold text-ui-text-2">{t('dm.version')}</span>
        <Badge tone="accent" data-testid="dm-version">
          {model.version}
        </Badge>
        {model.isBuiltin && (
          <Badge tone="neutral" data-testid="dm-builtin">
            {t('dm.builtin')}
          </Badge>
        )}
        {model.profile && (
          <span className="text-ui-text-3">
            {t('dm.profile')}:{' '}
            {t(`chain.proj.profile.${model.profile}`) !== `chain.proj.profile.${model.profile}`
              ? t(`chain.proj.profile.${model.profile}`)
              : model.profile}
          </span>
        )}
        {!canManage && (
          <span
            role="note"
            data-testid="dm-readonly"
            className="rounded bg-ui-info-bg px-2 py-0.5 text-xs font-semibold text-ui-info"
          >
            {t('dm.readonly')}
          </span>
        )}
        {loading && <span className="text-xs text-ui-text-3">{t('app.loading')}</span>}
      </div>
      {error && !model.isBuiltin && (
        <p role="alert" className="text-xs text-ui-warn">
          {t('dm.loadFailedCached')}
        </p>
      )}
      {error && model.isBuiltin && (
        <p role="alert" className="text-xs text-ui-warn" data-testid="dm-fallback">
          {t('dm.loadFailedBuiltin')}
        </p>
      )}
      <Tabs
        variant="segment"
        idPrefix="dmsec"
        ariaLabel={t('dm.sections')}
        value={section}
        onChange={setSection}
        testIdPrefix="dm-section-"
        tabs={sections.map((key) => ({
          key,
          label: t(
            key === 'verification-activities'
              ? 'verificationActivity.catalog'
              : `dm.section.${key}`,
          ),
        }))}
      />
      <div {...tabPanelProps('dmsec', section)} className="pt-1 outline-none">
        {body}
      </div>
    </div>
  )
}
