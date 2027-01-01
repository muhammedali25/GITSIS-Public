import { BellFace } from '../common/ButtonMotions.jsx'
// ============================================================================
//  NotificationBell.jsx — Bildirim zili: okunmamış sayı rozeti (yoklama; sekme gizliyken
//  durur), açılır kısa liste (son 5), okundu / tümü okundu, derin bağa gitme.
//  Yeni bildirim geldiğinde görünmez canlı bölge (aria-live) duyurur.
// ============================================================================
import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useProject } from '../../context/ProjectContext.jsx'
import { useNotifications } from '../../hooks/useNotifications.js'
import useViewportPopup from '../../hooks/useViewportPopup.js'
import usePopupDismiss from '../../hooks/usePopupDismiss.js'
import { useLeavingRef } from '../../utils/glassMotion.js'
import { Button, Tooltip } from '../ui/index.js'
import { IconBell, IconCheckCircle } from '../common/Icons.jsx'
import NotificationList, { NotificationSkeleton } from '../review/NotificationList.jsx'
import LoadError from '../common/LoadError.jsx'
import { openNotification } from '../review/notificationNav.js'
import HeadingHelp from '../common/HeadingHelp.jsx'
import '../../styles/motion-approval.css'

const MENU_SIZE = 5

// `help`: başlığın yanındaki kısa açıklama. `hide(n)`: bu listede çizilmeyecek bildirim (tam liste ve
// okunmamış sayısı değişmez). `tool` ({ unread, seq }): üst çubuk düğmesi; sayıyı kabuk yoklar.
export default function NotificationBell({
  onNavigate,
  inline = false,
  refresh = 0,
  help = null,
  hide,
  tool = null,
}) {
  const { t, lang } = useLang()
  const app = useApp()
  const { activeProject } = useProject()
  const routerNavigate = useNavigate()
  const nt = useNotifications({ enabled: !inline && !tool })
  const unread = tool ? tool.unread : nt.unread
  const shown = hide ? nt.items.filter((n) => !hide(n)) : nt.items
  const items = inline ? shown : shown.slice(0, MENU_SIZE)
  const readingAll = nt.readAllStatus === 'pending'
  const readMessage = {
    pending: t('ux262.e.readPending'),
    done: t('ux262.e.readDone'),
    failed: t('ux262.e.readFailed'),
  }[nt.readAllStatus]
  const [popup, setOpen] = useState(false)
  // İlk istek gitmeden "bildirim yok" yazmasın.
  const [asked, setAsked] = useState(false)
  const waiting = !nt.error && items.length === 0 && (nt.loading || !asked)
  const open = inline || popup
  const id = useId()
  const btn = useRef(null)
  const panelRef = useRef(null)
  // Üst çubuk listesi öbür üst çubuk menüleri gibi bir çerçevede konumlanır ve açılıp kapanır.
  const frameRef = useRef(null)
  const frame = useLeavingRef(frameRef)
  useViewportPopup(popup, btn, tool ? frameRef : panelRef, { gap: tool ? 8 : 6 })
  // Satır menüsü portalda açılır; ortak kapanma katmanı onu bu listenin parçası sayar.
  usePopupDismiss(popup, btn, panelRef, (restore) => {
    setOpen(false)
    if (restore) btn.current?.focus()
  })
  useEffect(() => {
    if (!popup) return undefined
    const close = () => setOpen(false)
    const events = [
      [window, 'popstate'],
      [window, 'hashchange'],
      [document, 'fullscreenchange'],
    ]
    for (const [target, name] of events) target.addEventListener(name, close)
    return () => {
      for (const [target, name] of events) target.removeEventListener(name, close)
    }
  }, [popup])
  // Üst çubuktaki liste gövdeye taşınır; klavye odağı onunla birlikte gider.
  useEffect(() => {
    if (!popup || !tool) return undefined
    const raf = requestAnimationFrame(() => panelRef.current?.focus({ preventScroll: true }))
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [popup])
  useEffect(() => {
    if (!open) return undefined
    nt.load({})
    setAsked(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, inline, refresh])

  const openList = (search) => {
    setOpen(false)
    onNavigate?.('notifications', search)
  }
  const go = (n) => {
    if (!n.read) nt.read(n.id, true)
    setOpen(false)
    openNotification(n, {
      app,
      activeProjectId: activeProject?.id,
      onNavigate,
      routerNavigate,
    })
  }
  const label = tool
    ? [
        t('review.nav.notifications'),
        unread > 0 && unread + (lang === 'en' ? ' unread' : ' okunmamış'),
      ]
        .filter(Boolean)
        .join(' · ')
    : unread
      ? t('review.notif.bellUnread', { n: unread })
      : t('shell.notifications')

  const triggerProps = {
    ref: btn,
    type: 'button',
    'aria-label': label,
    'aria-haspopup': 'dialog',
    'aria-expanded': open,
    'aria-controls': open ? id : undefined,
    'aria-keyshortcuts': 'Shift+F10 ContextMenu',
    onClick: () => setOpen((o) => !o),
    onContextMenu: (e) => {
      if (e.shiftKey || e.defaultPrevented) return
      e.preventDefault()
      e.stopPropagation()
      setOpen(true)
    },
    onKeyDown: (e) => {
      if (e.key !== 'ContextMenu' && !(e.shiftKey && e.key === 'F10')) return
      e.preventDefault()
      e.stopPropagation()
      setOpen(true)
    },
  }

  const Wrapper = inline ? 'aside' : 'span'
  const panel = open && (
    <div
      ref={panelRef}
      id={id}
      tabIndex={tool ? -1 : undefined}
      role={inline ? 'region' : 'dialog'}
      aria-label={t('shell.notifications')}
      data-testid="bell-panel"
      style={inline || tool ? undefined : { top: 0, left: 0, visibility: 'hidden' }}
      className={
        inline
          ? 'flex min-w-0 flex-col overflow-hidden rounded-xl border border-ui-line bg-ui-surface text-ui-text shadow-e1 [container-type:inline-size] xl:max-h-[calc(100dvh-7.5rem)]'
          : `${tool ? 'gx-menu-surface' : 'fixed z-50'} flex w-[380px] flex-col overflow-y-auto rounded-lg border border-ui-line bg-ui-surface text-ui-text shadow-e2 [container-type:inline-size]`
      }
    >
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-ui-line px-4 py-2">
        <IconBell size={16} className="shrink-0 text-ui-text-3" />
        <HeadingHelp title={t('shell.notifications')} help={help}>
          <h2 className="text-[13px] font-semibold">{t('shell.notifications')}</h2>
        </HeadingHelp>
        {(!inline || nt.unread > 0 || items.length > 0 || readingAll) && (
          <Button
            size="sm"
            variant="ghost"
            className="-mr-2 ml-auto"
            onClick={() => nt.readAll()}
            actionIcon={<IconCheckCircle size={15} />}
            actionState={{ done: 'success', failed: 'error' }[nt.readAllStatus]}
            loading={readingAll}
            disabled={nt.unread === 0}
            data-testid="bell-read-all"
          >
            {t('review.notif.readAll')}
          </Button>
        )}
        {readMessage && (
          <p
            className={`w-full text-xs ${nt.readAllStatus === 'failed' ? 'text-ui-err' : 'text-ui-text-2'}`}
          >
            {readMessage}
          </p>
        )}
      </header>
      {/* Son satır alttaki bağlantıya doğru solar: arada ikinci bir çizgi kalmaz. Satırların
          genişliği panelden gelir, kaydırma çubuğu açılınca üç nokta yerinden oynamaz. */}
      <div
        className={`min-h-0 overflow-x-hidden pb-4 [mask-image:linear-gradient(to_bottom,#000_calc(100%-1rem),transparent)] [&::-webkit-scrollbar]:w-2 ${
          inline ? 'max-h-[60vh] xl:max-h-none' : 'max-h-[60vh]'
        } ${waiting ? 'overflow-y-hidden' : 'overflow-y-auto'}`}
      >
        {nt.error ? (
          <LoadError
            error={nt.error}
            title={t('eksikD.err.notifications')}
            onRetry={() => nt.load({})}
            testId="bell-error"
          />
        ) : waiting ? (
          <NotificationSkeleton />
        ) : items.length === 0 ? (
          <div data-testid="notifications-empty">
            <p
              className={inline ? 'gx-empty-line' : 'gx-empty-line px-4 pt-2'}
              title={t('shell.notifications.hint')}
            >
              {t('shell.notifications.empty')}
            </p>
          </div>
        ) : (
          <div className="w-[100cqw]">
            <NotificationList
              items={items}
              toggleDisabled={readingAll}
              onOpen={go}
              onUnread={onNavigate && (() => openList('unread=1'))}
              onPreferences={onNavigate && (() => openList('tab=prefs'))}
              onToggleRead={(n) => nt.read(n.id, !n.read)}
            />
          </div>
        )}
      </div>
      <footer className="flex shrink-0 justify-end px-4 pb-2">
        <button
          type="button"
          data-testid="bell-all"
          className="ui-focus rounded py-1 text-xs font-semibold text-ui-accent-soft-fg hover:underline"
          onClick={() => {
            setOpen(false)
            onNavigate?.('notifications')
          }}
        >
          {t('review.notif.seeAll')}
        </button>
      </footer>
    </div>
  )

  const readStatus = (
    <span role="status" aria-live="polite" className="sr-only" data-testid="bell-read-status">
      {readMessage}
    </span>
  )

  // Üst çubuk biçemleri düğmeyi doğrudan çocuk olarak seçer: sarmalayıcı yoktur.
  if (tool)
    return (
      <>
        <button
          {...triggerProps}
          className="gx-bar-quick ui-focus gx-notice"
          data-tip={open ? undefined : t('review.nav.notifications')}
          data-testid="notice-button"
        >
          <BellFace
            seq={tool.seq}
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
        {readStatus}
        {panel &&
          createPortal(
            <div
              ref={frame}
              data-menu-frame=""
              data-bar-menu=""
              style={{ top: 0, left: 0, visibility: 'hidden' }}
              className="fixed z-[60] w-max"
            >
              {panel}
            </div>,
            document.body,
          )}
      </>
    )

  return (
    <Wrapper
      className={inline ? 'min-w-0' : 'relative inline-flex'}
      data-testid={inline ? 'work-notifications' : 'notification-bell'}
    >
      {!inline && (
        <>
          <Tooltip label={label} disabled={open}>
            <button
              {...triggerProps}
              data-testid="bell-button"
              className="ui-focus relative inline-flex h-8 w-8 items-center justify-center rounded-md text-ui-text-2 hover:bg-ui-surface-3 hover:text-ui-text"
            >
              <BellFace
                seq={nt.announce.seq}
                badge={
                  unread > 0 && (
                    <span
                      data-oa9-badge=""
                      data-testid="bell-badge"
                      className="absolute -right-0.5 -top-0.5 min-w-[16px] rounded-full bg-ui-err px-1 text-center text-xs font-bold leading-4 tabular-nums text-white"
                    >
                      {unread > 99 ? '99+' : unread}
                    </span>
                  )
                }
              >
                <IconBell size={16} />
              </BellFace>
            </button>
          </Tooltip>
          <span role="status" aria-live="polite" className="sr-only" data-testid="bell-live">
            {nt.announce.seq > 0 && (
              <span key={nt.announce.seq}>{t('review.notif.announce', { n: nt.announce.n })}</span>
            )}
          </span>
        </>
      )}
      {readStatus}
      {panel}
    </Wrapper>
  )
}
