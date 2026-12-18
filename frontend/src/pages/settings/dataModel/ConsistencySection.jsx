// ============================================================================
//  ConsistencySection.jsx — "Tutarlılık": GET /data-model/check sonuçları koda göre (bağlantılı kayıtlarla) ve
//  belirsiz olmayan onarımlar için "Uzlaştır" (POST /data-model/reconcile, onay ister). Kural değişikliği hiçbir
//  kaydı silmez; kurala aykırı kalanlar burada listelenir. INACTIVE_* kodları bilgidir (geçerli kayıtlar).
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Modal from '../../../components/common/Modal.jsx'
import { useLang } from '../../../context/LanguageContext.jsx'
import { Badge, Button } from '../../../components/ui/index.js'
import * as svc from '../../../services/dataModelService.js'
import { componentKeyOf } from '../../../utils/permissions.js'
import { projectPath } from '../../../utils/routes.js'
import { SectionCard, errText } from './dmShared.jsx'

const INFO_CODES = ['INACTIVE_ITEM_TYPE', 'INACTIVE_LINK_TYPE']
const KNOWN = [
  'UNKNOWN_ITEM_TYPE',
  'INACTIVE_ITEM_TYPE',
  'UNKNOWN_LINK_TYPE',
  'INACTIVE_LINK_TYPE',
  'LINK_RULE_VIOLATION',
  'TREE_PARENT_RULE_VIOLATION',
]
const MAX_LISTED = 12

function ItemLink({ projectId, node }) {
  if (!node) return null
  const kind = node.kind === 'test' || node.entityType === 'testcase' ? 'test' : 'requirement'
  const page = node.type ? componentKeyOf(kind, node.type) : 'pbs-tree'
  const href = `${projectPath(projectId, page)}?item=${encodeURIComponent(node.id)}`
  return (
    <Link
      to={href}
      className="font-mono text-xs font-semibold text-ui-accent-soft-fg underline"
      data-testid={`chk-link-${node.id}`}
    >
      {node.text_id || node.id}
    </Link>
  )
}

function Issue({ projectId, issue, t }) {
  const items = issue.items || []
  return (
    <details
      className="rounded-md border border-ui-line bg-ui-surface-2 px-3 py-2"
      data-testid={`chk-code-${issue.code}`}
      open={items.length <= 4}
    >
      <summary className="cursor-pointer text-[13px] font-semibold text-ui-text">
        {KNOWN.includes(issue.code) ? t(`dm.check.code.${issue.code}`) : issue.code}{' '}
        <Badge tone={INFO_CODES.includes(issue.code) ? 'info' : 'warn'}>{issue.count}</Badge>
      </summary>
      <ul className="mt-1.5 space-y-1 text-[13px] text-ui-text-2">
        {items.slice(0, MAX_LISTED).map((it, i) => (
          <li key={it.linkId || it.id || i}>
            {it.linkId ? (
              <>
                <ItemLink projectId={projectId} node={it.from} /> →{' '}
                <ItemLink projectId={projectId} node={it.to} />{' '}
                <span className="text-xs text-ui-text-3">({it.rule || it.type})</span>
                {it.error && <div className="text-xs text-ui-text-3">{it.error}</div>}
              </>
            ) : (
              <>
                <ItemLink projectId={projectId} node={it} />{' '}
                <span className="text-xs text-ui-text-3">{it.title}</span>{' '}
                {it.type && <span className="font-mono text-xs text-ui-text-3">[{it.type}]</span>}
                {it.candidates?.length > 0 && (
                  <span className="text-xs text-ui-text-3">
                    {' '}
                    {t('dm.check.candidates', { n: it.candidates.length })}
                    {it.fixable ? ` · ${t('dm.check.fixable')}` : ''}
                  </span>
                )}
              </>
            )}
          </li>
        ))}
        {items.length > MAX_LISTED && (
          <li className="text-xs text-ui-text-3">
            {t('dm.check.more', { n: issue.count - MAX_LISTED })}
          </li>
        )}
      </ul>
    </details>
  )
}

export default function ConsistencySection({ projectId, model, canManage, loadUsage }) {
  const { t } = useLang()
  const [report, setReport] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setReport(await svc.getDataModelCheck(projectId))
    } catch (err) {
      setReport(null)
      setError(errText(err, t))
    } finally {
      setLoading(false)
    }
  }, [projectId, t])
  useEffect(() => {
    load()
  }, [load, model.version])

  const reconcile = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await svc.reconcileDataModel(projectId)
      setResult(res)
      setConfirm(false)
      if (res?.remaining) setReport(res.remaining)
      else await load()
      // Ağaç taşındıysa kayıtlar değişti: model sürümü değişmez ama kullanım sayıları tazelenmeli.
      loadUsage?.()
    } catch (err) {
      setError(errText(err, t))
      setConfirm(false)
    } finally {
      setBusy(false)
    }
  }

  const issues = report?.issues || []
  const fixable =
    issues.some(
      (i) => i.code === 'TREE_PARENT_RULE_VIOLATION' && (i.items || []).some((x) => x.fixable),
    ) || Object.keys(report?.hierarchy?.byCode || {}).length > 0

  return (
    <SectionCard
      id="consistency"
      title={t('dm.check.title')}
      desc={t('dm.check.desc')}
      action={
        <div className="flex gap-2">
          <Button size="sm" onClick={load} loading={loading} data-testid="chk-refresh">
            {t('dm.check.refresh')}
          </Button>
          {canManage && (
            <Button
              size="sm"
              variant="primary"
              disabled={!report || report.ok || !fixable}
              onClick={() => setConfirm(true)}
              data-testid="chk-reconcile"
            >
              {t('dm.check.reconcile')}
            </Button>
          )}
        </div>
      }
    >
      {error && (
        <p role="alert" className="mt-3 text-[13px] font-medium text-ui-err">
          {error}
        </p>
      )}
      {result && (
        <p
          role="status"
          className="mt-3 text-[13px] font-medium text-ui-ok"
          data-testid="chk-result"
        >
          {t('dm.check.reconciled', {
            moved: result.treeMoved ?? 0,
            links: result.linksCreated ?? 0,
            parents: result.parentsSet ?? 0,
          })}
        </p>
      )}
      {report && (
        <div className="mt-3 space-y-2">
          <p className="flex flex-wrap items-center gap-2 text-[13px] text-ui-text-2">
            <Badge tone={report.ok ? 'ok' : 'warn'} data-testid="chk-status">
              {report.ok ? t('dm.check.ok') : t('dm.check.issues')}
            </Badge>
            {report.counts && (
              <span className="text-xs text-ui-text-3">
                {t('dm.check.counts', {
                  req: report.counts.requirements,
                  tests: report.counts.testCases,
                  links: report.counts.links,
                  rules: report.counts.rules,
                })}
              </span>
            )}
          </p>
          {issues.map((i) => (
            <Issue key={i.code} projectId={projectId} issue={i} t={t} />
          ))}
          {report.hierarchy && report.hierarchy.ok === false && (
            <div
              className="rounded-md border border-ui-line bg-ui-surface-2 px-3 py-2"
              data-testid="chk-hierarchy"
            >
              <p className="text-[13px] font-semibold text-ui-text">{t('dm.check.hierarchy')}</p>
              <ul className="mt-1 flex flex-wrap gap-2 text-xs text-ui-text-2">
                {Object.entries(report.hierarchy.byCode || {}).map(([c, n]) => (
                  <li key={c}>
                    <span className="font-bold tabular-nums">{n}</span>{' '}
                    {t(`hcheck.code.${c}`) !== `hcheck.code.${c}` ? t(`hcheck.code.${c}`) : c}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {!issues.length && report.ok && (
            <p className="text-[13px] text-ui-text-3">{t('dm.check.none')}</p>
          )}
        </div>
      )}
      <Modal
        open={confirm}
        onClose={() => setConfirm(false)}
        title={t('dm.check.confirmTitle')}
        footer={
          <>
            <Button variant="primary" loading={busy} onClick={reconcile} data-testid="chk-confirm">
              {t('dm.check.confirm')}
            </Button>
            <Button onClick={() => setConfirm(false)} disabled={busy}>
              {t('form.cancel')}
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-ui-text">{t('dm.check.confirmBody')}</p>
      </Modal>
    </SectionCard>
  )
}
