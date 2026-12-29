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
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../context/AppContext.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import { fieldLabel } from '../components/baselines/baselineUtils.js'
import { useProject } from '../context/ProjectContext.jsx'
import { Badge, Button, EmptyState, Select, Skeleton } from '../components/ui/index.js'
import { getAllMyWork, getMyWork } from '../services/reviewService.js'
import { CheckDraw } from '../components/approval/MotionBits.jsx'
import { useDataWritten } from '../utils/dataEvents.js'
import { useSuspectTotal } from '../hooks/useSuspectTotal.js'
import { releaseLock } from '../services/specDocumentsService.js'
import { PriorityChip, StatusChip } from '../components/changes/CrBadges.jsx'
import { localTaskLabel, openNotification } from '../components/review/notificationNav.js'
import ProjectAccessRequest from '../components/review/ProjectAccessRequest.jsx'
import { isAssignedTo } from '../utils/assignees.js'
import { formatDateTime } from '../utils/format.js'
import { emitApiError, emitNotice } from '../utils/notify.js'
import useHazardModule from '../hooks/useHazardModule.js'
import { HazardStatusBadge } from '../components/hazards/hazardBadges.jsx'
import { useVisiblePolling } from '../hooks/useVisiblePolling.js'
import { visibleWorkTotal } from '../hooks/useWorkCounts.js'
import MyAssignments from './MyAssignments.jsx'
import { INBOX_ICONS } from '../components/common/actionIcons.js'
import HeadingHelp from '../components/common/HeadingHelp.jsx'
import LoadError from '../components/common/LoadError.jsx'
import { IconFilter, IconLayers } from '../components/common/Icons.jsx'
import { IconDiff, IconLinkBreak } from '../components/common/glyphs.jsx'
import { useShell } from '../components/shell/ShellContext.jsx'
import NotificationBell from '../components/shell/NotificationBell.jsx'
import { DueTag } from '../components/approval/ApprovalDue.jsx'
import ContextActions, { actionTarget } from '../components/ui/ContextActions.jsx'
import { copyToClipboard } from '../utils/unsavedText.js'

export const INBOX_SECTIONS = [
  'documentApprovals',
  'documentChangesRequested',
  'projectAccessRequests',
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
const DOCUMENT_WORK = [...DOC_SECTIONS, 'baselineSignaturesRequested']
const titleKey = (k) => (DOC_SECTIONS.has(k) ? `bo.inbox.${k}` : `review.inbox.${k}`)
const SECTION_ICONS = {
  ...INBOX_ICONS,
  documentApprovals: INBOX_ICONS.approvalVotesRequested,
  documentChangesRequested: INBOX_ICONS.approvalsReturned,
}

// İşlerim sayfası boş bölümleri çizmez; diğer kullanımlar değişmez.
const HideEmptyContext = createContext(false)

// Kartlar alt alta ve tam genişliktedir. Başlık boyu yandaki bildirim panelininkiyle aynıdır.
const CARD = 'min-w-0 overflow-hidden rounded-xl border border-ui-line bg-ui-surface shadow-e1'
const CARD_HEAD = 'border-b border-ui-line px-4 py-2'

function Card({ id, title, count, children }) {
  const hideEmpty = useContext(HideEmptyContext)
  if (hideEmpty && !count) return null
  const Icon = SECTION_ICONS[id]
  return (
    <section
      aria-labelledby={`inbox-${id}`}
      data-testid={`inbox-${id}`}
      data-count={count}
      className={CARD}
    >
      <header className={CARD_HEAD}>
        <h2
          id={`inbox-${id}`}
          tabIndex={-1}
          className="flex min-h-7 items-center gap-2 text-[13px] font-semibold text-ui-text"
        >
          {Icon && <Icon size={16} className="shrink-0 text-ui-text-3" />}
          <span className="min-w-0">
            {title}{' '}
            <span className="tabular-nums text-ui-text-3" data-testid={`inbox-count-${id}`}>
              ({count})
            </span>
          </span>
        </h2>
      </header>
      {children}
    </section>
  )
}

/** Liste gelene kadar aynı ölçüde boş kart: gelince üstteki satır yerinden oynamaz. */
function CardSkeleton() {
  const { t } = useLang()
  return (
    <div role="status" aria-busy="true" aria-label={t('app.loading')} className={CARD}>
      <div className={CARD_HEAD}>
        <div className="flex min-h-7 items-center gap-2">
          <Skeleton className="h-4 w-4" />
          <Skeleton className="h-4 w-48" />
        </div>
      </div>
      <div className="divide-y divide-ui-line">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex gap-3 px-4 py-2.5">
            <div className="w-20 shrink-0 sm:w-24">
              <Skeleton className="h-4 w-20" />
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className={i % 2 ? 'h-4 w-1/3' : 'h-4 w-1/2'} />
              <Skeleton className="h-4 w-1/4" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/** Yandaki bildirim kartıyla aynı boydadır. */
function AllClear({ testId }) {
  const { t } = useLang()
  return (
    <div className={`flex-1 content-center ${CARD}`} data-testid={testId}>
      <EmptyState icon={<CheckDraw size={32} />} title={t('sn.work.allClear')} />
    </div>
  )
}

// Kod sütununun genişliği (--code) listedeki en uzun koda göredir ve bütün kartlarda aynıdır:
// başlıklar sayfa boyunca aynı hizada başlar. Telefonda uzun kod başlığa yer bırakmıyorsa başlık
// alta iner.
const LIST = 'grid grid-cols-[auto_minmax(0,1fr)_auto] divide-y divide-ui-line'
const ROW = 'col-span-full grid grid-cols-subgrid items-start hover:bg-ui-surface-2'

/**
 * Bütün satır türlerinin düzeni: üstte kod ve başlık, altta (`children`) durum, tarih ve neden.
 * Başlık iki satıra kadar açılır, tamamı ipucundadır; alttaki parçalar sığmayınca alta geçer.
 */
function RowBtn({ onClick, code, title, children, testId, context = false }) {
  return (
    <button
      type="button"
      data-context-delegate={context ? '' : undefined}
      onClick={onClick}
      data-testid={testId}
      className="ui-focus col-span-2 flex min-w-0 flex-wrap items-baseline gap-x-3 px-4 py-2 text-left focus-visible:ring-inset focus-visible:ring-offset-0 sm:grid sm:grid-cols-subgrid"
    >
      <span className="min-w-20 whitespace-nowrap font-mono text-xs font-semibold leading-5 text-ui-accent-soft-fg sm:min-w-[var(--code,6rem)]">
        {code}
      </span>
      <span className="min-w-0 grow basis-48">
        <span
          data-row-title=""
          title={title}
          className="line-clamp-2 break-words text-[13px] font-semibold leading-5 text-ui-text"
        >
          {title}
        </span>
        <span className="mt-1 flex min-h-5 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ui-text-3">
          {children}
        </span>
      </span>
    </button>
  )
}

const When = ({ at }) =>
  at ? <span className="whitespace-nowrap tabular-nums">{formatDateTime(at)}</span> : null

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
    ...(row.localStage ? { localStage: row.localStage } : { approval: true }),
    ...(changes ? { changes: true } : {}),
  }
}

// Doküman solda beklerken aynı işi haber veren bildirim sağda yinelenmez.
const TASK_NOTICES = new Set([
  'local_document_task',
  'approval_requested',
  'document_turn',
  'approval_changes_requested',
  'approval_resubmitted',
  'campaign_due_soon',
  'campaign_overdue',
])
/** `waiting`: soldaki listede bekleyen doküman kimlikleri. */
export const isListedTask = (n, waiting) =>
  !n.redacted && TASK_NOTICES.has(n.type) && waiting.has(n.target?.documentId)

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
    <Badge tone="warn" className="tabular-nums" data-testid={testId}>
      {t('bo.inbox.pendingChanges', { n: row.pendingChangeCount })}
    </Badge>
  )
}

/**
 * Bölüm satırlarını çizen saf bileşen; `go(target)` ve `release(lock)` dışarıdan gelir.
 * `filterSlot`: doküman süzgecinin çizileceği başlık satırı (öğe; null: henüz yok). Verilmezse süzgeç
 * listenin üstünde durur.
 */
export function InboxSections({
  assignmentCount = null,
  data,
  go,
  release,
  projectId = null,
  hideEmpty = false,
  onProject,
  onReload,
  allClear = true,
  filterSlot,
}) {
  const { t, lang } = useLang()
  const en = lang === 'en'
  const documentActions = (row) => (
    <span className="mt-2 flex h-5 items-center pr-2">
      <ContextActions
        label={row.code || row.title}
        items={[
          {
            key: 'review',
            label: en ? 'Open review panel' : 'Gözden geçirme panelini aç',
            onSelect: () => go(documentRowTarget(row)),
          },
          row.pendingChangeCount > 0 && {
            key: 'pending',
            icon: <IconDiff size={16} />,
            label: en ? 'Show pending changes' : 'Bekleyen değişiklikleri göster',
            onSelect: () => go(documentRowTarget(row, { changes: true })),
          },
          row.code && {
            key: 'copy',
            label: en ? 'Copy document code' : 'Doküman kodunu kopyala',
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
            icon: <IconFilter size={16} />,
            label: en ? 'Show work for this project' : 'Bu projenin işlerini göster',
            onSelect: onProject,
          },
        ]}
      />
    </span>
  )
  const [selectedDoc, setSelectedDoc] = useState('')
  // Use only document rows returned for this inbox. Item titles and codes are not links.
  const documents = new Map()
  const scope = projectId || data?.projectId
  if (hideEmpty) {
    for (const key of DOCUMENT_WORK) {
      for (const row of data?.[key] || []) {
        if (!row.documentId || row.redacted || (scope && row.projectId !== scope)) continue
        if (!documents.has(row.documentId)) {
          const label = DOC_SECTIONS.has(key)
            ? [row.code, row.title]
            : [row.documentCode, row.documentTitle]
          if (!label.some(Boolean)) continue
          documents.set(row.documentId, {
            label: label.filter(Boolean).join(' · '),
            rows: {},
            n: 0,
          })
        }
        const group = documents.get(row.documentId)
        ;(group.rows[key] ??= []).push(row)
        group.n++
      }
    }
  }
  const selected = documents.get(selectedDoc)
  const counts = selected ? {} : data?.counts || {}
  const hazardsOn = useHazardModule().enabled
  const mine = (rows) =>
    projectId ? rows.filter((r) => !r.projectId || r.projectId === projectId) : rows
  const empty = (key) => (
    <p className="px-4 py-3 text-[13px] text-ui-text-3" data-testid={`inbox-empty-${key}`}>
      {t(`${titleKey(key)}.empty`)}
    </p>
  )
  const list = (rows, render) =>
    rows.length === 0 ? null : <ul className={LIST}>{rows.map(render)}</ul>
  const sec = (k) => (selected ? selected.rows[k] || [] : mine(data?.[k] || []))
  const body = (k, render) => list(sec(k), render) || empty(k)
  const longestCode = Math.max(
    ...INBOX_SECTIONS.flatMap(sec).map(
      (r) => (r.code || r.itemCode || r.documentCode || '').length,
    ),
    0,
  )
  const accessRows = sec('projectAccessRequests')
  const accessCount = counts.projectAccessRequests ?? accessRows.length
  const roundLine = (r, extra) => (
    <span>
      {t('bo.inbox.round', { n: r.roundNo ?? '-' })}
      {extra ? ` · ${extra}` : ''}
    </span>
  )
  const grid = (
    <div
      className="space-y-3 empty:hidden"
      data-testid="inbox-sections"
      style={{ '--code': `max(6rem, ${Math.min(longestCode, 24)}ch)` }}
    >
      {/* Belge onayı en üsttedir: tur başına tek satır; karar belgede verilir. */}
      <Card
        id="documentApprovals"
        title={
          sec('documentApprovals').some((row) => row.localStage)
            ? en
              ? 'Document tasks'
              : 'Doküman görevleri'
            : t('bo.inbox.documentApprovals')
        }
        count={counts.documentApprovals ?? sec('documentApprovals').length}
      >
        {body('documentApprovals', (a) => {
          const st = myDocumentState(a)
          return (
            <li
              {...actionTarget}
              className={ROW}
              key={`${a.projectId}:${a.documentId}:${a.roundId ?? a.ownerStep ?? ''}`}
            >
              <RowBtn
                context
                onClick={() => go(documentRowTarget(a))}
                testId={`inbox-docapproval-${a.documentId}`}
                code={a.code}
                title={a.title}
              >
                <Badge
                  tone={a.ownerStep ? 'warn' : st.tone}
                  glyph={a.ownerStep ? '→' : st.glyph}
                  data-testid={`inbox-docstate-${a.documentId}`}
                >
                  {a.ownerStep
                    ? t(`bo.inbox.owner.${a.ownerStep}`)
                    : a.localStage
                      ? localTaskLabel(a.localStage, lang)
                      : t(st.key)}
                </Badge>
                <PendingBadge row={a} testId={`inbox-docapproval-pending-${a.documentId}`} />
                {!a.localStage &&
                  roundLine(a, a.sentBy?.name ? t('bo.inbox.sentBy', { name: a.sentBy.name }) : '')}
                {a.dueAt && (
                  <DueTag
                    dueAt={a.dueAt}
                    overdue={a.overdue}
                    testId={`inbox-docdue-${a.documentId}`}
                  />
                )}
                {a.overdue && a.ownerName && (
                  <span className="text-ui-text-2">
                    {t('bo.inbox.extendBy', { name: a.ownerName })}
                  </span>
                )}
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
      >
        {body('documentChangesRequested', (d) => (
          <li {...actionTarget} className={ROW} key={`${d.projectId}:${d.documentId}:${d.roundId}`}>
            <RowBtn
              context
              onClick={() => go(documentRowTarget(d))}
              testId={`inbox-docchanges-${d.documentId}`}
              code={d.code}
              title={d.title}
            >
              <PendingBadge row={d} testId={`inbox-docchanges-pending-${d.documentId}`} />
              {roundLine(d)}
              {(d.requests || []).map((q) => (
                <span
                  key={q.userId}
                  className="min-w-0 basis-full break-words text-ui-text-2"
                  data-testid={`inbox-docrequest-${d.documentId}-${q.userId}`}
                >
                  <span className="gx-requester font-semibold">{q.name}</span>
                  {q.comment ? `: ${q.comment}` : ''}
                </span>
              ))}
            </RowBtn>
            {documentActions(d)}
          </li>
        ))}
      </Card>
      <Card
        id="projectAccessRequests"
        title={t('review.inbox.projectAccessRequests')}
        count={accessCount}
      >
        {list(accessRows, (row) => (
          <ProjectAccessRequest key={`${row.projectId}:${row.id}`} row={row} onReload={onReload} />
        ))}
        {accessCount === 0 && empty('projectAccessRequests')}
        {accessCount > accessRows.length && (
          <p className="px-4 py-2 text-xs text-ui-text-2">
            {accessRows.length
              ? t('review.access.limited', { shown: accessRows.length, total: accessCount })
              : t('review.access.outsidePage')}
          </p>
        )}
      </Card>
      <Card
        id="retestsToDo"
        title={t('review.inbox.retestsToDo')}
        count={counts.retestsToDo ?? sec('retestsToDo').length}
      >
        {body('retestsToDo', (r) => (
          <li key={`${r.projectId}:${r.entityId}`} className={ROW}>
            <RowBtn
              onClick={() => go(r.target)}
              testId={`inbox-retest-${r.entityId}`}
              code={r.itemCode}
              title={r.title}
            >
              <Badge
                tone={r.phase === 'confirm' ? 'info' : 'warn'}
                glyph={r.phase === 'confirm' ? '✓' : '↻'}
              >
                {t(`retest.phase.${r.phase}`)}
              </Badge>
              <span className="min-w-0 break-words">
                {r.reason === 'requirementChanged'
                  ? t('retest.reason.requirement', {
                      codes: (r.requirementCodes || []).join(', '),
                    })
                  : t('retest.reason.test')}
              </span>
              <When at={r.changedAt} />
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
          <li key={p.proposalId} className={ROW}>
            <RowBtn
              onClick={() => go(p.target)}
              testId={`inbox-proposal-${p.proposalId}`}
              code={p.code}
              title={[p.itemCode, p.proposer?.name].filter(Boolean).join(' · ')}
            >
              <span>{fieldLabel(p.field, t, p.entityType)}</span>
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
          <li key={r.entityId} className={ROW}>
            <RowBtn
              onClick={() => go(r.target)}
              testId={`inbox-needs-${r.entityId}`}
              code={r.itemCode}
              title={r.title}
            >
              <span>
                {[
                  ['children', r.suspect?.fromChildren],
                  ['parent', r.suspect?.fromParent],
                  ['linked', r.suspect?.linked],
                ]
                  .filter(([, n]) => n)
                  .map(([why, n]) => t(`review.reason.${why}`, { n }))
                  .join(' · ')}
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
          <li key={b.signatoryId || `${b.baselineId}:${b.meaning}`} className={ROW}>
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
              code={b.documentCode}
              title={[b.name, b.versionLabel].filter(Boolean).join(' · ')}
            >
              <Badge tone="warn" glyph="✎">
                {b.meaningLabel || b.meaning}
              </Badge>
              <When at={b.createdAt} />
              {b.documentTitle && (
                <span className="min-w-0 basis-full break-words">{b.documentTitle}</span>
              )}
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
            <li key={[c.changeRequestId, c.documentId].filter(Boolean).join('-')} className={ROW}>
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
                testId={['inbox-cr', key, c.changeRequestId, c.documentId]
                  .filter(Boolean)
                  .join('-')}
                code={c.code}
                title={c.title}
              >
                <StatusChip status={c.status} />
                <PriorityChip priority={c.priority} />
                <When at={c.updatedAt} />
                {c.documentCode && (
                  <span className="line-clamp-2 min-w-0 basis-full break-words">
                    {[c.documentCode, c.intendedChange || c.documentTitle]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                )}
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
          <li key={`${w.entityType}:${w.entityId}`} className={ROW}>
            <RowBtn
              onClick={() => go(w.target)}
              testId={`inbox-workflow-${w.entityId}`}
              code={w.code}
              title={w.title}
            >
              <Badge tone="info" glyph="◉" data-testid="inbox-workflow-state">
                {w.stateName || w.state}
              </Badge>
              {(w.transitions || []).map((x) => (
                <span key={x.key}>→ {x.name}</span>
              ))}
              <When at={w.updatedAt} />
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
              <li key={`${h.projectId}:${h.hazardId}`} className={ROW}>
                <RowBtn
                  onClick={() => go(h.target)}
                  testId={`inbox-hazard-${key}-${h.hazardId}`}
                  code={h.code}
                  title={h.title}
                >
                  <HazardStatusBadge status={h.status} />
                  {h.riskClassLabel && (
                    <Badge tone="warn" glyph="▲" data-testid="inbox-hazard-class">
                      {h.riskClassLabel}
                    </Badge>
                  )}
                  <When at={h.updatedAt} />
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
            className="col-span-full flex items-start gap-3 px-4 py-2 hover:bg-ui-surface-2"
            data-testid={`inbox-lock-${l.entityId}`}
          >
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-semibold leading-5 text-ui-text">
                {t(`review.entity.${l.entityType}`)} · {formatDateTime(l.since)}
              </span>
              <span className="mt-1 block text-xs text-ui-text-3">
                {t('review.inbox.lockUntil', { at: formatDateTime(l.expiresAt) })}
              </span>
            </span>
            {l.entityType !== 'documentNode' && (
              <span className="-mr-2 flex h-5 shrink-0 items-center">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => release(l)}
                  data-testid={`inbox-release-${l.entityId}`}
                >
                  {t('review.inbox.release')}
                </Button>
              </span>
            )}
          </li>
        ))}
      </Card>
    </div>
  )
  if (!hideEmpty) return grid
  const filter = documents.size > 0 && (
    <>
      {selected && (
        <p role="status" className="text-xs text-ui-text-2">
          {t('review.inbox.documentMatches', { n: selected.n })}
        </p>
      )}
      <Select
        value={selected ? selectedDoc : ''}
        onChange={(event) => setSelectedDoc(event.target.value)}
        aria-label={t('review.inbox.byDocument')}
        className="max-sm:basis-full sm:max-w-56"
      >
        <option value="">{t('review.inbox.allDocuments')}</option>
        {[...documents].map(([id, { label }]) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </Select>
    </>
  )
  return (
    <HideEmptyContext.Provider value>
      {filter &&
        (filterSlot === undefined ? filter : filterSlot && createPortal(filter, filterSlot))}
      {allClear && !INBOX_SECTIONS.some((k) => (counts[k] ?? sec(k).length) > 0) && (
        <AllClear testId="inbox-all-clear" />
      )}
      {assignmentCount !== null && (
        <nav className="gx-work-jumps" aria-label={en ? 'Jump to work' : 'İş bölümüne git'}>
          {[
            [
              'inbox-documentApprovals',
              sec('documentApprovals').some((row) => row.localStage)
                ? en
                  ? 'Document tasks'
                  : 'Doküman görevleri'
                : en
                  ? 'Approvals'
                  : 'Onaylar',
              counts.documentApprovals ?? sec('documentApprovals').length,
            ],
            [
              'inbox-documentChangesRequested',
              en ? 'Requested changes' : 'Düzeltmeler',
              counts.documentChangesRequested ?? sec('documentChangesRequested').length,
            ],
            ['work-assignments', en ? 'Assignments' : 'Atamalarım', assignmentCount],
          ]
            .filter(([, , n]) => n > 0)
            .map(([id, label, n]) => (
              <button type="button" className="ui-focus" key={id} onClick={() => jumpToWork(id)}>
                {label} <strong>{n}</strong>
              </button>
            ))}
        </nav>
      )}
      {grid}
    </HideEmptyContext.Provider>
  )
}

/** Tüm projeler görünümü (madde 25): işler projeye göre gruplanır; her satır kendi projesinde açılır. */
export function AllProjectsWork({ data, goFor, release, onReload, allClear = true }) {
  const { t } = useLang()
  const [projectFilter, setProjectFilter] = useState(null)
  const groups = (data?.byProject || []).filter(
    (p) => visibleWorkTotal(p.counts) > 0 || (p.counts?.myLocks ?? 0) > 0,
  )
  const filtered = groups.find((project) => project.projectId === projectFilter)
  if (groups.length === 0) return !allClear ? null : <AllClear testId="allwork-clear" />
  return (
    <div className="space-y-6" data-testid="allwork">
      {filtered && (
        <Button size="sm" onClick={() => setProjectFilter(null)}>
          {t('inbox.allProjects')} · {groups.length}
        </Button>
      )}
      {(filtered ? [filtered] : groups).map((p) => (
        <ProjectWork
          key={p.projectId}
          project={p}
          data={data}
          go={goFor(p.projectId)}
          onReload={onReload}
          onProject={
            !filtered && groups.length > 1 ? () => setProjectFilter(p.projectId) : undefined
          }
          release={(l) => release(p.projectId, l)}
        />
      ))}
    </div>
  )
}

function ProjectWork({ project: p, data, ...rest }) {
  const [filterSlot, setFilterSlot] = useState(null)
  return (
    <section
      aria-labelledby={`allwork-${p.projectId}`}
      data-testid={`allwork-project-${p.projectId}`}
      className="space-y-3"
    >
      <div className="flex min-h-8 flex-wrap items-center gap-2">
        <h2
          id={`allwork-${p.projectId}`}
          className="mr-auto min-w-0 text-sm font-bold text-ui-text max-sm:basis-full"
        >
          {p.name}{' '}
          <span className="tabular-nums font-normal text-ui-text-3">
            ({visibleWorkTotal(p.counts)})
          </span>
        </h2>
        <div ref={setFilterSlot} className="contents" />
      </div>
      <InboxSections
        data={{ ...data, counts: p.counts }}
        projectId={p.projectId}
        filterSlot={filterSlot}
        hideEmpty
        {...rest}
      />
    </section>
  )
}

export default function ReviewHome({ onNavigate }) {
  const { t } = useLang()
  const shell = useShell()
  const [waiting, setWaiting] = useState(() => new Set())
  if (!shell?.v2) return <Tasks onNavigate={onNavigate} />
  return (
    <Tasks
      onNavigate={onNavigate}
      onDocuments={setWaiting}
      aside={
        <NotificationBell
          inline
          refresh={shell.notificationSeq}
          onNavigate={onNavigate}
          help={t('review.inbox.noticesHelp')}
          hide={(n) => isListedTask(n, waiting)}
        />
      }
    />
  )
}

/** Başlık satırında iş sayısı ve düğmeler; altında solda işler, sağda `aside` (bildirimler). */
function jumpToWork(id) {
  const target = document.getElementById(id)
  target?.focus({ preventScroll: true })
  target?.scrollIntoView({ block: 'start' })
}

function Tasks({ onNavigate, onDocuments, aside = null }) {
  const { t, lang } = useLang()
  const { currentUser } = useAuth()
  const app = useApp()
  const { projectId } = app
  const { activeProject } = useProject()
  const routerNavigate = useNavigate()
  // Yeni kabukta bu iki ekran sekme olarak zaten görünür.
  const shell = useShell()
  const classic = !shell?.v2
  const [state, setState] = useState({ loading: true, data: null, error: null })
  // A poll started before a decision must not restore the old request or count.
  const singleRead = useRef(0)
  const load = useCallback(async () => {
    if (!projectId) return
    const read = ++singleRead.current
    try {
      const data = await getMyWork(projectId, { limit: 50 })
      if (read === singleRead.current) setState({ loading: false, data, error: null })
    } catch (error) {
      if (read === singleRead.current) setState((s) => ({ ...s, loading: false, error }))
    }
  }, [projectId])
  useEffect(() => {
    setState({ loading: true, data: null, error: null })
    load()
  }, [load])
  const [filterSlot, setFilterSlot] = useState(null)
  // Tüm projeler anahtarı (madde 25): varsayılan tek proje; açıkken GET /me/work.
  const [all, setAll] = useState(false)
  const [allState, setAllState] = useState({ loading: true, data: null, error: null })
  const allRead = useRef(0)
  const loadAll = useCallback(async () => {
    const read = ++allRead.current
    try {
      const data = await getAllMyWork({ limit: 200 })
      if (read === allRead.current) setAllState({ loading: false, data, error: null })
    } catch (error) {
      if (read === allRead.current) setAllState((s) => ({ ...s, loading: false, error }))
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
  // Access decisions refresh the affected lists immediately below. The shell
  // still receives the apiClient write event for its independent work badge.
  useDataWritten(() => (all ? loadAll() : load()), {
    only: /^(?!\/project-access\/[^/]+\/[^/]+\/decide$)/,
  })
  const refreshAccess = (pid) => {
    if (all) loadAll()
    if (pid === projectId) load()
  }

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
  useEffect(() => {
    onDocuments?.(
      new Set([...DOC_SECTIONS].flatMap((key) => (sections?.[key] || []).map((r) => r.documentId))),
    )
  }, [sections, onDocuments])
  // Koleksiyon henüz gelmediyse sayı gösterilmez (0 ≠ bilinmiyor).
  const loaded = !app.loading && Array.isArray(app.requirements) && Array.isArray(app.testCases)
  const suspectCount = useSuspectTotal(projectId, state.data) || 0
  const assigned = useMemo(
    () =>
      loaded
        ? [...app.requirements, ...app.testCases].filter((r) => isAssignedTo(r, currentUser?.id))
            .length
        : 0,
    [loaded, app.requirements, app.testCases, currentUser?.id],
  )

  const failed = !cur.loading && cur.error && !cur.data
  const ready = !cur.loading && !failed
  // "Bekleyen iş yok" yalnız atanmış madde de yoksa yazılır.
  const summary = [
    total > 0 && t('review.inbox.total', { n: total }),
    assigned > 0 && t('review.inbox.assigned', { n: assigned }),
  ].filter(Boolean)
  if (!summary.length)
    summary.push(
      app.loading
        ? t('app.loading')
        : suspectCount > 0 && !all
          ? t('review.inbox.noneButSuspect', { n: suspectCount })
          : t('review.inbox.none'),
    )
  const allClear = !assigned && !app.loading
  // Satır yüklenirken de durur, sayılar gelince düğmeler yerinden oynamaz.
  const bar = (
    <div className="gx-page-bar">
      {!classic && (
        <HeadingHelp title={t('sn.ws.work')} help={t('sn.work.sub')}>
          <h1 className="text-base font-bold tracking-tight text-ui-text">{t('sn.ws.work')}</h1>
        </HeadingHelp>
      )}
      <div>
        {ready && (
          <p className="gx-page-count text-[13px] text-ui-text-2" data-testid="inbox-total">
            {summary.join(' ')}
          </p>
        )}
        {cur.loading && <Skeleton className="h-4 w-40" />}
      </div>
      <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
        <div ref={setFilterSlot} className="contents" />
        <Button
          onClick={() => onNavigate('suspect')}
          data-testid="review-open-suspect"
          data-icon-only=""
          // Sayı simgenin köşesine binmez, sağında durur.
          className={suspectCount > 0 ? '!w-auto !gap-1.5 !px-3' : ''}
        >
          <IconLinkBreak size={16} />
          <span className="max-sm:sr-only">{t('review.openSuspect')}</span>{' '}
          {suspectCount > 0 && (
            <span
              className="gx-suspect-count !static text-xs font-semibold tabular-nums text-ui-warn"
              data-testid="review-suspect-count"
            >
              {suspectCount}
            </span>
          )}
        </Button>
        <Button
          variant={all ? 'soft' : 'secondary'}
          aria-pressed={all}
          onClick={() => setAll((v) => !v)}
          data-testid="inbox-all-projects"
          data-icon-only=""
        >
          <IconLayers size={16} />
          <span className="max-sm:sr-only">{t('inbox.allProjects')}</span>
        </Button>
        {classic && (
          <Button
            onClick={() => onNavigate('link-workbench')}
            data-testid="review-open-link-workbench"
          >
            {t('lw.nav')}
          </Button>
        )}
      </div>
    </div>
  )
  const work = cur.loading ? (
    <CardSkeleton />
  ) : failed ? (
    <div className={`flex-1 ${CARD}`}>
      <LoadError
        error={cur.error}
        title={t('review.inbox.loadFailed')}
        onRetry={all ? loadAll : load}
        testId="inbox-error"
      />
    </div>
  ) : (
    <>
      {all ? (
        <AllProjectsWork
          data={allState.data}
          allClear={allClear}
          goFor={goFor}
          release={releaseIn}
          onReload={refreshAccess}
        />
      ) : (
        <InboxSections
          key={projectId}
          data={sections}
          assignmentCount={classic ? null : assigned}
          go={go}
          release={release}
          onReload={refreshAccess}
          allClear={allClear}
          filterSlot={filterSlot}
          hideEmpty
        />
      )}
    </>
  )
  // Only show destinations already available in this project's current inbox.
  const first = (key) =>
    sections?.[key]?.find((r) => r.documentId && !r.redacted && r.projectId === projectId)
  const approval = first('documentApprovals')
  const correction = first('documentChangesRequested')
  const recentDoc = shell?.lastDocument
  const focusLinks = [
    approval && [
      lang === 'en' ? 'Review' : 'İncele',
      approval.documentCode || approval.documentTitle,
      () => go(documentRowTarget(approval)),
    ],
    correction && [
      lang === 'en' ? 'Requested changes' : 'İstenen düzeltmeler',
      correction.documentCode || correction.documentTitle,
      () => go(documentRowTarget(correction, { changes: true })),
    ],
    assigned > 0 && [
      lang === 'en' ? 'See my assignments' : 'Atandığım maddeleri gör',
      assigned,
      () => jumpToWork('work-assignments'),
    ],
    recentDoc &&
      ![approval?.documentId, correction?.documentId].includes(recentDoc.id) && [
        lang === 'en' ? 'Resume' : 'Kaldığın yerden devam et',
        recentDoc.code || recentDoc.title,
        () => onNavigate('spec-document', 'doc=' + encodeURIComponent(recentDoc.id)),
      ],
  ].filter(Boolean)
  const assignedBlock =
    cur.loading || failed || all ? null : app.loading ? (
      <p role="status" data-testid="work-assigned-loading" className="sr-only">
        {t('app.loading')}
      </p>
    ) : (
      Array.isArray(app.requirements) && Array.isArray(app.testCases) && <MyAssignments embedded />
    )
  return (
    <div className="space-y-3" data-testid="review-home">
      {bar}
      {!classic && (
        <p className="gx-page-context">
          {[currentUser?.name, all ? t('inbox.allProjects') : activeProject?.name]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
      {!classic && !all && ready && focusLinks.length > 0 && (
        <section className="card gx-focus-links gx-today">
          <h2>{lang === 'en' ? 'Today’s focus' : 'Bugünün odağı'}</h2>
          {focusLinks.map(([label, code, action]) => (
            <button type="button" className="ui-focus" key={label} onClick={action}>
              <span>{label}</span>
              {code && <strong>{code}</strong>}
            </button>
          ))}
        </section>
      )}
      {!classic && <h2 className="sr-only">{t('review.inbox.waiting')}</h2>}
      <div className="gx-work-layout">
        <div className="gx-inbox-stack flex min-w-0 flex-col gap-3">{work}</div>
        {aside}
      </div>
      {assignedBlock && (
        <div
          id="work-assignments"
          tabIndex={-1}
          className="ui-focus min-w-0 max-w-full overflow-x-auto"
        >
          {assignedBlock}
        </div>
      )}
    </div>
  )
}
