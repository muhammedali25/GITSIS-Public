// Etkileşim uyarıyı kapatır. Süre dolduğunda açık sayfa kilidin arkasında korunur.
import { raise } from '../../utils/topLayer.js'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLang } from '../../context/LanguageContext.jsx'
import { useAuthOptional } from '../../context/AuthContext.jsx'
import { getMe } from '../../services/authService.js'
import { formatCountdown, useCountdown } from '../../hooks/useCountdown.js'
import { acknowledgeSessionEnd, extendSession, useSessionClock } from '../../utils/sessionClock.js'
import { emitNotice } from '../../utils/notify.js'
import { hasUnsavedChanges } from '../../utils/unsavedChanges.js'
import { collectUnsavedText, copyToClipboard, formatUnsavedText } from '../../utils/unsavedText.js'
import { Button, Field, Input } from '../ui/index.js'
import OutcomeIcon from '../ui/OutcomeIcon.jsx'
import useOutcomeSignal from '../ui/useOutcomeSignal.js'

export const WARN_SECONDS = 5 * 60
// Giriş kilidi (pages/Login.jsx ile aynı): 429 çok fazla deneme, 423 hesap kilitli.
const LOCKOUT_STATUSES = [429, 423]

export default function SessionWatch({ warnSeconds = WARN_SECONDS, keepAlive = getMe }) {
  const { t } = useLang()
  const auth = useAuthOptional()
  const signedIn = Boolean(auth?.currentUser)
  const { deadline, notice } = useSessionClock()
  const [now, setNow] = useState(() => Date.now())

  // Uyarıya kadar tek zamanlayıcı, son beş dakikada saniyelik geri sayım.
  useEffect(() => {
    if (!signedIn || !deadline || notice) return undefined
    let timer
    const sync = () => {
      clearTimeout(timer)
      const time = Date.now()
      const remaining = deadline - time
      const untilWarning = remaining - warnSeconds * 1000
      setNow(time)
      if (remaining > 0) {
        timer = setTimeout(sync, untilWarning > 0 ? untilWarning : Math.min(1000, remaining))
      }
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    window.addEventListener('pageshow', sync)
    window.addEventListener('focus', sync)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('pageshow', sync)
      window.removeEventListener('focus', sync)
    }
  }, [signedIn, deadline, notice, warnSeconds])

  const remaining = Math.ceil((deadline - now) / 1000)
  const warning = signedIn && !notice && remaining > 0 && remaining <= warnSeconds
  const keep = () => {
    if (extendSession()) Promise.resolve(keepAlive()).catch(() => {})
  }

  return (
    <>
      {warning &&
        createPortal(
          <aside
            data-testid="session-warning"
            aria-label={t('session.warn.title')}
            className="fixed bottom-4 right-4 z-[110] w-[min(23rem,calc(100vw-2rem))] rounded-xl border border-ui-warn/50 bg-ui-surface p-4 text-ui-text shadow-e3"
          >
            <div className="flex items-center justify-between gap-3">
              <strong role="status" className="text-sm">
                {t('session.warn.title')}
              </strong>
              <span
                role="timer"
                aria-live="off"
                data-testid="session-countdown"
                className="text-lg font-bold tabular-nums"
              >
                {formatCountdown(remaining)}
              </span>
            </div>
            <p className="my-2 text-[13px] text-ui-text-2">{t('session.warn.body')}</p>
            <Button
              variant="primary"
              onClick={keep}
              data-session-keep=""
              data-testid="session-keep"
            >
              {t('session.keep')}
            </Button>
          </aside>,
          document.body,
        )}
      {signedIn && notice?.kind === 'ended' && (
        <SessionEnded key={auth.currentUser.id} reason={notice.reason} />
      )}
      {signedIn && notice?.kind === 'locked' && (
        <SessionLock
          key={JSON.stringify([auth.currentUser.id, Boolean(notice.otherAccount)])}
          username={auth.currentUser.username}
          otherAccount={notice.otherAccount}
          reauthenticate={auth.reauthenticate}
        />
      )}
    </>
  )
}

function DraftCopy({ lastFocus, locked = false }) {
  const { t } = useLang()
  const [result, setResult] = useState(null)
  const [copied, fireCopied] = useOutcomeSignal()
  const prefix = locked ? 'session-lock' : 'session-notice'

  const copy = async (event) => {
    const button = event.currentTarget
    const host = button.closest('[role="alertdialog"]')
    const parts = collectUnsavedText(document, { exclude: host, first: lastFocus.current })
    let key = 'session.locked.copyNone'
    let kind = 'info'
    if (parts.length) {
      const ok = await copyToClipboard(formatUnsavedText(parts), host)
      key = ok ? 'session.locked.copied' : 'session.locked.copyFailed'
      kind = ok ? 'success' : 'error'
    }
    if (!button.isConnected) return
    if (document.activeElement === document.body) button.focus()
    if (locked) emitNotice(key, kind, { n: parts.length })
    setResult({ key, kind, n: parts.length })
    if (kind === 'success') fireCopied()
  }

  return (
    <>
      <Button type="button" variant="primary" onClick={copy} data-testid={`${prefix}-copy`}>
        <OutcomeIcon an="kopya" signal={copied} />
        {t('session.locked.copy')}
      </Button>
      <p
        role="status"
        aria-atomic="true"
        className={`text-sm ${result?.kind === 'error' ? 'text-ui-err' : 'text-ui-text'}`}
        data-testid={`${prefix}-status`}
      >
        {result && t(result.key, { n: result.n })}
      </p>
    </>
  )
}

function SessionEnded({ reason }) {
  const { t } = useLang()
  const noticeRef = useRef(null)
  const lastFocus = useRef(null)

  useLayoutEffect(() => {
    const notice = noticeRef.current
    const previous = document.activeElement
    lastFocus.current = previous
    // Bildirim açılırken basılı kalan Enter çıkışı veya kopyalamayı başlatmasın.
    notice.focus()
    return () => {
      if (notice.contains(document.activeElement) && previous?.isConnected) previous.focus?.()
    }
  }, [])

  return createPortal(
    <div
      ref={noticeRef}
      role="alertdialog"
      tabIndex={-1}
      aria-labelledby="session-notice-title"
      aria-describedby="session-notice-reason session-notice-body"
      data-session-ended=""
      data-testid="session-notice"
      onKeyDown={(event) => {
        if (event.key !== 'Tab') event.stopPropagation()
        if (event.key === 'Enter' && event.repeat) event.preventDefault()
      }}
      className="fixed bottom-4 right-4 z-[110] max-h-[calc(100dvh-2rem)] w-[min(24rem,calc(100vw-2rem))] overflow-y-auto rounded-lg border border-ui-warn/50 bg-ui-surface p-4 text-ui-text shadow-e3 focus-visible:ring-2 focus-visible:ring-ui-focus"
    >
      <h2 id="session-notice-title" className="text-sm font-bold">
        {t('session.ended.title')}
      </h2>
      <p id="session-notice-reason" className="mt-1 text-[13px] text-ui-text-2">
        {t(reason === 'revoked' ? 'login.sessionRevoked' : 'err.REFRESH_TOKEN_INVALID')}
      </p>
      <p id="session-notice-body" className="mt-1 text-[13px] text-ui-text-2">
        {t('session.ended.beforeLeaving')}
      </p>
      <div className="mt-3 flex flex-col gap-2">
        <DraftCopy lastFocus={lastFocus} />
        <Button type="button" onClick={acknowledgeSessionEnd} data-testid="session-notice-leave">
          {t('session.ended.go')}
        </Button>
      </div>
    </div>,
    document.body,
  )
}

const TRAP_FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

// Sayfayı bağlı tut, odağı kilidin içinde sınırla. Taslak ancak kimlik
// doğrulandıktan sonra zorunlu parola değişiminden önce kopyalanabilir.
function SessionLock({ username, otherAccount, reauthenticate }) {
  const { t } = useLang()
  const [hasDraft] = useState(hasUnsavedChanges)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  // Yeniden giriş hatasının iletisi ('' = yok).
  const [failed, setFailed] = useState('')
  const lock = useCountdown()
  const [proceed, setProceed] = useState(null)
  const inputRef = useRef(null)
  const formRef = useRef(null)
  const lastFocus = useRef(null)
  const [host] = useState(() =>
    typeof document === 'undefined' ? null : document.createElement('div'),
  )

  // Katmanı gövdeye ekle; arka planı etkisiz kıl; Tab'ı içeride tut.
  useLayoutEffect(() => {
    if (!host) return undefined
    lastFocus.current = document.activeElement
    host.setAttribute('data-session-lock-host', '')
    document.body.appendChild(host)
    const changed = []
    for (const el of [...document.body.children]) {
      if (el === host || el.tagName === 'SCRIPT') continue
      changed.push([el, el.hasAttribute('inert'), el.getAttribute('aria-hidden')])
      el.setAttribute('inert', '')
      el.setAttribute('aria-hidden', 'true')
    }
    const onKey = (e) => {
      if (e.key === 'Tab') {
        const list = [...(formRef.current?.querySelectorAll(TRAP_FOCUSABLE) || [])]
        if (list.length) {
          const i = list.indexOf(document.activeElement)
          const next = e.shiftKey
            ? list[i <= 0 ? list.length - 1 : i - 1]
            : list[i < 0 || i >= list.length - 1 ? 0 : i + 1]
          e.preventDefault()
          next.focus()
        }
      }
      // Arka plandaki pencere / sayfa kısayolları (Esc ile kapanan pencere dahil) tetiklenmesin.
      e.stopPropagation()
    }
    host.addEventListener('keydown', onKey)
    // Odak katmandan kaçarsa (ör. pencere geri geldiğinde) içeri döner.
    const onFocusIn = (e) => {
      if (!host.contains(e.target)) (inputRef.current || formRef.current)?.focus?.()
    }
    document.addEventListener('focusin', onFocusIn)
    return () => {
      host.removeEventListener('keydown', onKey)
      document.removeEventListener('focusin', onFocusIn)
      for (const [el, wasInert, aria] of changed) {
        if (!wasInert) el.removeAttribute('inert')
        if (aria == null) el.removeAttribute('aria-hidden')
        else el.setAttribute('aria-hidden', aria)
      }
      host.remove()
      // Yeniden girişten sonra odak <body>'ye düşmesin: katmandan önceki öğeye döner.
      const back = lastFocus.current
      if (back && back !== document.body && back.isConnected && typeof back.focus === 'function') {
        back.focus()
      }
    }
  }, [host])

  useEffect(() => {
    ;(inputRef.current || formRef.current)?.focus()
  }, [proceed])

  const submit = async (event) => {
    event.preventDefault()
    if (!password || busy || lock.active || otherAccount || !reauthenticate) return
    setBusy(true)
    setFailed('')
    try {
      const res = await reauthenticate(password)
      if (res?.mustChangePassword && typeof res.proceed === 'function') {
        setPassword('')
        setBusy(false)
        setProceed(() => res.proceed)
      }
    } catch (err) {
      // Giriş ekranıyla aynı ayrım (pages/Login.jsx): kilit (429/423) geri sayım, pasif hesap,
      // kimlik hatası "parolanızı kontrol edin", ağ / sunucu hatası kendi iletisi.
      if (LOCKOUT_STATUSES.includes(err?.status)) {
        lock.start(err.retryAfter || 60)
        setFailed('')
      } else if (err?.code === 'ACCOUNT_INACTIVE') {
        setFailed(t('err.ACCOUNT_INACTIVE'))
      } else if (
        err?.message &&
        (err.status >= 500 || (err.status == null && typeof err === 'object' && 'code' in err))
      ) {
        // apiClient.toError: sunucu hatası ya da yanıt yok (ağ) — iletisi arayüz dilindedir.
        setFailed(err.message)
      } else {
        setFailed(t('session.locked.failed'))
      }
      setBusy(false)
    }
  }

  const continueToPasswordChange = () => {
    try {
      proceed()
    } catch (err) {
      setProceed(null)
      setFailed(err.message)
    }
  }

  const message = otherAccount
    ? 'session.locked.accountChanged'
    : proceed
      ? 'session.locked.mustChange.body'
      : hasDraft
        ? 'session.locked.body'
        : 'login.sessionIdle'

  if (!host) return null
  return createPortal(
    <div
      ref={raise}
      className="fixed inset-0 z-[2147483647] flex items-center justify-center overflow-y-auto bg-ui-surface p-4"
      data-testid="session-lock"
    >
      <form
        ref={formRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="session-lock-title"
        aria-describedby="session-lock-body"
        tabIndex={-1}
        onSubmit={submit}
        className="card relative z-10 w-full max-w-sm p-5 text-ui-text outline-none"
      >
        <h2 id="session-lock-title" className="text-base font-bold">
          {t(proceed ? 'session.locked.mustChange.title' : 'session.locked.title')}
        </h2>
        <p id="session-lock-body" className="mt-1 text-[13px] text-ui-text-2">
          {t(message)}
        </p>
        {!proceed && !otherAccount && (
          <>
            <p className="mt-3 text-[13px] text-ui-text-2">
              {t('session.locked.user')}:{' '}
              <span className="font-semibold text-ui-text">{username}</span>
            </p>
            <Field
              label={t('session.locked.password')}
              error={
                lock.active
                  ? `${t('login.lockout')} ${formatCountdown(lock.remaining)}`
                  : failed || null
              }
              className="mt-2"
            >
              <Input
                ref={inputRef}
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                data-testid="session-lock-password"
              />
            </Field>
          </>
        )}
        <div className="mt-4 flex flex-col gap-2">
          {proceed ? (
            <>
              <DraftCopy lastFocus={lastFocus} locked />
              <Button
                type="button"
                variant="ghost"
                onClick={continueToPasswordChange}
                data-testid="session-lock-change"
              >
                {t('session.locked.mustChange.go')}
              </Button>
            </>
          ) : (
            <>
              {!otherAccount && (
                <Button
                  type="submit"
                  variant="primary"
                  disabled={!password || busy || lock.active}
                  data-testid="session-lock-submit"
                >
                  {t('session.locked.submit')}
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                onClick={acknowledgeSessionEnd}
                data-testid="session-lock-leave"
              >
                {t('session.ended.go')}
              </Button>
            </>
          )}
        </div>
      </form>
    </div>,
    host,
  )
}
