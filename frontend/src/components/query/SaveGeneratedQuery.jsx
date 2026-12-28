import { useId, useLayoutEffect, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { createView } from '../../services/dataService.js'
import { notifyEntityViewsChanged } from '../../hooks/useEntityViews.js'
import Modal from '../common/Modal.jsx'
import { Button, Input } from '../ui/index.js'
import { windowTitle } from '../../utils/uiHeading.js'

export default function SaveGeneratedQuery({ projectId, navKey, viewerId, query, valid }) {
  const { t } = useLang()
  const formId = useId()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [saved, setSaved] = useState('')
  const pending = useRef(false)
  const active = useRef(false)
  useLayoutEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  const close = () => {
    if (pending.current) return
    setOpen(false)
    setName('')
    setError(null)
  }
  const save = async (event) => {
    event.preventDefault()
    if (!valid || !name.trim() || pending.current) return
    pending.current = true
    setBusy(true)
    setError(null)
    try {
      await createView(
        projectId,
        { navKey, name: name.trim(), scope: 'user', filters: { query } },
        { expectedActorId: viewerId },
      )
      if (!active.current) return
      notifyEntityViewsChanged(projectId, navKey)
      setSaved(query)
      setOpen(false)
      setName('')
    } catch (e) {
      if (active.current) setError(e)
    } finally {
      pending.current = false
      if (active.current) setBusy(false)
    }
  }
  return (
    <>
      <Button disabled={!valid} onClick={() => setOpen(true)}>
        {t('localAi.saveQuery')}
      </Button>
      {saved === query && (
        <p role="status" className="text-xs text-ui-ok">
          {t('localAi.querySaved')}
        </p>
      )}
      <Modal
        open={open}
        onClose={close}
        title={windowTitle(t('localAi.saveQuery'))}
        persistent
        footer={
          <Button
            type="submit"
            form={formId}
            variant="primary"
            disabled={!valid || !name.trim()}
            loading={busy}
          >
            {t('localAi.saveQuery')}
          </Button>
        }
      >
        <form id={formId} onSubmit={save} className="space-y-3">
          <label className="block text-sm font-semibold">
            {t('localAi.viewName')}
            <Input
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={80}
              disabled={busy}
            />
          </label>
          {error && (
            <p role="alert" className="text-sm text-ui-err">
              {t('localAi.saveError')}
            </p>
          )}
        </form>
      </Modal>
    </>
  )
}
