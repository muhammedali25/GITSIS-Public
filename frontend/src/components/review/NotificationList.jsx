// Bildirim listesi: en yenisi üstte, tek liste; okunmamış satır belirgindir (nokta, kalın başlık ve
// "okunmadı" gizli metni). Birleşen olaylar "×n" ile gösterilir; gizlilik nedeniyle içeriği kısıtlı
// bildirim ("redacted") yalnız sunucunun verdiği genel metni gösterir.
import { useLang } from '../../context/LanguageContext.jsx'
import {
  formatDate,
  formatDateTime,
  formatRelativeTime,
  formatShortDate,
} from '../../utils/format.js'
import { notificationText } from '../../utils/serverText.js'
import { Skeleton, Tooltip } from '../ui/index.js'
import ContextActions, { actionTarget } from '../ui/ContextActions.jsx'
import {
  IconAlert,
  IconBell,
  IconCheckCircle,
  IconComment,
  IconDownload,
  IconEye,
  IconFilter,
  IconFlask,
} from '../common/Icons.jsx'
import {
  IconBellRing,
  IconBulb,
  IconDocLock,
  IconDocPen,
  IconLinkBreak,
  IconSignature,
  IconSliders,
  IconTransfer,
} from '../common/glyphs.jsx'
import {
  BASELINE_NOTIFICATION_TYPES,
  categoryOf,
  localTaskLabel,
  noticeText,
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

// Tür solda yalnız simgeyle durur, adı ipucunda ve ekran okuyucudadır: başlıklar aynı hizada başlar
// ve "şüpheli bağlantı" gibi sözler yinelenmez.
const CATEGORY_ICON = {
  approval: IconCheckCircle,
  review: IconEye,
  discussion: IconComment,
  proposal: IconBulb,
  baseline: IconDocLock,
  change: IconDocPen,
  lifecycle: IconTransfer,
  verification: IconFlask,
  hazard: IconAlert,
}
const TYPE_ICON = {
  link_suspect: IconLinkBreak,
  watched_item_changed: IconEye,
  baseline_signature_requested: IconSignature,
  audit_package_ready: IconDownload,
  report_ready: IconDownload,
}

// Kayıt kodu ("AKM-USR-005:") satır sonunda bölünmez.
const RECORD_CODE = /(\p{Lu}[\p{Lu}\d]*(?:-[\p{Lu}\d]+)*-\d+:?)/u
const withWholeCodes = (text) =>
  String(text ?? '')
    .split(RECORD_CODE)
    .map((part, i) =>
      i % 2 ? (
        <span key={i} className="whitespace-nowrap">
          {part}
        </span>
      ) : (
        part
      ),
    )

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
  const server = notificationText(n, t, lang)
  const notice = noticeText(n, t, (iso) => formatDueDate(iso, lang))
  const body = notice?.body ?? server.body
  const task =
    !n.redacted && n.type === 'local_document_task' && localTaskLabel(n.target?.localStage, lang)
  const title =
    notice?.title ||
    (task ? [n.target.documentCode, task].filter(Boolean).join(' · ') : server.title)
  const timestamp = n.updatedAt || n.createdAt
  const validTime = timestamp && Number.isFinite(new Date(timestamp).getTime())
  const exactTime = validTime ? formatDateTime(timestamp) : null
  // U38: onay, gözden geçirme, tartışma ve öneri bildirimleri de kısa tür etiketi taşır.
  const kindKey =
    !BASELINE_NOTIFICATION_TYPES[n.type] && !n.redacted ? notificationKindKey(n.type) : null
  const commentKind = n.type === 'thread_reply' ? 'reply' : n.target?.commentKind
  let kindLabel = kindKey && t(kindKey)
  if (kindKey && commentKind === 'comment') kindLabel = en ? 'Comment' : 'Yorum'
  if (kindKey && commentKind === 'reply') kindLabel = en ? 'Reply' : 'Yanıt'
  const typeKey = !n.redacted && BASELINE_NOTIFICATION_TYPES[n.type]?.labelKey
  const typeLabel = typeKey ? t(typeKey) : kindLabel
  const Icon = n.redacted ? IconBell : TYPE_ICON[n.type] || CATEGORY_ICON[categoryOf(n.type)]
  return (
    <li
      {...actionTarget}
      data-testid="notification-item"
      data-notification-id={n.id}
      data-read={n.read ? 'true' : 'false'}
      data-redacted={n.redacted ? 'true' : 'false'}
      className={`group relative flex items-start gap-2 py-2 pl-4 pr-2 hover:bg-ui-surface-2 [@container(min-width:40rem)]:min-h-[3.375rem] ${n.read ? '' : 'bg-[var(--ui-unread,rgb(var(--ui-accent-soft)/0.5))]'}`}
    >
      {!n.read && (
        <span
          aria-hidden="true"
          className="absolute left-[5px] top-[15px] h-1.5 w-1.5 rounded-full bg-ui-accent"
        />
      )}
      <Tooltip label={[typeLabel, exactTime].filter(Boolean).join(' · ')}>
        <button
          type="button"
          data-context-delegate=""
          onClick={() => onOpen(n)}
          aria-description={exactTime}
          className="ui-focus flex min-w-0 flex-1 gap-2 rounded text-left"
        >
          {!n.read && <span className="sr-only">{t('review.notif.unread')}. </span>}
          <span
            data-testid={typeLabel ? `notification-${typeKey ? 'type' : 'kind'}-chip` : undefined}
            data-type={n.type}
            className="flex h-5 w-4 shrink-0 items-center text-ui-text-3"
          >
            <Icon size={16} />
            {typeLabel && <span className="sr-only">{typeLabel}</span>}
          </span>{' '}
          {/* Geniş alanda (Bildirimler sayfası) kişi ve zaman sağdaki sütuna geçer. */}
          <span className="min-w-0 flex-1 [@container(min-width:40rem)]:grid [@container(min-width:40rem)]:grid-cols-[minmax(0,1fr)_auto] [@container(min-width:40rem)]:gap-x-4">
            <span
              className={`block break-words text-[13px] leading-5 text-ui-text ${n.read ? '' : 'font-semibold'}`}
            >
              {withWholeCodes(title)}
              {/* Madde atamasında sayı başlıktadır. */}
              {n.count > 1 && n.type !== 'item_assigned' && (
                <span className="ml-1.5 text-xs font-medium tabular-nums text-ui-text-3">
                  ×{n.count}
                </span>
              )}
            </span>
            {body && (
              <span className="col-start-1 mt-0.5 line-clamp-2 break-words text-xs text-ui-text-2">
                {body}
              </span>
            )}
            {!n.redacted && n.target?.dueAt && (
              <span
                className="col-start-1 mt-0.5 block text-xs font-medium text-ui-text-2"
                data-testid="notification-due"
              >
                {t('review.notif.due', { at: formatDueDate(n.target.dueAt, lang) })}
              </span>
            )}
            <span className="mt-0.5 block text-xs text-ui-text-3 [@container(min-width:40rem)]:col-start-2 [@container(min-width:40rem)]:row-start-1 [@container(min-width:40rem)]:mt-0 [@container(min-width:40rem)]:leading-5">
              {n.actorName && !n.redacted ? `${n.actorName} · ` : ''}
              {validTime ? (
                <time dateTime={timestamp} title={formatDateTime(timestamp)}>
                  {/* 24 saatten eskisi dar satırda kısa gün; tam zaman ipucundadır. */}
                  {Date.now() - new Date(timestamp).getTime() < 86400000
                    ? formatRelativeTime(timestamp)
                    : formatShortDate(timestamp)}
                </time>
              ) : (
                formatRelativeTime(null)
              )}
            </span>
          </span>
        </button>
      </Tooltip>
      <button
        type="button"
        onClick={() => onToggleRead(n)}
        disabled={toggleDisabled}
        data-testid={`notification-toggle-${n.id}`}
        // Yer ayırmaz: üzerine gelince ya da odaklanınca satırın sağ altına biner (kısa satırda ⋯
        // düğmesinin soluna). Dokunmatikte çizilmez, aynı iş ⋯ menüsündedir.
        className={`ui-focus pointer-events-none absolute bottom-1.5 ${body ? 'right-4 [@container(min-width:40rem)]:right-12' : 'right-12'} rounded bg-ui-surface-3 px-2 py-1 text-xs font-semibold text-ui-text-2 opacity-0 shadow-e1 hover:text-ui-text focus-visible:pointer-events-auto focus-visible:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100 [@media(hover:none)]:hidden`}
      >
        {n.read ? t('review.notif.markUnread') : t('review.notif.markRead')}
      </button>
      <span className="flex h-5 shrink-0 items-center">
        <ContextActions
          label={n.redacted ? t('review.notif.title') : title || t('review.notif.title')}
          items={[
            !n.redacted &&
              n.target?.page &&
              onOpen && {
                key: 'open',
                label: en ? 'Open related record' : 'İlgili kaydı aç',
                onSelect: () => onOpen(n),
              },
            onToggleRead && {
              key: 'toggle',
              icon: n.read ? <IconBellRing size={16} /> : <IconCheckCircle size={16} />,
              disabled: toggleDisabled,
              label: n.read
                ? en
                  ? 'Mark as unread'
                  : 'Okunmadı olarak işaretle'
                : en
                  ? 'Mark as read'
                  : 'Okundu olarak işaretle',
              onSelect: () => onToggleRead(n),
            },
            onUnread && {
              key: 'unread',
              icon: <IconFilter size={16} />,
              label: en ? 'Show unread only' : 'Yalnız okunmayanları göster',
              onSelect: onUnread,
            },
            onPreferences && {
              key: 'prefs',
              icon: <IconSliders size={16} />,
              label: en ? 'Open notification preferences' : 'Bildirim tercihlerini aç',
              onSelect: onPreferences,
            },
          ]}
        />
      </span>
    </li>
  )
}

/** Liste gelene kadar satırların yerini tutar. */
export function NotificationSkeleton() {
  const { t } = useLang()
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">{t('eksikD.loading.notifications')}</span>
      <div aria-hidden="true" className="divide-y divide-ui-line">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="flex gap-2 px-4 py-2.5">
            <Skeleton className="h-4 w-4 shrink-0" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className={i % 2 ? 'h-4 w-3/5' : 'h-4 w-4/5'} />
              <Skeleton className="h-3 w-2/5" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function NotificationList({
  items,
  onOpen,
  onToggleRead,
  onUnread,
  onPreferences,
  toggleDisabled = false,
}) {
  return (
    <ul
      className="divide-y divide-ui-line [container-type:inline-size]"
      data-testid="notification-list"
    >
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
}
