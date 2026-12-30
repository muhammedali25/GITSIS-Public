import EclipseSwitch from './EclipseSwitch.jsx'
import { TOOL_ICONS } from '../common/actionIcons.js'
import { useEffect, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useApp } from '../../context/AppContext.jsx'
import { IconChevron, IconBell, IconRefresh, IconSun, IconMoon } from '../common/Icons.jsx'
import { Menu } from '../ui/index.js'
import { useThemeToggle } from '../common/ThemeLangToggle.jsx'
import { themeOf, useUiPref } from '../../utils/uiPrefs.js'
import { IconBook, IconExpand, IconPalette, IconFocus, IconDevices } from '../common/glyphs.jsx'
import { hasUnsavedChanges } from '../../utils/unsavedChanges.js'
import { formatDateTime, formatTime } from '../../utils/format.js'

export function ProjectReading({ connection }) {
  const { lang } = useLang()
  const en = lang === 'en'
  const { lastProjectReadAt, refresh, loading, loadError } = useApp()
  const [busy, setBusy] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(id)
  }, [])
  const mins = lastProjectReadAt
    ? Math.max(0, Math.floor((now - new Date(lastProjectReadAt).getTime()) / 60000))
    : 0
  const age = !mins
    ? en
      ? 'just now'
      : 'az önce'
    : new Intl.RelativeTimeFormat(en ? 'en' : 'tr', { style: 'short' }).format(
        -Math.floor(mins / (mins >= 1440 ? 1440 : mins >= 60 ? 60 : 1)),
        mins >= 1440 ? 'day' : mins >= 60 ? 'hour' : 'minute',
      )
  const waiting = busy || loading
  const clock = lastProjectReadAt && formatTime(lastProjectReadAt)
  const lastRead = clock && formatDateTime(lastProjectReadAt)
  const offline = connection === 'down'
  const label = offline
    ? en
      ? 'Offline'
      : 'Çevrimdışı'
    : waiting
      ? en
        ? 'Loading…'
        : 'Yükleniyor…'
      : loadError
        ? en
          ? 'Refresh failed'
          : 'Yenilenemedi'
        : clock
          ? (en ? 'Read ' : 'Son okuma ') + clock + ' · ' + age
          : en
            ? 'Not loaded'
            : 'Yüklenmedi'
  const hint = blocked
    ? en
      ? 'Finish editing before refreshing'
      : 'Yenilemek için açık düzenlemeyi tamamlayın'
    : loadError && !offline
      ? en
        ? 'Retry'
        : 'Tekrar dene'
      : en
        ? 'Refresh project data'
        : 'Proje verilerini yenile'
  async function update() {
    if (busy || loading || offline) return
    if (hasUnsavedChanges()) {
      setBlocked(true)
      return
    }
    setBusy(true)
    try {
      await refresh()
    } catch {
      /* AppContext shows the load error for the active project. */
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    if (!blocked) return
    const timer = setTimeout(() => setBlocked(false), 4500)
    return () => clearTimeout(timer)
  }, [blocked])
  return (
    <div
      className="gx-read-status"
      data-state={offline || loadError ? 'error' : waiting || !clock ? 'wait' : 'ready'}
    >
      <Menu
        label={label}
        buttonProps={{
          'aria-description': [
            offline ? (en ? 'Offline' : 'Çevrimdışı') : en ? 'Connected' : 'Bağlı',
            lastRead,
          ]
            .filter(Boolean)
            .join(' · '),
        }}
        tooltip={false}
        triggerClassName="gx-read-detail ui-focus"
        trigger={<span role="status">{label}</span>}
        header={
          <span className="grid gap-1">
            <strong>
              {offline ? (en ? 'Offline' : 'Çevrimdışı') : en ? 'Connected' : 'Bağlı'}
            </strong>
            <span>
              {en ? 'Last successful read' : 'Son başarılı okuma'} · {lastRead || '—'}
            </span>
            <span>{label}</span>
          </span>
        }
        items={[
          {
            key: 'refresh',
            label: hint,
            disabled: waiting || offline,
            icon: <IconRefresh size={14} />,
            onSelect: update,
          },
        ]}
      />
      <button
        type="button"
        className="ui-focus gx-refresh-project"
        title={hint}
        disabled={waiting || offline}
        aria-label={hint}
        onClick={update}
      >
        <IconRefresh size={14} />
      </button>
      {blocked && (
        <span className="gx-read-note" role="alert">
          {hint}
        </span>
      )}
    </div>
  )
}

export function AppearanceTools({ appearance }) {
  const { lang } = useLang()
  const en = lang === 'en'
  const [palette, setPalette] = useUiPref('palette')
  const family = themeOf(palette)
  const { theme, themeMode, setThemeMode } = useThemeToggle()
  const paletteItems = [
    ['classic', en ? 'Classic' : 'Klasik'],
    ['axis', en ? 'Axis' : 'Eksen'],
    ['modern', 'Modern'],
  ].map(([key, label]) => ({
    key,
    label,
    shortcut: family === key ? '✓' : undefined,
    onSelect: () => setPalette(key),
    icon: (
      <span
        className="gx-palette-mini"
        data-family={key}
        data-light={theme === 'light' || undefined}
      >
        <i />
        <i />
        <i />
      </span>
    ),
  }))
  if (appearance)
    paletteItems.push({
      key: 'appearance',
      label: en ? 'Appearance settings' : 'Görünüm ayarları',
      separatorBefore: true,
      onSelect: appearance,
    })
  const modes = [
    ['light', en ? 'Light' : 'Açık', IconSun],
    ['dark', en ? 'Dark' : 'Koyu', IconMoon],
    ['system', en ? 'System' : 'Sistem', IconDevices],
  ].map(([key, label, Icon]) => ({
    key,
    label,
    icon: <Icon size={16} />,
    shortcut: themeMode === key ? '✓' : undefined,
    onSelect: () => setThemeMode(key),
  }))
  return (
    <div className="gx-chrome-appearance">
      <Menu
        label={en ? 'Color palette' : 'Renk paleti'}
        triggerClassName="ui-focus gx-bar-quick"
        trigger={<IconPalette size={16} />}
        items={paletteItems}
      />
      <EclipseSwitch
        dark={theme === 'dark'}
        automatic={themeMode === 'system'}
        setMode={setThemeMode}
      />
      <Menu
        label={en ? 'Color mode' : 'Renk modu'}
        buttonProps={{ 'data-mode': themeMode }}
        triggerClassName="ui-focus gx-bar-quick"
        trigger={<IconChevron size={13} className="rotate-90" />}
        items={modes}
      />
    </div>
  )
}

export function useScreenMode() {
  const en = useLang().lang === 'en'
  const [full, setFull] = useState(Boolean(document.fullscreenElement))
  const [error, setError] = useState(false)
  useEffect(() => {
    const sync = () => setFull(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  useEffect(() => {
    if (!error) return
    const timer = setTimeout(() => setError(false), 4000)
    return () => clearTimeout(timer)
  }, [error])

  const toggle = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      setError(true)
    }
  }
  const label = full
    ? en
      ? 'Exit full screen'
      : 'Tam ekrandan çık'
    : en
      ? 'Full screen'
      : 'Tam ekran'
  return { full, error, toggle, label }
}

export function ModernBarTools({
  onNavigate,
  displayMode,
  toggleDisplay,
  onHelp,
  unread,
  notifications,
  glass,
  compact,
  screenMode,
}) {
  const { t, lang } = useLang()
  const en = lang === 'en'
  const { full, error, toggle, label } = screenMode
  const tool = (Icon, label, action, pressed) => (
    <button
      type="button"
      className="ui-focus gx-bar-quick"
      data-display-tool={
        Icon === IconDevices
          ? 'present'
          : Icon === IconFocus
            ? 'focus'
            : Icon === IconExpand
              ? 'full'
              : undefined
      }
      data-tip={label}
      aria-label={label}
      aria-pressed={pressed}
      onClick={action}
    >
      <Icon size={16} />
    </button>
  )
  return (
    <>
      {tool(IconBook, t('nav.glossary'), () => onNavigate('glossary'))}
      {tool(TOOL_ICONS.help, t('help.menu'), onHelp)}
      {notifications && (
        <button
          type="button"
          className="gx-bar-quick ui-focus gx-notice"
          aria-label={[
            t('review.nav.notifications'),
            unread > 0 && unread + (en ? ' unread' : ' okunmamış'),
          ]
            .filter(Boolean)
            .join(' · ')}
          data-tip={t('review.nav.notifications')}
          onClick={() => onNavigate('notifications')}
        >
          <IconBell size={16} />
          {unread > 0 && <b aria-hidden="true">{unread > 99 ? '99+' : unread}</b>}
        </button>
      )}
      {glass && (
        <>
          {tool(
            IconDevices,
            displayMode === 'present'
              ? en
                ? 'Exit presentation'
                : 'Sunumdan çık'
              : en
                ? 'Presentation mode'
                : 'Sunum modu',
            () => toggleDisplay('present'),
            displayMode === 'present',
          )}
          {tool(
            IconFocus,
            displayMode === 'focus'
              ? en
                ? 'Exit focus · F8'
                : 'Odaktan çık · F8'
              : en
                ? 'Focus mode · F8'
                : 'Odak modu · F8',
            () => toggleDisplay('focus'),
            displayMode === 'focus',
          )}
          {!compact && document.fullscreenEnabled && tool(IconExpand, label, toggle, full)}
        </>
      )}
      {error && (
        <span role="alert" className="gx-read-note">
          {en ? 'Full screen unavailable' : 'Tarayıcı tam ekrana izin vermedi'}
        </span>
      )}
    </>
  )
}
