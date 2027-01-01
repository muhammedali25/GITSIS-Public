import { useEffect, useId, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { IconLock } from '../common/Icons.jsx'
import Modal from '../common/Modal.jsx'
import { Badge, Button, Field } from '../ui/index.js'

const MAX_REASON = 500

function AccessDialog({ project, refreshing, requestAccess, onClose }) {
  const { lang, t } = useLang()
  const en = lang === 'en'
  const formId = useId()
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const statusRef = useRef(null)
  const pending = project.status === 'pending'
  const rejected = project.status === 'rejected'
  const canRequest = !project.archived && (project.status === null || rejected)
  const disabled = refreshing || saving || reason.length > MAX_REASON

  useEffect(() => {
    // The submit button disappears when the request becomes pending.
    if (!canRequest) statusRef.current?.focus()
  }, [canRequest])

  const submit = async (event) => {
    event.preventDefault()
    if (!canRequest || disabled) return
    setSaving(true)
    setFailed(false)
    try {
      await requestAccess(project.id, reason.trim())
      setReason('')
    } catch {
      setFailed(true)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      persistent={canRequest}
      maxWidth="max-w-md"
      title={en ? 'Project access' : canRequest ? 'Erişim yetkisi talep et' : 'Proje erişimi'}
      subtitle={project.name}
      onClose={saving ? undefined : onClose}
      footer={
        <>
          {canRequest && (
            <Button
              type="submit"
              form={formId}
              variant="primary"
              loading={saving}
              disabled={disabled}
            >
              {rejected
                ? en
                  ? 'Request again'
                  : 'Yeniden talep et'
                : en
                  ? 'Send request'
                  : 'Talebi gönder'}
            </Button>
          )}
          <Button onClick={onClose} disabled={saving}>
            {canRequest ? t('common.cancel') : t('common.close')}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm text-ui-text">
        <div ref={statusRef} role="status" tabIndex={-1} className="space-y-2">
          {canRequest && !rejected && (
            <p>
              {en
                ? 'You can open this project once your request is approved.'
                : 'Talebiniz onaylandığında bu projeyi açabilirsiniz.'}
            </p>
          )}
          {project.archived && (
            <p>
              {en
                ? 'This project is archived. Access requests are closed.'
                : 'Bu proje arşivde. Erişim taleplerine kapalı.'}
            </p>
          )}
          {pending && (
            <p>
              {en
                ? 'Your request is pending approval. This list updates automatically.'
                : 'Talebiniz onay bekliyor. Proje listesi otomatik güncellenir.'}
            </p>
          )}
          {rejected && (
            <>
              <p>{en ? 'Your previous request was rejected.' : 'Önceki talebiniz reddedildi.'}</p>
              {project.decisionNote && (
                <blockquote className="whitespace-pre-wrap break-words border-l-2 border-ui-line pl-3 text-ui-text-2">
                  {project.decisionNote}
                </blockquote>
              )}
            </>
          )}
        </div>
        {canRequest && (
          <form id={formId} onSubmit={submit} className="space-y-3">
            <Field
              label={en ? 'Reason for access (optional)' : 'Erişim gerekçesi (isteğe bağlı)'}
              help={`${reason.length} / ${MAX_REASON}`}
            >
              <textarea
                className="input w-full resize-y"
                rows={4}
                maxLength={MAX_REASON}
                value={reason}
                disabled={saving}
                onChange={(event) => setReason(event.target.value)}
              />
            </Field>
            {failed && (
              <p role="alert" className="text-ui-err">
                {en
                  ? 'Could not send your request. Refresh the project list and try again.'
                  : 'Talebiniz gönderilemedi. Proje listesini yenileyip yeniden deneyin.'}
              </p>
            )}
          </form>
        )}
      </div>
    </Modal>
  )
}

export default function ProjectAccessCards({ projects, refreshing, requestAccess }) {
  const { lang, t } = useLang()
  const en = lang === 'en'
  const [selectedId, setSelectedId] = useState(null)
  const selected = projects.find((project) => project.id === selectedId)
  useEffect(() => {
    if (!selected) setSelectedId(null)
  }, [selected])

  if (!projects.length) return null
  return (
    <section aria-labelledby="project-access-title" className="space-y-3 pt-3">
      <h2 id="project-access-title" className="px-4 text-[13px] font-semibold text-ui-text-2">
        {en ? 'Projects requiring access' : 'Erişim gereken projeler'}
      </h2>
      <div className="gx-project-grid">
        {projects.map((project) => (
          <button
            key={project.id}
            type="button"
            aria-haspopup="dialog"
            onClick={() => setSelectedId(project.id)}
            className="card gx-project-card ui-focus"
          >
            <span className="flex min-h-8 items-start gap-2">
              <span className="min-w-0 flex-1 py-1.5 text-[15px] font-semibold leading-5 text-ui-text [overflow-wrap:anywhere]">
                {project.name}
              </span>
              {project.archived && (
                <span className="flex h-8 items-center">
                  <Badge>{t('adp.archive.tag')}</Badge>
                </span>
              )}
              <span className="flex h-8 w-4 shrink-0 items-center justify-center text-ui-text-3">
                <IconLock size={16} aria-hidden="true" />
              </span>
            </span>
            {project.status === 'pending' ? (
              <span className="mt-auto text-xs leading-4 text-ui-text-2">
                {en ? 'Pending approval' : 'Onay bekliyor'}
              </span>
            ) : project.status === 'rejected' ? (
              <span className="mt-auto text-xs leading-4 text-ui-err">
                {en ? 'Request rejected' : 'Talep reddedildi'}
              </span>
            ) : (
              !project.archived && (
                <span className="mt-auto text-xs font-semibold leading-4 text-ui-accent">
                  {en ? 'Request access' : 'Erişim yetkisi talep et'}
                </span>
              )
            )}
          </button>
        ))}
      </div>
      {selected && (
        <AccessDialog
          key={selected.id}
          project={selected}
          refreshing={refreshing}
          requestAccess={requestAccess}
          onClose={() => setSelectedId(null)}
        />
      )}
    </section>
  )
}
