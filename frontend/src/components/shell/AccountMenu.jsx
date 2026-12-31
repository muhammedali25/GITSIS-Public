import { useLang } from '../../context/LanguageContext.jsx'
import { APP_VERSION } from '../../utils/appVersion.js'
import ToolbarIcon from './ToolbarIcon.jsx'
import { Menu } from '../ui/index.js'

export default function AccountMenu({ user, items, roleLabel, admin = false }) {
  const { t } = useLang()
  const name = user?.name || user?.username
  return (
    <Menu
      panelWidth={288}
      panelName="account"
      label={[t('shell.userMenu'), name].filter(Boolean).join(' · ')}
      tooltip={false}
      header={
        <span
          className="gx-account-id"
          title={[name, roleLabel, user?.username].filter(Boolean).join(' · ')}
        >
          <strong>{name}</strong>
          {roleLabel && <span>{roleLabel}</span>}
          {admin && user?.username && <span>@{user.username}</span>}
          <span>GİTSİS · v{APP_VERSION}</span>
        </span>
      }
      items={items}
      triggerClassName="gx-bar-user ui-focus"
      buttonProps={{
        'data-testid': admin ? 'admin-user-menu' : 'user-menu',
        'data-tip': name,
        title: [name, roleLabel].filter(Boolean).join(' · '),
        'aria-description': [roleLabel, user?.username, t('app.name') + ' · v' + APP_VERSION]
          .filter(Boolean)
          .join(' · '),
      }}
      trigger={
        <>
          <ToolbarIcon name="account" />
          <span className="gx-chrome-name">{name}</span>
          <ToolbarIcon name="down" size={12} />
        </>
      }
    />
  )
}
