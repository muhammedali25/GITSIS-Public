// ============================================================================
//  NotificationsPage.jsx — Tüm bildirimler (okunmamış / tümü, daha fazla yükle) ve
//  kişisel tercihler: olay × kanal (uygulama içi / e-posta) matrisi + e-posta adresi.
//  E-posta kanalı sunucuda yapılandırılmamışsa (emailChannelAvailable:false) e-posta
//  sütunu pasif gösterilir. E-postalar yalnız kod ve bağlantı içerir (öğe metni yok).
// ============================================================================
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useApp } from '../../context/AppContext.jsx'
import { useAuthOptional } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useProject } from '../../context/ProjectContext.jsx'
import { Button, EmptyState, Input, Tabs, tabPanelProps } from '../../components/ui/index.js'
import NotificationList from '../../components/review/NotificationList.jsx'
import LoadError from '../../components/common/LoadError.jsx'
import { openNotification } from '../../components/review/notificationNav.js'
import { useNotifications } from '../../hooks/useNotifications.js'
import {
  getNotificationPreferences,
  putNotificationPreferences,
} from '../../services/notificationService.js'
import { emitNotice } from '../../utils/notify.js'
import { emailChanged, emailSaveError, isLocalAccount } from '../../utils/emailChange.js'

export function PreferencesPanel() {
  const { t, lang } = useLang()
  const [state, setState] = useState({ loading: true, data: null, error: null })
  const [email, setEmail] = useState('')
  // A2-1: kayıtlı adres; yerel hesapta farklı adres kaydedilirken mevcut parola istenir.
  const [savedEmail, setSavedEmail] = useState('')
  const [currentPassword, setCurrentPassword] = useState('')
  const user = useAuthOptional()?.currentUser
  const needPw = isLocalAccount(user) && emailChanged(email, savedEmail)
  const [events, setEvents] = useState([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => {
    let alive = true
    getNotificationPreferences()
      .then((d) => {
        if (!alive) return
        setState({ loading: false, data: d, error: null })
        setEmail(d.email || '')
        setSavedEmail(d.email || '')
        setEvents(d.events || [])
      })
      .catch((error) => alive && setState({ loading: false, data: null, error }))
    return () => {
      alive = false
    }
  }, [])
  const set = (type, key, value) =>
    setEvents((xs) => xs.map((x) => (x.type === type ? { ...x, [key]: value } : x)))
  const save = async () => {
    setBusy(true)
    setErr('')
    try {
      await putNotificationPreferences({
        email: email.trim() || null,
        events: events.map((e) => ({ type: e.type, inApp: e.inApp, email: e.email })),
        ...(needPw ? { currentPassword } : {}),
      })
      setSavedEmail(email.trim())
      setCurrentPassword('')
      emitNotice('review.prefs.saved', 'success')
    } catch (e) {
      setErr(emailSaveError(e, t))
    } finally {
      setBusy(false)
    }
  }
  if (state.loading)
    return (
      <p role="status" className="p-4 text-sm text-ui-text-3">
        {t('eksikD.loading.prefs')}
      </p>
    )
  if (state.error)
    return (
      <p role="alert" className="p-4 text-sm text-ui-err">
        {state.error.message}
      </p>
    )
  const mailOk = state.data.emailChannelAvailable
  return (
    <div className="max-w-3xl space-y-4" data-testid="prefs-panel">
      <div className="rounded-lg border border-ui-line bg-ui-surface p-4">
        <label htmlFor="prefs-email" className="text-xs font-semibold text-ui-text-2">
          {t('review.prefs.email')}
        </label>
        <Input
          id="prefs-email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="user@example.invalid"
          data-testid="prefs-email"
          className="mt-1 max-w-sm"
        />
        <p className="mt-1.5 text-xs text-ui-text-3">
          {mailOk ? t('review.prefs.emailHelp') : t('review.prefs.emailUnavailable')}
        </p>
        {needPw && (
          <div className="mt-3 max-w-sm">
            <label
              htmlFor="prefs-email-current-password"
              className="text-xs font-semibold text-ui-text-2"
            >
              {t('tur2.email.currentPassword')}
            </label>
            <Input
              id="prefs-email-current-password"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              aria-describedby="prefs-email-current-password-hint"
              data-testid="prefs-email-current-password"
              className="mt-1"
            />
            <p id="prefs-email-current-password-hint" className="mt-1 text-xs text-ui-text-3">
              {t('tur2.email.pwHint')}
            </p>
          </div>
        )}
      </div>
      <div className="overflow-hidden rounded-lg border border-ui-line bg-ui-surface">
        <table className="w-full text-[13px]" data-testid="prefs-matrix">
          <caption className="sr-only">{t('review.prefs.matrix')}</caption>
          <thead className="bg-ui-surface-2 text-xs text-ui-text-2">
            <tr>
              <th scope="col" className="px-3 py-2 text-left font-semibold">
                {t('review.prefs.event')}
              </th>
              <th scope="col" className="w-24 px-3 py-2 text-center font-semibold">
                {t('review.prefs.inApp')}
              </th>
              <th scope="col" className="w-24 px-3 py-2 text-center font-semibold">
                {t('review.prefs.mail')}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ui-line">
            {events.map((e) => {
              const label = e.label?.[lang] || e.label?.tr || e.type
              return (
                <tr key={e.type} data-testid={`pref-row-${e.type}`}>
                  <th scope="row" className="px-3 py-2 text-left font-normal text-ui-text">
                    {label}
                  </th>
                  <td className="px-3 py-2 text-center">
                    <label className="ui-check-hit">
                      <input
                        type="checkbox"
                        checked={Boolean(e.inApp)}
                        onChange={(ev) => set(e.type, 'inApp', ev.target.checked)}
                        aria-label={`${label}: ${t('review.prefs.inApp')}`}
                        data-testid={`pref-${e.type}-inApp`}
                      />
                    </label>
                  </td>
                  <td className="px-3 py-2 text-center">
                    <label className="ui-check-hit">
                      <input
                        type="checkbox"
                        checked={Boolean(e.email) && mailOk}
                        disabled={!mailOk}
                        onChange={(ev) => set(e.type, 'email', ev.target.checked)}
                        aria-label={`${label}: ${t('review.prefs.mail')}`}
                        data-testid={`pref-${e.type}-email`}
                      />
                    </label>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {err && (
        <p role="alert" className="text-sm text-ui-err" data-testid="prefs-error">
          {err}
        </p>
      )}
      <Button
        variant="primary"
        onClick={save}
        loading={busy}
        disabled={needPw && !currentPassword}
        data-testid="prefs-save"
      >
        {t('review.prefs.save')}
      </Button>
    </div>
  )
}

export default function NotificationsPage({ onNavigate }) {
  const { t } = useLang()
  const app = useApp()
  const { activeProject } = useProject()
  const routerNavigate = useNavigate()
  const nt = useNotifications({ enabled: true })
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'prefs' ? 'prefs' : 'list'
  const only = params.get('unread') === '1'
  const changeView = (key, value) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }
  const setTab = (key) => changeView('tab', key === 'prefs' ? key : null)
  const setOnly = (value) => changeView('unread', value ? '1' : null)
  const listRef = useRef(null)
  const unreadRef = useRef(null)
  const items = only ? nt.items.filter((n) => !n.read) : nt.items
  const toggleRead = (n) => {
    if (only && !n.read) {
      const rows = Array.from(listRef.current?.querySelectorAll('[data-notification-id]') || [])
      const index = rows.findIndex((el) => el.dataset.notificationId === String(n.id))
      const neighbor = rows[index + 1] || rows[index - 1]
      const target = neighbor?.querySelector('[data-context-delegate]') || unreadRef.current
      target?.focus()
    }
    nt.read(n.id, !n.read)
  }
  useEffect(() => {
    nt.load({ unreadOnly: only })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [only])
  const go = (n) => {
    if (!n.read) nt.read(n.id, true)
    openNotification(n, { app, activeProjectId: activeProject?.id, onNavigate, routerNavigate })
  }
  const tabs = useMemo(
    () => [
      { key: 'list', label: t('review.notif.tab.list') },
      { key: 'prefs', label: t('review.notif.tab.prefs') },
    ],
    [t],
  )
  return (
    <div className="space-y-3" data-testid="notifications-page">
      <div className="gx-page-bar">
        <h1 className="text-base font-bold tracking-tight text-ui-text">
          {t('review.notif.title')}
        </h1>
        <Tabs
          variant="segment"
          className="min-w-0 max-w-full overflow-x-auto [&>button]:shrink-0"
          idPrefix="notif"
          ariaLabel={t('review.notif.title')}
          tabs={tabs}
          value={tab}
          onChange={setTab}
        />
      </div>
      <div {...tabPanelProps('notif', tab)}>
        {tab === 'prefs' ? (
          <PreferencesPanel />
        ) : (
          <div className="max-w-3xl">
            <div className="mb-2 flex items-center gap-2">
              <span
                role="group"
                className="inline-flex gap-1"
                aria-label={t('review.thread.filters')}
              >
                {[false, true].map((u) => (
                  <button
                    key={String(u)}
                    ref={u ? unreadRef : undefined}
                    type="button"
                    aria-pressed={only === u}
                    onClick={() => setOnly(u)}
                    data-testid={u ? 'notif-filter-unread' : 'notif-filter-all'}
                    className={`ui-focus h-6 rounded-full border px-2.5 text-xs font-semibold ${
                      only === u
                        ? 'border-ui-accent bg-ui-accent-soft text-ui-accent-soft-fg'
                        : 'border-ui-line text-ui-text-2'
                    }`}
                  >
                    {u ? t('review.notif.filter.unread') : t('review.notif.filter.all')}
                  </button>
                ))}
              </span>
              <Button
                size="sm"
                className="ml-auto"
                onClick={() => nt.readAll()}
                disabled={!nt.unread}
              >
                {t('review.notif.readAll')}
              </Button>
            </div>
            <div
              ref={listRef}
              className="overflow-hidden rounded-lg border border-ui-line bg-ui-surface"
            >
              {nt.error ? (
                <LoadError
                  error={nt.error}
                  title={t('eksikD.err.notifications')}
                  onRetry={() => nt.load({ unreadOnly: only })}
                  testId="notif-error"
                />
              ) : items.length === 0 && nt.loading ? (
                <p role="status" className="p-4 text-center text-[13px] text-ui-text-3">
                  {t('eksikD.loading.notifications')}
                </p>
              ) : items.length === 0 && only ? (
                // U39: "Okunmamış" süzgeci boşsa ilk eylem tümünü göstermektir.
                <EmptyState
                  title={t('eksikD.notif.noUnread')}
                  action={
                    <Button onClick={() => setOnly(false)} data-testid="notif-show-all">
                      {t('eksikD.notif.showAll')}
                    </Button>
                  }
                />
              ) : items.length === 0 ? (
                <EmptyState
                  title={t('shell.notifications.empty')}
                  hint={t('shell.notifications.hint')}
                />
              ) : (
                <NotificationList
                  items={items}
                  onOpen={go}
                  onToggleRead={toggleRead}
                  toggleDisabled={nt.readAllStatus === 'pending'}
                  onUnread={!only && (() => setOnly(true))}
                  onPreferences={() => setTab('prefs')}
                />
              )}
            </div>
            {nt.nextCursor && (
              <div className="mt-2 text-center">
                <Button
                  size="sm"
                  onClick={() => nt.load({ unreadOnly: only, cursor: nt.nextCursor, reset: false })}
                  data-testid="notif-more"
                >
                  {t('review.notif.more')}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
