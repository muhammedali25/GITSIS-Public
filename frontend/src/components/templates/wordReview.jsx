import { createRoot } from 'react-dom/client'
import Modal from '../common/Modal.jsx'
import { readProfile } from '../../services/sessionStore.js'
import { saveBlob } from '../../utils/download.js'
import { emitNotice } from '../../utils/notify.js'

// Menü ve seçenek penceresi aynı raporu açar. Dosya yalnız açık seçimle kaydedilir.
export async function reviewWord({ losses, filename, blob }, t) {
  if (losses && !Object.keys(losses).length) return true
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  const actor = readProfile()?.id
  const events = [
    'gitsis:auth-expired',
    'gitsis:permissions-changed',
    'gitsis:project-access-denied',
    'pagehide',
  ]
  let cancel
  const name = /^(EKSIK|INCOMPLETE)_/.test(filename) ? filename : `REVIEW_${filename}`
  try {
    const download = await new Promise((resolve) => {
      cancel = () => resolve(false)
      for (const event of events) window.addEventListener(event, cancel)
      root.render(
        <Modal
          open
          persistent
          title={t(losses ? 'wordReview.title' : 'wordReview.unknown')}
          onClose={cancel}
          footer={
            <>
              <button type="button" className="btn-primary" onClick={() => resolve(true)}>
                {t('wordReview.save')}
              </button>
              <button type="button" className="btn-secondary" onClick={cancel}>
                {t('form.cancel')}
              </button>
            </>
          }
        >
          <p className="break-all text-sm font-semibold">{name}</p>
          {losses && (
            <ul className="my-3 space-y-1 text-sm">
              {Object.entries(losses).map(([key, count]) => (
                <li key={key} className="flex justify-between gap-3">
                  <span>{t(`wordReview.${key}`)}</span>
                  <strong>{count}</strong>
                </li>
              ))}
            </ul>
          )}
          <p role="alert" className="mt-3 text-sm text-ui-err">
            {t('wordReview.action')}
          </p>
        </Modal>,
      )
    })
    if (download && readProfile()?.id === actor) {
      saveBlob(blob, name)
      emitNotice('wordReview.saved', 'info')
    }
    return false
  } finally {
    for (const event of events) window.removeEventListener(event, cancel)
    root.unmount()
    host.remove()
  }
}
