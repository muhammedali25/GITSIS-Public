import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLang } from '../context/LanguageContext.jsx'
import { useProject } from '../context/ProjectContext.jsx'
import CopyButton from '../components/ui/CopyButton.jsx'
import HeadingHelp from '../components/common/HeadingHelp.jsx'
import FilterFoldButton, { useFilterFold } from '../components/common/FilterFold.jsx'
import LoadError from '../components/common/LoadError.jsx'
import { IconAlert, IconEdit, IconLink, IconPlus, IconTrash } from '../components/common/Icons.jsx'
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
import OutcomeIcon from '../components/ui/OutcomeIcon.jsx'
import { useSettledSignal } from '../components/ui/useOutcomeSignal.js'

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
            title={lang === 'en' ? 'Copy interface code' : 'Arayüz kodunu kopyala'}
            onCopy={async () => {
              await navigator.clipboard.writeText(row.code)
              return true
            }}
          >
            {(lang === 'en' ? 'Copy code · ' : 'Kodu kopyala · ') + row.code}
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
  const fold = useFilterFold()
  const reset = () => {
    setQuery('')
    setKind('')
    setPending(false)
  }
  const [refreshed, armRefresh] = useSettledSignal(data ? true : error ? false : null)
  const reload = () => {
    armRefresh()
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
    <div className="flex h-full min-h-[320px] flex-col gap-3 text-ui-text">
      <header className="gx-page-bar">
        <HeadingHelp title={t('ifm.nav')} help={t('ifm.help')}>
          <h1 className="text-base font-bold tracking-tight text-ui-text">{t('ifm.nav')}</h1>
        </HeadingHelp>
        {rows.length > 0 && (
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 max-sm:order-last max-sm:basis-full lg:flex-nowrap">
            <SearchInput
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('ifm.search')}
              aria-label={t('ifm.search')}
              className="min-w-0 flex-1 basis-40 sm:max-w-72"
            />
            <FilterFoldButton fold={fold} count={(kind ? 1 : 0) + (pending ? 1 : 0)} />
            <div
              id={fold.id}
              className={`grid w-full grid-cols-2 gap-2 sm:contents ${fold.className}`}
            >
              <Select
                aria-label={t('ifm.kind')}
                value={kind}
                onChange={(e) => setKind(e.target.value)}
                className="sm:!w-36"
              >
                <option value="">{t('ifm.allKinds')}</option>
                {KINDS.map((k) => (
                  <option key={k} value={k}>
                    {t('ifm.' + k)}
                  </option>
                ))}
              </Select>
              <Button
                aria-pressed={pending}
                onClick={() => setPending(!pending)}
                variant={pending ? 'ghost' : 'secondary'}
                className={
                  'min-w-0 ' + (pending ? '!border-ui-warn !bg-ui-warn-bg !text-ui-warn' : '')
                }
              >
                <IconAlert size={14} className="shrink-0" />
                <span className="truncate">{t('ifm.pending')}</span> ({forReview.length})
              </Button>
            </div>
          </div>
        )}
        {data && (
          <div className="ml-auto flex items-center gap-2">
            {rows.length > 0 && (
              <span role="status" className="text-xs tabular-nums text-ui-text-2">
                {matches.length} / {rows.length}
              </span>
            )}
            <IconButton
              label={t('ifm.reload')}
              variant="secondary"
              onClick={reload}
              data-icon-only=""
            >
              <OutcomeIcon an="yenile" signal={refreshed} />
            </IconButton>
            {data.canManage && (
              <Button variant="soft" disabled={needsComponents} onClick={create} data-icon-only="">
                <IconPlus size={16} />
                <span className="max-sm:sr-only">{t('ifm.create')}</span>
              </Button>
            )}
          </div>
        )}
      </header>
      <div
        className="ifm-registry min-h-0 flex-1 overflow-y-auto rounded-xl border border-ui-line bg-ui-surface"
        data-testid="ifm-body"
      >
        {error ? (
          <LoadError error={error} title={t('eksikD.err.load')} onRetry={reload} />
        ) : !data ? (
          <SkeletonRows label={t('app.loading')} />
        ) : !rows.length ? (
          <EmptyState
            className="min-h-full"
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
            className="min-h-full"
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
