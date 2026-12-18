import HeadingHelp from '../../components/common/HeadingHelp.jsx'
// ============================================================================
//  ExpertModulesTab.jsx — Proje ayarları → "Uzman modüller" (görev tanımı 26 §13 madde 3).
//  Her modül için aç / kapa ve tek cümle açıklama. Varsayılan KAPALI (emniyet kritik proje profilinde bazı
//  modüller açık gelir; sayfa hangileri olduğunu söyler): kapalı modülün sayfaları menüde,
//  komut paletinde, "Yeni" menüsünde, ayar sekmelerinde ve belge araç çubuğunda görünmez (adresleri
//  çalışır; yetki sunucudadır). Anahtar kullanıcının kendi seçimidir (tarayıcıda, kullanıcı + proje başına).
//  L12: seçim yapılmamış modülde ekip (proje) varsayılanı geçerlidir; Proje Yürütücüsü kendi seçimi ekip
//  varsayılanından farklı olan satırda tek bir "Bu ayarı ekip için varsayılan yap" işlemiyle onu ekibe
//  uygular (PATCH /api/projects/:pid/expert-modules).
// ============================================================================
import { useState } from 'react'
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

export default function ExpertModulesTab({ projectId }) {
  const { t } = useLang()
  const { isProjectLead, can } = useAuth()
  const { refreshProjects } = useProject()
  const { map, set, scoped } = useExpertModules(projectId)
  const [saving, setSaving] = useState(null) // modül anahtarı
  const [message, setMessage] = useState(null) // { tone, text }
  const onCount = EXPERT_MODULES.filter((m) => map[m.key]).length
  // Profil ve ekip varsayılanı yalnız etkin projede bilinir (kabuk bildirir).
  const scope = getExpertScope()
  const active = Boolean(scope && (!projectId || projectId === scope.projectId))
  const defaults = active ? profileDefaultModules(scope.profile) : []
  const manager = active && (Boolean(isProjectLead) || Boolean(can?.('manage_projects')))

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
    <section
      data-testid="expert-modules"
      aria-labelledby="expert-modules-h"
      className="rounded-lg border border-ui-line bg-ui-surface"
    >
      <div className="border-b border-ui-line px-4 py-3">
        <HeadingHelp title={t('sn.mod.title')} help={t('sn.mod.desc')}>
          <h2 id="expert-modules-h" className="text-sm font-bold text-ui-text">
            {t('sn.mod.title')}
          </h2>
        </HeadingHelp>
        {defaults.length > 0 && (
          <p className="mt-1 text-xs text-ui-text-2" data-testid="expert-modules-profile">
            {t('sn.mod.profileDefaults', {
              names: defaults.map((key) => t(`sn.mod.${key}.name`)).join(', '),
            })}
          </p>
        )}
        <p className="mt-1 text-xs text-ui-text-3" data-testid="expert-modules-storage">
          {t('ekf.mod.storage')}
        </p>
        <p className="mt-1 text-xs font-semibold text-ui-text-2" role="status">
          {t('sn.mod.count', { n: onCount, total: EXPERT_MODULES.length })}
        </p>
        {message && (
          <p
            role={message.tone === 'err' ? 'alert' : 'status'}
            data-testid="expert-modules-message"
            className={`mt-1 text-xs font-semibold ${message.tone === 'err' ? 'text-ui-err' : 'text-ui-ok'}`}
          >
            {message.text}
          </p>
        )}
      </div>
      <ul>
        {EXPERT_MODULES.map((m) => {
          const on = map[m.key] === true
          const id = `expert-module-${m.key}`
          const team = active ? teamDefaultOn(projectId, m.key) : on
          const differs = active && on !== team
          return (
            <li
              key={m.key}
              data-testid={`expert-module-row-${m.key}`}
              className="flex items-start gap-3 border-t border-ui-line px-4 py-2.5 first:border-t-0"
            >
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
              <div className="min-w-0">
                <label htmlFor={id} className="text-[13px] font-semibold text-ui-text">
                  {t(`sn.mod.${m.key}.name`)}
                </label>
                <p id={`${id}-desc`} className="text-xs text-ui-text-3">
                  {t(`sn.mod.${m.key}.desc`)}
                </p>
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
              <span
                className={`ml-auto shrink-0 text-xs font-semibold ${on ? 'text-ui-ok' : 'text-ui-text-3'}`}
                aria-hidden="true"
              >
                {on ? t('sn.mod.on') : t('sn.mod.off')}
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
