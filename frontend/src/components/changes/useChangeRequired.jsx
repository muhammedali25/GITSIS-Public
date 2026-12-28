// ============================================================================
//  useChangeRequired.jsx — `409 CHANGE_REQUEST_REQUIRED` (12 §5.7): imzalı bir belge baseline'ındaki
//  öğeyi talepsiz değiştirmek reddedilir. `guard(run, initial)` çağrıyı çalıştırır; bu hata gelirse
//  bir pencere açar (talep seç ya da yeni talep aç), seçimle AYNI çağrıyı yeniden dener. Vazgeçilirse
//  özgün hata fırlatılır. Pencere `dialog` olarak çizilir.
// ============================================================================
import { useCallback, useRef, useState } from 'react'
import { useInRouterContext, useNavigate } from 'react-router-dom'
import Modal from '../common/Modal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button } from '../ui/index.js'
import ChangeLinkField, { NO_CR } from './ChangeLinkField.jsx'
import { projectPath } from '../../utils/routes.js'

/** "Yeni talep aç": talep sayfasına öğe seçili gider. `onGo` false dönerse gidilmez. */
export function RaiseButton({ projectId, entityType, entityId, onGo }) {
  const { t } = useLang()
  const navigate = useNavigate()
  return (
    <Button
      onClick={async () => {
        if ((await onGo()) === false) return
        const q = new URLSearchParams({ new: '1', targetType: entityType, targetId: entityId })
        navigate(`${projectPath(projectId, 'change-requests')}?${q.toString()}`)
      }}
      data-testid="cr-required-raise"
    >
      {t('ct.required.raise')}
    </Button>
  )
}

export default function useChangeRequired({ projectId, entityType, entityId, bulk = false }) {
  const { t } = useLang()
  const inRouter = useInRouterContext()
  const [state, setState] = useState(null) // { err }
  const [value, setValue] = useState(NO_CR)
  const resolver = useRef(null)

  const ask = useCallback(
    (err) =>
      new Promise((resolve) => {
        resolver.current = resolve
        setValue(NO_CR)
        setState({ err })
      }),
    [],
  )
  const finish = (result) => {
    const r = resolver.current
    resolver.current = null
    setState(null)
    r?.(result)
  }

  const guard = useCallback(
    async (run, initial = NO_CR) => {
      let body = initial
      for (;;) {
        try {
          return await run(body)
        } catch (err) {
          if (err?.code !== 'CHANGE_REQUEST_REQUIRED') throw err
          const picked = await ask(err)
          if (!picked) throw err
          body = picked
        }
      }
    },
    [ask],
  )

  const dialog = (
    <Modal
      persistent
      open={Boolean(state)}
      onClose={() => finish(null)}
      title={t('ct.required.title')}
      maxWidth="max-w-md"
      footer={
        <>
          <Button
            variant="primary"
            disabled={!value.changeRequestId}
            onClick={() => finish(value)}
            data-testid="cr-required-retry"
          >
            {t('ct.required.retry')}
          </Button>
          {inRouter && entityId && (
            <RaiseButton
              projectId={projectId}
              entityType={entityType}
              entityId={entityId}
              onGo={() => finish(null)}
            />
          )}
          <Button onClick={() => finish(null)} data-testid="cr-required-cancel">
            {t('form.cancel')}
          </Button>
        </>
      }
    >
      <div className="space-y-3" data-testid="cr-required-dialog">
        <p className="text-sm text-ui-text">
          {t('ct.required.body', { n: state?.err?.data?.signedBaselines ?? 1 })}
        </p>
        <ChangeLinkField
          required
          projectId={projectId}
          entityType={entityType}
          entityId={entityId}
          bulk={bulk}
          value={value}
          onChange={setValue}
        />
      </div>
    </Modal>
  )
  return { guard, dialog }
}
