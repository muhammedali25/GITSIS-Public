// ============================================================================
//  CrTabImpact.jsx — "Etki analizi": kayıtlı (dondurulmuş) analiz anlık görüntüsü, SHA-256 geçerliliği,
//  görüntü geçmişi ve bugünkü etkiyle fark (12 §5.5). Yeni analiz `manage_change_requests` ile çalışır.
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, Button, EmptyState, SkeletonRows } from '../ui/index.js'
import ImpactSummary from '../impact/ImpactSummary.jsx'
import ImpactTable from '../impact/ImpactTable.jsx'
import {
  getCrImpactAnalysis,
  getCrImpactDiff,
  runCrImpactAnalysis,
} from '../../services/changeService.js'
import { formatDateTime } from '../../utils/format.js'
import { crErrorText } from './crUtils.js'
import { fieldLabel } from '../baselines/baselineUtils.js'
import { auditValueLabel } from '../../utils/serverText.js'

function DiffView({ diff }) {
  const { t } = useLang()
  const value = (field, v) => {
    if (v === null || v === undefined) return '—'
    if (typeof v === 'boolean') return t(v ? 'filt.yes' : 'filt.no')
    return String(auditValueLabel(null, field, v, t))
  }
  const row = (n) => (
    <li key={n.key}>
      <span className="font-mono font-bold">{n.code}</span> {n.title}
    </li>
  )
  return (
    <div
      data-testid="cr-diff"
      className="space-y-2 rounded-lg border border-ui-line bg-ui-surface-2 p-3 text-[13px]"
    >
      <p className="flex flex-wrap items-center gap-2 font-semibold text-ui-text">
        {diff.identical ? t('cr.impact.diff.identical') : t('cr.impact.diff.differs')}
        <Badge tone={diff.hashValid ? 'ok' : 'err'} glyph={diff.hashValid ? '✓' : '✕'}>
          {diff.hashValid ? t('cr.impact.hashValid') : t('cr.impact.hashInvalid')}
        </Badge>
      </p>
      {[
        ['added', diff.added],
        ['removed', diff.removed],
      ].map(
        ([k, list]) =>
          list?.length > 0 && (
            <div key={k} data-testid={`cr-diff-${k}`}>
              <h4 className="text-xs font-bold uppercase text-ui-text-3">
                {t(`cr.impact.diff.${k}`)} ({list.length})
              </h4>
              <ul className="text-ui-text-2">{list.map(row)}</ul>
            </div>
          ),
      )}
      {diff.changed?.length > 0 && (
        <div data-testid="cr-diff-changed">
          <h4 className="text-xs font-bold uppercase text-ui-text-3">
            {t('cr.impact.diff.changed')} ({diff.changed.length})
          </h4>
          <ul className="text-ui-text-2">
            {diff.changed.map((n) => (
              <li key={n.key}>
                <span className="font-mono font-bold">{n.code}</span>{' '}
                {n.fields
                  .map(
                    (f) =>
                      `${fieldLabel(f.field, t)}: ${value(f.field, f.from)} → ${value(f.field, f.to)}`,
                  )
                  .join('; ')}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

export default function CrTabImpact({ projectId, cr, onReload }) {
  const { t } = useLang()
  const [seq, setSeq] = useState(null)
  const [snap, setSnap] = useState({ loading: true, data: null, error: '' })
  const [diff, setDiff] = useState(null)
  const [busy, setBusy] = useState('')
  const canRun = (cr.allowedActions || []).includes('impact_analysis')
  const latest =
    cr.impactAnalyses?.[cr.impactAnalyses.length - 1]?.seq ?? cr.impactAnalyses?.[0]?.seq

  const load = useCallback(async () => {
    if (!cr.impactAnalyses?.length) return setSnap({ loading: false, data: null, error: '' })
    setSnap((s) => ({ ...s, loading: true }))
    try {
      const data = await getCrImpactAnalysis(projectId, cr.id, seq || undefined)
      setSnap({ loading: false, data, error: '' })
    } catch (err) {
      setSnap({ loading: false, data: null, error: crErrorText(err, t) })
    }
  }, [projectId, cr.id, cr.impactAnalyses, seq, t])
  useEffect(() => {
    load()
  }, [load])

  const run = async () => {
    setBusy('run')
    try {
      await runCrImpactAnalysis(projectId, cr.id, {})
      setSeq(null)
      setDiff(null)
      await onReload()
    } catch (err) {
      setSnap((s) => ({ ...s, error: crErrorText(err, t) }))
    } finally {
      setBusy('')
    }
  }
  const showDiff = async () => {
    setBusy('diff')
    try {
      setDiff(await getCrImpactDiff(projectId, cr.id, snap.data?.seq))
    } catch (err) {
      setSnap((s) => ({ ...s, error: crErrorText(err, t) }))
    } finally {
      setBusy('')
    }
  }
  const d = snap.data
  return (
    <div className="space-y-3" data-testid="cr-impact">
      <div className="flex flex-wrap items-center gap-2">
        {canRun && (
          <Button
            variant="primary"
            loading={busy === 'run'}
            onClick={run}
            data-testid="cr-impact-run"
          >
            {cr.impactAnalyses?.length ? t('cr.impact.rerun') : t('cr.impact.run')}
          </Button>
        )}
        {d && (
          <Button loading={busy === 'diff'} onClick={showDiff} data-testid="cr-impact-diff">
            {t('cr.impact.diff')}
          </Button>
        )}
        {cr.impactAnalyses?.length > 0 && (
          <label className="ml-auto flex items-center gap-1.5 text-xs font-semibold text-ui-text-2">
            {t('cr.impact.history')}
            <select
              value={seq ?? latest ?? ''}
              onChange={(e) => {
                setSeq(Number(e.target.value))
                setDiff(null)
              }}
              data-testid="cr-impact-seq"
              className="ui-focus h-8 rounded-md border border-ui-field bg-ui-surface px-2 text-[13px]"
            >
              {cr.impactAnalyses.map((a) => (
                <option key={a.id} value={a.seq}>
                  #{a.seq} · {formatDateTime(a.createdAt)} · {a.createdByName}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {cr.hiddenImpactAnalyses > 0 && (
        <p className="text-[12px] text-ui-text-3">
          <span aria-hidden="true">🔒 </span>
          {t('cr.impact.hidden', { n: cr.hiddenImpactAnalyses })}
        </p>
      )}
      {snap.error && (
        <p role="alert" className="text-[13px] font-medium text-ui-err">
          {snap.error}
        </p>
      )}
      {snap.loading ? (
        <SkeletonRows rows={4} label={t('app.loading')} />
      ) : !d ? (
        <EmptyState title={t('cr.impact.none')} hint={t('cr.impact.noneHint')} />
      ) : (
        <>
          <p
            className="flex flex-wrap items-center gap-2 text-[12px] text-ui-text-3"
            data-testid="cr-impact-meta"
          >
            #{d.seq} · {formatDateTime(d.createdAt)} · {d.createdByName}
            <Badge
              tone={d.hashValid ? 'ok' : 'err'}
              glyph={d.hashValid ? '✓' : '✕'}
              data-testid="cr-impact-hash"
            >
              {d.hashValid ? t('cr.impact.hashValid') : t('cr.impact.hashInvalid')}
            </Badge>
            <code className="font-mono text-[11px]" title={d.hash}>
              SHA-256 {String(d.hash || '').slice(0, 12)}…
            </code>
          </p>
          <ImpactSummary data={{ ...d.data, totals: d.summary || d.data?.totals }} />
          {diff && <DiffView diff={diff} />}
          <ImpactTable data={d.data} />
        </>
      )}
    </div>
  )
}
