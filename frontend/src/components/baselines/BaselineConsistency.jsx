// ============================================================================
//  BaselineConsistency.jsx — Zincir uyumu (11 §7): bu baseline'ın dış bağlarındaki karşı uç sürümlerine
//  göre hangi üst / alt belge baseline'larıyla uyumlu olduğu. "Bu baseline, X ile uyumlu; Y'nin
//  baseline'ı yok." Karşı belgenin güncel hâli (değişti / eksik) ayrıca gösterilir.
// ============================================================================
import { useEffect, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { baselineName } from '../../utils/baselineLabels.js'
import { Badge, SkeletonRows } from '../ui/index.js'
import { getBaselineConsistency } from '../../services/docBaselineService.js'
import { baselineErrorText } from './baselineUtils.js'
import { formatDateTime } from '../../utils/format.js'

export default function BaselineConsistency({ projectId, docId, baselineId }) {
  const { t } = useLang()
  const [state, setState] = useState({ loading: true, data: null, error: '' })
  useEffect(() => {
    let alive = true
    setState({ loading: true, data: null, error: '' })
    getBaselineConsistency(projectId, docId, baselineId)
      .then((data) => alive && setState({ loading: false, data, error: '' }))
      .catch(
        (e) => alive && setState({ loading: false, data: null, error: baselineErrorText(e, t) }),
      )
    return () => {
      alive = false
    }
  }, [projectId, docId, baselineId, t])

  if (state.loading) return <SkeletonRows rows={3} label={t('app.loading')} />
  if (state.error)
    return (
      <p role="alert" className="text-[13px] text-ui-err">
        {state.error}
      </p>
    )
  const docs = state.data?.documents || []
  return (
    <section aria-labelledby="cons-h" data-testid="baseline-consistency" className="space-y-2">
      <h3 id="cons-h" className="text-sm font-bold text-ui-text">
        {t('bl.cons.title')}
      </h3>
      {docs.length === 0 && (
        <p className="text-[13px] text-ui-text-3" data-testid="cons-empty">
          {t('bl.cons.empty')}
        </p>
      )}
      <ul className="space-y-2">
        {docs.map((d) => {
          const consistent = d.baselines.filter((b) => b.consistent)
          const latest = d.latestConsistent
          const none = d.baselines.length === 0
          return (
            <li
              key={d.documentId}
              data-testid={`cons-doc-${d.documentId}`}
              className="rounded-md border border-ui-line bg-ui-surface px-3 py-2 text-[13px]"
            >
              <p className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-bold text-ui-accent-soft-fg">{d.code}</span>
                <span className="font-semibold text-ui-text">{d.title}</span>
                <span className="text-xs text-ui-text-3">
                  {d.direction.map((x) => t(`bl.cons.dir.${x}`)).join(' / ')} ·{' '}
                  {t('bl.cons.links', { n: d.linkCount })}
                </span>
              </p>
              <p className="mt-1" data-testid={`cons-verdict-${d.documentId}`}>
                {none ? (
                  <Badge tone="neutral" glyph="–">
                    {t('bl.cons.noBaseline')}
                  </Badge>
                ) : consistent.length ? (
                  <Badge tone="ok" glyph="✓">
                    {t('bl.cons.consistent', {
                      name: latest
                        ? `${baselineName(latest.name, t)} · ${latest.versionLabel || ''}`
                        : baselineName(consistent[0].name, t),
                    })}
                  </Badge>
                ) : (
                  <Badge tone="warn" glyph="!">
                    {t('bl.cons.none')}
                  </Badge>
                )}{' '}
                {d.live && (d.live.changed > 0 || d.live.missing > 0) && (
                  <Badge tone="warn" glyph="●">
                    {t('bl.cons.liveChanged', { n: d.live.changed, m: d.live.missing })}
                  </Badge>
                )}
              </p>
              {d.baselines.length > 0 && (
                <ul className="mt-1 space-y-0.5 text-xs text-ui-text-3">
                  {d.baselines.map((b) => (
                    <li key={b.baselineId} className="flex flex-wrap gap-2">
                      <span aria-hidden="true">{b.consistent ? '✓' : '✕'}</span>
                      <span className="text-ui-text-2">
                        {baselineName(b.name, t)}
                        {b.versionLabel ? ` · ${b.versionLabel}` : ''}
                      </span>
                      <span>{formatDateTime(b.createdAt)}</span>
                      {!b.consistent && (
                        <span>{t('bl.cons.mismatch', { a: b.mismatched, b: b.missing })}</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          )
        })}
      </ul>
      {state.data?.unplacedExternalLinks > 0 && (
        <p className="text-xs text-ui-text-3">
          {t('bl.cons.unplaced', { n: state.data.unplacedExternalLinks })}
        </p>
      )}
    </section>
  )
}
