// ============================================================================
//  ReviewHome.jsx — "İşlerim" (görev kutusu). GET /my-work: onayımı bekleyen belgeler (tur başına
//  tek satır), düzeltme istenen belgelerim, kararımı bekleyen öneriler, imzamı bekleyen
//  Baseline'lar, yeniden gözden geçirme gereken kayıtlar, yeniden koşulacak testler, değişiklik
//  talepleri, yaşam döngüsü geçişleri, tehlikeler ve düzenleme kilitlerim (bırakma). Her satır
//  ilgili yere götürür; belge satırı belgeyi onay paneliyle açar (07-belge-onayi).
//  Madde başı onay satırları ve gözden geçirme kampanyaları arayüzden kalktı (sunucu sayısı bu
//  bölümleri de içerebilir: toplam `visibleWorkTotal` ile görünen bölümlerden okunur).
//  V3: "Bana atananlar" (eski ayrı sayfa) bu sayfanın alt bölümüdür; menüden kalkan "Şüpheli
//  bağlar" buradaki düğmeden açılır. "Bağ kur" yeni kabukta sekmedir, burada yalnız klasik
//  görünümde düğme olarak durur (her iş tek yerde).
// ============================================================================
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../context/AppContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import { fieldLabel } from '../components/baselines/baselineUtils.js'
import { useProject } from '../context/ProjectContext.jsx'
import { Badge, Button, EmptyState, SkeletonRows } from '../components/ui/index.js'
import { getAllMyWork, getMyWork } from '../services/reviewService.js'
import { CheckDraw } from '../components/approval/MotionBits.jsx'
import { useDataWritten } from '../utils/dataEvents.js'
import { releaseLock } from '../services/specDocumentsService.js'
import { PriorityChip, StatusChip } from '../components/changes/CrBadges.jsx'
import { openNotification } from '../components/review/notificationNav.js'
import { formatDateTime } from '../utils/format.js'
import { emitApiError, emitNotice } from '../utils/notify.js'
import useHazardModule from '../hooks/useHazardModule.js'
import { HazardStatusBadge } from '../components/hazards/hazardBadges.jsx'
import { useVisiblePolling } from '../hooks/useVisiblePolling.js'
import { visibleWorkTotal } from '../hooks/useWorkCounts.js'
import MyAssignments from './MyAssignments.jsx'
import { INBOX_ICONS } from '../components/common/actionIcons.js'
import { useShell } from '../components/shell/ShellContext.jsx'
import NotificationBell from '../components/shell/NotificationBell.jsx'
import { DueTag } from '../components/approval/ApprovalDue.jsx'
import ContextActions, { actionTarget } from '../components/ui/ContextActions.jsx'
import { copyToClipboard } from '../utils/unsavedText.js'

export const INBOX_SECTIONS = [
  'documentApprovals',
  'documentChangesRequested',
  'proposalsAwaitingDecision',
  'retestsToDo',
  'needsReview',
  'baselineSignaturesRequested',
  'changeRequestsToAnalyse',
  'changeRequestsToDecide',
  'changeRequestsToImplement',
  'changeRequestsToVerify',
  'workflowTransitionsToDo',
  'hazardRisksToAccept',
  'hazardsOwned',
  'myLocks',
]
// Belge onayı bölümlerinin metinleri bo.inbox.* altındadır.
const DOC_SECTIONS = new Set(['documentApprovals', 'documentChangesRequested'])
const titleKey = (k) => (DOC_SECTIONS.has(k) ? `bo.inbox.${k}` : `review.inbox.${k}`)

// İşlerim sayfası boş bölümleri çizmez; diğer kullanımlar değişmez.
const HideEmptyContext = createContext(false)

function Card({ id, title, count, className = '', children }) {
  const hideEmpty = useContext(HideEmptyContext)
  if (hideEmpty && !count) return null
  const Icon = INBOX_ICONS[id]
  return (
    <section
      aria-labelledby={`inbox-${id}`}
      data-testid={`inbox-${id}`}
      data-count={count}
      className={`rounded-xl border border-ui-line bg-ui-surface shadow-e1 ${className}`}
    >
      <header className="flex items-center justify-between gap-2 border-b border-ui-line px-4 py-2.5">
        <h2
          id={`inbox-${id}`}
          className="flex items-center gap-1.5 text-[13px] font-semibold text-ui-text"
        >
          {Icon && <Icon size={15} className="shrink-0 text-ui-text-3" />}
          {title}{' '}
          <span className="tabular-nums text-ui-text-3" data-testid={`inbox-count-${id}`}>
            ({count})
          </span>
        </h2>
      </header>
      {children}
    </section>
  )
}

function RowBtn({ onClick, children, testId, layout = 'items-center gap-3', context = false }) {
  return (
    <button
      type="button"
      data-context-delegate={context ? '' : undefined}
      onClick={onClick}
      data-testid={testId}
      className={`ui-focus flex min-w-0 w-full ${layout} px-4 py-2 text-left text-[13px] hover:bg-ui-surface-2`}
    >
      {children}
    </button>
  )
}

const Code = ({ children }) => (
  <span className="shrink-0 font-mono text-xs font-bold text-ui-accent-soft-fg">{children}</span>
)

/**
 * Belge satırının hedefi: belge sayfası onay paneliyle (`approval=1`); bekleyen değişiklik
 * bağlantısı değişiklikler panelini de açar (`changes=1`). Proje satırın kendi projesidir.
 */
export function documentRowTarget(row, { changes = false } = {}) {
  return {
    ...(row.target || {}),
    page: 'document',
    projectId: row.projectId || row.target?.projectId,
    documentId: row.documentId,
    approval: true,
    ...(changes ? { changes: true } : {}),
  }
}

/** Onaylayanın bu turdaki durumu: rozet anahtarı, tonu ve glifi. */
export function myDocumentState(row) {
  if (row.myDecision === 'changes')
    return row.changedSinceMyDecision
      ? { key: 'bo.inbox.state.again', tone: 'warn', glyph: '↻' }
      : { key: 'bo.inbox.state.requested', tone: 'neutral', glyph: '✎' }
  if (row.myDecision === 'approve' || row.changedSinceMyDecision)
    return { key: 'bo.inbox.state.changed', tone: 'warn', glyph: '↺' }
  return { key: 'bo.inbox.state.waiting', tone: 'info', glyph: '○' }
}

/** Satır içindeki "n bekleyen değişiklik" rozeti (satırın tek tıklama hedefi satırın kendisidir). */
function PendingBadge({ row, testId }) {
  const { t } = useLang()
  if (!(row.pendingChangeCount > 0)) return null
  return (
    <Badge tone="warn" className="shrink-0 tabular-nums" data-testid={testId}>
      {t('bo.inbox.pendingChanges', { n: row.pendingChangeCount })}
    </Badge>
  )
}

/** Bölüm satırlarını çizen saf bileşen; `go(target)` ve `release(lock)` dışarıdan gelir. */
export function InboxSections({
  data,
  go,
  release,
  projectId = null,
  hideEmpty = false,
  onProject,
}) {
  const { t, lang } = useLang()
  const en = lang === 'en'
  const documentActions = (row) => (
    <ContextActions
      label={row.code || row.title}
      items={[
        {
          key: 'review',
          label: en ? 'Open Review Panel' : 'İnceleme Panelini Aç',
          onSelect: () => go(documentRowTarget(row)),
        },
        row.pendingChangeCount > 0 && {
          key: 'pending',
          label: en ? 'Show Pending Changes' : 'Bekleyen Değişiklikleri Göster',
          onSelect: () => go(documentRowTarget(row, { changes: true })),
        },
        row.code && {
          key: 'copy',
          label: en ? 'Copy Document Code' : 'Doküman Kodunu Kopyala',
          onSelect: async () => {
            const ok = await copyToClipboard(row.code)
            emitNotice('toast.raw', ok ? 'success' : 'error', {
              text: ok
                ? en
                  ? 'Code copied.'
                  : 'Kod kopyalandı.'
                : en
                  ? 'Could not copy the code.'
                  : 'Kod kopyalanamadı.',
            })
          },
        },
        onProject && {
          key: 'project',
          label: en ? 'Show Work for This Project' : 'Bu Projenin İşlerini Göster',
          onSelect: onProject,
        },
      ]}
    />
  )
  const counts = data?.counts || {}
  const hazardsOn = useHazardModule().enabled
  const mine = (rows) =>
    projectId ? rows.filter((r) => !r.projectId || r.projectId === projectId) : rows
  const empty = (key) => (
    <p className="px-4 py-3 text-[13px] text-ui-text-3" data-testid={`inbox-empty-${key}`}>
      {t(`${titleKey(key)}.empty`)}
    </p>
  )
  const list = (rows, render) =>
    rows.length === 0 ? null : <ul className="divide-y divide-ui-line">{rows.map(render)}</ul>
  const sec = (k) => mine(data?.[k] || [])
  const body = (k, render) => list(sec(k), render) || empty(k)
  const roundLine = (r, extra) => (
    <span className="block text-xs text-ui-text-3">
      {t('bo.inbox.round', { n: r.roundNo ?? '-' })}
      {extra ? ` · ${extra}` : ''}
    </span>
  )
  const grid = (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2" data-testid="inbox-sections">
      {/* Belge onayı en üstte ve tam genişlikte: tur başına tek satır; karar belgede verilir. */}
      <Card
        id="documentApprovals"
        title={t('bo.inbox.documentApprovals')}
        count={counts.documentApprovals ?? sec('documentApprovals').length}
        className="xl:col-span-2"
      >
        {body('documentApprovals', (a) => {
          const st = myDocumentState(a)
          return (
            <li
              {...actionTarget}
              className="flex items-center gap-1 pr-2"
              key={`${a.projectId}:${a.documentId}:${a.roundId}`}
            >
              <RowBtn
                context
                onClick={() => go(documentRowTarget(a))}
                testId={`inbox-docapproval-${a.documentId}`}
                layout="flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-3"
              >
                <Code>{a.code}</Code>
                <span className="w-full min-w-0 sm:w-auto sm:flex-1">
                  <span className="block truncate font-semibold text-ui-text">{a.title}</span>
                  {roundLine(
                    a,
                    a.sentBy?.name ? t('bo.inbox.sentBy', { name: a.sentBy.name }) : '',
                  )}
                  {a.dueAt && (
                    <DueTag
                      dueAt={a.dueAt}
                      overdue={a.overdue}
                      testId={`inbox-docdue-${a.documentId}`}
                    />
                  )}
                </span>
                <PendingBadge row={a} testId={`inbox-docapproval-pending-${a.documentId}`} />
                <Badge
                  tone={st.tone}
                  glyph={st.glyph}
                  data-testid={`inbox-docstate-${a.documentId}`}
                >
                  {t(st.key)}
                </Badge>
              </RowBtn>
              {documentActions(a)}
            </li>
          )
        })}
      </Card>
      <Card
        id="documentChangesRequested"
        title={t('bo.inbox.documentChangesRequested')}
        count={counts.documentChangesRequested ?? sec('documentChangesRequested').length}
        className="xl:col-span-2"
      >
        {body('documentChangesRequested', (d) => (
          <li
            {...actionTarget}
            className="flex items-center gap-1 pr-2"
            key={`${d.projectId}:${d.documentId}:${d.roundId}`}
          >
            <RowBtn
              context
              onClick={() => go(documentRowTarget(d))}
              testId={`inbox-docchanges-${d.documentId}`}
            >
              <Code>{d.code}</Code>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-ui-text">{d.title}</span>
                {roundLine(d)}
                {(d.requests || []).map((q) => (
                  <span
                    key={q.userId}
                    className="block break-words text-xs text-ui-text-2"
                    data-testid={`inbox-docrequest-${d.documentId}-${q.userId}`}
                  >
                    <span className="font-semibold text-ui-warn">{q.name}</span>
                    {q.comment ? `: ${q.comment}` : ''}
                  </span>
                ))}
              </span>
              <PendingBadge row={d} testId={`inbox-docchanges-pending-${d.documentId}`} />
            </RowBtn>
            {documentActions(d)}
          </li>
        ))}
      </Card>
      <Card
        id="retestsToDo"
        title={t('review.inbox.retestsToDo')}
        count={counts.retestsToDo ?? sec('retestsToDo').length}
        className="xl:col-span-2"
      >
        {body('retestsToDo', (r) => (
          <li key={`${r.projectId}:${r.entityId}`}>
            <RowBtn
              onClick={() => go(r.target)}
              testId={`inbox-retest-${r.entityId}`}
              layout="flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-3"
            >
              <Code>{r.itemCode}</Code>
              <span className="w-full min-w-0 sm:w-auto sm:flex-1">
                <span className="block truncate text-ui-text">{r.title}</span>
                <span className="block truncate text-xs text-ui-text-2">
                  {r.reason === 'requirementChanged'
                    ? t('retest.reason.requirement', {
                        codes: (r.requirementCodes || []).join(', '),
                      })
                    : t('retest.reason.test')}
                </span>
              </span>
              <Badge
                tone={r.phase === 'confirm' ? 'info' : 'warn'}
                glyph={r.phase === 'confirm' ? '✓' : '↻'}
              >
                {t(`retest.phase.${r.phase}`)}
              </Badge>
              {r.changedAt && (
                <span className="shrink-0 text-xs text-ui-text-3">
                  {formatDateTime(r.changedAt)}
                </span>
              )}
            </RowBtn>
          </li>
        ))}
      </Card>
      <Card
        id="proposalsAwaitingDecision"
        title={t('review.inbox.proposalsAwaitingDecision')}
        count={counts.proposalsAwaitingDecision ?? sec('proposalsAwaitingDecision').length}
      >
        {body('proposalsAwaitingDecision', (p) => (
          <li key={p.proposalId}>
            <RowBtn onClick={() => go(p.target)} testId={`inbox-proposal-${p.proposalId}`}>
              <Code>{p.code}</Code>
              <span className="min-w-0 flex-1 truncate text-ui-text">
                {p.itemCode} · {p.proposer?.name}
              </span>
              <span className="shrink-0 text-xs text-ui-text-3">
                {fieldLabel(p.field, t, p.entityType)}
              </span>
            </RowBtn>
          </li>
        ))}
      </Card>
      <Card
        id="needsReview"
        title={t('review.inbox.needsReview')}
        count={counts.needsReview ?? sec('needsReview').length}
      >
        {body('needsReview', (r) => (
          <li key={r.entityId}>
            <RowBtn onClick={() => go(r.target)} testId={`inbox-needs-${r.entityId}`}>
              <Code>{r.itemCode}</Code>
              <span className="min-w-0 flex-1 truncate text-ui-text">{r.title}</span>
              <span className="shrink-0 text-xs text-ui-text-3">
                {r.suspect?.fromChildren
                  ? t('review.reason.children', { n: r.suspect.fromChildren })
                  : ''}
                {r.suspect?.fromParent
                  ? t('review.reason.parent', { n: r.suspect.fromParent })
                  : ''}
                {r.suspect?.linked ? t('review.reason.linked', { n: r.suspect.linked }) : ''}
              </span>
            </RowBtn>
          </li>
        ))}
      </Card>
      <Card
        id="baselineSignaturesRequested"
        title={t('review.inbox.baselineSignaturesRequested')}
        count={counts.baselineSignaturesRequested ?? sec('baselineSignaturesRequested').length}
      >
        {body('baselineSignaturesRequested', (b) => (
          <li key={b.signatoryId || `${b.baselineId}:${b.meaning}`}>
            <RowBtn
              onClick={() =>
                go(
                  b.target || {
                    page: 'document',
                    projectId: b.projectId,
                    documentId: b.documentId,
                    baselineId: b.baselineId,
                  },
                )
              }
              testId={`inbox-baseline-${b.baselineId}-${b.meaning}`}
            >
              <Code>{b.documentCode}</Code>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-ui-text">
                  {b.name}
                  {b.versionLabel ? ` · ${b.versionLabel}` : ''}
                </span>
                <span className="block truncate text-xs text-ui-text-3">{b.documentTitle}</span>
              </span>
              <Badge tone="warn" glyph="✎">
                {b.meaningLabel || b.meaning}
              </Badge>
              <span className="shrink-0 text-xs text-ui-text-3">{formatDateTime(b.createdAt)}</span>
            </RowBtn>
          </li>
        ))}
      </Card>
      {[
        'changeRequestsToAnalyse',
        'changeRequestsToDecide',
        'changeRequestsToImplement',
        'changeRequestsToVerify',
      ].map((key) => (
        <Card
          key={key}
          id={key}
          title={t(`review.inbox.${key}`)}
          count={counts[key] ?? sec(key).length}
        >
          {body(key, (c) => (
            <li key={c.changeRequestId}>
              <RowBtn
                onClick={() =>
                  go(
                    c.target || {
                      page: 'change-request',
                      projectId: c.projectId,
                      changeRequestId: c.changeRequestId,
                    },
                  )
                }
                testId={`inbox-cr-${key}-${c.changeRequestId}`}
              >
                <Code>{c.code}</Code>
                <span className="min-w-0 flex-1 truncate text-ui-text">{c.title}</span>
                <StatusChip status={c.status} />
                <PriorityChip priority={c.priority} />
                <span className="shrink-0 text-xs text-ui-text-3">
                  {formatDateTime(c.updatedAt)}
                </span>
              </RowBtn>
            </li>
          ))}
        </Card>
      ))}
      <Card
        id="workflowTransitionsToDo"
        title={t('review.inbox.workflowTransitionsToDo')}
        count={counts.workflowTransitionsToDo ?? sec('workflowTransitionsToDo').length}
      >
        {body('workflowTransitionsToDo', (w) => (
          <li key={`${w.entityType}:${w.entityId}`}>
            <RowBtn onClick={() => go(w.target)} testId={`inbox-workflow-${w.entityId}`}>
              <Code>{w.code}</Code>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-ui-text">{w.title}</span>
                <span className="mt-0.5 flex flex-wrap items-center gap-1.5">
                  <Badge tone="info" glyph="◉" data-testid="inbox-workflow-state">
                    {w.stateName || w.state}
                  </Badge>
                  {(w.transitions || []).map((x) => (
                    <span key={x.key} className="text-xs text-ui-text-3">
                      → {x.name}
                    </span>
                  ))}
                </span>
              </span>
              <span className="shrink-0 text-xs text-ui-text-3">{formatDateTime(w.updatedAt)}</span>
            </RowBtn>
          </li>
        ))}
      </Card>
      {['hazardRisksToAccept', 'hazardsOwned']
        .filter((key) => hazardsOn || sec(key).length > 0 || counts[key] > 0)
        .map((key) => (
          <Card
            key={key}
            id={key}
            title={t(`review.inbox.${key}`)}
            count={counts[key] ?? sec(key).length}
          >
            {body(key, (h) => (
              <li key={`${h.projectId}:${h.hazardId}`}>
                <RowBtn onClick={() => go(h.target)} testId={`inbox-hazard-${key}-${h.hazardId}`}>
                  <Code>{h.code}</Code>
                  <span className="min-w-0 flex-1 truncate text-ui-text">{h.title}</span>
                  {h.riskClassLabel && (
                    <Badge tone="warn" glyph="▲" data-testid="inbox-hazard-class">
                      {h.riskClassLabel}
                    </Badge>
                  )}
                  <HazardStatusBadge status={h.status} />
                  <span className="shrink-0 text-xs text-ui-text-3">
                    {formatDateTime(h.updatedAt)}
                  </span>
                </RowBtn>
              </li>
            ))}
          </Card>
        ))}
      <Card
        id="myLocks"
        title={t('review.inbox.myLocks')}
        count={counts.myLocks ?? sec('myLocks').length}
      >
        {body('myLocks', (l) => (
          <li
            key={`${l.entityType}:${l.entityId}`}
            className="flex items-center gap-3 px-4 py-2 text-[13px]"
            data-testid={`inbox-lock-${l.entityId}`}
          >
            <span className="min-w-0 flex-1 truncate text-ui-text">
              {t(`review.entity.${l.entityType}`)} · {formatDateTime(l.since)}
            </span>
            <span className="shrink-0 text-xs text-ui-text-3">
              {t('review.inbox.lockUntil', { at: formatDateTime(l.expiresAt) })}
            </span>
            {l.entityType !== 'documentNode' && (
              <Button
                size="sm"
                onClick={() => release(l)}
                data-testid={`inbox-release-${l.entityId}`}
              >
                {t('review.inbox.release')}
              </Button>
            )}
          </li>
        ))}
      </Card>
    </div>
  )
  if (!hideEmpty) return grid
  return (
    <HideEmptyContext.Provider value>
      {!INBOX_SECTIONS.some((k) => (counts[k] ?? sec(k).length) > 0) && (
        <p
          className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-ui-line px-4 py-6 text-center text-sm text-ui-text-2"
          data-testid="inbox-all-clear"
        >
          <CheckDraw />
          {t('sn.work.allClear')}
        </p>
      )}
      {grid}
    </HideEmptyContext.Provider>
  )
}

/** Tüm projeler görünümü (madde 25): işler projeye göre gruplanır; her satır kendi projesinde açılır. */
export function AllProjectsWork({ data, goFor, release }) {
  const { t } = useLang()
  const [projectFilter, setProjectFilter] = useState(null)
  const groups = (data?.byProject || []).filter(
    (p) => visibleWorkTotal(p.counts) > 0 || (p.counts?.myLocks ?? 0) > 0,
  )
  const filtered = groups.find((project) => project.projectId === projectFilter)
  if (groups.length === 0)
    return (
      <p
        className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-ui-line px-4 py-6 text-center text-sm text-ui-text-2"
        data-testid="allwork-clear"
      >
        <CheckDraw />
        {t('sn.work.allClear')}
      </p>
    )
  return (
    <div className="space-y-6" data-testid="allwork">
      {filtered && (
        <Button size="sm" onClick={() => setProjectFilter(null)}>
          {t('inbox.allProjects')} · {groups.length}
        </Button>
      )}
      {(filtered ? [filtered] : groups).map((p) => (
        <section
          key={p.projectId}
          aria-labelledby={`allwork-${p.projectId}`}
          data-testid={`allwork-project-${p.projectId}`}
          className="space-y-3"
        >
          <h2 id={`allwork-${p.projectId}`} className="text-sm font-bold text-ui-text">
            {p.name}{' '}
            <span className="tabular-nums font-normal text-ui-text-3">
              ({visibleWorkTotal(p.counts)})
            </span>
          </h2>
          <InboxSections
            data={{ ...data, counts: p.counts }}
            projectId={p.projectId}
            go={goFor(p.projectId)}
            onProject={
              !filtered && groups.length > 1 ? () => setProjectFilter(p.projectId) : undefined
            }
            release={(l) => release(p.projectId, l)}
            hideEmpty
          />
        </section>
      ))}
    </div>
  )
}

export default function ReviewHome({ onNavigate }) {
  const shell = useShell()
  if (!shell?.v2) return <Tasks onNavigate={onNavigate} />
  return (
    <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(320px,32%)]">
      <div className="min-w-0">
        <Tasks onNavigate={onNavigate} />
      </div>
      <NotificationBell inline refresh={shell.notificationSeq} onNavigate={onNavigate} />
    </div>
  )
}

function Tasks({ onNavigate }) {
  const { t } = useLang()
  const app = useApp()
  const { projectId } = app
  const { activeProject } = useProject()
  const routerNavigate = useNavigate()
  // Yeni kabukta bu iki ekran sekme olarak zaten görünür.
  const classic = !useShell()?.v2
  const [state, setState] = useState({ loading: true, data: null, error: null })
  const load = useCallback(async () => {
    if (!projectId) return
    try {
      setState({ loading: false, data: await getMyWork(projectId, { limit: 50 }), error: null })
    } catch (error) {
      setState((s) => ({ ...s, loading: false, error }))
    }
  }, [projectId])
  useEffect(() => {
    setState({ loading: true, data: null, error: null })
    load()
  }, [load])
  // Tüm projeler anahtarı (madde 25): varsayılan tek proje; açıkken GET /me/work.
  const [all, setAll] = useState(false)
  const [allState, setAllState] = useState({ loading: true, data: null, error: null })
  const loadAll = useCallback(async () => {
    try {
      setAllState({ loading: false, data: await getAllMyWork({ limit: 200 }), error: null })
    } catch (error) {
      setAllState((s) => ({ ...s, loading: false, error }))
    }
  }, [])
  useEffect(() => {
    if (!all) return
    setAllState({ loading: true, data: null, error: null })
    loadAll()
  }, [all, loadAll])
  useVisiblePolling(load, 60 * 1000, { enabled: Boolean(projectId) && !all })
  useVisiblePolling(loadAll, 60 * 1000, { enabled: all })
  // Onay, karar, kilit açma gibi bir yazmadan sonra liste yoklamayı beklemez (sessiz okuma).
  useDataWritten(() => (all ? loadAll() : load()))

  const go = useCallback(
    (target) =>
      openNotification(
        { target, projectId },
        { app, activeProjectId: activeProject?.id, onNavigate, routerNavigate },
      ),
    [app, activeProject?.id, onNavigate, routerNavigate, projectId],
  )
  const release = useCallback(
    async (l) => {
      try {
        await releaseLock(projectId, l.entityType, l.entityId)
        emitNotice('review.inbox.released', 'success')
        load()
      } catch (e) {
        emitApiError(e)
      }
    },
    [projectId, load],
  )
  const goFor = useCallback(
    (pid) => (target) =>
      openNotification(
        { target, projectId: pid },
        { app, activeProjectId: activeProject?.id, onNavigate, routerNavigate },
      ),
    [app, activeProject?.id, onNavigate, routerNavigate],
  )
  const releaseIn = useCallback(
    async (pid, l) => {
      try {
        await releaseLock(pid, l.entityType, l.entityId)
        emitNotice('review.inbox.released', 'success')
        loadAll()
      } catch (e) {
        emitApiError(e)
      }
    },
    [loadAll],
  )
  const cur = all ? allState : state
  const total = visibleWorkTotal(cur.data?.counts)
  const sections = useMemo(() => state.data, [state.data])
  // Şüpheli bağ taşıyan gereksinim sayısı (yüklü liste; görünürlük sunucuda uygulanmıştır).
  const suspectCount = useMemo(
    () =>
      // Koleksiyon henüz gelmediyse sayı gösterilmez (0 ≠ bilinmiyor).
      !app.loading && Array.isArray(app.requirements)
        ? app.requirements.filter((r) => r.needsReview).length
        : 0,
    [app.requirements, app.loading],
  )

  if (cur.loading) return <SkeletonRows rows={6} label={t('app.loading')} />
  if (cur.error && !cur.data)
    return (
      <EmptyState
        title={cur.error.message}
        action={<Button onClick={all ? loadAll : load}>{t('app.retry')}</Button>}
      />
    )
  return (
    <div className="space-y-4" data-testid="review-home">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-[13px] text-ui-text-2" data-testid="inbox-total">
          {total ? t('review.inbox.total', { n: total }) : t('review.inbox.none')}
        </p>
        <Button
          size="sm"
          variant={all ? 'primary' : 'secondary'}
          aria-pressed={all}
          onClick={() => setAll((v) => !v)}
          data-testid="inbox-all-projects"
        >
          {t('inbox.allProjects')}
        </Button>
        <Button size="sm" onClick={() => onNavigate('suspect')} data-testid="review-open-suspect">
          {t('review.openSuspect')}
          {suspectCount > 0 && (
            <span
              className="ml-1 rounded-full bg-ui-warn-bg px-1.5 text-xs font-bold tabular-nums text-ui-warn"
              data-testid="review-suspect-count"
            >
              {suspectCount}
            </span>
          )}
        </Button>
        {classic && (
          <Button
            size="sm"
            onClick={() => onNavigate('link-workbench')}
            data-testid="review-open-link-workbench"
          >
            {t('lw.nav')}
          </Button>
        )}
      </div>
      {all ? (
        <AllProjectsWork data={allState.data} goFor={goFor} release={releaseIn} />
      ) : (
        <InboxSections data={sections} go={go} release={release} hideEmpty />
      )}
      {/* "Bana atananlar" proje koleksiyonlarından okunur; arka planda gelirken boş liste
          gösterilmez (yanıltıcı "atanan yok"). */}
      {all ? null : app.loading ? (
        <p
          role="status"
          data-testid="work-assigned-loading"
          className="border-t border-ui-line pt-4 text-[13px] text-ui-text-3"
        >
          {t('app.loading')}
        </p>
      ) : (
        Array.isArray(app.requirements) &&
        Array.isArray(app.testCases) && (
          <section data-testid="work-assigned" className="border-t border-ui-line pt-4">
            <MyAssignments embedded />
          </section>
        )
      )}
    </div>
  )
}
