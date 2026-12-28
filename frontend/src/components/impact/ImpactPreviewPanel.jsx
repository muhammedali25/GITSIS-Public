// ============================================================================
//  ImpactPreviewPanel.jsx — "Etkiyi göster" (12 §2, §10.2): kaydetmeden önce bekleyen değişikliğin
//  etkisini sunucuya sorar (yazmaz). Sade gösterim: gerçek veriden kurulan TEK cümlelik özet
//  (etkilenen madde, şüpheli olacak bağ, yeniden koşulacak test, düşecek onay, imzalı baseline) ve
//  etkilenen maddelerin kısa listesi (kod + başlık + neden; tıklanınca yeni sekmede açılır), 5'ten
//  fazlası "Tümünü göster" ile. Etki yoksa tek satır. Tam görünüme bağ korunur.
//  `manage_change_requests` izni olanlar için "Anlamı değiştirmeyen düzeltme" kutusu aynı sessiz satırda;
//  açıklaması kutunun ipucudur (title + aria-description).
// ============================================================================
import { useEffect, useRef, useState } from 'react'
import { useInRouterContext, useNavigate } from 'react-router-dom'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button } from '../ui/index.js'
import { previewImpact } from '../../services/changeService.js'
import { errorText } from '../../utils/errors.js'
import { projectPath } from '../../utils/routes.js'
import { itemLocation } from './impactNav.js'
import { impactSearch, nodeTypeText, redactedTotal } from './impactUtils.js'
import { ImpactDirections } from './ImpactSummary.jsx'

const EMPTY_PREVIEW = { busy: false, data: null, error: '' }
// Önizleme listesi için yeterli; tamamı "Tam etki görünümü"nde.
const PREVIEW_LIMIT = 50
const COLLAPSED = 5

function FullLink({ projectId, entityType, entityId, beforeNavigate }) {
  const { t } = useLang()
  const navigate = useNavigate()
  return (
    <button
      type="button"
      data-testid="impact-preview-full"
      className="ui-focus rounded text-xs font-semibold text-ui-accent-soft-fg hover:underline"
      onClick={async () => {
        if (beforeNavigate && !(await beforeNavigate())) return
        navigate(`${projectPath(projectId, 'impact')}?${impactSearch(entityType, entityId)}`)
      }}
    >
      {t('ie.preview.full')}
    </button>
  )
}

/** Özet cümlesinin parçaları (yalnız sıfırdan büyük olanlar). */
export function summaryParts(d, t) {
  const totals = d?.totals || {}
  const sp = d?.suspectPreview || {}
  const visible = (d?.nodes || []).filter((n) => n.id && !n.redacted).length
  const items = d?.visibleItemCount ?? totals.nodes ?? d?.total ?? visible
  const reset =
    totals.approvalsToReset ??
    (d?.origins || []).reduce((sum, origin) => sum + (origin.approvals?.wouldReset || 0), 0)
  const hiddenItems = redactedTotal(d || {})
  const parts = []
  if (items > 0) parts.push(t('ie.sum.items', { n: items }))
  if (d?.proposed?.cosmetic) parts.push(t('ie.sum.noSuspect'))
  else if (sp.total > 0) parts.push(t('ie.sum.suspect', { n: sp.total }))
  if (!d?.proposed?.cosmetic && sp.hidden > 0)
    parts.push(t('ie.sum.hiddenSuspect', { n: sp.hidden }))
  if (totals.testsToRerun > 0) parts.push(t('ie.sum.rerun', { n: totals.testsToRerun }))
  if (reset > 0) parts.push(t('ie.sum.reset', { n: reset }))
  if (totals.signedBaselines > 0) parts.push(t('ie.sum.signed', { n: totals.signedBaselines }))
  if (hiddenItems > 0) parts.push(t('ie.sum.hiddenItems', { n: hiddenItems }))
  return parts
}

/** Bir maddenin neden listede olduğu (kısa). */
function whyOf(node, suspectIds, t) {
  const why = []
  if (suspectIds.has(node.reason?.linkId)) why.push(t('ie.why.suspect'))
  if (node.rerunNeeded) why.push(t('ie.why.rerun'))
  if (node.approvals?.wouldReset > 0) why.push(t('ie.why.reset', { n: node.approvals.wouldReset }))
  if (node.baselines?.some((b) => b.signed)) why.push(t('ie.why.signed'))
  if (node.customerClause) why.push(t('ie.why.customer'))
  if (!why.length && node.reason?.fromCode)
    why.push(t('ie.why.linked', { code: node.reason.fromCode }))
  return why.join(', ')
}

function AffectedList({ data, getItemHref }) {
  const { t } = useLang()
  const [all, setAll] = useState(false)
  const nodes = (data.nodes || []).filter((n) => n.id && !n.redacted)
  if (!nodes.length) return null
  const suspectIds = new Set((data.suspectPreview?.links || []).map((l) => l.linkId))
  const shown = all ? nodes : nodes.slice(0, COLLAPSED)
  const total = data.totals?.nodes ?? data.total ?? nodes.length
  const notLoaded = Math.max(0, total - nodes.length)
  return (
    <div>
      <ul
        aria-label={t('ie.list.label')}
        data-testid="impact-preview-list"
        className="space-y-0.5 text-[13px]"
      >
        {shown.map((node) => {
          const href = getItemHref(node)
          const why = whyOf(node, suspectIds, t)
          const label = (
            <>
              <span className="font-mono text-xs font-bold text-ui-text">
                {node.code || nodeTypeText(node, t)}
              </span>
              {node.title && <span className="ml-1.5 text-ui-text">{node.title}</span>}
            </>
          )
          return (
            <li
              key={node.key || `${node.direction}:${node.id}`}
              data-testid="impact-preview-item"
              className="min-w-0 truncate"
            >
              {['up', 'down', 'side'].includes(node.direction) && (
                <span className="mr-1.5 text-xs text-ui-text-3">
                  {t(`ie.dir.${node.direction}`)}
                </span>
              )}
              {href ? (
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ui-focus rounded hover:underline"
                >
                  {label}
                </a>
              ) : (
                label
              )}
              {why && <span className="ml-1.5 text-xs text-ui-text-3">— {why}</span>}
            </li>
          )
        })}
      </ul>
      <div className="mt-0.5 flex flex-wrap items-center gap-3">
        {nodes.length > COLLAPSED && (
          <button
            type="button"
            aria-expanded={all}
            onClick={() => setAll((v) => !v)}
            data-testid="impact-preview-all"
            className="ui-focus rounded text-xs font-semibold text-ui-accent-soft-fg hover:underline"
          >
            {all ? t('ie.list.less') : t('ie.list.all', { n: nodes.length })}
          </button>
        )}
        {all && notLoaded > 0 && (
          <span className="text-xs text-ui-text-3">{t('ie.list.more', { n: notLoaded })}</span>
        )}
      </div>
    </div>
  )
}

export default function ImpactPreviewPanel({
  projectId,
  entityType,
  entityId,
  getChanges,
  // Maddenin açıldığı sürüm: arada otomatik kaydedilen değişiklikler de sorulur.
  sinceVersion,
  cosmetic = false,
  onCosmetic,
  canCosmetic = false,
  beforeNavigate,
  // Düğme çağıranın esnek satırına katılır (order 2), sonuç o satırın üstünde durur.
  inline = false,
  className = '',
}) {
  const { t } = useLang()
  const inRouter = useInRouterContext()
  const [state, setState] = useState(EMPTY_PREVIEW)
  const seq = useRef(0)
  // Değişiklik ya da kutu değişince eski sonuç bayatlar.
  const stamp = JSON.stringify([
    projectId,
    entityType,
    entityId,
    getChanges?.() ?? null,
    cosmetic,
    sinceVersion ?? null,
  ])
  const last = useRef(stamp)
  useEffect(() => {
    if (last.current !== stamp) {
      last.current = stamp
      seq.current += 1
      setState(EMPTY_PREVIEW)
    }
  }, [stamp])

  const run = async () => {
    const mine = ++seq.current
    setState({ ...EMPTY_PREVIEW, busy: true, stamp })
    try {
      const data = await previewImpact(projectId, entityType, entityId, {
        changes: getChanges?.() || {},
        cosmetic: Boolean(cosmetic),
        ...(Number.isInteger(sinceVersion) ? { sinceVersion } : {}),
        limit: PREVIEW_LIMIT,
        include: ['baselines', 'reviews', 'proposals', 'findings', 'approvals', 'runs'],
      })
      if (mine === seq.current) setState({ ...EMPTY_PREVIEW, data, stamp })
    } catch (e) {
      if (mine === seq.current) setState({ ...EMPTY_PREVIEW, error: errorText(e, t), stamp })
    }
  }

  const current = state.stamp === stamp ? state : EMPTY_PREVIEW
  const d = current.data
  const getItemHref = (node) => {
    if (!projectId || !['requirement', 'testcase'].includes(node.entityType)) return null
    const location = itemLocation(node)
    return location ? `${projectPath(projectId, location.page)}?${location.search}` : null
  }
  const parts = d && d.impact === 'some' ? summaryParts(d, t) : []
  return (
    <section
      data-testid="impact-preview"
      aria-label={t('ie.preview.title')}
      className={inline ? 'contents' : `space-y-1 ${className}`}
    >
      <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 ${inline ? 'order-2' : ''}`}>
        <Button
          size="sm"
          variant="ghost"
          onClick={run}
          loading={current.busy}
          data-testid="impact-preview-run"
          disabled={!entityId}
        >
          {t('ie.preview.run')}
        </Button>
        {canCosmetic && (
          <label
            className="flex items-center gap-1.5 text-xs text-ui-text-2"
            title={t('ie.cosmetic.help')}
          >
            <input
              type="checkbox"
              checked={cosmetic}
              onChange={(e) => onCosmetic?.(e.target.checked)}
              aria-description={t('ie.cosmetic.help')}
              data-testid="impact-cosmetic"
            />
            {t('ie.cosmetic.label')}
          </label>
        )}
      </div>
      {current.error && (
        <p role="alert" className="basis-full text-[13px] font-medium text-ui-err">
          {current.error}
        </p>
      )}
      {d && d.impact === 'none' && (
        <p data-testid="impact-preview-none" className="basis-full text-[13px] text-ui-text-2">
          {t(`ie.preview.none.${d.reason || 'NO_CHANGE'}`)}
        </p>
      )}
      {d && d.impact === 'some' && (
        <div data-testid="impact-preview-result" className="basis-full space-y-1">
          <p data-testid="impact-preview-summary" className="text-[13px] text-ui-text">
            {parts.length ? t('ie.sum.lead', { parts: parts.join('; ') }) : t('ie.sum.nothing')}{' '}
            {inRouter && (
              <FullLink
                projectId={projectId}
                entityType={entityType}
                entityId={entityId}
                beforeNavigate={beforeNavigate}
              />
            )}
          </p>
          <ImpactDirections data={d} />
          {d.proposed?.locked && <p className="text-xs text-ui-warn">{t('ie.preview.locked')}</p>}
          <AffectedList data={d} getItemHref={getItemHref} />
        </div>
      )}
    </section>
  )
}
