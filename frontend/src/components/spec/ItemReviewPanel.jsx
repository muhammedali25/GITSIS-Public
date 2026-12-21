import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { getDisplayLabel } from '../../utils/format.js'
import { IconButton, SidePanel } from '../ui/index.js'
import { TabList, tabPanelProps } from '../common/Tabs.jsx'
import {
  IconArrowDown,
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
  projectId,
  row,
  kind,
  canComment,
  canResolve,
  sectionQuality,
  reviewNotes,
  reviewCount = 0,
  commentRequest,
  showRuns = false,
  canRecordRun = false,
  onPrev,
  onNext,
  onClose,
  onOpenLinked,
}) {
  const { t } = useLang()
  const uid = useId()
  const discussion = useDiscussionCtx()
  const request = discussion?.tabRequest
  const runs = showRuns && kind === 'testcase'
  const visibleTabs = runs ? [...tabs, ['runs', 'tv.tab.runs', IconFlask]] : tabs
  const [tab, setTab] = useState('comments')
  useEffect(() => {
    if (!commentRequest) return
    const key = commentRequest.tab
    setTab(key === 'links' || key === 'history' || (runs && key === 'runs') ? key : 'comments')
  }, [commentRequest, runs])
  useEffect(() => {
    if (!runs && tab === 'runs') setTab('comments')
  }, [runs, tab])
  const panel = useRef(null)
  const api = useThreads(projectId, kind, row.id)
  const count = reviewNotes
    ? reviewCount
    : api.threads.filter((thread) => thread.status !== 'resolved').length
  useEffect(() => {
    if (request?.entityId === row.id) setTab('comments')
  }, [request?.nonce, request?.entityId, row.id])
  useEffect(() => {
    if (panel.current) panel.current.scrollTop = 0
  }, [tab])
  const name = getDisplayLabel(row).text
  return (
    <SidePanel
      onClose={onClose}
      closeLabel={t('view.close')}
      eyebrow={
        <span className="inline-flex max-w-full truncate rounded-md bg-ui-accent-soft px-2 py-0.5 font-mono text-xs font-semibold text-ui-accent-soft-fg">
          {row.text_id}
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
      <div className="flex h-full min-h-0 flex-col bg-ui-surface" data-testid="item-review-panel">
        <TabList
          idPrefix={uid}
          value={tab}
          ariaLabel={t('view.tabsLabel')}
          onChange={setTab}
          testIdPrefix="view-tab-"
          className={`mx-2 my-2 grid shrink-0 ${runs ? 'grid-cols-5' : 'grid-cols-4'} gap-0.5 rounded-xl bg-ui-surface-2 p-1`}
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
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-4 pt-1"
          ref={panel}
        >
          {/* Yazılmakta olan yorum, başka bir sekmeye bakıldığında kaybolmasın. */}
          <div {...tabPanelProps(uid, 'comments')} hidden={tab !== 'comments'}>
            {reviewNotes}
            {(!reviewNotes || api.threads.some((t) => t.status === 'resolved')) && (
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
                canManageLinks={false}
                onOpen={onOpenLinked}
              />
            </div>
          )}
          {tab === 'runs' && runs && (
            <div {...tabPanelProps(uid, tab)}>
              <Suspense fallback={<p role="status">{t('tv.runs.loading')}</p>}>
                <TestRunsTab row={row} canRecord={canRecordRun} />
              </Suspense>
            </div>
          )}
          {tab === 'history' && (
            <div {...tabPanelProps(uid, tab)} className="space-y-3">
              <details className="rounded-lg border border-ui-line px-3">
                <summary className="ui-focus cursor-pointer py-2 text-[13px] font-semibold text-ui-text">
                  {t('bl.tab.versions')}
                </summary>
                <ItemVersionsTab
                  projectId={projectId}
                  kind={kind}
                  itemId={row.id}
                  currentVersion={row.version}
                  canRevert={false}
                />
              </details>
              <TimelineTab
                projectId={projectId}
                entityType={kind}
                entityId={row.id}
                itemVersion={row.version}
              />
            </div>
          )}
        </div>
      </div>
    </SidePanel>
  )
}
