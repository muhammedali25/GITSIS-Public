// Bildirim listesi: kategoriye göre gruplanır; okunmamış satır belirgindir (renk + nokta + "okunmadı"
// gizli metni). Birleşen olaylar "×n" ile gösterilir; gizlilik nedeniyle içeriği kısıtlı bildirim
// ("redacted") yalnız sunucunun verdiği genel metni gösterir.
import { useLang } from '../../context/LanguageContext.jsx'
import { formatDate, formatDateTime, formatRelativeTime } from '../../utils/format.js'
import { notificationText } from '../../utils/serverText.js'
import { Tooltip } from '../ui/index.js'
import ContextActions, { actionTarget } from '../ui/ContextActions.jsx'
import {
  BASELINE_NOTIFICATION_TYPES,
  CATEGORY_ORDER,
  categoryOf,
  notificationKindKey,
} from './notificationNav.js'

/** Tarih yükü kullanıcının dilinde biçimlenir (ham ISO değil). */
export function formatDueDate(iso, lang) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  // Ortak biçim (arayüz dili); `lang` imzası geriye uyum için kalır.
  void lang
  return formatDate(d)
}

export function NotificationRow({
  n,
  onOpen,
  onToggleRead,
  toggleDisabled = false,
  onUnread,
  onPreferences,
}) {
  const { t, lang } = useLang()
  const en = lang === 'en'
  const { title, body } = notificationText(n, t, lang)
  const timestamp = n.updatedAt || n.createdAt
  const validTime = timestamp && Number.isFinite(new Date(timestamp).getTime())
  const exactTime = validTime ? formatDateTime(timestamp) : null
  // U38: onay, gözden geçirme, tartışma ve öneri bildirimleri de kısa tür etiketi taşır.
  const kindKey =
    !BASELINE_NOTIFICATION_TYPES[n.type] && !n.redacted ? notificationKindKey(n.type) : null
  return (
    <li
      {...actionTarget}
      data-testid="notification-item"
      data-notification-id={n.id}
      data-read={n.read ? 'true' : 'false'}
      data-redacted={n.redacted ? 'true' : 'false'}
      className={`group flex items-start gap-2 px-3 py-2 ${n.read ? '' : 'bg-ui-accent-soft/50'}`}
    >
      <span
        aria-hidden="true"
        className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.read ? 'bg-transparent' : 'bg-ui-accent'}`}
      />
      <Tooltip label={exactTime}>
        <button
          type="button"
          data-context-delegate=""
          onClick={() => onOpen(n)}
          aria-description={exactTime}
          className="ui-focus min-w-0 flex-1 rounded text-left"
        >
          {!n.read && <span className="sr-only">{t('review.notif.unread')}. </span>}
          <span className={`block text-[13px] text-ui-text ${n.read ? '' : 'font-semibold'}`}>
            {BASELINE_NOTIFICATION_TYPES[n.type] && !n.redacted && (
              <span
                data-testid="notification-type-chip"
                data-type={n.type}
                className="mr-1.5 inline-flex items-center gap-1 rounded bg-ui-info-bg px-1.5 align-middle text-xs font-bold text-ui-info"
              >
                <span aria-hidden="true">{BASELINE_NOTIFICATION_TYPES[n.type].glyph}</span>
                {t(BASELINE_NOTIFICATION_TYPES[n.type].labelKey)}
              </span>
            )}
            {kindKey && (
              <span
                data-testid="notification-kind-chip"
                data-type={n.type}
                className="mr-1.5 inline-flex items-center rounded bg-ui-surface-3 px-1.5 align-middle text-xs font-semibold text-ui-text-2"
              >
                {t(kindKey)}
              </span>
            )}
            {title}
            {n.count > 1 && (
              <span className="ml-1.5 rounded-full bg-ui-surface-3 px-1.5 text-xs font-bold tabular-nums text-ui-text-2">
                ×{n.count}
              </span>
            )}
          </span>
          {body && (
            <span className="mt-0.5 line-clamp-2 block break-words text-xs text-ui-text-2">
              {body}
            </span>
          )}
          {!n.redacted && n.target?.dueAt && (
            <span
              className="mt-0.5 block text-xs font-semibold text-ui-text-2"
              data-testid="notification-due"
            >
              {t('review.notif.due', { at: formatDueDate(n.target.dueAt, lang) })}
            </span>
          )}
          <span className="mt-0.5 block text-xs text-ui-text-3">
            {n.actorName && !n.redacted ? `${n.actorName} · ` : ''}
            {validTime ? (
              <time dateTime={timestamp}>{formatRelativeTime(timestamp)}</time>
            ) : (
              formatRelativeTime(null)
            )}
          </span>
        </button>
      </Tooltip>
      <button
        type="button"
        onClick={() => onToggleRead(n)}
        disabled={toggleDisabled}
        data-testid={`notification-toggle-${n.id}`}
        // U38: dokunmatik ekranda (üzerine gelme yok) anahtar her zaman görünür.
        className="ui-focus shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold text-ui-text-3 opacity-0 hover:bg-ui-surface-3 focus:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
      >
        {n.read ? t('review.notif.markUnread') : t('review.notif.markRead')}
      </button>
      <ContextActions
        label={n.redacted ? t('review.notif.title') : title || t('review.notif.title')}
        items={[
          !n.redacted &&
            n.target?.page &&
            onOpen && {
              key: 'open',
              label: en ? 'Open Related Record' : 'İlgili Kaydı Aç',
              onSelect: () => onOpen(n),
            },
          onToggleRead && {
            key: 'toggle',
            disabled: toggleDisabled,
            label: n.read
              ? en
                ? 'Mark as Unread'
                : 'Okunmadı Olarak İşaretle'
              : en
                ? 'Mark as Read'
                : 'Okundu Olarak İşaretle',
            onSelect: () => onToggleRead(n),
          },
          onUnread && {
            key: 'unread',
            label: en ? 'Show Unread Only' : 'Yalnız Okunmayanları Göster',
            onSelect: onUnread,
          },
          onPreferences && {
            key: 'prefs',
            label: en ? 'Open Notification Preferences' : 'Bildirim Tercihlerini Aç',
            onSelect: onPreferences,
          },
        ]}
      />
    </li>
  )
}

export default function NotificationList({
  items,
  onOpen,
  onToggleRead,
  onUnread,
  onPreferences,
  grouped = true,
  toggleDisabled = false,
}) {
  const { t } = useLang()
  if (!grouped)
    return (
      <ul className="divide-y divide-ui-line" data-testid="notification-list">
        {items.map((n) => (
          <NotificationRow
            key={n.id}
            n={n}
            onOpen={onOpen}
            onToggleRead={onToggleRead}
            toggleDisabled={toggleDisabled}
            onUnread={onUnread}
            onPreferences={onPreferences}
          />
        ))}
      </ul>
    )
  const groups = CATEGORY_ORDER.map((c) => ({
    c,
    rows: items.filter((n) => categoryOf(n.type) === c),
  })).filter((g) => g.rows.length)
  return (
    <div data-testid="notification-list">
      {groups.map((g) => (
        <section key={g.c} aria-label={t(`review.notif.group.${g.c}`)}>
          <h3 className="sticky top-0 bg-ui-surface-2 px-3 py-1 text-xs font-bold uppercase tracking-wider text-ui-text-3">
            {t(`review.notif.group.${g.c}`)}
          </h3>
          <ul className="divide-y divide-ui-line">
            {g.rows.map((n) => (
              <NotificationRow
                key={n.id}
                n={n}
                onOpen={onOpen}
                onToggleRead={onToggleRead}
                toggleDisabled={toggleDisabled}
                onUnread={onUnread}
                onPreferences={onPreferences}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
