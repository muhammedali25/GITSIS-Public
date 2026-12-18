// ============================================================================
//  HazardImpactTab.jsx — Tehlike paneli › Etki (17 §6): `GET /hazards/:id/impact` mevcut uçtan uca etki
//  görünümüyle (ImpactView, yalnız okuma işlevi değişir): tehlike → önlem (emniyet) gereksinimi → üst
//  gereksinim zinciri / doğrulayan testler. Excel ve Word aynı erişim kapsamından üretilir.
// ============================================================================
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import ImpactView from '../impact/ImpactView.jsx'
import { itemLocation } from '../impact/impactNav.js'
import { DEFAULT_DEPTH } from '../impact/impactUtils.js'
import * as hs from '../../services/hazardService.js'

export default function HazardImpactTab({ hazard, projectId, onNavigate }) {
  const { t } = useLang()
  const app = useApp()
  const actorId = useAuth().currentUser.id
  const access = useRef(null)
  const [state, setState] = useState({
    entityType: 'hazard',
    entityId: hazard.id,
    direction: 'both',
    depth: DEFAULT_DEPTH,
    linkTypes: [],
    view: 'chain',
  })
  useLayoutEffect(() => {
    const controller = new AbortController()
    access.current = { expectedActorId: actorId, signal: controller.signal }
    return () => controller.abort()
  }, [actorId, projectId, hazard.id])
  const loader = useCallback(
    (pid, _type, id, query) => hs.getHazardImpact(pid, id, query, access.current),
    [],
  )
  const exporter = useCallback(
    (pid, _type, id, query) => hs.exportHazardImpact(pid, id, query, access.current),
    [],
  )
  const hasRequirement = useMemo(
    () =>
      (hazard.links || []).some((l) => l.entityType === 'requirement' && !l.missing && !l.redacted),
    [hazard.links],
  )
  const open = (node) => {
    const loc = itemLocation(node, app)
    if (loc) onNavigate?.(loc.page, loc.search)
  }
  if (!hasRequirement)
    return (
      <p className="text-[13px] text-ui-text-3" data-testid="hazard-impact-empty">
        {t(hazard.linksPartial ? 'hz.impact.limited' : 'hz.impact.empty')}
      </p>
    )
  return (
    <div className="space-y-2" data-testid="hazard-impact">
      <p className="text-[12px] text-ui-text-3">{t('hz.impact.note')}</p>
      {hazard.linksPartial && <p className="text-[12px] text-ui-text-3">{t('hz.link.partial')}</p>}
      <ImpactView
        projectId={projectId}
        state={{ ...state, entityId: hazard.id }}
        onState={setState}
        onOpenItem={open}
        loader={loader}
        exporter={exporter}
        compact
      />
    </div>
  )
}
