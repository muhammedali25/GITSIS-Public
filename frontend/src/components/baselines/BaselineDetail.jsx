import { versionNumber } from '../../utils/docRevision.js'
// ============================================================================
//  BaselineDetail.jsx — Seçili belge baseline'ının ayrıntısı: üst veri, sayılar, imza tablosu,
//  alındığı andaki ön koşul uyarıları, zincir uyumu, ana hat (bölüm numaralarıyla) ve gözden geçirme
//  kayıtları (GET …/baselines/:id).
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { baselineName } from '../../utils/baselineLabels.js'
import { Badge, Button, SkeletonRows } from '../ui/index.js'
import { formatDateTime, stripHtml } from '../../utils/format.js'
import { fixedReason } from '../../utils/serverText.js'
import { getDocBaseline } from '../../services/docBaselineService.js'
import { baselineErrorText } from './baselineUtils.js'
import SignaturesPanel from './SignaturesPanel.jsx'
import BaselineConsistency from './BaselineConsistency.jsx'
import PreconditionList from './PreconditionList.jsx'
import { IntegrityBadge } from './BaselineList.jsx'

export default function BaselineDetail({
  projectId,
  docId,
  baselineId,
  autoSign = false,
  readOnly = false,
  signaturesReadOnly = readOnly,
  onChanged,
  onCompare,
  onRestore,
  isLead,
}) {
  const { t } = useLang()
  const [state, setState] = useState({ loading: true, data: null, error: '' })
  const load = useCallback(async () => {
    try {
      setState({
        loading: false,
        data: await getDocBaseline(projectId, docId, baselineId),
        error: '',
      })
    } catch (e) {
      setState({ loading: false, data: null, error: baselineErrorText(e, t) })
    }
  }, [projectId, docId, baselineId, t])
  useEffect(() => {
    setState({ loading: true, data: null, error: '' })
    load()
  }, [load])

  if (state.loading) return <SkeletonRows rows={5} label={t('app.loading')} />
  if (state.error)
    return (
      <p role="alert" className="p-4 text-sm text-ui-err" data-testid="detail-error">
        {state.error}
      </p>
    )
  const b = state.data
  const c = b.counts || {}
  return (
    <div className="space-y-5 p-4" data-testid="baseline-detail">
      <header className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[15px] font-bold text-ui-text" data-testid="detail-name">
            {b.versionLabel && /^(GİTSİS|QDMS) • /.test(b.name)
              ? t('dmap.version', { label: versionNumber(b.versionLabel) })
              : baselineName(b.name, t)}
          </h2>
          {b.versionLabel && !/^(GİTSİS|QDMS) • /.test(b.name) && (
            <span className="rounded bg-ui-accent-soft px-1.5 py-0.5 font-mono text-xs font-bold text-ui-accent-soft-fg">
              {versionNumber(b.versionLabel)}
            </span>
          )}
          {b.kind === 'safety' && <Badge tone="neutral">{t('bl.kind.safety')}</Badge>}
          <IntegrityBadge integrity={b.integrity} />
        </div>
        <p className="text-xs text-ui-text-3">
          {formatDateTime(b.createdAt)} ·{' '}
          {/* Onaylanan sürümde yayımlayan, onay bölümünde yazar. */}
          {!b.approval && b.createdByName && <>{b.createdByName} · </>}
          <span className="font-mono" title={b.contentHash}>
            {String(b.contentHash || '').slice(0, 12)}
          </span>
        </p>
        {b.reason && (
          <p className="text-[13px] text-ui-text-2">
            <span className="font-semibold">{t('bl.list.reason')}:</span> {fixedReason(b.reason, t)}
          </p>
        )}
        {b.description && <p className="text-[13px] text-ui-text-2">{b.description}</p>}
        <p className="text-xs text-ui-text-3" data-testid="detail-counts">
          {t('bl.detail.counts', {
            nodes: c.nodes ?? 0,
            reqs: c.requirements ?? 0,
            tests: c.tests ?? 0,
            links: c.links ?? 0,
            ext: c.externalLinks ?? 0,
            comp: c.compliance ?? 0,
            reviews: c.reviewRecords ?? 0,
          })}
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          <Button size="sm" onClick={() => onCompare?.(b)} data-testid="detail-compare">
            {t('bl.act.compare')}
          </Button>
          {isLead && !readOnly && (
            <Button
              size="sm"
              variant="danger"
              onClick={() => onRestore?.(b)}
              data-testid="detail-restore"
            >
              {t('bl.act.restore')}
            </Button>
          )}
        </div>
      </header>

      {b.kind !== 'safety' && (
        <SignaturesPanel
          readOnly={signaturesReadOnly}
          projectId={projectId}
          docId={docId}
          baseline={b}
          autoSign={autoSign}
          onChanged={(res) => {
            setState((s) => ({ ...s, data: { ...s.data, ...res } }))
            onChanged?.(res)
          }}
        />
      )}

      <section aria-labelledby="det-warn-h" className="space-y-1.5">
        <h3 id="det-warn-h" className="text-sm font-bold text-ui-text">
          {t('bl.detail.warnings')}
        </h3>
        <PreconditionList warnings={b.warnings} projectId={projectId} docId={docId} />
      </section>

      <BaselineConsistency projectId={projectId} docId={docId} baselineId={b.id} />

      {(b.officeContent || b.outline?.length > 0) && (
        <section aria-labelledby="det-outline-h" className="space-y-1.5">
          <h3 id="det-outline-h" className="text-sm font-bold text-ui-text">
            {t('bl.detail.outline')}
          </h3>
          {b.officeContent && (
            <p role="status" className="text-sm text-ui-text-2">
              {t(`bl.office.view.${b.officeContent}`)}
            </p>
          )}
          {b.outline?.length > 0 && (
            <ul
              className="max-h-72 divide-y divide-ui-line overflow-y-auto rounded-md border border-ui-line text-[13px]"
              data-testid="detail-outline"
            >
              {(b.outline || []).map((o) => (
                <li
                  key={o.id}
                  className="flex items-baseline gap-2 px-3 py-1"
                  style={{ paddingLeft: `${12 + (o.depth || 0) * 14}px` }}
                >
                  <span className="w-12 shrink-0 font-mono text-xs text-ui-text-3">
                    {o.number || o.sectionNumber || ''}
                  </span>
                  {o.code && (
                    <span className="font-mono text-xs font-bold text-ui-accent-soft-fg">
                      {o.code}
                    </span>
                  )}
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    {o.title || o.heading || stripHtml(o.body).slice(0, 90)}
                  </span>
                  {o.itemVersion != null && (
                    <span className="text-[11px] tabular-nums text-ui-text-3">
                      v{o.itemVersion}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {b.reviewRecords?.length > 0 && (
        <section aria-labelledby="det-rec-h" className="space-y-1.5">
          <h3 id="det-rec-h" className="text-sm font-bold text-ui-text">
            {t('bl.detail.reviewRecords')}
          </h3>
          <ul className="space-y-1 text-[13px]">
            {b.reviewRecords.map((r) => (
              <li key={r.recordId} className="flex flex-wrap gap-2">
                <span className="font-mono text-xs font-bold">{r.campaignCode}</span>
                <span>{r.title}</span>
                {r.signed && (
                  <Badge tone="ok" glyph="✓">
                    {t('bl.sig.status.signed')}
                  </Badge>
                )}
                <span className="text-xs text-ui-text-3">{formatDateTime(r.closedAt)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
