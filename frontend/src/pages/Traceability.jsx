import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../context/AppContext.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import TraceabilityMatrix from '../components/traceability/TraceabilityMatrix.jsx'
import ReasonModal from '../components/common/ReasonModal.jsx'
import { LINK_TYPE } from '../utils/constants.js'
import { componentKeyOf } from '../utils/permissions.js'
import { PRESETS, buildMatrix } from '../utils/traceMatrix.js'
import { checkLink } from '../services/dataModelService.js'
import { saveVerification } from '../services/verifiesLinkWrite.js'
import { IconMatrix, IconMindMap } from '../components/common/Icons.jsx'

export default function Traceability({ onNavigate }) {
  const {
    requirements: allReqs,
    testCases: allTests,
    links,
    link,
    unlink,
    projectId,
    refresh,
  } = useApp()
  const { can } = useAuth()
  const requirements = useMemo(
    () => allReqs.filter((r) => can('read', componentKeyOf('requirement', r.type))),
    [allReqs, can],
  )
  const testCases = useMemo(
    () => allTests.filter((r) => can('read', componentKeyOf('test', r.type))),
    [allTests, can],
  )
  const { t } = useLang()
  const rowLevel = 'allreq'
  const [colLevel, setColLevel] = useState('allreq')
  const [editMode, setEditMode] = useState(false)
  const [notice, setNotice] = useState(null) // { kind:'ok'|'err', text }
  const [removing, setRemoving] = useState(null) // { row, col, cell }
  const pendingAdds = useRef(new Map())
  useEffect(() => {
    const pending = pendingAdds.current
    return () => pending.clear()
  }, [projectId, colLevel, editMode])

  const model = useMemo(
    () => buildMatrix({ requirements, testCases, links, rowLevel, colLevel }),
    [requirements, testCases, links, rowLevel, colLevel],
  )
  // Sekme rozetleri: her hazir secimin dolu satir orani (bosluk sayisi bir bakista gorunsun).
  const presetStats = useMemo(
    () =>
      PRESETS.map((p) => ({
        ...p,
        stats: buildMatrix({ requirements, testCases, links, rowLevel: p.row, colLevel: p.col })
          .stats,
      })),
    [requirements, testCases, links],
  )
  const activePreset = PRESETS.find((p) => p.row === rowLevel && p.col === colLevel)?.key
  const totalSatisfies = presetStats.find((p) => p.key === 'req-req')?.stats.links ?? 0
  const totalVerifies = presetStats.find((p) => p.key === 'req-test')?.stats.links ?? 0

  const choosePreset = (p) => {
    setColLevel(p.col)
    setNotice(null)
  }

  const isVerifies = model.linkType === LINK_TYPE.VERIFIES
  const permitFor = (row, col) =>
    isVerifies
      ? can('link_verifies', componentKeyOf('testcase', col.type))
      : can('link_satisfies', componentKeyOf('requirement', col.type)) ||
        can('link_satisfies', componentKeyOf('requirement', row.type))
  const anyEditable =
    model.rows.length > 0 &&
    model.cols.length > 0 &&
    model.linkType &&
    permitFor(model.rows[0], model.cols[0])

  const onCellClick = async (row, col, cell) => {
    if (row.id === col.id || !permitFor(row, col)) return
    setNotice(null)
    if (cell) {
      setRemoving({ row, col, cell, isVerifies, projectId })
      return
    }
    // A second click must not start another write while this pair is being checked.
    // Ignore a late check if the user left this matrix or stopped editing.
    const body = { fromId: row.id, toId: col.id, type: model.linkType }
    const key = JSON.stringify([projectId, body.type, row.id, col.id])
    const pending = pendingAdds.current
    if (pending.has(key)) return
    pending.set(key, body)
    const active = () => pending.get(key) === body
    try {
      const decision = await checkLink(projectId, body)
      if (!active()) return
      if (decision?.allowed !== true || decision.permitted !== true || decision.duplicate) {
        setNotice({ kind: 'err', text: decision?.error || t('dm.check.forbidden') })
        return
      }
      if (isVerifies) {
        await saveVerification(projectId, col.id, { add: [{ requirementId: row.id }] })
        await refresh()
      } else await link(body)
      if (!active()) return
      setNotice({ kind: 'ok', text: t('trace.created', { a: row.text_id, b: col.text_id }) })
    } catch (err) {
      if (active()) setNotice({ kind: 'err', text: err?.message || t('form.saveError') })
    } finally {
      if (active()) pending.delete(key)
    }
  }
  const confirmRemove = async (reason) => {
    if (removing.projectId !== projectId || !permitFor(removing.row, removing.col))
      throw new Error(t('dm.check.forbidden'))
    if (removing.isVerifies) {
      await saveVerification(projectId, removing.col.id, {
        remove: [{ requirementId: removing.row.id, linkId: removing.cell.linkId }],
        reason,
      })
      await refresh()
    } else await unlink(removing.cell.linkId, reason)
    setNotice({
      kind: 'ok',
      text: t('trace.removed', { a: removing.row.text_id, b: removing.col.text_id }),
    })
    setRemoving(null)
  }

  const levelLabel = (key) => t(`trace.level.${key}`)
  const title = `${levelLabel(rowLevel)} → ${levelLabel(colLevel)}`

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-4 p-4">
        <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-900/30 dark:text-brand-300">
          <IconMatrix size={22} />
        </div>
        <div className="flex-1">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {t('trace.intro', { req: t('nav.requirements') })}
          </p>
        </div>
        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('requirement-map')}
            data-testid="trace-open-map"
            data-icon-only=""
            className="btn-secondary btn-sm"
          >
            <IconMindMap size={15} />
            {t('trace.openMap')}
          </button>
        )}
        <div className="flex gap-3 text-center">
          <div className="rounded-lg bg-violet-50 px-4 py-2 dark:bg-violet-900/20">
            <div className="text-xl font-extrabold text-violet-600 dark:text-violet-300">
              {totalSatisfies}
            </div>
            <div className="text-[11px] font-semibold uppercase text-slate-500 dark:text-slate-400">
              {t('trace.stat.satisfies')}
            </div>
          </div>
          <div className="rounded-lg bg-brand-50 px-4 py-2 dark:bg-brand-900/20">
            <div className="text-xl font-extrabold text-brand-600 dark:text-brand-300">
              {totalVerifies}
            </div>
            <div className="text-[11px] font-semibold uppercase text-slate-500 dark:text-slate-400">
              {t('trace.stat.verifies')}
            </div>
          </div>
        </div>
      </div>

      {/* Hangi iki seviye capraz kesisecek? */}
      <div className="card space-y-3 p-4" data-testid="trace-selector">
        <div role="tablist" aria-label={t('trace.presets')} className="flex flex-wrap gap-2">
          {presetStats.map((p) => (
            <button
              key={p.key}
              type="button"
              role="tab"
              aria-selected={activePreset === p.key}
              data-testid={`trace-preset-${p.key}`}
              onClick={() => choosePreset(p)}
              className={
                'rounded-lg border px-3 py-2 text-left text-sm transition-colors ' +
                (activePreset === p.key
                  ? 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-900/30 dark:text-brand-200'
                  : 'border-slate-300 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800')
              }
            >
              <div className="font-semibold">{t(`trace.preset.${p.key}`)}</div>
              <div className="text-[11px] opacity-80">
                {t('trace.presetStat', {
                  c: p.stats.rowsCovered,
                  n: p.stats.rows,
                  pct: p.stats.rowPct,
                })}
              </div>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="rounded bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {isVerifies ? t('trace.stat.verifies') : t('trace.stat.satisfies')}
          </span>
          {anyEditable && (
            <label className="ml-auto flex items-center gap-2">
              <input
                type="checkbox"
                data-testid="trace-edit-mode"
                checked={editMode}
                onChange={(e) => setEditMode(e.target.checked)}
              />
              {t('trace.editMode')}
            </label>
          )}
        </div>
        {editMode && <p className="text-xs text-slate-500">{t('trace.editHint')}</p>}
        {notice && (
          <p
            role={notice.kind === 'err' ? 'alert' : 'status'}
            className={'text-sm ' + (notice.kind === 'err' ? 'text-rose-600' : 'text-emerald-600')}
          >
            {notice.text}
          </p>
        )}
      </div>

      <TraceabilityMatrix
        key={`${rowLevel}-${colLevel}`}
        title={title}
        description={t(isVerifies ? 'trace.desc.verifies' : 'trace.desc.satisfies')}
        model={model}
        accent={isVerifies ? 'brand' : 'violet'}
        rowLabel={levelLabel(rowLevel)}
        exportName={`matrix-${rowLevel}-${colLevel}`}
        onCellClick={editMode ? onCellClick : undefined}
        canEdit={(row, col) => row.id !== col.id && permitFor(row, col)}
      />

      <ReasonModal
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        onConfirm={confirmRemove}
        title={t('trace.removeTitle')}
        confirmLabel={t('trace.removeConfirm')}
        itemLabel={removing ? `${removing.row.text_id} ↔ ${removing.col.text_id}` : ''}
      />
    </div>
  )
}
