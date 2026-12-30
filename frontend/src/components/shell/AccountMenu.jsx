import { useLang } from '../../context/LanguageContext.jsx'
import { APP_VERSION } from '../../utils/appVersion.js'
import { IconUser, IconChevron } from '../common/Icons.jsx'
import { Menu } from '../ui/index.js'

export default function AccountMenu({ user, items, admin = false }) {
  const { t } = useLang()
  const name = user?.name || user?.username
  return (
    <Menu
      label={[t('shell.userMenu'), name].filter(Boolean).join(' · ')}
      tooltip={false}
      header={
        <span className="grid gap-1">
          <strong>{name}</strong>
          {admin && user?.username && <span>@{user.username}</span>}
          <span>
            {t('app.name')} · v{APP_VERSION}
          </span>
        </span>
      }
      items={items}
      triggerClassName="gx-bar-user ui-focus"
      buttonProps={{
        'data-testid': admin ? 'admin-user-menu' : 'user-menu',
        'data-tip': name,
        title: name,
      }}
      trigger={
        <>
          <IconUser size={16} />
          <span className="gx-chrome-name">{name}</span>
          <IconChevron size={12} className="rotate-90" />
        </>
      }
    />
  )
}
