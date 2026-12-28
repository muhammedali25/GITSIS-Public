// ============================================================================
//  ForgotPassword.jsx — Madde 38: giriş ekranında "Şifremi unuttum".
//  • İstek formu: yalnız kullanıcı adı. Yanıt HER ZAMAN aynıdır (hesap var/yok,
//    kurumsal hesap, hız sınırı — hiçbiri belli edilmez); ağ hatası dışında sunucu
//    metni gösterilmez, sabit çeviri gösterilir.
//  • Bağlantı formu: e-postadaki `#reset-token=…` parçasıyla açılır; belirteç URL'den
//    hemen silinir (geçmişte / ekran görüntüsünde kalmasın).
// ============================================================================
import { useId, useRef, useState } from 'react'
import { useLang } from '../context/LanguageContext.jsx'
import { requestPasswordReset, completePasswordReset, plusErrorText } from './adminPlusService.js'
import { AdminNote } from './AdminParts.jsx'
import { Button, Input as Control } from '../components/ui/index.js'

const TOKEN_RE = /^#reset-token=([A-Za-z0-9_-]{40,64})$/

/** Adres çubuğundaki sıfırlama belirtecini okur (yoksa null). */
export function readResetToken() {
  if (typeof window === 'undefined') return null
  const m = TOKEN_RE.exec(window.location.hash || '')
  return m ? m[1] : null
}

function clearHash() {
  try {
    window.history.replaceState(null, '', window.location.pathname + window.location.search)
  } catch {
    window.location.hash = ''
  }
}

function Input({ label, ...rest }) {
  const id = useId()
  return (
    <div>
      <label className="mb-1 block text-xs font-semibold text-ui-text-2" htmlFor={id}>
        {label}
      </label>
      <Control id={id} className="!h-10" required {...rest} />
    </div>
  )
}

const Title = ({ title, intro }) => (
  <div className="space-y-1">
    <h2 className="text-[15px] font-semibold text-ui-text">{title}</h2>
    <p className="text-[13px] text-ui-text-2">{intro}</p>
  </div>
)

export function ForgotPassword({ onBack }) {
  const { t } = useLang()
  const [username, setUsername] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e) => {
    e.preventDefault()
    if (!username.trim()) return
    setBusy(true)
    setError('')
    try {
      await requestPasswordReset(username.trim())
      setSent(true)
    } catch (err) {
      // Yalnız erişim sorunu: hesapla ilgili hiçbir şey söylenmez.
      setError(err?.status ? t('adp.forgot.sent') : t('adp.forgot.network'))
      if (err?.status) setSent(true)
    } finally {
      setBusy(false)
    }
  }

  if (sent)
    return (
      <div className="space-y-4" data-testid="forgot-sent">
        <AdminNote tone="ok" inline role="status">
          {t('adp.forgot.sent')}
        </AdminNote>
        <Button size="lg" className="w-full" onClick={onBack}>
          {t('adp.forgot.back')}
        </Button>
      </div>
    )

  return (
    <form onSubmit={submit} className="space-y-4" data-testid="forgot-form">
      <Title title={t('adp.forgot.title')} intro={t('adp.forgot.intro')} />
      {error && (
        <AdminNote tone="err" inline role="alert">
          {error}
        </AdminNote>
      )}
      <Input
        label={t('login.username')}
        type="text"
        value={username}
        onChange={(e) => setUsername(e.target.value)}
        autoComplete="username"
        maxLength={128}
        autoFocus
      />
      <Button type="submit" variant="primary" size="lg" disabled={busy} className="w-full">
        {busy ? t('adp.forgot.sending') : t('adp.forgot.submit')}
      </Button>
      <Button variant="ghost" className="w-full" onClick={onBack}>
        {t('adp.forgot.back')}
      </Button>
    </form>
  )
}

export function ResetWithToken({ onDone }) {
  const { t } = useLang()
  // Belirteç bir kez okunur, adres çubuğundan hemen silinir.
  const token = useRef(null)
  if (token.current === null) {
    token.current = readResetToken() || ''
    if (token.current) clearHash()
  }
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    if (pw !== pw2) return setError(t('adp.reset.mismatch'))
    setBusy(true)
    setError('')
    try {
      await completePasswordReset(token.current, pw)
      setDone(true)
    } catch (err) {
      setError(plusErrorText(err, t, t('adp.reset.failed')))
    } finally {
      setBusy(false)
    }
  }

  if (done)
    return (
      <div className="space-y-4" data-testid="reset-done">
        <AdminNote tone="ok" inline role="status">
          {t('adp.reset.done')}
        </AdminNote>
        <Button variant="primary" size="lg" className="w-full" onClick={onDone}>
          {t('adp.reset.toLogin')}
        </Button>
      </div>
    )

  return (
    <form onSubmit={submit} className="space-y-4" data-testid="reset-form">
      <Title title={t('adp.reset.title')} intro={t('adp.reset.intro')} />
      {error && (
        <AdminNote tone="err" inline role="alert">
          {error}
        </AdminNote>
      )}
      <Input
        label={t('adp.reset.new')}
        type="password"
        value={pw}
        onChange={(e) => setPw(e.target.value)}
        autoComplete="new-password"
        autoFocus
      />
      <Input
        label={t('adp.reset.repeat')}
        type="password"
        value={pw2}
        onChange={(e) => setPw2(e.target.value)}
        autoComplete="new-password"
      />
      <Button type="submit" variant="primary" size="lg" disabled={busy} className="w-full">
        {busy ? t('adp.reset.saving') : t('adp.reset.submit')}
      </Button>
      <Button variant="ghost" className="w-full" onClick={onDone}>
        {t('adp.forgot.back')}
      </Button>
    </form>
  )
}
