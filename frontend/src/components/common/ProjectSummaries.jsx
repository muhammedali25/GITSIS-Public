// ============================================================================
//  ProjectSummaries.jsx — Pano için SALT OKUNUR özetler (2b-3, Y-7): onay politikası ve hiyerarşi
//  tutarlılığı. Düzenleme/onarım artık Proje ayarları sayfasındadır; kart ilgili sekmeye bağlanır.
// ============================================================================
import { useEffect, useState } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useProject } from '../../context/ProjectContext.jsx'
import { getApprovalPolicy, getHierarchyCheck } from '../../services/dataService.js'

function Frame({ id, title, status, tone, children, tab, onNavigate, canOpen }) {
  const { t } = useLang()
  return (
    <section className="card space-y-2 p-5" data-testid={id} aria-labelledby={`${id}-h`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`${id}-h`} className="text-sm font-bold text-slate-700 dark:text-slate-200">
          {title}
        </h3>
        {status && (
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
              tone === 'ok'
                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                : 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300'
            }`}
          >
            {status}
          </span>
        )}
      </div>
      {children}
      {canOpen && onNavigate && (
        <button
          type="button"
          data-testid={`${id}-link`}
          onClick={() => onNavigate('project-settings', `tab=${tab}`)}
          className="ui-focus rounded text-[13px] font-semibold text-ui-accent-soft-fg hover:underline"
        >
          {t('nav2.set.summary.open')}
        </button>
      )}
    </section>
  )
}

export function ApprovalPolicySummary({ onNavigate }) {
  const { t } = useLang()
  const { activeProjectId } = useProject()
  const { isProjectLead } = useAuth()
  const [p, setP] = useState(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!activeProjectId) return undefined
    let alive = true
    getApprovalPolicy(activeProjectId)
      .then((x) => alive && setP(x))
      .catch(() => alive && setFailed(true))
    return () => {
      alive = false
    }
  }, [activeProjectId])
  const on = (v) => (v ? t('nav2.set.on') : t('nav2.set.off'))
  return (
    <Frame
      id="approval-summary"
      title={t('policy.title')}
      tab="approval"
      onNavigate={onNavigate}
      canOpen={isProjectLead}
    >
      {failed && <p className="text-sm text-ui-err">{t('policy.loadError')}</p>}
      {!failed && !p && <p className="text-sm text-ui-text-3">{t('hcheck.loading')}</p>}
      {p && (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-[13px]">
          <dt className="text-ui-text-3">{t('policy.fourEyes')}</dt>
          <dd className="font-semibold text-ui-text">{on(p.requireFourEyes)}</dd>
          <dt className="text-ui-text-3">{t('policy.signature')}</dt>
          <dd className="font-semibold text-ui-text">{on(p.requireSignature)}</dd>
          <dt className="text-ui-text-3">{t('policy.minApprovers')}</dt>
          <dd className="font-semibold text-ui-text">{Number(p.minApprovers) || 1}</dd>
        </dl>
      )}
    </Frame>
  )
}

export function HierarchyCheckSummary({ onNavigate }) {
  const { t } = useLang()
  const { activeProjectId } = useProject()
  const { isProjectLead } = useAuth()
  const [r, setR] = useState(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!activeProjectId) return undefined
    let alive = true
    getHierarchyCheck(activeProjectId)
      .then((x) => alive && setR(x))
      .catch(() => alive && setFailed(true))
    return () => {
      alive = false
    }
  }, [activeProjectId])
  const issueCount = Object.values(r?.byCode || {}).reduce((a, b) => a + (Number(b) || 0), 0)
  return (
    <Frame
      id="hierarchy-summary"
      title={t('hcheck.title')}
      status={r ? (r.ok ? t('hcheck.ok') : t('hcheck.issues')) : null}
      tone={r?.ok ? 'ok' : 'warn'}
      tab="consistency"
      onNavigate={onNavigate}
      canOpen={isProjectLead || Boolean(r && !r.ok)}
    >
      {failed && <p className="text-sm text-ui-err">{t('hcheck.loadError')}</p>}
      {!failed && !r && <p className="text-sm text-ui-text-3">{t('hcheck.loading')}</p>}
      {r && (
        <p className="text-[13px] text-ui-text-2">
          {r.ok ? t('hcheck.okBody') : t('nav2.set.summary.issues', { n: issueCount })}
        </p>
      )}
    </Frame>
  )
}
