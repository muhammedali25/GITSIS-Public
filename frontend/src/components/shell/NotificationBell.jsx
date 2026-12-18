// ============================================================================
//  NotificationBell.jsx — Üst çubuk zili: okunmamış sayı rozeti (yoklama; sekme gizliyken
//  durur), açılır liste (kategoriye göre gruplu), okundu / tümü okundu, derin bağa gitme.
//  Yeni bildirim geldiğinde görünmez canlı bölge (aria-live) duyurur.
// ============================================================================
import { useEffect, useId, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useProject } from '../../context/ProjectContext.jsx'
import { useNotifications } from '../../hooks/useNotifications.js'
import useViewportPopup from '../../hooks/useViewportPopup.js'
import { Button, EmptyState, Tooltip } from '../ui/index.js'
import { IconBell } from '../common/Icons.jsx'
import NotificationList from '../review/NotificationList.jsx'
import LoadError from '../common/LoadError.jsx'
import { openNotification } from '../review/notificationNav.js'
import '../../styles/motion-approval.css'

export default function NotificationBell({ onNavigate }) {
  const { t } = useLang()
  const app = useApp()
  const { activeProject } = useProject()
  const routerNavigate = useNavigate()
  const nt = useNotifications()
  const readingAll = nt.readAllStatus === 'pending'
  const readMessage = {
    pending: t('ux262.e.readPending'),
    done: t('ux262.e.readDone'),
    failed: t('ux262.e.readFailed'),
  }[nt.readAllStatus]
  const [open, setOpen] = useState(false)
  const id = useId()
  const root = useRef(null)
  const btn = useRef(null)
  const panelRef = useRef(null)
  useViewportPopup(open, btn, panelRef, { gap: 6 })

  useEffect(() => {
    if (!open) return undefined
    nt.load({})
    const onDown = (e) => !root.current?.contains(e.target) && setOpen(false)
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
        btn.current?.focus()
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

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
  // 40: yeni bildirim gelince zil bir kez sallanır (seq her artışta yeniden başlatır).
  const [ringSeq, setRingSeq] = useState(0)
  useEffect(() => {
    if (!(nt.announce.seq > 0)) return undefined
    setRingSeq(nt.announce.seq)
    const id = setTimeout(() => setRingSeq(0), 800)
    return () => clearTimeout(id)
  }, [nt.announce.seq])
  const label = nt.unread
    ? t('review.notif.bellUnread', { n: nt.unread })
    : t('shell.notifications')

  return (
    <span ref={root} className="relative inline-flex" data-testid="notification-bell">
      <Tooltip label={label} disabled={open}>
        <button
          ref={btn}
          type="button"
          aria-label={label}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          onClick={() => setOpen((o) => !o)}
          data-testid="bell-button"
          className="ui-focus relative inline-flex h-8 w-8 items-center justify-center rounded-md text-ui-text-2 hover:bg-ui-surface-3 hover:text-ui-text"
        >
          <span
            key={ringSeq}
            className={ringSeq ? 'ma-bell' : 'inline-flex'}
            data-ringing={ringSeq ? 'true' : undefined}
          >
            <IconBell size={17} />
          </span>
          {nt.unread > 0 && (
            <span
              data-testid="bell-badge"
              className="absolute -right-0.5 -top-0.5 min-w-[16px] rounded-full bg-ui-err px-1 text-center text-xs font-bold leading-4 tabular-nums text-white"
            >
              {nt.unread > 99 ? '99+' : nt.unread}
            </span>
          )}
        </button>
      </Tooltip>
      <span role="status" aria-live="polite" className="sr-only" data-testid="bell-live">
        {nt.announce.seq > 0 && (
          <span key={nt.announce.seq}>{t('review.notif.announce', { n: nt.announce.n })}</span>
        )}
      </span>
      <span role="status" aria-live="polite" className="sr-only" data-testid="bell-read-status">
        {readMessage}
      </span>
      {open && (
        <div
          ref={panelRef}
          id={id}
          role="dialog"
          aria-label={t('shell.notifications')}
          data-testid="bell-panel"
          style={{ top: 0, left: 0, visibility: 'hidden' }}
          className="fixed z-50 flex w-[380px] flex-col overflow-y-auto rounded-lg border border-ui-line bg-ui-surface text-ui-text shadow-e2"
        >
          <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-ui-line px-3 py-2">
            <h2 className="text-[13px] font-bold">{t('shell.notifications')}</h2>
            <Button
              size="sm"
              className="ml-auto"
              onClick={() => nt.readAll()}
              loading={readingAll}
              disabled={nt.unread === 0}
              data-testid="bell-read-all"
            >
              {t('review.notif.readAll')}
            </Button>
            {readMessage && (
              <p
                className={`w-full text-xs ${nt.readAllStatus === 'failed' ? 'text-ui-err' : 'text-ui-text-2'}`}
              >
                {readMessage}
              </p>
            )}
          </header>
          <div className="min-h-0 max-h-[60vh] overflow-y-auto">
            {nt.error ? (
              <LoadError
                error={nt.error}
                title={t('eksikD.err.notifications')}
                onRetry={() => nt.load({})}
                testId="bell-error"
              />
            ) : nt.items.length === 0 ? (
              nt.loading ? (
                <p role="status" className="p-4 text-center text-[13px] text-ui-text-3">
                  {t('eksikD.loading.notifications')}
                </p>
              ) : (
                <div data-testid="notifications-empty">
                  <EmptyState
                    title={t('shell.notifications.empty')}
                    hint={t('shell.notifications.hint')}
                  />
                </div>
              )
            ) : (
              <NotificationList
                items={nt.items}
                toggleDisabled={readingAll}
                onOpen={go}
                onToggleRead={(n) => nt.read(n.id, !n.read)}
              />
            )}
          </div>
          <footer className="shrink-0 border-t border-ui-line px-3 py-2 text-right">
            <button
              type="button"
              data-testid="bell-all"
              className="ui-focus rounded px-1 text-xs font-semibold text-ui-accent-soft-fg hover:underline"
              onClick={() => {
                setOpen(false)
                onNavigate?.('notifications')
              }}
            >
              {t('review.notif.seeAll')}
            </button>
          </footer>
        </div>
      )}
    </span>
  )
}
