// ============================================================================
//  notify.js — Genel bildirim (toast) olayı. Servis katmanı (apiClient) i18n
//  bilmez; `key` ile i18n anahtarı gönderir, <ToastHost/> çevirip gösterir.
// ============================================================================
export const NOTICE_EVENT = 'gitsis:notice'
export const NOTICE_DISMISS_EVENT = 'gitsis:notice-dismiss'
// apiClient basarisiz her istek icin yayar: { requestId, status, code }.
export const API_ERROR_EVENT = 'gitsis:api-error'

// kind: 'error' | 'warning' | 'success' | 'info'; params: i18n {placeholder} degerleri.
// Onay işareti (✓) yalnız onay/kaydetme tarzı bildirimlerde: anahtar bu desene uyarsa ya da
// `opts.check` true ise gösterilir; `opts.check === false` her zaman kapatır.
// `opts.action`: { labelKey, onClick } verilirse iletinin altında tek bağlantı çizilir (ör. Geri al).
// Sahibi olan bildirim: `opts.id` aynı bildirimi yeniler ve `dismissNotice(id)` ile kaldırılır;
// `opts.persistent` süreyle kapanmaz; `opts.onClose` kapat düğmesine basılınca çağrılır;
// `opts.onHold(true|false)` üstünde durma/odak başlayıp bitince çağrılır (sahibin kendi süresi için).
// `opts.countdown`: { get, subscribe, total } sahibin kalan saniyesi; bildirim sayacı ve çubuğu çizer.
const CHECK_KEY = /(^|\.)(saved|approved|created)$|^ap\./
// Hesap kilidi (oturum yenileme 423): kilit süresince her isteğin aynı hata bildirimi bastırılır;
// kullanıcı tek bir açıklayıcı bildirim görür (apiClient.doRefresh).
let muted = { until: 0, texts: [] }
export function muteLockedNotices(texts, until) {
  muted = { until, texts: texts.filter(Boolean) }
}
const isMuted = (kind, params) =>
  kind === 'error' &&
  Date.now() < muted.until &&
  (params?.code === 'account_locked' || muted.texts.includes(params?.text))
export function emitNotice(key, kind = 'error', params = undefined, opts = undefined) {
  if (isMuted(kind, params)) return
  const check = opts?.check ?? CHECK_KEY.test(String(key))
  const detail = { key, kind, params, check }
  if (opts?.action) detail.action = opts.action
  for (const name of ['id', 'persistent', 'onClose', 'onHold', 'countdown', 'icon'])
    if (opts?.[name]) detail[name] = opts[name]
  window.dispatchEvent(new CustomEvent(NOTICE_EVENT, { detail }))
}

export function dismissNotice(id) {
  window.dispatchEvent(new CustomEvent(NOTICE_DISMISS_EVENT, { detail: { id } }))
}

/**
 * Bir API hatasini toast olarak gosterir: bilinen kod -> cevrilmis mesaj; aksi
 * halde sunucu mesaji. (Istek kimligi `ErrorIdHost` ile ayri gosterilir.)
 */
export function emitApiError(err, fallback = '') {
  emitNotice('toast.raw', 'error', {
    text: err?.message || fallback,
    code: err?.code || undefined,
  })
}
