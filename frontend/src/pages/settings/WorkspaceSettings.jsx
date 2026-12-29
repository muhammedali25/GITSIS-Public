import { useEffect } from 'react'
import { useShell } from '../../components/shell/ShellContext.jsx'
import SettingsRail from '../../components/common/SettingsRail.jsx'
import { useLang } from '../../context/LanguageContext.jsx'

export function personalSections(t) {
  return [
    [
      'appearance',
      t('account.appearance.title'),
      'tema arka plan desen açık koyu sistem renk bulanıklık köşe kırılması cam saydamlığı kenar keskinliği modern klasik eksen animasyon yazı boyutu yoğunluk okuma theme background glass font size density',
    ],
    ['profile', t('account.profile.title'), 'ad kullanıcı adı hesap sürüm profile version'],
    ['email', t('account.email.title'), 'e posta bildirimler mail'],
    ['notifications', t('account.notif.title'), 'bildirim tercihi alerts'],
    ['password', t('account.pw.title'), 'parola şifre'],
    ['sessions', t('account.sessions.title'), 'oturum çıkış logout'],
    ['roles', t('account.roles.title'), 'roller proje projects'],
  ]
}

// Both existing routes keep their own forms and guards. Only navigation is shared.
export default function WorkspaceSettings({
  tabs,
  personal,
  active,
  onSelect,
  onNavigate,
  children,
}) {
  const { t, lang } = useLang()
  const person = lang === 'en' ? 'Personal' : 'Kişisel'
  const project = lang === 'en' ? 'Project' : 'Proje'
  const options = [
    ...personalSections(t).map(([key, label, hints]) => ['account/' + key, label, hints, person]),
    ...tabs.map(({ key, labelKey, disabled }) => [
      'project/' + key,
      t(labelKey || 'nav2.set.tab.' + key),
      key,
      project,
      disabled,
    ]),
  ]
  const { setSettingsPath } = useShell()
  const label = options.find(([id]) => id === (personal ? 'account/' : 'project/') + active)?.[1]
  useEffect(() => {
    if (!label || !setSettingsPath) return
    setSettingsPath({ personal, labels: personal ? [label] : [project, label] })
    return () => setSettingsPath(null)
  }, [label, project, personal, setSettingsPath])
  function choose(id) {
    const [group, key] = id.split('/')
    if (personal === (group === 'account')) onSelect(key)
    else if (personal) onNavigate('project-settings', 'tab=' + encodeURIComponent(key))
    else onNavigate('account', 'section=' + encodeURIComponent(key))
  }
  return (
    <SettingsRail
      items={options}
      active={(personal ? 'account/' : 'project/') + active}
      onSelect={choose}
    >
      {children}
    </SettingsRail>
  )
}
