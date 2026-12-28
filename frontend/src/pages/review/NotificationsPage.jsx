// ============================================================================
//  NotificationsPage.jsx — Tüm bildirimler (okunmamış / tümü, daha fazla yükle) ve
//  kişisel tercihler: olay × kanal (uygulama içi / e-posta) matrisi + e-posta adresi.
//  E-posta kanalı sunucuda yapılandırılmamışsa (emailChannelAvailable:false) e-posta
//  sütunu pasif gösterilir. E-postalar yalnız kod ve bağlantı içerir (öğe metni yok).
// ============================================================================
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useProject } from '../../context/ProjectContext.jsx'
import {
  Button,
  EmptyState,
  SearchInput,
  Select,
  Tabs,
  tabPanelProps,
} from '../../components/ui/index.js'
import { SEGMENT } from '../../components/ui/Tabs.jsx'
import NotificationList, {
  NotificationSkeleton,
} from '../../components/review/NotificationList.jsx'
import { IconBell, IconCheckCircle } from '../../components/common/Icons.jsx'
import LoadError from '../../components/common/LoadError.jsx'
import { TAB_STRIP } from '../../components/common/pageClasses.js'
import { openNotification } from '../../components/review/notificationNav.js'
import { useNotifications } from '../../hooks/useNotifications.js'
import {
  getNotificationPreferences,
  putNotificationPreferences,
} from '../../services/notificationService.js'
import { emitNotice } from '../../utils/notify.js'
import { foldLoose } from '../../utils/search.js'

function preferenceTopic(type) {
  if (/^(mention$|thread_|watched_|document_owner_comment|document_error_)/.test(type))
    return 'discussion'
  if (/^(approval_|document_|local_document_)/.test(type)) return 'approvals'
  if (/^(review_|campaign_|finding_)/.test(type)) return 'reviews'
  if (/^(proposal_|change_|workflow_|link_|edit_)/.test(type)) return 'changes'
  if (/^(baseline_|report_|audit_)/.test(type)) return 'reports'
  return 'other'
}

export function PreferencesPanel() {
  const { t, lang } = useLang()
  const [state, setState] = useState({ loading: true, data: null, error: null })
  const [query, setQuery] = useState('')
  const [topic, setTopic] = useState('')
  const [events, setEvents] = useState([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => {
    let alive = true
    getNotificationPreferences()
      .then((d) => {
        if (!alive) return
        setState({ loading: false, data: d, error: null })
        setEvents(d.events || [])
      })
      .catch((error) => alive && setState({ loading: false, data: null, error }))
    return () => {
      alive = false
    }
  }, [])
  const set = (type, key, value) => {
    setErr('')
    setEvents((xs) => xs.map((x) => (x.type === type ? { ...x, [key]: value } : x)))
  }
  const setTopicChannel = (topicKey, key, value) => {
    setErr('')
    setEvents((xs) =>
      xs.map((x) => (preferenceTopic(x.type) === topicKey ? { ...x, [key]: value } : x)),
    )
  }
  // Filtering never mutates the ordered list returned by the server.
  const changes = events.filter((event, index) => {
    const original = state.data?.events?.[index]
    return original && (original.inApp !== event.inApp || original.email !== event.email)
  })
  const save = async () => {
    if (busy || !changes.length) return
    setBusy(true)
    setErr('')
    try {
      await putNotificationPreferences({
        events: changes.map(({ type, inApp, email }) => ({ type, inApp, email })),
      })
      setState((prev) => ({ ...prev, data: { ...prev.data, events } }))
      emitNotice('review.prefs.saved', 'success')
    } catch (e) {
      setErr(e.message || t('form.saveError'))
    } finally {
      setBusy(false)
    }
  }
  if (state.loading)
    return (
      <p role="status" className="p-4 text-[13px] text-ui-text-2">
        <span className="gx-wait">{t('eksikD.loading.prefs')}</span>
      </p>
    )
  if (state.error)
    return (
      <div className="rounded-xl border border-ui-line bg-ui-surface shadow-e1">
        <LoadError error={state.error} />
      </div>
    )
  const mailOk = state.data.emailChannelAvailable
  const q = foldLoose(query.trim())
  const topics = new Map()
  let count = 0
  for (const event of events) {
    const key = preferenceTopic(event.type)
    if (!topics.has(key)) topics.set(key, { title: t(`review.prefs.${key}`), all: [], rows: [] })
    const group = topics.get(key)
    group.all.push(event)
    const label = event.label?.[lang] || event.label?.tr || event.type
    if (topic && key !== topic) continue
    if (q && !foldLoose(group.title + ' ' + label).includes(q)) continue
    group.rows.push({ event, label })
    count++
  }
  const channels = ['inApp', 'email']
  const channelName = (key) => t(key === 'inApp' ? 'review.prefs.inApp' : 'review.prefs.mail')
  return (
    <div className="min-w-0 space-y-3" data-testid="prefs-panel">
      <div className="sticky top-0 z-10 rounded-xl border border-ui-line bg-ui-surface p-4 shadow-e1">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <div className="min-w-0 flex-1 basis-80 text-[13px] leading-5 text-ui-text-2">
            <p className="break-words">
              {t('review.prefs.email')}
              {' · '}
              <strong className="font-semibold text-ui-text" data-testid="prefs-email-summary">
                {state.data.email || t('review.prefs.noEmail')}
              </strong>
              {' · '}
              {t('review.prefs.editAt')}
            </p>
            <p id="prefs-mail-info">
              {mailOk ? t('review.prefs.emailHelp') : t('review.prefs.emailUnavailable')}
            </p>
          </div>
          <div className="ml-auto flex items-center gap-3">
            <span role="status" className="text-[13px] tabular-nums text-ui-text-2">
              {changes.length > 0 && t('review.prefs.changed', { n: changes.length })}
            </span>
            <Button
              variant="soft"
              onClick={save}
              loading={busy}
              disabled={busy || !changes.length}
              data-testid="prefs-save"
            >
              {t('review.prefs.save')}
            </Button>
          </div>
        </div>
        {err && (
          <p role="alert" className="mt-2 text-[13px] text-ui-err" data-testid="prefs-error">
            {err}
          </p>
        )}
      </div>
      <div className="overflow-hidden rounded-xl border border-ui-line bg-ui-surface shadow-e1">
        <table className="w-full table-fixed text-[13px]" data-testid="prefs-topics">
          <caption className="sr-only">{t('review.prefs.topics')}</caption>
          <thead className="border-b border-ui-line bg-ui-surface-2 text-xs text-ui-text-2">
            <tr>
              <th scope="col" className="px-4 py-2 text-left font-semibold">
                {t('review.prefs.topic')}
              </th>
              {channels.map((key) => (
                <th
                  key={key}
                  scope="col"
                  className="w-[4.75rem] px-1 py-2 text-center font-semibold sm:w-28"
                >
                  {channelName(key)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-ui-line">
            {[...topics].map(([key, group]) => (
              <tr key={key}>
                <th
                  scope="row"
                  className="break-words px-4 py-3 text-left font-normal leading-5 text-ui-text"
                >
                  {group.title}
                </th>
                {channels.map((channel) => {
                  const unavailable = channel === 'email' && !mailOk
                  const on = unavailable ? 0 : group.all.filter((e) => e[channel]).length
                  const mixed = on > 0 && on < group.all.length
                  return (
                    <td key={channel} className="py-1 text-center">
                      <label className="ui-check-hit">
                        <input
                          type="checkbox"
                          ref={(el) => {
                            if (el) el.indeterminate = mixed
                          }}
                          checked={on > 0 && !mixed}
                          disabled={busy || unavailable}
                          onChange={(ev) => setTopicChannel(key, channel, ev.target.checked)}
                          title={mixed ? t('review.prefs.mixed') : undefined}
                          aria-label={group.title + ': ' + channelName(channel)}
                          aria-describedby={unavailable ? 'prefs-mail-info' : undefined}
                          data-testid={`pref-topic-${key}-${channel}`}
                        />
                      </label>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details data-testid="prefs-detailed">
        <summary className="ui-focus w-fit cursor-pointer rounded px-1 text-[13px] font-semibold text-ui-text">
          {t('review.prefs.detailed')}
        </summary>
        <div className="mt-3 space-y-3">
          <div className="grid grid-cols-2 items-center gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <SearchInput
              value={query}
              className="min-w-0 w-full"
              onChange={(ev) => setQuery(ev.target.value)}
              placeholder={t('review.prefs.search')}
              aria-label={t('review.prefs.search')}
              data-testid="prefs-search"
            />
            <Select
              value={topic}
              className="min-w-0 w-full"
              onChange={(ev) => setTopic(ev.target.value)}
              aria-label={t('review.prefs.topic')}
              data-testid="prefs-topic"
            >
              <option value="">{t('review.prefs.all')}</option>
              {[...topics].map(([key, group]) => (
                <option key={key} value={key}>
                  {group.title}
                </option>
              ))}
            </Select>
            <span className="text-xs tabular-nums text-ui-text-2">
              {count}/{events.length}
            </span>
          </div>
          <div className="overflow-hidden rounded-xl border border-ui-line bg-ui-surface shadow-e1">
            <table className="w-full table-fixed text-[13px]" data-testid="prefs-matrix">
              <caption className="sr-only">{t('review.prefs.matrix')}</caption>
              <thead className="border-b border-ui-line bg-ui-surface-2 text-xs text-ui-text-2">
                <tr>
                  <th scope="col" className="px-4 py-2 text-left font-semibold">
                    {t('review.prefs.event')}
                  </th>
                  {channels.map((key) => (
                    <th
                      key={key}
                      scope="col"
                      className="w-[4.75rem] px-1 py-2 text-center font-semibold sm:w-28"
                    >
                      {channelName(key)}
                    </th>
                  ))}
                </tr>
              </thead>
              {[...topics].map(
                ([key, group]) =>
                  group.rows.length > 0 && (
                    <tbody key={key} className="divide-y divide-ui-line">
                      <tr>
                        <th
                          scope="rowgroup"
                          colSpan={3}
                          className="bg-ui-surface-2 px-4 py-2 text-left font-semibold text-ui-text"
                        >
                          {group.title}{' '}
                          <span className="ml-1 text-xs text-ui-text-3">{group.rows.length}</span>
                        </th>
                      </tr>
                      {group.rows.map(({ event, label }) => (
                        <tr key={event.type} data-testid={`pref-row-${event.type}`}>
                          <th
                            scope="row"
                            className="break-words px-4 py-3 text-left font-normal leading-5 text-ui-text"
                          >
                            {label}
                          </th>
                          {channels.map((channel) => {
                            const unavailable = channel === 'email' && !mailOk
                            return (
                              <td key={channel} className="py-1 text-center">
                                <label className="ui-check-hit">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(event[channel]) && !unavailable}
                                    disabled={busy || unavailable}
                                    onChange={(ev) => set(event.type, channel, ev.target.checked)}
                                    aria-label={label + ': ' + channelName(channel)}
                                    aria-describedby={unavailable ? 'prefs-mail-info' : undefined}
                                    data-testid={`pref-${event.type}-${channel}`}
                                  />
                                </label>
                              </td>
                            )
                          })}
                        </tr>
                      ))}
                    </tbody>
                  ),
              )}
            </table>
            {!count && (
              <div className="space-y-2 p-4 text-center text-sm">
                <p>{t('review.prefs.none')}</p>
                {(topic || query) && (
                  <Button
                    onClick={() => {
                      setQuery('')
                      setTopic('')
                    }}
                  >
                    {t('review.prefs.clear')}
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
      </details>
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
  // İlk istek gitmeden "bildirim yok" yazmasın.
  const [asked, setAsked] = useState(false)
  useEffect(() => {
    nt.load({ unreadOnly: only })
    setAsked(true)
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
          className={TAB_STRIP}
          idPrefix="notif"
          ariaLabel={t('review.notif.title')}
          tabs={tabs}
          value={tab}
          onChange={setTab}
        />
        {tab === 'list' && (
          <div className="ml-auto flex items-center gap-2">
            <span role="group" className={SEGMENT.wrap} aria-label={t('review.thread.filters')}>
              {[false, true].map((u) => (
                <button
                  key={String(u)}
                  ref={u ? unreadRef : undefined}
                  type="button"
                  aria-pressed={only === u}
                  onClick={() => setOnly(u)}
                  data-testid={u ? 'notif-filter-unread' : 'notif-filter-all'}
                  // Öbür iki seçenekli geçişlerle aynı görünüm; seçili hap rengini temadan alır.
                  className={`${SEGMENT.item(only === u)} !rounded-[var(--ui-r-pill,0.375rem)] aria-pressed:bg-[var(--ui-glass-pill,rgb(var(--ui-surface)))] aria-pressed:text-[rgb(var(--ui-glass-pill-ink,var(--ui-text)))]`}
                >
                  {u ? t('review.notif.filter.unread') : t('review.notif.filter.all')}
                </button>
              ))}
            </span>
            <Button data-icon-only="" onClick={() => nt.readAll()} disabled={!nt.unread}>
              <IconCheckCircle size={16} />
              <span className="max-sm:sr-only">{t('review.notif.readAll')}</span>
            </Button>
          </div>
        )}
      </div>
      <div {...tabPanelProps('notif', tab)}>
        {tab === 'prefs' ? (
          <PreferencesPanel />
        ) : (
          <>
            <div
              ref={listRef}
              className="overflow-hidden rounded-xl border border-ui-line bg-ui-surface shadow-e1"
            >
              {nt.error ? (
                <LoadError
                  error={nt.error}
                  title={t('eksikD.err.notifications')}
                  onRetry={() => nt.load({ unreadOnly: only })}
                  testId="notif-error"
                />
              ) : items.length === 0 && (nt.loading || !asked) ? (
                <NotificationSkeleton />
              ) : items.length === 0 && only ? (
                // U39: "Okunmamış" süzgeci boşsa ilk eylem tümünü göstermektir.
                <EmptyState
                  icon={<IconBell size={32} />}
                  title={t('eksikD.notif.noUnread')}
                  action={
                    <Button onClick={() => setOnly(false)} data-testid="notif-show-all">
                      {t('eksikD.notif.showAll')}
                    </Button>
                  }
                />
              ) : items.length === 0 ? (
                <EmptyState
                  icon={<IconBell size={32} />}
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
              <div className="mt-3 text-center">
                <Button
                  onClick={() => nt.load({ unreadOnly: only, cursor: nt.nextCursor, reset: false })}
                  data-testid="notif-more"
                >
                  {t('review.notif.more')}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
