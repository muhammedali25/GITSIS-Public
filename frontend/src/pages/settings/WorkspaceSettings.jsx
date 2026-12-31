import { useEffect } from 'react'
import { useShell } from '../../components/shell/ShellContext.jsx'
import SettingsRail from '../../components/common/SettingsRail.jsx'
import { useLang } from '../../context/LanguageContext.jsx'

import { personalSections, accountDetails } from './personalSections.js'

// Both existing routes keep their own forms and guards. Only navigation is shared.
export default function WorkspaceSettings({
  tabs,
  personal,
  active,
  onSelect,
  onNavigate,
  children,
  onDone,
}) {
  const { t, lang } = useLang()
  const person = lang === 'en' ? 'Personal' : 'Kişisel'
  const project = t('settings.nav')
  const projectTabs = tabs.map(({ key, labelKey, disabled }) => [
    'project/' + key,
    t(labelKey || 'nav2.set.tab.' + key),
    key + ' proje ayarları settings',
    project,
    disabled,
  ])
  const projectAvailable = tabs.some((tab) => !tab.disabled)
  const options = [
    ...personalSections(t).map(([key, label, hints]) => ['account/' + key, label, hints, person]),
    ...accountDetails(t).map(([key, label, hints]) => ['account/' + key, label, hints, 'GİTSİS']),
    ...(projectAvailable ? projectTabs : []),
  ]
  const { setSettingsPath, settingsRail } = useShell()
  const label = options.find(([id]) => id === (personal ? 'account/' : 'project/') + active)?.[1]
  useEffect(() => {
    if (!label || !setSettingsPath) return
    setSettingsPath({ personal, labels: personal ? [label] : [project, label] })
    return () => setSettingsPath(null)
  }, [label, project, personal, setSettingsPath])
  function choose(id) {
    const [group, key] = id.split('/')
    if (personal === (group === 'account')) return onSelect(key)
    if (personal) return onNavigate('project-settings', 'tab=' + encodeURIComponent(key))
    return onNavigate('account', 'section=' + encodeURIComponent(key))
  }
  return (
    <SettingsRail
      workspace={{
        title: t('shell.rail.settings'),
        label,
        settingsRail,
        onDone: onDone || (() => onNavigate?.('spec-documents')),
        glossary: onNavigate ? () => onNavigate('glossary') : null,
      }}
      items={options}
      active={(personal ? 'account/' : 'project/') + active}
      onSelect={choose}
    >
      {children}
    </SettingsRail>
  )
}
