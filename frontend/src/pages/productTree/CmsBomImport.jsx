// CMS projesinden seçim ve gelişmiş parça/revizyon akışı aynı ön izleme ve onayı kullanır.
import { formatDateTime } from '../../utils/format.js'
import { useEffect, useRef, useState } from 'react'
import * as api from '../../services/apiClient.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button } from '../../components/ui/index.js'
import CmsProjectTree from './CmsProjectTree.jsx'

const field =
  'h-7 max-w-full rounded-md border border-ui-line bg-ui-surface px-1 text-xs text-ui-text disabled:cursor-not-allowed disabled:text-ui-text-2'

// Montaj modunda atlanan tek parçalardan aktarılacakları seçme ("önemli parçalar"). Seçim ağaç başına hatırlanır.
function LeafPicker({ t, leaves, include, onChange, disabled }) {
  const [q, setQ] = useState('')
  const set = new Set(include || [])
  const term = q.trim().toLocaleUpperCase('tr')
  const shown = leaves.filter(
    (x) => !term || (x.partNo + ' ' + (x.name || '')).toLocaleUpperCase('tr').includes(term),
  )
  const toggle = (partNo) => {
    const next = new Set(set)
    if (next.has(partNo)) next.delete(partNo)
    else next.add(partNo)
    onChange([...next])
  }
  return (
    <details className="mt-1" open data-testid="cms-bom-leaves">
      <summary className="cursor-pointer text-xs font-medium">
        {t('cms.bomLeaves', {
          sel: leaves.filter((x) => set.has(x.partNo)).length,
          n: leaves.length,
        })}
      </summary>
      <div className="mt-1 flex flex-wrap items-center gap-1">
        <input
          className={field + ' w-56'}
          placeholder={t('cms.bomLeavesFilter')}
          aria-label={t('cms.bomLeavesFilter')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Button
          size="sm"
          variant="ghost"
          disabled={disabled}
          onClick={() =>
            onChange([
              ...new Set([...set, ...leaves.filter((x) => x.inGitsis).map((x) => x.partNo)]),
            ])
          }
        >
          {t('cms.bomLeavesInGitsis')}
        </Button>
        <Button size="sm" variant="ghost" disabled={disabled} onClick={() => onChange([])}>
          {t('cms.bomLeavesClear')}
        </Button>
      </div>
      <ul className="mt-1 max-h-56 overflow-y-auto text-xs">
        {shown.slice(0, 300).map((x) => (
          <li key={x.partNo}>
            <label className="flex cursor-pointer items-start gap-1 py-0.5">
              <input
                type="checkbox"
                disabled={disabled}
                checked={set.has(x.partNo)}
                onChange={() => toggle(x.partNo)}
              />
              <span>
                <span className="font-mono">{x.partNo}</span> {x.name}
                <span className="text-ui-text-2">
                  {x.parents?.length ? ' · ' + t('cms.bomUnder', { p: x.parents.join(', ') }) : ''}
                  {x.count > 1 ? ' · ×' + x.count : ''}
                </span>
                {x.inGitsis && (
                  <span className="ml-1 rounded bg-ui-accent-soft px-1 text-[10px]">
                    {t('cms.bomLeavesHave')}
                  </span>
                )}
              </span>
            </label>
          </li>
        ))}
        {shown.length > 300 && (
          <li className="text-ui-text-2">… {t('cms.bomLeavesMore', { n: shown.length - 300 })}</li>
        )}
      </ul>
    </details>
  )
}

function List({ title, rows, render, tone = '' }) {
  if (!rows?.length) return null
  return (
    <details className="mt-1" open={rows.length <= 8}>
      <summary className={'cursor-pointer text-xs font-medium ' + tone}>
        {title} ({rows.length})
      </summary>
      <ul className="ml-4 list-disc text-xs text-ui-text-2">
        {rows.slice(0, 200).map((x, i) => (
          <li key={i}>{render(x)}</li>
        ))}
        {rows.length > 200 && <li>…</li>}
      </ul>
    </details>
  )
}

export default function CmsBomImport(props) {
  return <ImportPanel key={props.projectId} {...props} />
}

function ImportPanel({ projectId, onImported, onAlertsChange }) {
  const { t } = useLang()
  const base = '/projects/' + encodeURIComponent(projectId) + '/cms'
  const [manual, setManual] = useState(false)
  const [selection, setSelection] = useState(null)
  const [status, setStatus] = useState(null)
  const [last, setLast] = useState(null)
  const [partNo, setPartNo] = useState('')
  const [revisions, setRevisions] = useState(null)
  const [revisionId, setRevisionId] = useState('')
  const [branches, setBranches] = useState([])
  const [start, setStart] = useState('')
  const [levels, setLevels] = useState(5)
  // CMS'teki ayrım: kendi ürün ağacı olan kalemler (montaj) / olmayanlar (tek parça, ör. DS-…).
  const [onlyAssemblies, setOnlyAssemblies] = useState(true)
  // null: sunucu bu ağaç için hatırlanan seçimi kullanır; ilk ön izlemeden sonra açık liste gönderilir.
  const [include, setInclude] = useState(null)
  const [leaves, setLeaves] = useState([])
  const [stale, setStale] = useState(false)
  const [plan, setPlan] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [alerts, setAlerts] = useState([])
  const operation = useRef(0)
  const mounted = useRef(false)
  const lastRequest = useRef(0)
  const alertsRequest = useRef(0)

  const loadLast = () => {
    const request = ++lastRequest.current
    return api
      .get(base + '/tree-imports')
      .then((d) => {
        if (request !== lastRequest.current) return
        const x = d?.items?.[0] || null
        setLast(x)
        if (x?.revisionId) setPartNo((current) => current || String(x.revisionId).split('~')[0])
      })
      .catch(() => {})
  }
  const loadAlerts = () => {
    if (!mounted.current) return
    const request = ++alertsRequest.current
    return api
      .get(base + '/tree-alerts')
      .then((d) => {
        if (request !== alertsRequest.current) return
        const list = Array.isArray(d?.items) ? d.items : []
        setAlerts(list)
        onAlertsChange?.(list.length)
      })
      .catch(() => {
        if (request === alertsRequest.current) setAlerts([])
      })
  }

  useEffect(() => {
    let active = true
    const pending = [operation, lastRequest, alertsRequest]
    mounted.current = true
    api
      .get(base + '/status')
      .then((data) => {
        if (!active) return
        setStatus(data || { ready: false })
        if (data?.treeReady ?? data?.ready) {
          loadLast()
          loadAlerts()
        }
      })
      .catch(() => {
        if (active) setStatus({ ready: false })
      })
    return () => {
      active = false
      mounted.current = false
      for (const ref of pending) ref.current++
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base])

  useEffect(() => {
    if (manual || busy || !plan?.expiresAt || plan.done) return
    const remaining = new Date(plan.expiresAt).getTime() - Date.now()
    if (!Number.isFinite(remaining) || remaining > 2147483647) return
    const timer = setTimeout(
      () => {
        setPlan(null)
        setError(t('cms.treeExpired'))
      },
      Math.max(0, remaining),
    )
    return () => clearTimeout(timer)
  }, [manual, busy, plan, t])

  const rev = revisions?.find((r) => r.revisionId === revisionId) || null
  const body = () => {
    if (!manual) return selection
    const b = branches.find((x) => x.occurrenceId === start)
    return {
      bomId: rev?.bomId,
      revisionId,
      levels: Number(levels),
      startOccurrenceId: b && b.depth > 0 ? b.occurrenceId : null,
      startDepth: b ? b.depth : 0,
      snapshotId: plan?.snapshotId || branches.snapshotId || null,
      onlyAssemblies,
      includeParts: onlyAssemblies ? include : [],
    }
  }
  const changeSelection = (next) => {
    // A changed pick also invalidates a preview still in flight.
    operation.current++
    setBusy('')
    setError('')
    setPlan(null)
    setStale(false)
    setSelection(next)
  }
  const changeMode = (next) => {
    changeSelection(null)
    setManual(next)
  }
  const run = async (key, fn) => {
    const request = ++operation.current
    const current = () => request === operation.current
    setBusy(key)
    setError('')
    try {
      await fn(current)
    } catch (e) {
      if (!current()) return
      if (key === 'apply') setPlan(null)
      setError(
        !manual && e?.code === 'CMS_PREVIEW_STALE'
          ? t('cms.treeStale')
          : t('cms.bomError', { msg: e?.message || e?.data?.error || 'CMS' }),
      )
    } finally {
      if (current()) setBusy('')
    }
  }

  const search = (no = partNo, prefer = null) =>
    run('search', async (current) => {
      setRevisions(null)
      setRevisionId('')
      setBranches([])
      setPlan(null)
      setInclude(null)
      setLeaves([])
      const d = await api.post(base + '/boms/search', { partNo: no.trim() })
      if (!current()) return
      const items = Array.isArray(d?.items) ? d.items : []
      setRevisions(items)
      const pick = items.find((r) => r.revisionId === prefer) || items[0]
      if (pick) selectRevision(pick)
    })

  const pickAlert = (a) => {
    changeMode(true)
    setPartNo(a.documentNo)
    if (a.importedLevels) setLevels(a.importedLevels)
    setOnlyAssemblies(a.importedOnlyAssemblies)
    search(a.documentNo, a.revisionId)
  }
  const ackAlert = (a) =>
    api
      .post(base + '/inbound-events/' + encodeURIComponent(a.id) + '/ack', {})
      .catch(() => {})
      .then(loadAlerts)
  const revText = (id, v) =>
    v ||
    String(id || '')
      .split('~')
      .pop() ||
    '?'

  const selectRevision = (r) => {
    setRevisionId(r.revisionId)
    setPlan(null)
    setBranches([])
    setLeaves([])
    setStart('')
    run('branches', async (current) => {
      const d = await api.post(base + '/boms/read', {
        bomId: r.bomId,
        revisionId: r.revisionId,
        levels: 2,
        limit: 200,
      })
      if (!current()) return
      const list = Array.isArray(d?.items) ? d.items : []
      list.snapshotId = d?.snapshotId || null
      setBranches(list)
      setStart(list[0]?.occurrenceId || '')
    })
  }

  const hasSelection = manual ? !!revisionId : !!selection?.roots.length
  const preview = () => {
    if (busy || !hasSelection) return
    setPlan(null)
    return run('preview', async (current) => {
      const d = await api.post(base + '/tree-import/preview', body())
      if (!current()) return
      if (!d?.previewKey || !Array.isArray(d.add) || !Array.isArray(d.update)) {
        setError(t('cms.treeInvalid'))
        return
      }
      setPlan(d)
      setStale(false)
      if (!manual) return
      const list = Array.isArray(d?.leafParts) ? d.leafParts : []
      setLeaves(list)
      if (include === null) setInclude(list.filter((x) => x.included).map((x) => x.partNo))
    })
  }
  const changeInclude = (v) => {
    setInclude(v)
    setStale(true)
  }

  // In manual mode a revision-only change also acknowledges the new revision.
  const changes =
    plan &&
    !plan.done &&
    (plan.add.length || plan.update.length || (manual && last?.revisionId !== revisionId))
  const canApply = hasSelection && !!plan?.previewKey && !!changes && !stale && !busy
  const apply = () => {
    if (!canApply) return
    if (!manual && plan.expiresAt && new Date(plan.expiresAt).getTime() <= Date.now()) {
      setPlan(null)
      setError(t('cms.treeExpired'))
      return
    }
    return run('apply', async (current) => {
      const d = await api.post(base + '/tree-import/apply', {
        ...body(),
        previewKey: plan.previewKey,
      })
      if (!current()) return
      setPlan(null)
      await Promise.all([loadLast(), loadAlerts()])
      if (!current()) return
      onImported?.(d)
      setError('')
      setPlan({ done: t('cms.bomDone', { a: d.summary.added, u: d.summary.updated }), ...d })
    })
  }

  if (!status)
    return (
      <p role="status" className="text-xs text-ui-text-2">
        {t('cms.loading')}
      </p>
    )
  if (!(status.treeReady ?? status.ready))
    return <p className="text-xs text-ui-text-2">{t('cms.config')}</p>
  const fmt = (v) => (v ? formatDateTime(v) : '')
  return (
    <div className="space-y-2" data-testid="cms-bom-import">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <p className="min-w-0 flex-1 basis-64 text-xs text-ui-text-2">
          {t(manual ? 'cms.bomManualHint' : 'cms.bomHint')}
        </p>
        <Button
          size="sm"
          variant="ghost"
          data-testid="cms-bom-advanced"
          aria-expanded={manual}
          disabled={!!busy && busy !== 'preview'}
          onClick={() => changeMode(!manual)}
        >
          {t(manual ? 'cms.bomByProject' : 'cms.bomAdvanced')}
        </Button>
      </div>
      {alerts.map((a) => (
        <div
          key={a.id}
          className="flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-xs text-amber-900 dark:bg-amber-900/20 dark:text-amber-100"
          data-testid="cms-bom-alert"
        >
          <span>
            {t('cms.bomAlert', {
              part:
                a.documentNo +
                ' (' +
                String(a.bomId || '')
                  .split('~')
                  .pop() +
                ')',
              from: revText(
                a.importedRevisionId,
                a.importedRevisionId === a.previousRevisionId ? a.previousVersion : null,
              ),
              to: revText(a.revisionId, a.version),
            })}
          </span>
          <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => pickAlert(a)}>
            {t('cms.bomAlertGo')}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => ackAlert(a)}>
            {t('cms.bomAlertAck')}
          </Button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ui-text-2">
        {status.projectCode && (
          <span>
            {t('cms.projectPick')}: {status.projectCode}
          </span>
        )}
        <span>
          {last
            ? t('cms.bomLast', {
                rev: String(last.revisionId || '—').replace(/~/g, ' · '),
                date: fmt(last.importedAt),
                user: last.importedBy || '—',
              })
            : t('cms.bomNever')}
        </span>
      </div>
      {!manual && (
        <CmsProjectTree
          base={base}
          value={selection}
          onChange={changeSelection}
          disabled={busy === 'apply'}
        />
      )}
      <div
        className={
          manual
            ? 'flex flex-wrap items-center gap-1'
            : 'sticky bottom-0 z-10 flex flex-wrap items-center gap-1 bg-ui-surface py-1'
        }
      >
        {manual && (
          <>
            <input
              aria-label={t('cms.bomPartNo')}
              placeholder={t('cms.bomPartNo')}
              className={field + ' w-40'}
              value={partNo}
              disabled={!!busy}
              onChange={(e) => {
                setPartNo(e.target.value)
                setRevisions(null)
                setRevisionId('')
                setBranches([])
                setLeaves([])
                setPlan(null)
              }}
              onKeyDown={(e) => e.key === 'Enter' && !busy && partNo.trim() && search()}
            />
            <Button
              size="sm"
              variant="ghost"
              disabled={!partNo.trim() || !!busy}
              onClick={() => search()}
            >
              {t('cms.bomSearch')}
            </Button>
            <select
              aria-label={t('cms.revision')}
              className={field}
              disabled={!revisions?.length || !!busy}
              value={revisionId}
              onChange={(e) =>
                selectRevision(revisions.find((r) => r.revisionId === e.target.value))
              }
            >
              {!revisions?.length && <option>{t('cms.revision')}</option>}
              {(revisions || []).map((r) => (
                <option key={r.revisionId} value={r.revisionId}>
                  {r.revision} · {r.structureType || r.variant || r.bomType} · {r.status}
                </option>
              ))}
            </select>
            <select
              aria-label={t('cms.branch')}
              className={field + ' max-w-[16rem]'}
              disabled={!branches.length || !!busy}
              value={start}
              onChange={(e) => {
                setStart(e.target.value)
                setPlan(null)
              }}
            >
              {!branches.length && <option>{t('cms.branch')}</option>}
              {branches.map((b) => (
                <option key={b.occurrenceId} value={b.occurrenceId}>
                  {b.depth === 0 ? t('cms.bomRoot') + ': ' : '— '}
                  {b.partNo} {b.name}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-1 text-xs text-ui-text-2">
              {t('cms.levels')}
              <input
                type="number"
                min={1}
                max={19}
                className={field + ' w-14'}
                value={levels}
                disabled={!!busy}
                onChange={(e) => {
                  setLevels(Math.max(1, Math.min(19, Number(e.target.value) || 1)))
                  setPlan(null)
                }}
              />
            </label>
            <select
              aria-label={t('cms.bomScope')}
              title={t('cms.bomScope')}
              className={field}
              value={onlyAssemblies ? 'asm' : 'all'}
              disabled={!!busy}
              onChange={(e) => {
                setOnlyAssemblies(e.target.value === 'asm')
                setPlan(null)
                setLeaves([])
              }}
              data-testid="cms-bom-scope"
            >
              <option value="asm">{t('cms.bomScopeAsm')}</option>
              <option value="all">{t('cms.bomScopeAll')}</option>
            </select>
          </>
        )}
        <Button size="sm" variant="secondary" disabled={!hasSelection || !!busy} onClick={preview}>
          {t('cms.preview')}
        </Button>
        <Button size="sm" variant="primary" disabled={!canApply} onClick={apply}>
          {t('cms.import')}
        </Button>
        {busy && (
          <span role="status" className="text-xs text-ui-text-2">
            {t(busy === 'apply' ? 'cms.bomApplying' : 'cms.bomBusy')}
          </span>
        )}
      </div>
      {manual && revisions && !revisions.length && (
        <p className="text-xs text-ui-text-2">{t('cms.bomNoRevision')}</p>
      )}
      {error && (
        <p role="alert" className="text-xs text-ui-err">
          {error}
        </p>
      )}
      {plan?.done && (
        <p role="status" className="text-xs text-green-700">
          {plan.done}
        </p>
      )}
      {manual && onlyAssemblies && leaves.length > 0 && !plan?.done && (
        <div className="rounded-md border border-ui-line p-2">
          <LeafPicker
            t={t}
            leaves={leaves}
            include={include}
            onChange={changeInclude}
            disabled={!!busy}
          />
          {stale && <p className="mt-1 text-xs text-amber-700">{t('cms.bomLeavesStale')}</p>}
        </div>
      )}
      {plan && !plan.done && !stale && (
        <div className="rounded-md border border-ui-line p-2">
          <p className="text-xs">
            {t('cms.bomTotal', { n: plan.total })}
            {plan.expiresAt ? ' · ' + t('cms.bomExpires', { time: fmt(plan.expiresAt) }) : ''}
            {plan.skipped ? ' · ' + t('cms.bomSkipped', { n: plan.skipped }) : ''}
          </p>
          {!plan.add.length && !plan.update.length && (
            <p className="text-xs text-ui-text-2">
              {t(manual ? 'cms.bomNoChange' : 'cms.treeNoChange')}
            </p>
          )}
          <List
            title={t('cms.bomAdd')}
            rows={plan.add}
            tone="text-green-700"
            render={(x) => (
              <>
                {x.name}
                {x.parentPartNo ? ' · ' + t('cms.bomUnder', { p: x.parentPartNo }) : ''}
              </>
            )}
          />
          <List
            title={t('cms.bomUpdate')}
            rows={plan.update}
            render={(x) => (
              <>
                {x.oldName ? `${x.oldName} → ` : ''}
                {x.name}
                {x.oldParent !== null && x.oldParent !== undefined
                  ? ` · ${x.oldParent} → ${x.parentPartNo}`
                  : ''}
              </>
            )}
          />
          <List
            title={t('cms.bomMissing')}
            rows={plan.missing}
            tone="text-amber-700"
            render={(x) => x.name}
          />
          <List
            title={t('cms.bomDup')}
            rows={plan.duplicates}
            render={(x) =>
              `${x.partNo} ${x.name || ''}${x.parentPartNo ? ' · ' + t('cms.bomUnder', { p: x.parentPartNo }) : ''}`
            }
          />
        </div>
      )}
    </div>
  )
}
