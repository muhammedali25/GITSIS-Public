// ============================================================================
//  HierarchyCheckCard.jsx — "Hiyerarsi tutarliligi" karti (Dashboard).
//  GET /hierarchy/check: durum + koda gore sayilar + etkilenen gereksinimler
//  (?item= ile ilgili sayfada ayrinti modali). PM, "belirsiz olmayanlari onar"
//  (POST /hierarchy/reconcile) ile Satisfies bagi / ust atamalarini
//  otomatik tamamlayabilir (onay ister). Bilinmeyen kodlar ham gosterilir.
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import Modal from './Modal.jsx'
import { IconLoader } from './Icons.jsx'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { getHierarchyCheck, reconcileHierarchy } from '../../services/dataService.js'
import { componentKeyOf } from '../../utils/permissions.js'
import { projectPath } from '../../utils/routes.js'

const KNOWN_CODES = [
  'ORPHAN_NO_CANDIDATE',
  'ORPHAN_DERIVABLE',
  'ORPHAN_AMBIGUOUS',
  'ORPHAN_CLEARANCE',
  'MISSING_PRIMARY_LINK',
  'INVALID_PARENT_TYPE',
  'CYCLE',
]
const MAX_LISTED = 12

/**
 * Baseline geri yukleme onizleme/sonucundaki `hierarchy: { ok, byCode }`
 * uyarisi. HierarchyCheckCard ile AYNI etiketleri kullanir (hcheck.*).
 * `ok` true / veri yoksa hicbir sey cizmez.
 */
export function HierarchyByCodePanel({ hierarchy, testId = 'restore-hierarchy-warning' }) {
  const { t } = useLang()
  if (!hierarchy || hierarchy.ok !== false) return null
  const byCode = hierarchy.byCode || {}
  const codes = Object.keys(byCode).filter((c) => byCode[c] > 0)
  return (
    <div
      role="alert"
      data-testid={testId}
      className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200"
    >
      <p className="font-semibold">
        {t('hcheck.title')}: {t('hcheck.issues')}
      </p>
      <p className="mt-0.5 text-xs">{t('hcheck.restoreWarn')}</p>
      {codes.length > 0 && (
        <ul className="mt-1.5 flex flex-wrap gap-2" data-testid={`${testId}-counts`}>
          {codes.map((c) => (
            <li
              key={c}
              data-testid={`${testId}-count-${c}`}
              className="rounded-lg border border-amber-200 bg-white/60 px-2 py-0.5 text-xs dark:border-amber-900/50 dark:bg-slate-900/40"
            >
              <span className="font-bold tabular-nums">{byCode[c]}</span>{' '}
              {KNOWN_CODES.includes(c) ? t(`hcheck.code.${c}`) : c}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default function HierarchyCheckCard() {
  const { projectId, requirements, refresh } = useApp()
  const { isProjectLead } = useAuth()
  const { t } = useLang()
  const [report, setReport] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const [repairError, setRepairError] = useState('')
  const seq = useRef(0)

  const load = useCallback(async () => {
    if (!projectId) {
      setLoading(false)
      return
    }
    const mine = ++seq.current
    setLoading(true)
    setError('')
    try {
      const r = await getHierarchyCheck(projectId)
      if (mine !== seq.current) return
      setReport(r)
    } catch (e) {
      if (mine !== seq.current) return
      setReport(null)
      setError(e?.message || t('hcheck.loadError'))
    } finally {
      if (mine === seq.current) setLoading(false)
    }
  }, [projectId, t])

  useEffect(() => {
    load()
    return () => {
      seq.current += 1
    }
  }, [load])

  const repair = async () => {
    setBusy(true)
    setRepairError('')
    try {
      const r = await reconcileHierarchy(projectId)
      setResult(r)
      setConfirmOpen(false)
      await refresh?.()
      await load()
    } catch (e) {
      setRepairError(e?.message || t('hcheck.repairError'))
    } finally {
      setBusy(false)
    }
  }

  const codeLabel = (code) => (KNOWN_CODES.includes(code) ? t(`hcheck.code.${code}`) : code)
  const byCode = report?.byCode || {}
  const codes = Object.keys(byCode).filter((c) => byCode[c] > 0)
  const issues = Array.isArray(report?.issues) ? report.issues : []
  const reqOf = (iss) => {
    const r = iss.requirement
    if (!r) return null
    const id = typeof r === 'string' ? r : r.id
    const live = requirements.find((x) => x.id === id)
    return { id, text_id: r.text_id || live?.text_id || id, type: r.type || live?.type }
  }
  const hrefFor = (r) =>
    `${projectPath(projectId, r.type ? componentKeyOf('requirement', r.type) : 'pbs-tree')}?item=${encodeURIComponent(r.id)}`
  const listed = issues
    .map((iss) => ({ iss, r: reqOf(iss) }))
    .filter((x) => x.r)
    .slice(0, MAX_LISTED)

  return (
    <div className="card space-y-3 p-5" data-testid="hierarchy-check">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200">
          {t('hcheck.title')}
        </h3>
        {report && (
          <span
            data-testid="hcheck-status"
            className={
              'rounded-full px-2.5 py-0.5 text-xs font-bold ' +
              (report.ok
                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                : 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300')
            }
          >
            {report.ok ? t('hcheck.ok') : t('hcheck.issues')}
          </span>
        )}
      </div>

      {loading && (
        <div
          className="flex items-center gap-2 text-sm text-slate-400"
          data-testid="hcheck-loading"
        >
          <IconLoader size={16} className="animate-spin" /> {t('hcheck.loading')}
        </div>
      )}

      {!loading && error && (
        <div className="flex items-center gap-3">
          <p role="alert" data-testid="hcheck-error" className="text-sm text-rose-600">
            {error}
          </p>
          <button type="button" className="btn-secondary !py-1 text-xs" onClick={load}>
            {t('hcheck.retry')}
          </button>
        </div>
      )}

      {result && (
        <p role="status" data-testid="hcheck-result" className="text-sm text-emerald-600">
          {t('hcheck.repaired', {
            links: result.linksCreated ?? 0,
            parents: result.parentsSet ?? 0,
            remaining: result.remaining ?? 0,
          })}
        </p>
      )}

      {!loading && !error && report && (
        <>
          {report.ok ? (
            <p className="text-sm text-slate-600 dark:text-slate-300">{t('hcheck.okBody')}</p>
          ) : (
            <ul className="flex flex-wrap gap-2" data-testid="hcheck-counts">
              {codes.map((c) => (
                <li
                  key={c}
                  data-testid={`hcheck-count-${c}`}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-800/50"
                >
                  <span className="font-bold tabular-nums">{byCode[c]}</span>{' '}
                  <span className="text-slate-600 dark:text-slate-300">{codeLabel(c)}</span>
                </li>
              ))}
            </ul>
          )}

          {listed.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
                {t('hcheck.affected')}
              </p>
              <ul className="flex flex-wrap gap-1.5" data-testid="hcheck-affected">
                {listed.map(({ iss, r }, i) => (
                  <li key={`${iss.code}-${r.id}-${i}`}>
                    <Link
                      to={hrefFor(r)}
                      title={codeLabel(iss.code)}
                      className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-brand-600 hover:underline dark:bg-slate-800 dark:text-brand-400"
                    >
                      {r.text_id}
                    </Link>
                  </li>
                ))}
                {issues.length > listed.length && (
                  <li className="text-xs text-slate-400">
                    {t('hcheck.more', { n: issues.length - listed.length })}
                  </li>
                )}
              </ul>
            </div>
          )}

          {isProjectLead && !report.ok && (
            <div>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setRepairError('')
                  setConfirmOpen(true)
                }}
                data-testid="hcheck-repair"
              >
                {t('hcheck.repair')}
              </button>
              <p className="mt-1 text-[11px] text-slate-400">{t('hcheck.repairHint')}</p>
            </div>
          )}
        </>
      )}

      <Modal
        persistent
        open={confirmOpen}
        onClose={() => (busy ? undefined : setConfirmOpen(false))}
        title={t('hcheck.repairTitle')}
        maxWidth="max-w-md"
        footer={
          <>
            <button
              type="button"
              className="btn-primary disabled:opacity-60"
              onClick={repair}
              disabled={busy}
              data-testid="hcheck-repair-confirm"
            >
              {busy ? t('form.saving') : t('hcheck.repairConfirm')}
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setConfirmOpen(false)}
              disabled={busy}
            >
              {t('form.cancel')}
            </button>
          </>
        }
      >
        <p className="text-sm text-slate-700 dark:text-slate-200">{t('hcheck.repairBody')}</p>
        {repairError && (
          <p role="alert" data-testid="hcheck-repair-error" className="mt-2 text-sm text-rose-600">
            {repairError}
          </p>
        )}
      </Modal>
    </div>
  )
}
