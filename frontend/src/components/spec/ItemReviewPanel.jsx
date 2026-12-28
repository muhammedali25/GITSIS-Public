import { lazy, Suspense, useCallback, useEffect, useId, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useItemAddress } from '../../hooks/useItemAddress.js'
import { getDisplayLabel } from '../../utils/format.js'
import CommentTextContext from './CommentTextContext.jsx'
import { IconButton, SidePanel } from '../ui/index.js'
import { TabList, tabPanelProps } from '../common/Tabs.jsx'
import {
  IconArrowDown,
  IconArrowLeft,
  IconArrowUp,
  IconShield,
  IconComment,
  IconLink,
  IconHistory,
  IconFlask,
} from '../common/Icons.jsx'
import QualityPanel from '../quality/QualityPanel.jsx'
import DiscussionTab from '../review/DiscussionTab.jsx'
import { useThreads } from '../review/useThreads.js'
import { useDiscussionCtx } from '../review/DiscussionContext.js'
import LinksTab from '../shell/LinksTab.jsx'
import ItemVersionsTab from '../baselines/ItemVersionsTab.jsx'
import TimelineTab from '../timeline/TimelineTab.jsx'

const TestRunsTab = lazy(() => import('../tests/TestRunsTab.jsx'))
const tabs = [
  ['quality', 'qa.tab', IconShield],
  ['comments', 'ap.tab.comments', IconComment],
  ['links', 'ap.tab.links', IconLink],
  ['history', 'view.tab.history', IconHistory],
]

// Belgedeki maddeyi incelemek için. İçerik düzenleyicisini ve onay sürecini burada açmayız.
export default function ItemReviewPanel({
  documentNode,
  projectId,
  row,
  kind,
  canComment,
  canResolve,
  sectionQuality,
  reviewNotes,
  // Yorum yazılamıyorsa nedeni ve yapılabilecek iş.
  commentNote = null,
  showTextContext = false,
  reviewCount = 0,
  onThreadsChanged,
  commentRequest,
  showRuns = false,
  canRecordRun = false,
  onPrev,
  onNext,
  onClose,
  onOpenLinked,
  // Bağlantılar sekmesinde ekleme (SpecDocument canAddLink) ve eksik çipinden gelen istek.
  canManageLinks = false,
  addRequest = null,
  onAddOpened,
  // Son açık sekme: madde değişince korunur.
  initialTab = 'comments',
  onTabChange,
  // Başka dokümandaki maddeden gelindiyse geri dönüş.
  onBack,
  canRevert = false,
  onReverted,
  askRevertReason = true,
}) {
  const { t } = useLang()
  const uid = useId()
  const discussion = useDiscussionCtx()
  const request = discussion?.tabRequest
  const runs = showRuns && kind === 'testcase'
  const address = useItemAddress(row.id)
  const urlRun = runs && !address?.get('thread') ? address?.get('run') : null
  const visibleTabs = runs ? [...tabs, ['runs', 'tv.tab.runs', IconFlask]] : tabs
  const [tab, setTabState] = useState(() =>
    visibleTabs.some(([key]) => key === initialTab) ? initialTab : 'comments',
  )
  const reportTab = useRef(null)
  reportTab.current = onTabChange
  const setTab = useCallback((key) => {
    setTabState(key)
    reportTab.current?.(key)
  }, [])
  const [eventsOpen, setEventsOpen] = useState(false)
  useEffect(() => {
    if (urlRun) setTab('runs')
  }, [urlRun, setTab])
  useEffect(() => {
    if (!commentRequest) return
    const key = commentRequest.tab
    setTab(key === 'links' || key === 'history' || (runs && key === 'runs') ? key : 'comments')
  }, [commentRequest, runs, setTab])
  useEffect(() => {
    if (!runs && tab === 'runs') setTab('comments')
  }, [runs, tab, setTab])
  const panel = useRef(null)
  const api = useThreads(projectId, kind, row.id, { onMutated: onThreadsChanged })
  // Earlier versions could post to the containing node during initial load.
  // Keep these discussions accessible without moving or duplicating history.
  const previous = useThreads(projectId, 'documentNode', documentNode?.id, {
    onMutated: onThreadsChanged,
    enabled: Boolean(documentNode?.id && !reviewNotes),
  })
  const older = documentNode?.id && !reviewNotes ? previous.threads : []
  const count = reviewNotes
    ? reviewCount
    : [...api.threads, ...older].filter((thread) => thread.status !== 'resolved').length
  useEffect(() => {
    if (request?.entityId === row.id) setTab('comments')
  }, [request?.nonce, request?.entityId, row.id, setTab])
  useEffect(() => {
    if (panel.current) panel.current.scrollTop = 0
    setEventsOpen(false)
  }, [tab])
  const name = getDisplayLabel(row).text
  return (
    <SidePanel
      onClose={onClose}
      closeLabel={t('view.close')}
      eyebrow={
        <span className="flex min-h-7 min-w-0 items-center gap-1">
          {onBack && (
            <IconButton
              size="sm"
              className="-ml-1.5"
              label={t('spec.record.back')}
              onClick={onBack}
              data-testid="panel-back"
            >
              <IconArrowLeft size={15} />
            </IconButton>
          )}
          <span className="truncate font-mono text-xs font-medium text-ui-text-2">
            {row.text_id}
          </span>
        </span>
      }
      title={name || t(kind === 'testcase' ? 'spec.kind.testItem' : 'spec.kind.requirement')}
      actions={
        <>
          <IconButton
            size="sm"
            label={t('shell.panel.prev')}
            shortcut="K"
            disabled={!onPrev}
            onClick={onPrev}
            data-testid="panel-prev"
          >
            <IconArrowUp size={15} />
          </IconButton>
          <IconButton
            size="sm"
            label={t('shell.panel.next')}
            shortcut="J"
            disabled={!onNext}
            onClick={onNext}
            data-testid="panel-next"
          >
            <IconArrowDown size={15} />
          </IconButton>
        </>
      }
    >
      <div className="flex h-full min-h-0 flex-col" data-testid="item-review-panel">
        <TabList
          idPrefix={uid}
          value={tab}
          ariaLabel={t('view.tabsLabel')}
          onChange={setTab}
          testIdPrefix="view-tab-"
          className={`mx-3 my-2 grid shrink-0 ${runs ? 'grid-cols-5' : 'grid-cols-4'} gap-0.5 rounded-xl bg-ui-surface-2 p-1`}
          tabClassName={(active) =>
            'ui-focus min-w-0 rounded-lg py-1.5 text-xs font-semibold transition-colors motion-reduce:transition-none ' +
            (active
              ? 'bg-ui-surface text-ui-accent-soft-fg shadow-e1'
              : 'text-ui-text-2 hover:bg-ui-surface-3 hover:text-ui-text')
          }
          tabs={visibleTabs.map(([key, label, Icon]) => ({
            key,
            label: (
              <span className="flex flex-col items-center gap-1">
                <span className="relative inline-flex">
                  <Icon size={16} />
                  {key === 'comments' && count > 0 && (
                    <span
                      className="absolute left-full top-0 ml-0.5 rounded-full bg-ui-accent-soft px-1 text-xs leading-4 tabular-nums text-ui-accent-soft-fg"
                      data-testid="view-tab-count-comments"
                    >
                      {count > 99 ? '99+' : count}
                    </span>
                  )}
                </span>
                <span className="max-w-full truncate">{t(label)}</span>
              </span>
            ),
          }))}
        />
        <div
          className="spec-panel-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain pb-4 pt-1"
          ref={panel}
        >
          {/* Yazılmakta olan yorum, başka bir sekmeye bakıldığında kaybolmasın. */}
          <div {...tabPanelProps(uid, 'comments')} hidden={tab !== 'comments'}>
            {showTextContext && <CommentTextContext key={row.id} html={row.description} />}
            {commentNote}
            {reviewNotes}
            {(reviewNotes
              ? api.threads.some((t) => t.status === 'resolved')
              : !commentNote || api.threads.length > 0) && (
              <DiscussionTab
                compact
                canResolve={canResolve}
                entityType={kind}
                entityId={row.id}
                fields={row}
                canComment={canComment}
                api={api}
              />
            )}
            {older.length > 0 && (
              <section className="mt-3 border-t border-ui-line pt-3">
                <h4 className="mb-2 text-sm font-semibold">{t('review.nodeHistory')}</h4>
                <DiscussionTab
                  compact
                  canResolve={canResolve}
                  entityType="documentNode"
                  entityId={documentNode.id}
                  fields={{ heading: documentNode.heading, body: documentNode.body }}
                  canComment={false}
                  api={previous}
                />
              </section>
            )}
          </div>
          {tab === 'quality' && (
            <div {...tabPanelProps(uid, tab)}>
              {sectionQuality}
              <QualityPanel
                projectId={projectId}
                entityType={kind}
                id={row.id}
                version={row.version}
                row={row}
                canWrite={false}
                canAssist={false}
                currentHtml={row.description || ''}
              />
            </div>
          )}
          {tab === 'links' && (
            <div {...tabPanelProps(uid, tab)}>
              <LinksTab
                row={row}
                subjectKind={kind === 'testcase' ? 'test' : 'requirement'}
                canManageLinks={canManageLinks}
                addRequest={addRequest}
                onAddOpened={onAddOpened}
                onOpen={onOpenLinked}
              />
            </div>
          )}
          {tab === 'runs' && runs && (
            <div {...tabPanelProps(uid, tab)}>
              <Suspense fallback={<p role="status">{t('tv.runs.loading')}</p>}>
                <TestRunsTab row={row} targetRunId={urlRun} canRecord={canRecordRun} />
              </Suspense>
            </div>
          )}
          {tab === 'history' && (
            <div {...tabPanelProps(uid, tab)} className="space-y-3">
              <ItemVersionsTab
                projectId={projectId}
                kind={kind}
                itemId={row.id}
                currentVersion={row.version}
                canRevert={canRevert}
                onReverted={onReverted}
                askRevertReason={askRevertReason}
              />
              <details
                className="rounded-lg border border-ui-line px-3"
                onToggle={(e) => setEventsOpen(e.currentTarget.open)}
              >
                <summary className="ui-focus cursor-pointer py-2 text-[13px] font-semibold text-ui-text">
                  {t('review.history.events')}
                </summary>
                {eventsOpen && (
                  <TimelineTab
                    projectId={projectId}
                    documentId={documentNode?.documentId}
                    entityType={kind}
                    entityId={row.id}
                    itemVersion={row.version}
                    hideVersions
                  />
                )}
              </details>
            </div>
          )}
        </div>
      </div>
    </SidePanel>
  )
}
