import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLang } from '../context/LanguageContext.jsx'
import { useProject } from '../context/ProjectContext.jsx'
import CopyButton from '../components/ui/CopyButton.jsx'
import HeadingHelp from '../components/common/HeadingHelp.jsx'
import LoadError from '../components/common/LoadError.jsx'
import {
  IconAlert,
  IconEdit,
  IconLink,
  IconPlus,
  IconRefresh,
  IconTrash,
} from '../components/common/Icons.jsx'
import {
  Button,
  EmptyState,
  IconButton,
  SearchInput,
  Select,
  SkeletonRows,
} from '../components/ui/index.js'
import * as api from '../services/apiClient.js'
import { projectPath } from '../utils/routes.js'
import { emitNotice } from '../utils/notify.js'
import { foldLoose } from '../utils/search.js'
import InterfaceDialog from './interfaces/InterfaceDialog.jsx'
import InterfaceSignal, { useRegistrySignal } from './interfaces/InterfaceSignal.jsx'
import { indexOptions, KINDS, linkedOptions, searchableText } from './interfaces/interfaceModel.js'

const grid = 'ifm-grid items-center gap-x-4 gap-y-2 px-4'

function InterfaceRow({ row, options, canManage, open }) {
  const { t, lang } = useLang()
  const details = () => open({ mode: 'details', row })
  const count = options.groups.reduce((n, group) => n + linkedOptions(row, group).length, 0)
  const summary = [
    row.protocol,
    row.messageId,
    row.signal,
    row.unit,
    row.periodMs != null && row.periodMs + ' ms',
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <li
      data-kind={row.kind}
      data-pending={row.needsReview || undefined}
      className={grid + ' ifm-entry grid py-3 text-[13px] hover:bg-ui-surface-2'}
    >
      <div className="min-w-0">
        <div className="flex items-center gap-1">
          <span
            className="truncate font-mono text-xs font-bold text-ui-accent-soft-fg"
            title={row.code}
          >
            {row.code}
          </span>
          <CopyButton
            iconOnly
            size="sm"
            variant="ghost"
            className="ifm-copy"
            title={lang === 'en' ? 'Copy interface code' : 'Arayüz Kodunu Kopyala'}
            onCopy={async () => {
              await navigator.clipboard.writeText(row.code)
              return true
            }}
          >
            {(lang === 'en' ? 'Copy code · ' : 'Kodu Kopyala · ') + row.code}
          </CopyButton>
        </div>
        <button
          type="button"
          onClick={details}
          aria-label={row.code + ' ' + row.name}
          className="ui-focus block max-w-full break-words rounded text-left font-semibold hover:underline"
        >
          {row.name}
        </button>
      </div>
      <div className="ifm-path flex min-w-0 items-center gap-2 text-ui-text-2">
        <span
          data-ifm-impact={options.components.has(row.sourceId) ? '' : undefined}
          className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]"
        >
          <span className="sr-only">{t('ifm.sourceId')} </span>
          {options.components.get(row.sourceId)}
        </span>
        <InterfaceSignal kind={row.kind} />
        <span
          data-ifm-impact={options.components.has(row.targetId) ? '' : undefined}
          className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]"
        >
          <span className="sr-only">{t('ifm.targetId')} </span>
          {options.components.get(row.targetId)}
        </span>
      </div>
      <div className="flex min-w-0 items-center gap-2 lg:block">
        <span className="ifm-kind inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-semibold">
          {t('ifm.' + row.kind)}
        </span>
        {summary && (
          <p className="break-words text-xs tabular-nums text-ui-text-2 lg:mt-1" title={summary}>
            {summary}
          </p>
        )}
      </div>
      <div className="ifm-actions flex flex-wrap items-center gap-1">
        {row.needsReview ? (
          <button
            data-ifm-impact=""
            type="button"
            className="ui-focus inline-flex min-h-7 items-center gap-1 rounded-md bg-ui-warn-bg px-2 text-xs font-semibold text-ui-warn hover:underline"
            onClick={details}
          >
            <IconAlert size={14} />
            {t('ifm.pending')}
          </button>
        ) : (
          <Button size="sm" variant="ghost" onClick={details}>
            <IconLink size={14} />
            {t('ifm.linkCount', { count })}
          </Button>
        )}
        {canManage && (
          <>
            <IconButton
              label={t('ifm.editRow', { code: row.code })}
              onClick={() => open({ mode: 'edit', row })}
            >
              <IconEdit size={15} />
            </IconButton>
            <IconButton
              label={t('ifm.deleteRow', { code: row.code })}
              onClick={() => open({ mode: 'delete', row })}
            >
              <IconTrash size={15} />
            </IconButton>
          </>
        )}
      </div>
    </li>
  )
}

function Registry({ projectId, prefix }) {
  const { t } = useLang()
  const base = '/projects/' + encodeURIComponent(projectId) + '/interfaces'
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [request, setRequest] = useState(0)
  const [dialog, setDialog] = useState(null)
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState('')
  const [pending, setPending] = useState(false)
  const reset = () => {
    setQuery('')
    setKind('')
    setPending(false)
  }
  const reload = () => {
    setDialog(null)
    setData(null)
    setError(null)
    setRequest((n) => n + 1)
  }
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    api.get(base, undefined, { signal }).then(
      (result) => {
        if (!signal.aborted) setData(result)
      },
      (err) => {
        if (!signal.aborted) setError(err)
      },
    )
    return () => controller.abort()
  }, [base, request])

  const options = useMemo(() => data && indexOptions(data), [data])
  const rows = data?.interfaces || []
  const needle = foldLoose(query.trim())
  const filtered = rows.filter(
    (row) =>
      (!kind || row.kind === kind) && (!needle || searchableText(row, options).includes(needle)),
  )
  const forReview = filtered.filter((row) => row.needsReview)
  const matches = pending ? forReview : filtered
  const signal = useRegistrySignal(matches)
  const needsComponents = data?.components.length < 2
  const create = () => setDialog({ mode: 'create' })

  function done(action, result, previous) {
    if (action === 'save' && result && previous && result.revision !== previous.revision) {
      signal.pending.current = result
    }
    const interfaces = rows.filter((row) => row.id !== previous?.id)
    if (result) {
      interfaces.push(result)
      interfaces.sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }))
    }
    if (!previous) reset()
    setData({ ...data, interfaces })
    setDialog(null)
    emitNotice('ifm.done.' + action, 'success', { code: (result || previous).code })
  }

  return (
    <div className="ifm-registry flex h-full min-h-[320px] flex-col overflow-hidden rounded-xl border border-ui-line bg-ui-surface text-ui-text">
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-ui-line px-3 py-2">
        <HeadingHelp title={t('ifm.nav')} help={t('ifm.help')}>
          <h1 className="text-base font-bold tracking-tight">{t('ifm.nav')}</h1>
        </HeadingHelp>
        {data && (
          <>
            <div className="min-w-36 max-w-72 flex-1">
              <SearchInput
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('ifm.search')}
                aria-label={t('ifm.search')}
              />
            </div>
            <div>
              <Select
                aria-label={t('ifm.kind')}
                value={kind}
                onChange={(e) => setKind(e.target.value)}
              >
                <option value="">{t('ifm.allKinds')}</option>
                {KINDS.map((k) => (
                  <option key={k} value={k}>
                    {t('ifm.' + k)}
                  </option>
                ))}
              </Select>
            </div>
            <Button
              size="sm"
              aria-pressed={pending}
              onClick={() => setPending(!pending)}
              variant={pending ? 'primary' : 'secondary'}
            >
              <IconAlert size={14} />
              {t('ifm.pending')} ({forReview.length})
            </Button>
            <span role="status" className="text-xs tabular-nums text-ui-text-2">
              {matches.length} / {rows.length}
            </span>
            <div className="flex-1" />
            <IconButton label={t('ifm.reload')} onClick={reload}>
              <IconRefresh size={15} />
            </IconButton>
            {data.canManage && (
              <Button size="sm" variant="primary" disabled={needsComponents} onClick={create}>
                <IconPlus size={14} /> {t('ifm.create')}
              </Button>
            )}
          </>
        )}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {error ? (
          <LoadError error={error} onRetry={reload} />
        ) : !data ? (
          <SkeletonRows label={t('app.loading')} />
        ) : !rows.length ? (
          <EmptyState
            title={t('ifm.empty')}
            hint={t(needsComponents ? 'ifm.needComponents' : 'ifm.help')}
            action={
              needsComponents && (
                <Link
                  className="ui-focus text-sm font-semibold text-ui-accent-soft-fg hover:underline"
                  to={projectPath(projectId, 'product-tree')}
                >
                  {t('ifm.tree')}
                </Link>
              )
            }
          />
        ) : !matches.length ? (
          <EmptyState
            illustration="search"
            title={t('ifm.noResults')}
            action={<Button onClick={reset}>{t('ifm.reset')}</Button>}
          />
        ) : (
          <>
            <div
              aria-hidden="true"
              className={
                grid +
                ' ifm-colheads sticky top-0 z-10 border-b border-ui-line bg-ui-surface-2 py-2 text-xs font-semibold text-ui-text-2'
              }
            >
              <span>{t('ifm.interface')}</span>
              <span>
                {t('ifm.sourceId')} → {t('ifm.targetId')}
              </span>
              <span>{t('ifm.technical')}</span>
              <span className="text-right">{t('ifm.actions')}</span>
            </div>
            <ul
              ref={signal.list}
              onPointerOver={signal.preview}
              onFocus={signal.preview}
              className="divide-y divide-ui-line"
            >
              {matches.map((row) => (
                <InterfaceRow
                  key={row.id}
                  row={row}
                  options={options}
                  canManage={data.canManage}
                  open={setDialog}
                />
              ))}
            </ul>
          </>
        )}
      </div>
      {dialog && (
        <InterfaceDialog
          {...dialog}
          projectId={projectId}
          prefix={prefix}
          base={base}
          data={data}
          options={options}
          onClose={() => setDialog(null)}
          onDone={done}
          onReload={reload}
        />
      )}
    </div>
  )
}

export default function InterfaceManagement() {
  const { activeProjectId, activeProject } = useProject()
  return activeProjectId ? (
    <Registry
      key={activeProjectId}
      projectId={activeProjectId}
      prefix={activeProject?.codePrefix}
    />
  ) : null
}
