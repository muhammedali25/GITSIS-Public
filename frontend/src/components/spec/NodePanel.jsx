// ============================================================================
//  NodePanel.jsx — Başlık / serbest metin / kaynak madde (clause) için sağ panel
//  (gereksinim ve testlerde ItemReviewPanel kullanılır). Düğümün özellikleri, kaynak çapası,
//  sürümü ve düzenleme kilidi görünür.
// ============================================================================
import { useEffect, useId, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, IconButton, SidePanel, Tabs, tabPanelProps } from '../ui/index.js'
import DiscussionTab from '../review/DiscussionTab.jsx'
import { useThreads } from '../review/useThreads.js'
import { useDiscussionCtx } from '../review/DiscussionContext.js'
import { useApp } from '../../context/AppContext.jsx'
import { IconArrowDown, IconArrowUp } from '../common/Icons.jsx'
import { EditLockBadge } from './specBadges.jsx'
import { formatDateTime } from '../../utils/format.js'
import { nodeTitleOf } from './documentModel.js'
import ItemVersionsTab from '../baselines/ItemVersionsTab.jsx'
import { formatPercent } from '../../utils/percent.js'
import CommentTextContext from './CommentTextContext.jsx'

function Row({ label, children }) {
  return (
    <div className="flex items-baseline gap-3 py-1.5">
      <dt className="w-28 shrink-0 text-xs font-semibold text-ui-text-3">{label}</dt>
      <dd className="min-w-0 flex-1 text-[13px] text-ui-text">{children}</dd>
    </div>
  )
}

// Blokta "Geçmiş" diye istenen bölüm burada sürüm listesidir.
const requestedTab = (request) =>
  request?.tab === 'history' ? 'versions' : request?.tab || 'comments'

export default function NodePanel({
  node,
  showTextContext = false,
  lock,
  onClose,
  onPrev,
  onNext,
  docId = null,
  discussionsReadOnly = false,
  sectionQuality,
  reviewNotes,
  // Yorum yazılamıyorsa nedeni ve yapılabilecek iş.
  commentNote = null,
  commentRequest,
  canResolve,
  reviewCount = 0,
  canRevert = false,
  onReverted,
  askRevertReason = true,
}) {
  const { t } = useLang()
  const { projectId } = useApp()
  const uid = useId()
  const [tab, setTab] = useState(() => requestedTab(commentRequest))
  const ctx = useDiscussionCtx()
  const threadsApi = useThreads(projectId, 'documentNode', node.id)
  const active = reviewNotes
    ? reviewCount
    : threadsApi.threads.filter((x) => x.status !== 'resolved').length
  useEffect(() => {
    setTab(requestedTab(commentRequest))
  }, [node.id, commentRequest])
  useEffect(() => {
    const req = ctx?.tabRequest
    if (req && req.entityId === node.id) setTab(requestedTab(req))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx?.tabRequest?.nonce, node.id])
  const shownTab =
    ['versions', 'properties'].includes(tab) || (sectionQuality && tab === 'quality')
      ? tab
      : 'comments'
  const a = node.attributes || {}
  const title = nodeTitleOf(node) || t(`spec.kind.${node.kind}`)
  return (
    <SidePanel
      title={title}
      closeLabel={t('view.close')}
      onClose={onClose}
      testId="node-panel"
      eyebrow={
        <span className="flex min-h-7 items-center text-xs font-medium text-ui-text-2">
          {t(`spec.kind.${node.kind}`)}
        </span>
      }
      actions={
        <>
          <IconButton
            label={t('shell.panel.prev')}
            shortcut="K"
            size="sm"
            onClick={onPrev}
            disabled={!onPrev}
          >
            <IconArrowUp size={14} />
          </IconButton>
          <IconButton
            label={t('shell.panel.next')}
            shortcut="J"
            size="sm"
            onClick={onNext}
            disabled={!onNext}
          >
            <IconArrowDown size={14} />
          </IconButton>
        </>
      }
    >
      <Tabs
        idPrefix={`${uid}-node`}
        ariaLabel={t('view.tabsLabel')}
        value={shownTab}
        onChange={setTab}
        testIdPrefix="node-tab-"
        className={`mx-3 mt-2 ${sectionQuality ? 'flex-wrap [&>button]:!px-2' : ''}`}
        tabs={[
          ...(sectionQuality ? [{ key: 'quality', label: t('qa.tab') }] : []),
          { key: 'properties', label: t('shell.panel.tab.properties') },
          {
            key: 'comments',
            label: active
              ? t('review.tab.discussionsCount', { n: active })
              : t('review.tab.discussions'),
          },
          { key: 'versions', label: t('view.tab.history') },
        ]}
      />
      {shownTab === 'quality' && (
        <div {...tabPanelProps(`${uid}-node`, shownTab)} className="px-3 py-2.5">
          {sectionQuality}
        </div>
      )}
      {shownTab === 'comments' && (
        <div {...tabPanelProps(`${uid}-node`, shownTab)} className="px-3 py-2.5">
          {showTextContext && <CommentTextContext key={node.id} html={node.body} />}
          {commentNote}
          {reviewNotes}
          {(reviewNotes
            ? threadsApi.threads.some((t) => t.status === 'resolved')
            : !commentNote || threadsApi.threads.length > 0) && (
            <DiscussionTab
              compact
              canResolve={canResolve}
              entityType="documentNode"
              entityId={node.id}
              fields={{ heading: node.heading, body: node.body }}
              canComment={!discussionsReadOnly}
              api={threadsApi}
            />
          )}
        </div>
      )}
      {shownTab === 'versions' && (
        <div {...tabPanelProps(`${uid}-node`, shownTab)} className="px-3 py-2.5">
          <ItemVersionsTab
            projectId={projectId}
            kind="documentNode"
            itemId={node.id}
            docId={docId || node.documentId}
            currentVersion={node.version}
            canRevert={canRevert}
            onReverted={onReverted}
            askRevertReason={askRevertReason}
          />
        </div>
      )}
      {shownTab === 'properties' && (
        <dl
          {...tabPanelProps(`${uid}-node`, shownTab)}
          className="divide-y divide-ui-line px-3 py-2"
        >
          {node.number && <Row label={t('spec.node.number')}>{node.number}</Row>}
          {node.sectionNumber && node.kind !== 'heading' && (
            <Row label={t('spec.node.section')}>{node.sectionNumber}</Row>
          )}
          {node.clauseNo && (
            <Row label={t('spec.edit.clauseNo')}>
              <span className="font-mono">{node.clauseNo}</span>
            </Row>
          )}
          {node.sourcePage != null && (
            <Row label={t('spec.node.sourcePage')}>{node.sourcePage}</Row>
          )}
          {node.sourceStart != null && (
            <Row label={t('spec.node.sourceAnchor')}>
              <span className="tabular-nums">
                {node.sourceStart}–{node.sourceEnd}
              </span>
            </Row>
          )}
          {a.suggested && (
            <Row label={t('spec.node.suggested')}>
              {t(`spec.clause.kind.${a.suggested}`)}
              {a.confidence != null ? ` · ${formatPercent(Math.round(a.confidence * 100))}` : ''}
            </Row>
          )}
          {(a.sourceChanged || a.sourceRemoved) && (
            <Row label={t('spec.node.sourceState')}>
              {a.sourceChanged && (
                <Badge tone="warn" glyph="!">
                  {t('spec.src.changed')}
                </Badge>
              )}{' '}
              {a.sourceRemoved && (
                <Badge tone="warn" glyph="!">
                  {t('spec.src.removed')}
                </Badge>
              )}
            </Row>
          )}
          <Row label={t('spec.node.version')}>{node.version}</Row>
          {node.updatedAt && (
            <Row label={t('spec.node.updated')}>{formatDateTime(node.updatedAt)}</Row>
          )}
          <Row label={t('spec.node.editLock')}>
            {lock ? (
              <EditLockBadge lock={lock.lock} mine={lock.mine} />
            ) : (
              <span className="text-ui-text-3">{t('spec.node.noLock')}</span>
            )}
          </Row>
        </dl>
      )}
    </SidePanel>
  )
}
