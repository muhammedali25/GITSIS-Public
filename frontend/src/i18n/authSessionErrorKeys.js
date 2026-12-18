// K10: kimlik / oturum uçlarının makine kodları. Sunucu iletisi korunur; bilinen kod arayüz diline çevrilir.
const rows = [
  [
    'AUTHENTICATION_REQUIRED',
    'Kimlik doğrulaması gereklidir. Yeniden giriş yapın.',
    'Authentication is required. Sign in again.',
  ],
  [
    'REFRESH_TOKEN_INVALID',
    'Oturum yenilenemedi. Yeniden giriş yapın.',
    'The session could not be renewed. Sign in again.',
  ],
  [
    'SYSTEM_PM_REQUIRED',
    'Bu işlemi yalnızca Proje Yürütücüsü rolü yapabilir.',
    'Only the Project Manager role can do this.',
  ],
  ['ADMIN_REQUIRED', 'Bu işlemi yalnızca Admin yapabilir.', 'Only an Admin can do this.'],
  // T2-D / K10 kalanı.
  [
    'ACCOUNT_INACTIVE',
    'Bu hesap devre dışı bırakılmış. Yöneticinize başvurun.',
    'This account has been deactivated. Contact your administrator.',
  ],
  [
    'RATE_LIMITED',
    'Çok fazla deneme yapıldı. Birkaç dakika sonra yeniden deneyin.',
    'Too many attempts. Try again in a few minutes.',
  ],
  [
    'CSRF_HEADER_REQUIRED',
    'Oturum isteği doğrulanamadı. Sayfayı yenileyip yeniden deneyin.',
    'The session request could not be verified. Reload the page and try again.',
  ],
]

// Açılışta çerezle sessiz oturum yenileme sırasında gösterilen durum satırı.
export const AUTH_SESSION_UI_STRINGS = {
  tr: { 'auth.session.restoring': 'Oturum yenileniyor…' },
  en: { 'auth.session.restoring': 'Restoring your session…' },
}

export const AUTH_SESSION_ERROR_KEYS = Object.fromEntries(
  rows.map(([code]) => [code, `err.${code}`]),
)

export const AUTH_SESSION_ERROR_STRINGS = {
  tr: Object.fromEntries(rows.map(([code, tr]) => [AUTH_SESSION_ERROR_KEYS[code], tr])),
  en: Object.fromEntries(rows.map(([code, , en]) => [AUTH_SESSION_ERROR_KEYS[code], en])),
}
