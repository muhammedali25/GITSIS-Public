// ============================================================================
//  ImpactView.jsx — Uçtan uca etki görünümü (12 §1, §10.1): yön anahtarı (Yukarı / Aşağı / İki yön),
//  derinlik, bağ tipi süzgeci; özet kartları + zincir / tablo sunumları; kısaltma ve görme yetkisi
//  dışı bildirimleri; XLSX / DOCX dışa aktarma. Durum dışarıdan (`state` + `onState`) yönetilir:
//  sayfa bunu URL'ye (derin bağ), pencere yerel duruma bağlar.
// ============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import useDataModel from '../../hooks/useDataModel.js'
import usePopupDismiss from '../../hooks/usePopupDismiss.js'
import useViewportPopup from '../../hooks/useViewportPopup.js'
import { Button, EmptyState, SkeletonRows, Tabs, tabPanelProps } from '../ui/index.js'
import { IconDownload } from '../common/Icons.jsx'
import { exportImpact, getImpactReport } from '../../services/changeService.js'
import { saveBlob } from '../../utils/download.js'
import useOutcome from '../ui/useOutcome.js'
import { emitApiError } from '../../utils/notify.js'
import { linkTypeLabel } from '../../utils/valueLabels.js'
import ImpactSummary from './ImpactSummary.jsx'
import ImpactChain from './ImpactChain.jsx'
import ImpactTable from './ImpactTable.jsx'
import ImpactSideways from './ImpactSideways.jsx'
import { DIRECTIONS, MAX_DEPTH, PAGE_LIMIT, clampDepth } from './impactUtils.js'

function LinkTypeFilter({ value, onChange }) {
  const { t } = useLang()
  const { model } = useDataModel()
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  const trigger = useRef(null)
  const panel = useRef(null)
  useViewportPopup(open, trigger, panel, { align: 'start' })
  usePopupDismiss(open, trigger, panel, (restore) => {
    if (box.current) box.current.open = false
    if (restore) trigger.current?.focus()
  })
  const keys = model.linkTypes.filter((l) => l.isActive !== false).map((l) => l.key)
  const toggle = (k) => onChange(value.includes(k) ? value.filter((x) => x !== k) : [...value, k])
  return (
    <details
      ref={box}
      className="relative"
      data-testid="impact-linktypes"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary
        ref={trigger}
        className="ui-focus inline-flex h-8 cursor-pointer select-none list-none items-center gap-1.5 rounded-md border border-ui-field bg-ui-surface px-2.5 text-[13px] text-ui-text"
      >
        {t('ie.linkTypes')}
        <span className="rounded bg-ui-surface-3 px-1 text-[11px] font-bold tabular-nums">
          {value.length || t('ie.linkTypes.all')}
        </span>
      </summary>
      <div
        ref={panel}
        className="fixed z-20 w-56 overflow-y-auto rounded-lg border border-ui-line bg-ui-surface p-2 shadow-e2"
      >
        <ul className="space-y-1">
          {keys.map((k) => (
            <li key={k}>
              <label className="flex items-center gap-2 text-[13px] text-ui-text">
                <input
                  type="checkbox"
                  checked={value.includes(k)}
                  onChange={() => toggle(k)}
                  data-testid={`impact-linktype-${k}`}
                />
                {linkTypeLabel(k, t)}
              </label>
            </li>
          ))}
        </ul>
        {value.length > 0 && (
          <button
            type="button"
            className="ui-focus mt-2 text-xs font-semibold text-ui-accent-soft-fg hover:underline"
            onClick={() => onChange([])}
          >
            {t('ie.linkTypes.clear')}
          </button>
        )}
      </div>
    </details>
  )
}

export default function ImpactView({
  projectId,
  state,
  onState,
  onOpenItem,
  headerExtra = null,
  compact = false,
  // Tehlike etkisi (17 §6): okuma işlevi (varsayılan: genel etki ucu) ve dışa aktarma düğmeleri.
  loader = getImpactReport,
  exporter = exportImpact,
  exportable = true,
}) {
  const { t } = useLang()
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)
  const [moreBusy, setMoreBusy] = useState(false)
  const [exportRequest, setExportRequest] = useState(null)
  const seq = useRef(0)
  const exportSeq = useRef(0)
  const { entityType, entityId, direction, depth, linkTypes, view } = state
  const exportKey = JSON.stringify([projectId, entityType, entityId])
  const exporting = exportRequest?.key === exportKey ? exportRequest.format : ''
  const linkKey = linkTypes.join(',')

  const query = useMemo(
    () => ({
      direction,
      depth,
      linkTypes: linkKey ? linkKey.split(',') : [],
      limit: PAGE_LIMIT,
    }),
    [direction, depth, linkKey],
  )

  const load = useCallback(async () => {
    if (!projectId || !entityId) return
    const mine = ++seq.current
    setLoading(true)
    setMoreBusy(false)
    setData(null)
    setError(null)
    try {
      const res = await loader(projectId, entityType, entityId, query)
      if (mine === seq.current) setData(res)
    } catch (e) {
      if (mine === seq.current) {
        setError(e)
        setData(null)
      }
    } finally {
      if (mine === seq.current) setLoading(false)
    }
  }, [projectId, entityType, entityId, query, loader])

  useEffect(() => {
    load()
    return () => {
      seq.current += 1
    }
  }, [load])
  useEffect(
    () => () => {
      exportSeq.current += 1
    },
    [projectId, entityType, entityId],
  )

  const more = async () => {
    if (data?.nextOffset == null || moreBusy || loading) return
    const mine = seq.current
    setMoreBusy(true)
    try {
      const res = await loader(projectId, entityType, entityId, {
        ...query,
        offset: data.nextOffset,
      })
      if (mine !== seq.current) return
      setData((d) => ({
        ...d,
        nodes: [...new Map([...d.nodes, ...res.nodes].map((n) => [n.key, n])).values()],
        nextOffset: res.nextOffset,
        offset: res.offset,
      }))
    } catch (e) {
      if (mine === seq.current) emitApiError(e)
    } finally {
      if (mine === seq.current) setMoreBusy(false)
    }
  }

  const [exportMark, markExport] = useOutcome()
  const doExport = async (format) => {
    const mine = ++exportSeq.current
    setExportRequest({ key: exportKey, format })
    try {
      const { blob, filename } = await exporter(projectId, entityType, entityId, {
        ...query,
        limit: undefined,
        format,
      })
      if (mine === exportSeq.current) {
        saveBlob(blob, filename)
        markExport('success', format)
      }
    } catch (e) {
      if (mine === exportSeq.current) {
        emitApiError(e)
        markExport('error', format)
      }
    } finally {
      if (mine === exportSeq.current) setExportRequest(null)
    }
  }

  const set = (patch) => onState({ ...state, ...patch })
  const tabs = [
    { key: 'chain', label: t('ie.view.chain') },
    { key: 'table', label: t('ie.view.table') },
  ]
  const nodesCount = data?.totals?.nodes ?? 0

  return (
    <div className="space-y-3" data-testid="impact-view">
      <div className="flex flex-wrap items-end gap-3">
        <div
          role="group"
          aria-label={t('ie.direction')}
          className="inline-flex gap-0.5 rounded-lg bg-ui-surface-3 p-0.5"
        >
          {DIRECTIONS.map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={direction === d}
              data-testid={`impact-dir-${d}`}
              onClick={() => set({ direction: d })}
              className={`ui-focus inline-flex h-7 items-center rounded-md px-3 text-xs font-semibold ${
                direction === d
                  ? 'bg-ui-surface text-ui-text shadow-e1'
                  : 'text-ui-text-2 hover:text-ui-text'
              }`}
            >
              {t(`ie.direction.${d}`)}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1.5 text-xs font-semibold text-ui-text-2">
          {t('ie.depth')}
          <input
            type="number"
            min={1}
            max={MAX_DEPTH}
            value={depth}
            data-testid="impact-depth"
            onChange={(e) => set({ depth: clampDepth(e.target.value) })}
            className="ui-focus h-8 w-16 rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] text-ui-text"
          />
        </label>
        <LinkTypeFilter value={linkTypes} onChange={(v) => set({ linkTypes: v })} />
        <div className="ml-auto flex items-center gap-2">
          {headerExtra}
          {exportable && (
            <>
              <Button
                size="sm"
                onClick={() => doExport('xlsx')}
                loading={exporting === 'xlsx'}
                actionIcon={<IconDownload size={13} />}
                actionState={exportMark('xlsx')}
                disabled={!data || loading || Boolean(exporting)}
                data-testid="impact-export-xlsx"
              >
                {t('ie.export.xlsx')}
              </Button>
              <Button
                size="sm"
                onClick={() => doExport('docx')}
                loading={exporting === 'docx'}
                actionIcon={<IconDownload size={13} />}
                actionState={exportMark('docx')}
                disabled={!data || loading || Boolean(exporting)}
                data-testid="impact-export-docx"
              >
                {t('ie.export.docx')}
              </Button>
            </>
          )}
        </div>
      </div>

      {!entityId ? (
        <EmptyState title={t('ie.pick.title')} hint={t('ie.pick.hint')} />
      ) : loading && !data ? (
        <SkeletonRows rows={6} label={t('app.loading')} />
      ) : error ? (
        <EmptyState
          title={error.message}
          action={<Button onClick={load}>{t('app.retry')}</Button>}
        />
      ) : data ? (
        <>
          <ImpactSummary data={data} />
          {nodesCount === 0 && !(data.origins || []).length ? (
            <EmptyState title={t(data.hiddenOrigins ? 'ie.effect.noVisible' : 'ie.empty')} />
          ) : (
            <>
              <Tabs
                tabs={tabs}
                value={view}
                onChange={(v) => set({ view: v })}
                ariaLabel={t('ie.view.label')}
                idPrefix="impact-view"
                testIdPrefix="impact-tab-"
              />
              <div
                {...tabPanelProps('impact-view', view)}
                className={compact ? 'max-h-[56vh] overflow-auto pr-1' : ''}
              >
                {view === 'table' ? (
                  <ImpactTable data={data} projectId={projectId} onOpen={onOpenItem} />
                ) : (
                  <ImpactChain data={data} onOpen={onOpenItem} projectId={projectId} />
                )}
                {data.nextOffset != null && (
                  <div className="mt-3 flex items-center gap-3">
                    <span className="text-[12px] text-ui-text-3">
                      {t('ie.table.loaded', { n: data.nodes.length, total: data.total })}
                    </span>
                    <Button size="sm" loading={moreBusy} onClick={more} data-testid="impact-more">
                      {t('ie.table.more')}
                    </Button>
                  </div>
                )}
              </div>
              <ImpactSideways data={data} />
            </>
          )}
        </>
      ) : null}
    </div>
  )
}
