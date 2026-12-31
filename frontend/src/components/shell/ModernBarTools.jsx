import { BellFace } from '../common/ButtonMotions.jsx'
import EclipseSwitch from './EclipseSwitch.jsx'
import ToolbarIcon from './ToolbarIcon.jsx'
import { patternOf } from '../../utils/modernGlass.js'
import { useEffect, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useApp } from '../../context/AppContext.jsx'
import { IconBell, IconRefresh } from '../common/Icons.jsx'
import { Menu } from '../ui/index.js'
import { useThemeToggle } from '../common/ThemeLangToggle.jsx'
import { themeOf, useUiPref } from '../../utils/uiPrefs.js'
import { IconExpand, IconDevices } from '../common/glyphs.jsx'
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
        panelWidth={360}
        panelName="status"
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
        trigger={
          <>
            <svg
              className="gx-status-dot"
              data-oa6="check"
              viewBox="0 0 8 8"
              width="8"
              height="8"
              fill="currentColor"
              aria-hidden="true"
            >
              <circle cx="4" cy="4" r="4" />
            </svg>
            <span role="status">{label}</span>
          </>
        }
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
  const [wall] = useUiPref('modernPattern')
  const { theme, themeMode, setThemeMode } = useThemeToggle()
  const paletteItems = [
    ['classic', en ? 'Classic' : 'Klasik'],
    ['axis', en ? 'Axis' : 'Eksen'],
    ['modern', 'Modern'],
  ].map(([key, label]) => ({
    key,
    label,
    selected: family === key,
    trailing: family === key && <ToolbarIcon name="check" />,
    onSelect: () => setPalette(key),
    icon: (
      <span
        className="gx-palette-mini"
        data-family={key}
        data-wall-sample={key === 'modern' ? patternOf(wall) : undefined}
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
      icon: <ToolbarIcon name="settings" />,
      label: en ? 'Appearance settings' : 'Görünüm ayarları',
      separatorBefore: true,
      onSelect: appearance,
    })
  const modes = [
    ['light', en ? 'Light' : 'Açık', 'sun'],
    ['dark', en ? 'Dark' : 'Koyu', 'moon'],
    ['system', en ? 'System' : 'Sistem', 'system'],
  ].map(([key, label, icon]) => ({
    key,
    label,
    icon: <ToolbarIcon name={icon} />,
    selected: themeMode === key,
    trailing: themeMode === key && <ToolbarIcon name="check" />,
    onSelect: () => setThemeMode(key),
  }))
  return (
    <div className="gx-chrome-appearance">
      <Menu
        panelWidth={320}
        panelName="theme"
        label={en ? 'Color palette' : 'Renk paleti'}
        triggerClassName="ui-focus gx-bar-quick"
        trigger={<ToolbarIcon name="palette" />}
        items={paletteItems}
      />
      <EclipseSwitch
        dark={theme === 'dark'}
        automatic={themeMode === 'system'}
        setMode={setThemeMode}
      />
      <Menu
        panelWidth={176}
        panelName="mode"
        label={en ? 'Color mode' : 'Renk modu'}
        buttonProps={{ 'data-mode': themeMode }}
        triggerClassName="ui-focus gx-bar-quick"
        trigger={<ToolbarIcon name="down" />}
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

export function NotificationTool({ onNavigate, unread, seq }) {
  const { t, lang } = useLang()
  const en = lang === 'en'
  return (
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
      <BellFace
        seq={seq}
        badge={
          unread > 0 && (
            <b data-oa9-badge="" aria-hidden="true">
              {unread > 99 ? '99+' : unread}
            </b>
          )
        }
      >
        <IconBell size={16} />
      </BellFace>
    </button>
  )
}

const tool = (Icon, label, action, pressed) => (
  <button
    type="button"
    className="ui-focus gx-bar-quick"
    data-display-tool={Icon === IconDevices ? 'present' : Icon === IconExpand ? 'full' : undefined}
    data-tip={label}
    aria-label={label}
    aria-pressed={pressed}
    onClick={action}
  >
    <Icon size={16} />
  </button>
)

export function ModernBarTools({ displayMode, toggleDisplay, onHelp, onGlossary, onShortcuts }) {
  const { t, lang } = useLang()
  const en = lang === 'en'
  const focus = displayMode === 'focus'
  const label = focus
    ? en
      ? 'Exit focus · F8'
      : 'Odaktan çık · F8'
    : en
      ? 'Focus mode · F8'
      : 'Odak modu · F8'
  return (
    <>
      <Menu
        panelWidth={288}
        panelName="help"
        label={t('help.menu')}
        triggerClassName="ui-focus gx-bar-quick"
        trigger={<ToolbarIcon name="help" />}
        items={[
          {
            key: 'resources',
            label: t('help.resources'),
            icon: <ToolbarIcon name="help" />,
            onSelect: () => onHelp('resources'),
          },
          {
            key: 'guide',
            separatorBefore: true,
            label: en ? 'User guide' : 'Kılavuz',
            icon: <ToolbarIcon name="book" />,
            onSelect: () => onHelp('guide'),
          },
          {
            key: 'glossary',
            label: t('nav.glossary'),
            icon: <ToolbarIcon name="glossary" />,
            onSelect: onGlossary,
          },
          {
            key: 'shortcuts',
            label: t('help.shortcuts'),
            icon: <ToolbarIcon name="keys" />,
            onSelect: onShortcuts,
          },
        ]}
      />
      <button
        type="button"
        className="ui-focus gx-bar-quick"
        data-display-tool="focus"
        data-tip={label}
        aria-label={label}
        aria-pressed={focus}
        onClick={() => toggleDisplay('focus')}
      >
        <ToolbarIcon name={focus ? 'restore' : 'focus'} />
      </button>
    </>
  )
}

export function WorkspaceDisplayTools({ displayMode, toggleDisplay, compact, screenMode }) {
  const en = useLang().lang === 'en'
  const { full, error, toggle, label } = screenMode
  return (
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
      {!compact && document.fullscreenEnabled && tool(IconExpand, label, toggle, full)}
      {error && (
        <span role="alert" className="gx-read-note">
          {en ? 'Full screen unavailable' : 'Tarayıcı tam ekrana izin vermedi'}
        </span>
      )}
    </>
  )
}
