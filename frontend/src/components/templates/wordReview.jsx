import { createRoot } from 'react-dom/client'
import Modal from '../common/Modal.jsx'
import { readProfile } from '../../services/sessionStore.js'
import { saveBlob } from '../../utils/download.js'
import { emitNotice } from '../../utils/notify.js'
import { exportedTemplateLabel, exportedVersion } from './exportTemplate.js'

// Counts alone cannot identify a source item or a participant. Only link to
// controls that are actually available in the current export options.
function repairAction(losses, review) {
  if (!review || !losses) return null
  const { profile, en } = review
  if (profile && losses.columns)
    return { key: 'columns', label: en ? 'Go to missing columns' : 'Eksik sütunlara git' }
  if (profile && losses.layout)
    return { key: 'layout', label: en ? 'Go to layout' : 'Yerleşime git' }
  if (losses.fields)
    return { key: 'template', label: en ? 'Go to template selection' : 'Şablon seçimine git' }
  return null
}

// Menü ve seçenek penceresi aynı raporu açar. Dosya yalnız açık seçimle kaydedilir.
export async function reviewWord(file, t, signal, review) {
  const { losses, filename, blob } = file
  if (signal?.aborted) return false
  if (losses && !Object.keys(losses).length) return true
  const repair = repairAction(losses, review)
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
    const choice = await new Promise((resolve) => {
      cancel = () => resolve(false)
      signal?.addEventListener('abort', cancel)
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
              {repair && (
                <button type="button" className="btn-secondary" onClick={() => resolve(repair.key)}>
                  {repair.label}
                </button>
              )}
              <button type="button" className="btn-secondary" onClick={cancel}>
                {t('form.cancel')}
              </button>
            </>
          }
        >
          <p className="break-all text-sm font-semibold">{name}</p>
          {exportedVersion(file) && <p className="text-sm">{exportedTemplateLabel(file, t)}</p>}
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
    if (signal?.aborted || readProfile()?.id !== actor) return false
    if (choice === true) {
      saveBlob(blob, name)
      emitNotice('wordReview.saved', 'info')
    } else if (repair && choice === repair.key) {
      review.go(repair.key)
    }
    return false
  } finally {
    signal?.removeEventListener('abort', cancel)
    for (const event of events) window.removeEventListener(event, cancel)
    root.unmount()
    host.remove()
  }
}
