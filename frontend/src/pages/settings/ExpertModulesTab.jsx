import ListCard from '../../components/common/ListCard.jsx'
// ============================================================================
//  ExpertModulesTab.jsx — Proje ayarları → "Uzman modüller" (görev tanımı 26 §13 madde 3).
//  Her modül için aç / kapa ve tek cümle açıklama. Varsayılan KAPALI (emniyet kritik proje profilinde bazı
//  modüller açık gelir; sayfa hangileri olduğunu söyler): kapalı modülün sayfaları menüde,
//  komut paletinde, "Yeni" menüsünde, ayar sekmelerinde ve belge araç çubuğunda görünmez (adresleri
//  çalışır; yetki sunucudadır). Anahtar kullanıcının kendi seçimidir (tarayıcıda, kullanıcı + proje başına).
//  L12: seçim yapılmamış modülde ekip (proje) varsayılanı geçerlidir; Proje Yürütücüsü kendi seçimi ekip
//  varsayılanından farklı olan satırda tek bir "Bu ayarı ekip için varsayılan yap" işlemiyle onu ekibe
//  uygular (PATCH /api/projects/:pid/expert-modules).
//  Açık modülün satırı, açtığı ekranın sol menüdeki yerini ve bağlantısını da yazar.
// ============================================================================
import { useMemo, useState } from 'react'
import { Link, useInRouterContext } from 'react-router-dom'
import { chainPageAllowed, chainPageOf } from '../../components/shell/chainRegistry.js'
import { buildWorkspaceNav, navPlaceOf } from '../../components/shell/workspaces.js'
import { useAppOptional } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useProject } from '../../context/ProjectContext.jsx'
import useExpertModules from '../../hooks/useExpertModules.js'
import { getProject, setProjectExpertModules } from '../../services/dataService.js'
import { errorText } from '../../utils/errors.js'
import {
  EXPERT_MODULES,
  clearModuleChoice,
  getExpertScope,
  nextProjectModules,
  profileDefaultModules,
  setScopedProjectModules,
  teamDefaultOn,
} from '../../utils/expertModules.js'
import { projectPath } from '../../utils/routes.js'
import { settingsTabs } from './settingsTabs.js'

const LINK_CLASS =
  'ui-focus rounded font-semibold text-ui-accent-soft-fg underline underline-offset-2'

function GoLink({ to, ...rest }) {
  return useInRouterContext() ? (
    <Link to={to} className={LINK_CLASS} {...rest} />
  ) : (
    <a href={to} className={LINK_CLASS} {...rest} />
  )
}

export default function ExpertModulesTab({ projectId }) {
  const { t } = useLang()
  const { isProjectLead, can } = useAuth()
  const { refreshProjects } = useProject()
  const { map, set, scoped } = useExpertModules(projectId)
  const menu = useAppOptional()?.nav
  const nav = useMemo(
    () => buildWorkspaceNav({ nav: menu, components: [], requirements: [], can, t, features: map }),
    [menu, can, t, map],
  )
  const [saving, setSaving] = useState(null) // modül anahtarı
  const [message, setMessage] = useState(null) // { tone, text }
  const onCount = EXPERT_MODULES.filter((m) => map[m.key]).length
  // Profil ve ekip varsayılanı yalnız etkin projede bilinir (kabuk bildirir).
  const scope = getExpertScope()
  const active = Boolean(scope && (!projectId || projectId === scope.projectId))
  const defaults = active ? profileDefaultModules(scope.profile) : []
  const manager = active && (Boolean(isProjectLead) || Boolean(can?.('manage_projects')))

  // Açık modülün açtığı yer: önce menüdeki sayfası, sayfası yoksa ayar sekmesi. İzin yoksa null.
  const placeOf = (m) => {
    for (const page of m.pages) {
      const rail = navPlaceOf(page, nav)
      if (rail)
        return {
          to: projectPath(projectId, rail.id),
          text: t('sn.mod.place', { group: t(rail.group), page: rail.page }),
          go: t('sn.mod.go'),
        }
      const entry = chainPageOf(page)
      if (entry && chainPageAllowed(entry, can))
        return { to: projectPath(projectId, page), go: t('sn.mod.go') }
    }
    if (m.pages.length) return null
    const tabs = settingsTabs({ isProjectLead, can, modules: map })
    const tab = m.settingsTabs.map((key) => tabs.find((x) => x.key === key)).find(Boolean)
    if (!tab) return null
    return {
      to: `${projectPath(projectId, 'project-settings')}?tab=${tab.key}`,
      text: t('sn.mod.placeSettings', { tab: t(tab.labelKey || `nav2.set.tab.${tab.key}`) }),
      go: t('sn.mod.goSettings'),
    }
  }

  const makeTeamDefault = async (key, on) => {
    const pid = projectId || scope.projectId
    setSaving(key)
    setMessage(null)
    try {
      // K2-F9: önbellekteki proje bayat olabilir (başka bir yönetici arada değiştirmiş olabilir);
      // yeni değer PATCH'ten hemen önce okunan güncel ekip varsayılanının üstüne kurulur.
      const fresh = await getProject(pid)
      const current = fresh && 'expertModules' in fresh ? fresh.expertModules : scope.projectModules
      const out = await setProjectExpertModules(
        pid,
        nextProjectModules(current, scope.profile, key, on),
      )
      setScopedProjectModules(pid, out?.expertModules ?? null)
      // Kendi seçimi artık ekip varsayılanıyla aynı: ekip varsayılanını izlesin.
      clearModuleChoice(pid, key)
      setMessage({ tone: 'ok', text: t('ekf.mod.saved') })
      refreshProjects?.()
    } catch (err) {
      setMessage({ tone: 'err', text: errorText(err, t, t('ekf.mod.saveError')) })
    } finally {
      setSaving(null)
    }
  }

  return (
    <ListCard
      id="expert-modules-h"
      data-testid="expert-modules"
      title={t('sn.mod.title')}
      help={`${t('sn.mod.desc')} ${t('ekf.mod.storage')}`}
      count={
        <span role="status">{t('sn.mod.count', { n: onCount, total: EXPERT_MODULES.length })}</span>
      }
      tools={
        message && (
          <span
            role={message.tone === 'err' ? 'alert' : 'status'}
            data-testid="expert-modules-message"
            className={`text-[13px] ${message.tone === 'err' ? 'text-ui-err' : 'text-ui-ok'}`}
          >
            {message.text}
          </span>
        )
      }
    >
      {defaults.length > 0 && (
        <p
          className="border-b border-ui-line px-4 py-3 text-[13px] text-ui-text-2"
          data-testid="expert-modules-profile"
        >
          {t('sn.mod.profileDefaults', {
            names: defaults.map((key) => t(`sn.mod.${key}.name`)).join(', '),
          })}
        </p>
      )}
      <ul className="divide-y divide-ui-line">
        {EXPERT_MODULES.map((m) => {
          const on = map[m.key] === true
          const id = `expert-module-${m.key}`
          const team = active ? teamDefaultOn(projectId, m.key) : on
          const differs = active && on !== team
          const place = on && projectId ? placeOf(m) : null
          return (
            <li
              key={m.key}
              data-testid={`expert-module-row-${m.key}`}
              className="flex items-start justify-between gap-6 px-4 py-3"
            >
              <div className="min-w-0">
                <label
                  htmlFor={id}
                  className="block text-[13px] font-semibold leading-5 text-ui-text"
                >
                  {t(`sn.mod.${m.key}.name`)}
                </label>
                <p id={`${id}-desc`} className="text-xs text-ui-text-2">
                  {t(`sn.mod.${m.key}.desc`)}
                </p>
                {place && (
                  <p className="mt-0.5 text-xs text-ui-text-2" data-testid={`${id}-place`}>
                    {place.text && `${place.text} · `}
                    <GoLink
                      to={place.to}
                      aria-label={`${place.go}: ${t(`sn.mod.${m.key}.name`)}`}
                      data-testid={`expert-module-go-${m.key}`}
                    >
                      {place.go}
                    </GoLink>
                  </p>
                )}
                {differs && (
                  <p className="mt-0.5 text-xs text-ui-text-2" data-testid={`${id}-team`}>
                    {t('ekf.mod.teamDefault', { value: t(team ? 'sn.mod.on' : 'sn.mod.off') })}
                    {manager && (
                      <>
                        {' · '}
                        <button
                          type="button"
                          className="ui-focus rounded font-semibold text-ui-accent-soft-fg underline underline-offset-2 disabled:opacity-50"
                          disabled={saving !== null}
                          aria-label={`${t('ekf.mod.makeDefault')}: ${t(`sn.mod.${m.key}.name`)}`}
                          onClick={() => makeTeamDefault(m.key, on)}
                          data-testid={`${id}-make-default`}
                        >
                          {t('ekf.mod.makeDefault')}
                        </button>
                      </>
                    )}
                  </p>
                )}
              </div>
              <label className="ui-check-hit -mt-0.5">
                <input
                  id={id}
                  type="checkbox"
                  role="switch"
                  aria-checked={on}
                  aria-describedby={`${id}-desc`}
                  checked={on}
                  disabled={!scoped}
                  onChange={(e) => set(m.key, e.target.checked)}
                  data-testid={`expert-module-${m.key}`}
                  className="ui-focus h-4 w-4 shrink-0"
                />
              </label>
            </li>
          )
        })}
      </ul>
    </ListCard>
  )
}
