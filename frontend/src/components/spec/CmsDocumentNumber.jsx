import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, Field, Input } from '../ui/index.js'
import { IntegrationPreview } from '../integrations/IntegrationPreview.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import * as api from '../../services/apiClient.js'

const ascii = (s) =>
  String(s || '')
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
const states = ['taken', 'available', 'requesting', 'pending', 'rejected', 'allocated']
const local = { enabled: false }
const codeErrors = {
  CMS_NUMBER_TAKEN: 'taken',
  CMS_NUMBER_FIXED: 'fixed',
  CMS_NUMBER_FORMAT: 'format',
  CMS_NOT_READY: 'config',
  CMS_UNAVAILABLE: 'error',
  CMS_ALLOCATION_REQUIRED: 'stale',
  CMS_FORBIDDEN: 'config',
}

export function useCmsNumber({ open, projectId, level, shortCode, doc }) {
  const { t } = useLang()
  const { currentUser } = useSafeAuth()
  const documentId = doc?.id
  const scope = JSON.stringify([projectId, currentUser?.id, documentId])
  const fixed = Boolean(doc?.cmsNumberAllocated)
  const initial = doc?.documentNumber || ''
  const [config, setConfig] = useState(null)
  const [edit, setEdit] = useState(null)
  const [response, setResponse] = useState(null)
  const [reload, setReload] = useState(0)
  const [recent, setRecent] = useState([])
  const sequence = useRef(0)
  const invalidate = useCallback(() => {
    sequence.current++
  }, [])
  const path =
    open && projectId && currentUser?.id && !fixed
      ? '/projects/' + encodeURIComponent(projectId) + '/cms/document-numbers'
      : null

  useEffect(() => setEdit(null), [scope, path])
  useEffect(() => {
    let active = true
    setResponse(null)
    setRecent([])
    setConfig(null)
    if (path) {
      Promise.resolve()
        .then(() => api.get(path))
        .then((data) => {
          if (typeof data?.enabled !== 'boolean') throw new Error()
          if (!active) return
          setConfig({ ...data, scope })
          setRecent(data.requests || [])
        })
        .catch(() => {
          if (active) setConfig({ scope, failed: true })
        })
    }
    return () => {
      active = false
      invalidate()
    }
  }, [scope, path, reload, invalidate])

  const settings = !path ? local : config?.scope === scope ? config : null
  const code = settings?.projectCode || ''
  const flexible = settings?.flexible === true
  const example = flexible ? 'LIB.01' : 'EH-' + (code || 'XXXX') + '-SGD'
  const short = ascii(shortCode)
  // CMS köprüsü: numara serbest biçimli; yalnız proje kodu biliniyorsa öneri olarak başa konur.
  const preferred =
    settings?.enabled && code && !doc
      ? 'EH-' +
        code +
        '-' +
        ((flexible ? /^[A-Z0-9]{2,10}$/ : /^[A-Z0-9]{3}$/).test(short) ? short : '')
      : initial
  const number = edit?.scope === scope ? edit.number : preferred
  const current = Boolean(doc && number === initial)
  const applies = !fixed && !current
  // A lower classification takes effect only after the document has been saved.
  const clearanceLevel = Math.max(Number(level) || 1, Number(doc?.clearanceLevel) || 1)
  const key = JSON.stringify([scope, number, clearanceLevel])
  const valid = flexible
    ? /^[A-Z0-9][A-Z0-9._-]{1,98}[A-Z0-9]$/.test(number)
    : /^EH-[A-Z0-9]{4}-[A-Z0-9]{3}$/.test(number) && number.slice(3, 7) === code
  const obstacle = fixed
    ? 'fixed'
    : !settings
      ? 'loading'
      : settings.failed
        ? 'error'
        : !settings.enabled
          ? 'local'
          : current
            ? 'original'
            : !flexible && !code
              ? 'project'
              : settings.ready !== true
                ? 'config'
                : clearanceLevel > settings.maxClearance
                  ? 'clearance'
                  : !valid
                    ? 'format'
                    : null
  const result = response?.key === key ? response : null
  const status = obstacle || result?.status || 'checking'
  const busy = ['checking', 'sending'].includes(status)
  const canSave =
    !applies ||
    status === 'local' ||
    (status === 'allocated' && Boolean(result?.requestId && result?.allocationId))

  const run = useCallback(
    async (action = 'check', suggest = false) => {
      if (!path || obstacle) return
      const serial = ++sequence.current
      setResponse({ key, status: action === 'request' ? 'sending' : 'checking' })
      try {
        const data = await api.post(path + '/' + action, {
          number,
          clearanceLevel,
          ...(documentId ? { documentId } : {}),
          ...(suggest ? { suggest: true } : {}),
        })
        if (serial !== sequence.current) return
        if (data?.number !== number || !states.includes(data.status)) throw new Error()
        setResponse({ ...data, key, suggest })
        if (data.requestId)
          setRecent((items) => [
            ...(data.status === 'rejected' ? [] : [data]),
            ...items.filter((i) => i.number !== number),
          ])
      } catch (err) {
        if (serial !== sequence.current) return
        setResponse({ key, status: codeErrors[err?.code] || 'error' })
      }
    },
    [path, key, obstacle, number, clearanceLevel, documentId],
  )

  useEffect(() => {
    if (!path || obstacle) return
    const timer = setTimeout(() => void run(), 450)
    return () => {
      clearTimeout(timer)
      invalidate()
    }
  }, [run, path, obstacle, invalidate])

  function change(value) {
    const next = settings?.enabled ? ascii(value).trim() : value
    if (next === number) {
      if (!busy) void run()
      return
    }
    invalidate()
    setEdit({ scope, number: next })
    setResponse(null)
  }

  function restore() {
    // Keep legacy spelling exactly, including accents and lower-case letters.
    invalidate()
    setEdit(null)
    setResponse(null)
  }

  return {
    t,
    number,
    fixed,
    code,
    flexible,
    example,
    typed: edit?.scope === scope,
    status,
    result,
    canSave,
    busy,
    initial,
    change,
    restore,
    run,
    recent,
    cms: settings?.enabled,
    preview: Boolean(path && settings?.enabled && settings.ready !== true),
    failed: settings?.failed,
    reload: () => setReload((n) => n + 1),
    error(err) {
      const key = codeErrors[err?.code]
      return key && t(`cms.${key}`) + (key === 'format' ? ' ' + example : '')
    },
    body:
      !applies || (!number.trim() && !doc)
        ? {}
        : {
            documentNumber: number.trim(),
            ...(status === 'allocated' ? { cmsRequestId: result.requestId } : {}),
          },
  }
}

/** CMS kapalıysa yalnız numara kutusu çizilir. Açıksa durum ve talep düğmeleri de görünür. */
export default function CmsDocumentNumber({ model, disabled, testId = 'new-doc-number', label }) {
  const { t, status, result, number, change, busy, run } = model
  const plain = status === 'local' || status === 'loading'
  const field = (
    <Field
      label={label || t(status === 'local' ? 'cms.numberOptional' : 'cms.label')}
      help={plain && t('spec.field.documentNumber.help')}
    >
      <Input
        value={number}
        onChange={(e) => change(e.target.value)}
        data-testid={testId}
        className="font-mono"
        placeholder={plain ? undefined : model.example}
        disabled={disabled || status === 'sending' || status === 'loading' || Boolean(model.failed)}
        readOnly={model.fixed}
        maxLength={model.cms ? (model.flexible ? 100 : 11) : 120}
        autoComplete="off"
      />
    </Field>
  )
  if (plain) return field

  const message = model.failed
    ? 'numberFailed'
    : status === 'format' && !number.trim()
      ? 'numberEmpty'
      : status
  const warning = [
    'error',
    'taken',
    'rejected',
    'config',
    'project',
    'clearance',
    'requesting',
    'stale',
  ].includes(status)
  const tone = warning
    ? 'text-ui-err'
    : status === 'allocated'
      ? 'font-semibold text-ui-text'
      : 'text-ui-text-2'
  const canSuggest = ['available', 'taken', 'rejected'].includes(status)
  return (
    <div className="space-y-2 rounded-lg border border-ui-line p-3">
      {field}
      <div
        role="status"
        aria-live="polite"
        className={'space-y-1 text-xs [overflow-wrap:anywhere] ' + tone}
      >
        <p>
          {t(`cms.${message}`)} {message === 'format' && <strong>{model.example}</strong>}
        </p>
        {result?.requestId && (
          <p>
            {t('cms.receipt')} · {result.requestId}
          </p>
        )}
        {result?.allocationId && (
          <p>
            {t('cms.issued')} · {result.allocationId}
          </p>
        )}
        {result?.suggest && !result.suggestions?.length && <p>{t('cms.none')}</p>}
      </div>
      {model.preview && (
        <IntegrationPreview
          title="CMS"
          hint={t('cms.numberPreview')}
          actions={[t('cms.check'), t('cms.suggest'), t('cms.request')]}
          testId="cms-number-beta"
        />
      )}
      <div className="flex flex-wrap gap-2">
        {['available', 'requesting'].includes(status) && (
          <Button
            type="button"
            size="sm"
            variant="primary"
            disabled={disabled}
            onClick={() => void run('request')}
          >
            {t(status === 'available' ? 'cms.request' : 'cms.retry')}
          </Button>
        )}
        {canSuggest && (
          <Button
            type="button"
            size="sm"
            disabled={disabled}
            onClick={() => void run('check', true)}
          >
            {t('cms.suggest')}
          </Button>
        )}
        {['error', 'pending', 'allocated', 'stale'].includes(status) && (
          <Button
            type="button"
            size="sm"
            disabled={disabled}
            onClick={() => (model.failed ? model.reload() : void run())}
          >
            {t(model.failed ? 'cms.reloadSettings' : 'cms.recheck')}
          </Button>
        )}
        {model.initial && number !== model.initial && (
          <Button type="button" size="sm" disabled={disabled || busy} onClick={model.restore}>
            {t('cms.restore')}
          </Button>
        )}
      </div>
      {Boolean(result?.suggestions?.length) && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-ui-text-2">{t('cms.suggestions')}</span>
          {result.suggestions.map((n) => (
            <Button
              key={n}
              type="button"
              size="sm"
              disabled={disabled || busy}
              onClick={() => change(n)}
            >
              {n}
            </Button>
          ))}
        </div>
      )}
      {model.cms && !model.preview && model.recent.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs font-semibold">
            {t('cms.mine')} ({model.recent.length})
          </summary>
          <div className="mt-2 flex max-h-36 flex-wrap gap-2 overflow-auto">
            {model.recent.map((r) => (
              <Button
                type="button"
                size="sm"
                key={r.requestId}
                disabled={disabled || status === 'sending'}
                onClick={() => change(r.number)}
              >
                {r.number}
              </Button>
            ))}
          </div>
        </details>
      )}
    </div>
  )
}
