import { useEffect, useId, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { askQuestion } from '../../services/localAiService.js'
import { aiErrorKey } from '../../services/aiEngineService.js'
import Modal from '../common/Modal.jsx'
import { Button } from '../ui/index.js'
import useQuestionAvailability, {
  OPEN_QUESTION_EVENT,
  registerQueryQuestion,
} from './useQuestionAvailability.js'
import { windowTitle } from '../../utils/uiHeading.js'

const QUESTION_LIMIT = 2000

export default function QueryQuestion({ projectId, entity, navKey, viewerId, enabled, onUse }) {
  const { t, lang } = useLang()
  const privacyId = useId()
  const formId = useId()
  const available = useQuestionAvailability(projectId, entity, viewerId, enabled)
  const [open, setOpen] = useState(false)
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const request = useRef(null)
  const close = () => {
    request.current?.abort()
    request.current = null
    setOpen(false)
    setBusy(false)
    setQuestion('')
    setResult(null)
    setError(null)
  }
  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => {
    if (!available) return
    const onOpen = (event) => {
      const target = event.detail
      if (target?.projectId === projectId && target.entity === entity && target.navKey === navKey)
        setOpen(true)
    }
    window.addEventListener(OPEN_QUESTION_EVENT, onOpen)
    const unregister = registerQueryQuestion({ projectId, entity, navKey })
    return () => {
      window.removeEventListener(OPEN_QUESTION_EVENT, onOpen)
      unregister()
    }
  }, [available, projectId, entity, navKey])

  if (!available) return null

  const run = async (event) => {
    event.preventDefault()
    if (!question.trim() || request.current) return
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setResult(null)
    setError(null)
    try {
      const answer = await askQuestion(
        projectId,
        { entity, question: question.trim(), lang },
        controller.signal,
        viewerId,
      )
      if (!controller.signal.aborted) setResult(answer)
    } catch (e) {
      if (!controller.signal.aborted) setError(e)
    } finally {
      if (request.current === controller) {
        request.current = null
        setBusy(false)
      }
    }
  }
  const q = result?.query?.text
  return (
    <>
      <Button onClick={() => setOpen(true)} data-testid="query-question-open">
        {t('localAi.ask')}
      </Button>
      <Modal
        open={open}
        title={windowTitle(t('localAi.ask'))}
        onClose={close}
        persistent
        footer={
          <>
            <Button
              type="submit"
              form={formId}
              variant="primary"
              loading={busy}
              disabled={!question.trim()}
            >
              {t('localAi.translateQuestion')}
            </Button>
            {q && (
              <Button
                onClick={() => {
                  close()
                  onUse(q)
                }}
              >
                {t('localAi.useQuery')}
              </Button>
            )}
          </>
        }
      >
        <form id={formId} onSubmit={run} className="space-y-3">
          <label className="block text-sm font-semibold">
            {t('localAi.question')}
            <textarea
              aria-describedby={privacyId}
              value={question}
              onChange={(event) => {
                setQuestion(event.target.value)
                setResult(null)
                setError(null)
              }}
              rows={3}
              maxLength={QUESTION_LIMIT}
              disabled={busy}
              className="ui-focus mt-1 w-full rounded-md border border-ui-field bg-ui-surface px-2 py-1.5 text-sm font-normal"
            />
          </label>
          <p id={privacyId} className="text-xs text-ui-text-2">
            {t('localAi.questionPrivacy')}
          </p>
          {error && (
            <p role="alert" className="text-sm text-ui-err">
              {error.code === 'AI_CLEARANCE'
                ? t('localAi.questionBlocked')
                : error.code === 'AI_QUERY_INVALID'
                  ? t('localAi.invalidQuery')
                  : t(aiErrorKey(error) || 'localAi.requestError')}
            </p>
          )}
          {q && (
            <div className="space-y-2 rounded-md border border-ui-line bg-ui-surface-2 p-2">
              <p className="text-xs font-semibold">{t('localAi.generatedQuery')}</p>
              <code
                className="block [overflow-wrap:anywhere] text-sm"
                data-testid="query-question-result"
              >
                {q}
              </code>
              <p className="text-xs text-ui-text-2">
                {t('localAi.previewCount', { total: result.total })}
              </p>
            </div>
          )}
        </form>
      </Modal>
    </>
  )
}
