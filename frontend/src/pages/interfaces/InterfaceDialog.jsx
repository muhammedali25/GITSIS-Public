import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLang } from '../../context/LanguageContext.jsx'
import Modal from '../../components/common/Modal.jsx'
import { IconAlert, IconCheck, IconTrash } from '../../components/common/Icons.jsx'
import { Button } from '../../components/ui/index.js'
import * as api from '../../services/apiClient.js'
import { projectPath, specDocumentPath } from '../../utils/routes.js'
import { plainErrorText } from '../../utils/errors.js'
import InterfaceForm from './InterfaceForm.jsx'
import InterfaceSignal, { useDetailSignal } from './InterfaceSignal.jsx'
import { linkedOptions, suggestCode, TECHNICAL, validate, valuesOf } from './interfaceModel.js'
import { windowTitle } from '../../utils/uiHeading.js'

function Details({ row, projectId, options, deleting }) {
  const { t } = useLang()
  const review = row.needsReview && !deleting
  const signal = useDetailSignal(row, deleting)
  const itemPath = (page, id) => projectPath(projectId, page) + '?item=' + encodeURIComponent(id)
  const linkStyle =
    'ui-focus rounded text-ui-accent-soft-fg underline decoration-current/40 underline-offset-2 hover:decoration-current'
  return (
    <div ref={signal} className="space-y-4 text-[13px] text-ui-text [overflow-wrap:anywhere]">
      {(deleting || review) && (
        <p
          className={
            'flex items-start gap-2 rounded-lg p-3 ' +
            (deleting ? 'bg-ui-err-bg text-ui-err' : 'bg-ui-warn-bg text-ui-warn')
          }
        >
          <IconAlert size={16} className="mt-0.5 shrink-0" />
          {t(deleting ? 'ifm.deleteWarning' : 'ifm.reviewHelp')}
        </p>
      )}
      <dl className="relative grid grid-cols-2 gap-9">
        {['sourceId', 'targetId'].map((key) => (
          <div key={key}>
            <dt className="text-xs text-ui-text-3">{t('ifm.' + key)}</dt>
            <dd className="font-semibold">
              <Link
                data-ifm-impact={options.components.has(row[key]) ? '' : undefined}
                to={itemPath('product-tree', row[key])}
                className={linkStyle}
              >
                {options.components.get(row[key])}
              </Link>
              {!deleting && key === 'sourceId' && (
                <span className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2">
                  <InterfaceSignal kind={row.kind} />
                </span>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {!deleting && (
        <dl className="grid grid-cols-2 gap-3 rounded-lg bg-ui-surface-2 p-3 sm:grid-cols-3">
          {['kind', ...TECHNICAL].map((key) => (
            <div key={key}>
              <dt className="text-xs text-ui-text-3">{t('ifm.' + key)}</dt>
              <dd className="font-medium">
                {key === 'kind' ? t('ifm.' + row.kind) : row[key] || '—'}
              </dd>
            </div>
          ))}
          {row.description && (
            <div className="col-span-full">
              <dt className="text-xs text-ui-text-3">{t('ifm.description')}</dt>
              <dd className="whitespace-pre-wrap">{row.description}</dd>
            </div>
          )}
        </dl>
      )}
      <section className="space-y-2">
        <h3 className="font-semibold">{t(review ? 'ifm.affected' : 'ifm.links')}</h3>
        {options.groups.map((group) => {
          const ids = linkedOptions(row, group, review)
          const current = new Set(row[group.field])
          return (
            <div
              key={group.field}
              className="grid gap-1 border-t border-ui-line pt-2 sm:grid-cols-[9rem_1fr]"
            >
              <h4 className="font-medium text-ui-text-2">
                {t('ifm.' + group.key)} ({ids.length})
              </h4>
              {ids.length ? (
                <ul className="space-y-1">
                  {ids.map((id) => (
                    <li key={id}>
                      <Link
                        data-ifm-impact=""
                        className={linkStyle}
                        to={
                          group.key === 'documents'
                            ? specDocumentPath(projectId, id)
                            : itemPath(group.page, id)
                        }
                      >
                        {group.byId.get(id)}
                      </Link>
                      {!current.has(id) && (
                        <span className="ml-2 rounded bg-ui-warn-bg px-1.5 py-0.5 text-xs text-ui-warn">
                          {t('ifm.unlinked')}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="text-ui-text-3">—</span>
              )}
            </div>
          )
        })}
      </section>
    </div>
  )
}

const errorKeys = {
  INTERFACE_CONFLICT: 'ifm.conflict',
  INTERFACE_INVALID: 'ifm.invalid',
  INTERFACE_ENDPOINTS: 'ifm.distinct',
  INTERFACE_CODE_TAKEN: 'ifm.duplicate',
  INTERFACE_LINK_INVALID: 'ifm.invalidLink',
  INTERFACE_NOT_FOUND: 'ifm.missing',
  INTERFACE_UNAVAILABLE: 'ifm.unavailable',
}

export default function InterfaceDialog({
  mode,
  row,
  data,
  options,
  prefix,
  projectId,
  base,
  onClose,
  onDone,
  onReload,
}) {
  const { t } = useLang()
  const id = useId()
  const editing = mode === 'edit' || mode === 'create'
  const deleting = mode === 'delete'
  const reviewing = mode === 'details' && row.needsReview
  const [initial] = useState(() => valuesOf(row || { code: suggestCode(prefix, data.interfaces) }))
  const [draft, setDraft] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const values = valuesOf(draft)
  const dirty = editing && JSON.stringify(values) !== JSON.stringify(initial)
  const action = editing ? 'save' : deleting ? 'delete' : 'acknowledge'
  const canSubmit = data.canManage && (editing || deleting || reviewing)
  const stale =
    ['INTERFACE_CONFLICT', 'INTERFACE_LINK_INVALID', 'INTERFACE_NOT_FOUND'].includes(error?.code) ||
    [403, 404].includes(error?.status)
  const errorKey = error?.key || errorKeys[error?.code]

  async function submit() {
    if (busy || !canSubmit || stale) return
    if (editing) {
      const key = validate(values, data, row?.id)
      if (key) {
        setError({ key })
        return
      }
    }
    setBusy(true)
    setError(null)
    try {
      const path = row && base + '/' + encodeURIComponent(row.id)
      let result
      if (deleting) await api.del(path + '?revision=' + row.revision)
      else if (reviewing) result = await api.post(path + '/acknowledge', { revision: row.revision })
      else if (row) result = await api.patch(path, { ...values, revision: row.revision })
      else result = await api.post(base, values)
      if (mounted.current) onDone(action, result, row)
    } catch (err) {
      setError(err)
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      persistent={editing || busy}
      dirty={dirty || busy}
      onClose={busy ? () => {} : onClose}
      title={windowTitle(t(reviewing ? 'ifm.review' : 'ifm.' + mode))}
      subtitle={
        row && t('ifm.subtitle', { code: row.code, name: row.name, revision: row.revision })
      }
      maxWidth={editing ? 'max-w-3xl' : 'max-w-2xl'}
      footer={
        <>
          {error && (
            <p role="alert" className="w-full text-[13px] font-medium text-ui-err">
              {errorKey ? t(errorKey) : plainErrorText(error, t)}
            </p>
          )}
          {stale ? (
            <Button onClick={onReload}>{t('ifm.reload')}</Button>
          ) : (
            canSubmit && (
              <Button
                variant={deleting ? 'danger' : 'primary'}
                loading={busy}
                disabled={mode === 'edit' && !dirty}
                {...(editing ? { type: 'submit', form: id } : { onClick: submit })}
              >
                {deleting ? <IconTrash size={15} /> : <IconCheck size={15} />}
                {t('ifm.' + action)}
              </Button>
            )
          )}
          <Button disabled={busy} onClick={onClose}>
            {t(mode === 'details' ? 'ifm.close' : 'ifm.cancel')}
          </Button>
        </>
      }
    >
      {editing ? (
        <InterfaceForm
          id={id}
          draft={draft}
          setDraft={(next) => {
            setError(null)
            setDraft(next)
          }}
          busy={busy || stale}
          options={options}
          onSubmit={submit}
        />
      ) : (
        <Details row={row} options={options} projectId={projectId} deleting={deleting} />
      )}
    </Modal>
  )
}
