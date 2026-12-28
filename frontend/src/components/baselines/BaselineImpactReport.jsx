// ============================================================================
//  BaselineImpactReport.jsx — "Etki raporu" (12 §6, §10.5): baseline aralığında değişen her madde için
//  yukarı zincirde etkilenen müşteri maddeleri (yol ile) ve yeniden koşulacak testler; XLSX dışa aktarma.
// ============================================================================
import { useEffect, useState } from 'react'
import Modal from '../common/Modal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, Button, EmptyState, SkeletonRows } from '../ui/index.js'
import {
  exportBaselineImpactReport,
  getBaselineImpactReport,
} from '../../services/changeService.js'
import { saveBlob } from '../../utils/download.js'
import { errorText } from '../../utils/errors.js'
import { emitApiError } from '../../utils/notify.js'
import { pathText } from '../impact/impactUtils.js'

const CHANGE_TONE = { added: 'ok', removed: 'err', changed: 'warn' }

export default function BaselineImpactReport({
  open,
  onClose,
  projectId,
  docId,
  from,
  to,
  canExport = false,
}) {
  const { t } = useLang()
  const [state, setState] = useState({ loading: true, res: null, error: '' })
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    let alive = true
    setState({ loading: true, res: null, error: '' })
    getBaselineImpactReport(projectId, docId, { from, to })
      .then((res) => alive && setState({ loading: false, res, error: '' }))
      .catch((e) => alive && setState({ loading: false, res: null, error: errorText(e, t) }))
    return () => {
      alive = false
    }
  }, [open, projectId, docId, from, to, t])
  const res = state.res
  const s = res?.summary
  const exportXlsx = async () => {
    setBusy(true)
    try {
      const { blob, filename } = await exportBaselineImpactReport(projectId, docId, { from, to })
      saveBlob(blob, filename)
    } catch (e) {
      emitApiError(e)
    } finally {
      setBusy(false)
    }
  }
  const cards = s
    ? [
        ['changedItems', s.changedItems],
        ['customerClauses', s.customerClauses],
        ['testsToRerun', s.testsToRerun],
        ['withCustomerImpact', s.withCustomerImpact],
      ]
    : []
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('ie.report.title')}
      help={t('ie.report.sub')}
      maxWidth="max-w-5xl"
      footer={
        <>
          {canExport && (
            <Button
              onClick={exportXlsx}
              loading={busy}
              disabled={!res}
              data-testid="ie-report-export"
            >
              {t('ie.export.xlsx')}
            </Button>
          )}
          <Button onClick={onClose}>{t('view.close')}</Button>
        </>
      }
    >
      <div data-testid="ie-report" className="space-y-3">
        {state.loading ? (
          <SkeletonRows rows={5} label={t('app.loading')} />
        ) : state.error ? (
          <p role="alert" className="text-[13px] font-medium text-ui-err">
            {state.error}
          </p>
        ) : (
          <>
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="ie-report-summary">
              {cards.map(([k, v]) => (
                <li
                  key={k}
                  data-testid={`ie-report-card-${k}`}
                  className="rounded-lg border border-ui-line px-3 py-2"
                >
                  <div className="text-[17px] font-semibold tabular-nums text-ui-text">{v}</div>
                  <div className="text-xs text-ui-text-2">{t(`ie.report.card.${k}`)}</div>
                </li>
              ))}
            </ul>
            {(res.items || []).length === 0 ? (
              <EmptyState title={t('ie.report.empty')} />
            ) : (
              <ul className="space-y-2" data-testid="ie-report-items">
                {res.items.map((it) => (
                  <li
                    key={`${it.change.entityType}:${it.change.entityId}`}
                    data-testid={`ie-report-item-${it.change.entityId}`}
                    className="rounded-lg border border-ui-line bg-ui-surface px-3 py-2 text-[13px]"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={CHANGE_TONE[it.change.change] || 'neutral'}>
                        {t(`ie.report.change.${it.change.change}`)}
                      </Badge>
                      <span className="font-mono text-xs font-bold text-ui-accent-soft-fg">
                        {it.change.code}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-ui-text">
                        {it.change.title}
                      </span>
                      {it.change.fromVersion != null && (
                        <span className="text-xs tabular-nums text-ui-text-3">
                          v{it.change.fromVersion} → v{it.change.toVersion ?? '—'}
                        </span>
                      )}
                    </div>
                    {(it.upward?.customerClauses || []).length > 0 && (
                      <ul className="mt-1 space-y-0.5 pl-2" data-testid="ie-report-clauses">
                        {it.upward.customerClauses.map((c) => (
                          <li key={c.id} className="flex flex-wrap items-center gap-2 text-[12px]">
                            <Badge tone="violet" glyph="§">
                              {c.clauseNo || t('ie.customerClause')}
                            </Badge>
                            <span className="font-mono font-bold">{c.code}</span>
                            <span className="text-ui-text-2">{c.title}</span>
                            <span className="font-mono text-[11px] text-ui-text-3">
                              {pathText(c.path, t('ie.hiddenStep'))}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {it.upward?.redacted > 0 && (
                      <p className="pl-2 text-[11px] text-ui-text-3">
                        <span aria-hidden="true">🔒 </span>
                        {t('ie.redacted', { n: it.upward.redacted })}
                      </p>
                    )}
                    {(it.downstreamTests || []).length > 0 && (
                      <ul
                        className="mt-1 flex flex-wrap gap-1.5 pl-2"
                        data-testid="ie-report-tests"
                      >
                        {it.downstreamTests.map((x) => (
                          <li key={x.id}>
                            <Badge tone="warn" glyph="⚗">
                              {x.code} · {t('ie.flag.rerun')}
                            </Badge>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}
