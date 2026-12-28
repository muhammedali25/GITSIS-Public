import { chainErrorText } from '../chainUtils.js'

// Tanınmayan sunucu yanıtlarında teknik metni, dosya yolunu veya yığın izini göstermeyiz.
export function importError(err, t, fallback = 'importUx.readError') {
  const message =
    err?.code === 'TAD_HIDDEN_CONTENT'
      ? t('transfer.tadHidden')
      : chainErrorText({ code: err?.code }, t, t(fallback))
  const ref = err?.requestId
  return typeof ref === 'string' && /^[a-z0-9_.-]{1,96}$/i.test(ref)
    ? message + ' · ' + t('importUx.request', { ref })
    : message
}
