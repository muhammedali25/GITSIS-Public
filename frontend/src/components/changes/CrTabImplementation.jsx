// ============================================================================
//  CrTabImplementation.jsx — "Uygulama": bu talep altında yazılan sürümler (`/changes`) ve hedef
//  başına ilerleme; doğrulanmış talepte kapanış engelleri.
// ============================================================================
import { useEffect, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, EmptyState, SkeletonRows } from '../ui/index.js'
import { getCrChanges } from '../../services/changeService.js'
import { formatDateTime } from '../../utils/format.js'
import { crErrorText } from './crUtils.js'
import { BlockerList } from './CloseDialog.jsx'
import { useCrItemCode } from './useCrItemCode.jsx'
import { IconHistory } from '../common/Icons.jsx'
import Meter from '../ui/Meter.jsx'

export default function CrTabImplementation({ projectId, cr, onOpenSuspects, onNavigate }) {
  const { t } = useLang()
  const renderCode = useCrItemCode(projectId, onNavigate, cr.targets, 'scope')
  const [state, setState] = useState({ loading: true, rows: [], error: '' })
  useEffect(() => {
    let alive = true
    getCrChanges(projectId, cr.id)
      .then((r) => alive && setState({ loading: false, rows: r.versions || [], error: '' }))
      .catch((e) => alive && setState({ loading: false, rows: [], error: crErrorText(e, t) }))
    return () => {
      alive = false
    }
  }, [projectId, cr.id, cr.version, t])
  const done = cr.targets.filter((x) => x.status !== 'pending').length
  const pct = cr.targets.length ? Math.round((done / cr.targets.length) * 100) : 0
  return (
    <div
      className="space-y-4 rounded-xl border border-ui-line bg-ui-surface shadow-e1 p-4"
      data-testid="cr-implementation"
    >
      <section>
        <h3 className="mb-1 text-sm font-semibold text-ui-text">{t('cr.impl.progress')}</h3>
        <div
          className="flex items-center gap-2"
          data-testid="cr-progress"
          data-done={done}
          data-total={cr.targets.length}
        >
          <Meter
            as="span"
            value={pct}
            label={t('cr.impl.progress')}
            valueText={t('cr.impl.progressText', { n: done, m: cr.targets.length })}
            className="h-2 w-48 bg-ui-surface-3"
          />
          <span className="text-[13px] tabular-nums text-ui-text-2">
            {t('cr.impl.progressText', { n: done, m: cr.targets.length })}
          </span>
        </div>
        <ul className="mt-2 space-y-0.5 text-[13px]">
          {cr.targets.map((x) => (
            <li key={x.id} className="flex items-center gap-2">
              <span className="text-xs">{renderCode(x)}</span>
              <Badge
                tone={
                  x.status === 'implemented' ? 'ok' : x.status === 'waived' ? 'warn' : 'neutral'
                }
              >
                {t(`cr.target.${x.status}`)}
              </Badge>
              {x.implementedVersion != null && (
                <span className="text-xs text-ui-text-3">v{x.implementedVersion}</span>
              )}
            </li>
          ))}
        </ul>
      </section>
      {cr.status === 'verified' && cr.closeBlockers?.length > 0 && (
        <section>
          <h3 className="mb-1 text-sm font-semibold text-ui-text">{t('cr.close.blocked')}</h3>
          <BlockerList blockers={cr.closeBlockers} waived={[]} onOpenSuspects={onOpenSuspects} />
        </section>
      )}
      <section>
        <h3 className="mb-1 text-sm font-semibold text-ui-text">{t('cr.impl.versions')}</h3>
        {state.loading ? (
          <SkeletonRows rows={3} label={t('app.loading')} />
        ) : state.error ? (
          <p role="alert" className="text-[13px] text-ui-err">
            {state.error}
          </p>
        ) : state.rows.length === 0 ? (
          <EmptyState icon={<IconHistory size={32} />} title={t('cr.impl.noVersions')} />
        ) : (
          <table className="w-full text-left text-[13px]" data-testid="cr-versions">
            <thead className="text-[11px] uppercase text-ui-text-3">
              <tr>
                <th scope="col" className="py-1 pr-3">
                  {t('ie.col.code')}
                </th>
                <th scope="col" className="py-1 pr-3">
                  {t('cr.impl.version')}
                </th>
                <th scope="col" className="py-1 pr-3">
                  {t('cr.impl.by')}
                </th>
                <th scope="col" className="py-1 pr-3">
                  {t('cr.col.updated')}
                </th>
                <th scope="col" className="py-1">
                  {t('cr.impl.note')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ui-line">
              {state.rows.map((v) => (
                <tr key={`${v.itemId}:${v.version ?? v.changedAt}`}>
                  {/* Belge düğümünde `code` serbest başlık olabilir: o satır sarılır. */}
                  <td
                    className={`py-1 pr-3 font-mono text-xs font-bold ${
                      v.itemKind === 'documentNode' ? '' : 'whitespace-nowrap'
                    }`}
                  >
                    {v.code}
                  </td>
                  {/* DOCX / XLSX kaydında öğe sürümü yoktur, dokümanın sürümü yazılır. */}
                  <td className="py-1 pr-3 tabular-nums">
                    {v.version == null ? v.versionLabel || '—' : `v${v.version}`}
                  </td>
                  <td className="py-1 pr-3">{v.changedByName}</td>
                  <td className="py-1 pr-3 text-xs text-ui-text-3">
                    {formatDateTime(v.changedAt)}
                  </td>
                  <td className="py-1 text-ui-text-2">{v.changeNote || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}
