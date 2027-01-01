import { useCallback, useRef, useState } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import { useAuth } from '../../../context/AuthContext.jsx'
import useReadAccessScope from '../../../hooks/useReadAccessScope.js'
import {
  exportDocumentHistory,
  getDocumentHistory,
  HISTORY_CATEGORIES,
} from '../../../services/documentHistoryService.js'
import {
  canExportStructured,
  downloadBlockReason,
  downloadBlockText,
} from '../../../utils/documentOwnership.js'
import { saveBlob } from '../../../utils/download.js'
import { errorText } from '../../../utils/errors.js'
import { formatDateTime } from '../../../utils/format.js'
import { actionLabel, counted, fixedReason } from '../../../utils/serverText.js'
import { sameRun } from '../../../utils/versionRuns.js'
import { fieldLabel } from '../../baselines/baselineUtils.js'
import Redline from '../../review/Redline.jsx'
import { Badge, Button, SearchInput, Select } from '../../ui/index.js'
import { HistoryStatus } from './HistoryStatus.jsx'
import useHistoryRequest from './useHistoryRequest.js'
import OutcomeIcon from '../../ui/OutcomeIcon.jsx'
import useOutcomeSignal from '../../ui/useOutcomeSignal.js'

// Konum ve dosya özeti kişiye bir şey anlatmaz. Taşıma ve kayıt kendi cümlesiyle yazılır.
const INNER_FIELDS = ['parentNodeId', 'sortKey', 'euroOfficeHash']

function documentFieldLabel(field, t) {
  if (field === 'documentNumber') return t('spec.field.documentNumber')
  if (field === 'stockNumber') return t('spec.field.stockNumber')
  if (field === 'ownerId') return t('spec.owner.label')
  return fieldLabel(field, t)
}

// Technical identifiers are only for matching records on this page. The server
// provides the readable item code and the authorized description in summary.
const displayText = (text) =>
  typeof text === 'string'
    ? text.replace(/\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b/gi, '…')
    : ''

function moveText({ from, to }, t) {
  if (from.kind === to.kind && from.name === to.name) {
    if (to.kind === 'top') return t('docHistory.reorderedTop')
    return to.name ? t('docHistory.reordered', { to: to.name }) : t('docHistory.reorderedOther')
  }
  if (from.name && to.name) return t('docHistory.movedFromTo', { from: from.name, to: to.name })
  const place = (end) =>
    end.name
      ? `“${end.name}”`
      : t(end.kind === 'top' ? 'docHistory.topLevel' : 'docHistory.otherSection')
  return t('docHistory.movedPlace', { from: place(from), to: place(to) })
}

/** `ownCode`: açık dokümanın kodu. Görülemeyen dokümanın kodu sunucudan boş gelir. */
function transferText({ from, to }, ownCode, t) {
  if (from && from === ownCode)
    return to ? t('docHistory.transferOut', { code: to }) : t('docHistory.transferHidden')
  if (to && to === ownCode)
    return from ? t('docHistory.transferIn', { code: from }) : t('docHistory.transferFromHidden')
  if (from && to) return t('docHistory.movedPlace', { from, to })
  return t(to ? 'docHistory.transferFromHidden' : 'docHistory.transferHidden')
}

/** Olayın düz cümleleri, ekranın dilinde. Sunucunun Türkçe özeti yalnız bunlar boşken kullanılır. */
function eventLines(row, ownCode, t) {
  const owner = (name) => displayText(name) || t('docHistory.unassigned')
  return [
    row.item &&
      [
        t('docHistory.itemVersion', { n: row.item.version }),
        row.item.reverted && t('docHistory.itemReverted'),
      ]
        .filter(Boolean)
        .join(' · '),
    row.move && moveText(row.move, t),
    row.transfer && transferText(row.transfer, ownCode, t),
    row.owners && `${owner(row.owners.from)} → ${owner(row.owners.to)}`,
    row.fields?.includes('euroOfficeHash') &&
      t(row.fileReverted ? 'docHistory.fileReverted' : 'docHistory.fileSaved'),
    row.failed && t('docHistory.exportIncomplete'),
    row.quote && `“${displayText(row.quote)}”`,
  ].filter(Boolean)
}

const words = (text) => text.split(/\s+/).filter(Boolean).length
/** Sunucu yalnız parçaları gönderir, sözcük sayısı burada bulunur. */
const withStats = (ops) => ({
  ops,
  stats: {
    inserted: ops.reduce((n, o) => n + (o.op === 'ins' ? words(o.text) : 0), 0),
    deleted: ops.reduce((n, o) => n + (o.op === 'del' ? words(o.text) : 0), 0),
  },
})

function Fold({ label, children, testId }) {
  return (
    <details className="mt-2 text-[13px]" data-testid={testId}>
      <summary className="ui-focus w-fit cursor-pointer text-ui-accent-soft-fg">{label}</summary>
      <div className="mt-2">{children}</div>
    </details>
  )
}

/** Alan farkı ve kaldırılan içerik kapalı gelir. */
function EventDetails({ row }) {
  const { t } = useLang()
  return (
    <>
      {row.changes?.length > 0 && (
        <Fold label={t('docHistory.showChange')} testId="history-change">
          {row.changes.map((change) => (
            <div key={change.field} className="mb-2 min-w-0 rounded-md bg-ui-surface-2 p-2">
              <p className="mb-1 text-xs font-semibold text-ui-text-3">
                {documentFieldLabel(change.field, t)}
              </p>
              <Redline compact diff={withStats(change.ops)} />
            </div>
          ))}
        </Fold>
      )}
      {row.removed?.length > 1 && (
        <Fold
          label={t('docHistory.removedBlocks', { n: row.removed.length })}
          testId="history-removed"
        >
          <ul className="space-y-1 text-ui-text-2">
            {row.removed.map((entry, i) => (
              <li key={i}>
                {[entry.code, entry.name].filter(Boolean).map(displayText).join(' · ') ||
                  displayText(entry.text) ||
                  t(`spec.kind.${entry.kind}`)}
              </li>
            ))}
          </ul>
        </Fold>
      )}
      {row.partial && <p className="mt-2 text-xs text-ui-text-2">{t('docHistory.partial')}</p>}
    </>
  )
}

function CommentContext({ item, comments }) {
  const { t } = useLang()
  const { threadId, parentCommentId } = item
  if (item.category !== 'comment' || !threadId) return null
  // A parent may be hidden, outside the filter or on another page. The server
  // sends its text when it may be read. Otherwise only associate comments
  // already visible in this document and thread.
  const other = parentCommentId && parentCommentId !== item.commentId
  const parent = other ? comments.get(threadId)?.get(parentCommentId) : null
  const [name, text] = item.replyTo
    ? [item.replyTo.name, item.replyTo.text]
    : [parent?.actor, parent?.quote || parent?.summary]
  if (!text) return null
  return (
    <div className="mt-2 rounded-md border-l-2 border-ui-line bg-ui-surface-2 px-3 py-2 text-xs text-ui-text-2">
      <span className="font-semibold">{t('docHistory.reply')}</span>
      <p className="mt-1 whitespace-pre-wrap">
        {name && <strong>{displayText(name)} · </strong>}
        <span lang="tr">{displayText(text)}</span>
      </p>
    </div>
  )
}

/** Aynı içeriğin sıradan kaydı ise kimliği, değilse null. Yalnız bunlar tek satırda toplanır. */
function savedThing(row) {
  if (row.fields?.includes('euroOfficeHash')) return row.fileReverted ? null : 'file'
  if (row.item) return row.item.reverted ? null : row.itemId || row.code || null
  return row.action === 'NODE_UPDATE' ? row.nodeId || null : null
}
const asRun = (row) => ({ changedByName: row.actor, changeNote: row.reason, at: row.at })

/** Ardışık satırlar: toplu değiştirme ve kısa aralıklı kayıtlar tek kümedir. Sıra korunur. */
function groupEvents(items) {
  const groups = []
  for (const row of items) {
    const group = groups.at(-1)
    const last = group?.rows.at(-1)
    const bulk = Boolean(row.bulkKey && row.bulkKey === last?.bulkKey)
    const thing = !row.bulkKey && savedThing(row)
    const run =
      thing &&
      !last?.bulkKey &&
      last &&
      savedThing(last) === thing &&
      sameRun(asRun(last), asRun(row))
    if (bulk || run) {
      group.rows.push(row)
      group.kind = bulk ? 'bulk' : 'run'
    } else groups.push({ kind: 'single', rows: [row] })
  }
  return groups
}

function runLabel(rows, t) {
  const more = counted(t, 'docHistory.run', rows.length)
  const versions = rows.map((row) => row.item?.version).filter(Boolean)
  if (!versions.length) return more
  const [from, to] = [Math.min(...versions), Math.max(...versions)]
  const span =
    from === to ? t('docHistory.itemVersion', { n: from }) : t('bl.ver.run', { from, to })
  return `${more} · ${span}`
}

function EventBody({ item, documentLabel, comments }) {
  const { t, lang } = useLang()
  const label = item.action ? actionLabel(item.action, t) : ''
  const fields = Array.isArray(item.fields)
    ? item.fields.filter((f) => f && !INNER_FIELDS.includes(f))
    : []
  const title = [item.code, item.name].filter(Boolean).map(displayText).join(' · ')
  const lines = eventLines(item, documentLabel, t)
  const only = item.removed?.length === 1 && !item.name ? item.removed[0].text : null
  if (only) lines.push(`“${displayText(only)}”`)
  // Özet Türkçedir ve bilinen olaylarda etiketi yineler.
  const summary = displayText(item.summary)
  const plain = !title && !lines.length && lang === 'tr' && summary !== label ? summary : ''
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="neutral">{t(`docHistory.kind.${kindOf(item)}`)}</Badge>
        {label && <h3 className="font-semibold">{label}</h3>}
        {item.at && (
          <time dateTime={item.at} className="ml-auto text-xs tabular-nums text-ui-text-2">
            {formatDateTime(item.at)}
          </time>
        )}
      </div>
      {title && <p className="mt-2 font-medium text-ui-text">{title}</p>}
      {item.currentName && (
        <p className="text-xs text-ui-text-2">
          {t('docHistory.currentName', { name: displayText(item.currentName) })}
        </p>
      )}
      {lines.map((line, i) => (
        <p key={i} className="mt-1 whitespace-pre-wrap leading-relaxed text-ui-text">
          {line}
        </p>
      ))}
      {plain && (
        <p lang="tr" className="mt-2 whitespace-pre-wrap leading-relaxed text-ui-text">
          {plain}
        </p>
      )}
      <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ui-text-2">
        <div className="min-w-0">
          <dt className="sr-only">{t('docHistory.actor')}</dt>
          <dd className="font-semibold">
            {displayText(item.actor) || t('docHistory.unknownActor')}
          </dd>
        </div>
        {documentLabel && (
          <div className="flex min-w-0 gap-1">
            <dt>{t('docHistory.document')}</dt>
            <dd>{displayText(documentLabel)}</dd>
          </div>
        )}
        {item.version && (
          <div className="flex gap-1">
            <dt>{t('docHistory.eventVersion')}</dt>
            <dd>{displayText(item.version)}</dd>
          </div>
        )}
        {fields.length > 0 && (
          <div className="basis-full">
            <dt className="inline font-semibold">{t('docHistory.fields')}</dt>{' '}
            <dd className="inline">
              {fields.map((f) => displayText(documentFieldLabel(f, t))).join(', ')}
            </dd>
          </div>
        )}
      </dl>
      {item.reason && (
        <p className="mt-2 whitespace-pre-wrap rounded bg-ui-surface-2 px-2 py-1 text-[13px]">
          <strong>{t('audit.reason')}:</strong> {displayText(fixedReason(item.reason, t))}
        </p>
      )}
      <EventDetails row={item} />
      <CommentContext item={item} comments={comments} />
    </>
  )
}

const kindOf = (item) => (HISTORY_CATEGORIES.includes(item.category) ? item.category : 'other')

function Events({ items, documentLabel }) {
  const { t } = useLang()
  const comments = new Map()
  for (const event of items) {
    if (
      event.category !== 'comment' ||
      !event.threadId ||
      !event.commentId ||
      !['COMMENT_CREATE', 'DOCUMENT_REVIEW_COMMENT'].includes(event.action)
    )
      continue
    if (!comments.has(event.threadId)) comments.set(event.threadId, new Map())
    const thread = comments.get(event.threadId)
    if (!thread.has(event.commentId)) thread.set(event.commentId, event)
  }
  const list = (rows) => (
    <ul className="space-y-2">
      {rows.map((row, i) => (
        <li key={row.id ?? i} className="rounded-md border border-ui-line p-2">
          <EventBody item={row} documentLabel={null} comments={comments} />
        </li>
      ))}
    </ul>
  )
  return (
    <ol className="ml-2 border-l border-ui-line pl-4" aria-label={t('docHistory.timeline')}>
      {groupEvents(items).map(({ kind, rows }, index) => {
        const [first, ...rest] = rows
        return (
          <li
            key={first.id ?? index}
            className="relative mb-3 rounded-lg border border-ui-line bg-ui-surface p-3 text-sm [overflow-wrap:anywhere]"
          >
            <span
              aria-hidden="true"
              className="absolute -left-[1.4rem] top-4 h-2.5 w-2.5 rounded-full bg-ui-accent"
            />
            {kind === 'bulk' ? (
              <BulkEvent rows={rows}>{list(rows)}</BulkEvent>
            ) : (
              <>
                <EventBody item={first} documentLabel={documentLabel} comments={comments} />
                {rest.length > 0 && (
                  <Fold label={runLabel(rest, t)} testId="history-run">
                    {list(rest)}
                  </Fold>
                )}
              </>
            )}
          </li>
        )
      })}
    </ol>
  )
}

/** "Tümünü Değiştir" tek satırdır. Kişi, saat ve gerekçe bütün satırlarda aynıdır. */
function BulkEvent({ rows, children }) {
  const { t } = useLang()
  const [first] = rows
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="neutral">{t(`docHistory.kind.${kindOf(first)}`)}</Badge>
        <time dateTime={first.at} className="ml-auto text-xs tabular-nums text-ui-text-2">
          {formatDateTime(first.at)}
        </time>
      </div>
      <p className="mt-2 text-xs font-semibold text-ui-text-2">
        {displayText(first.actor) || t('docHistory.unknownActor')}
      </p>
      {first.reason && (
        <p className="mt-2 whitespace-pre-wrap rounded bg-ui-surface-2 px-2 py-1 text-[13px]">
          <strong>{t('audit.reason')}:</strong> {displayText(fixedReason(first.reason, t))}
        </p>
      )}
      <Fold label={t('docHistory.bulk', { n: rows.length })} testId="history-bulk">
        {children}
      </Fold>
    </>
  )
}

/** Listenin Excel'i. Ekrandaki arama ve tür süzgecini kullanır. */
function ExportHistory({ projectId, docId, doc, q, category, onError }) {
  const { t, lang } = useLang()
  const auth = useAuth()
  const [busy, setBusy] = useState(false)
  // Doküman bilinmiyorsa karar sunucudadır, nedeni yanıtta gelir.
  const blocked = doc ? downloadBlockText(t, historyBlock(doc, projectId, auth)) : ''
  const [downloaded, fireDownloaded] = useOutcomeSignal()
  async function run() {
    setBusy(true)
    onError(null)
    try {
      const file = await exportDocumentHistory(projectId, docId, { q, category, lang })
      saveBlob(file.blob, file.filename)
      fireDownloaded()
    } catch (error) {
      onError(errorText(error, t, t('docHistory.exportFailed')))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Button
      onClick={run}
      disabled={busy || Boolean(blocked)}
      title={blocked || undefined}
      data-testid="history-export"
      className="ml-auto"
    >
      <OutcomeIcon an="indir" signal={downloaded} size={15} />
      {t('audit.export')}
    </Button>
  )
}

/** Döküm hakkı dokümanın dosyasını alma hakkıdır. Yürütücü serbest dokümanın da dökümünü alır. */
function historyBlock(doc, projectId, auth) {
  if (canExportStructured(doc, projectId, auth)) return null
  const reason = downloadBlockReason(doc, projectId, auth)
  return reason && { ...reason, pdf: false }
}

function TimelinePages({ projectId, docId, doc, documentLabel, actor }) {
  const { t } = useLang()
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [cursors, setCursors] = useState([null])
  const [exportError, setExportError] = useState(null)
  const pager = useRef(null)
  const after = cursors.at(-1)
  const q = search.trim()
  const load = useCallback(
    (_offset, signal) =>
      getDocumentHistory(
        projectId,
        docId,
        { q, category, after },
        { signal, expectedActorId: actor },
      ),
    [projectId, docId, q, category, after, actor],
  )
  const state = useHistoryRequest(load, { delay: q && !after ? 250 : 0 })
  const { data, error, loading } = state
  const unavailable = [401, 403, 404].includes(error?.status)
  const next = data?.nextAfter
  const filtered = Boolean(q || category)
  function filter(text, kind) {
    setSearch(text)
    setCategory(kind)
    setCursors([null])
    setExportError(null)
  }
  function turnPage(forward) {
    setCursors(forward ? [...cursors, next] : cursors.slice(0, -1))
    pager.current?.focus({ preventScroll: true })
    pager.current?.scrollIntoView?.({ block: 'nearest' })
  }
  if (unavailable) return <Unavailable />
  return (
    <div className="space-y-3" data-testid="document-timeline">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-[2_1_13rem]">
          <SearchInput
            aria-label={t('docHistory.search')}
            value={search}
            maxLength={500}
            placeholder={`${t('docHistory.search')} · ${t('audit.reason')}`}
            onChange={(e) => filter(e.target.value, category)}
          />
        </div>
        <div className="min-w-0 flex-[1_1_10rem]">
          <Select
            aria-label={t('docHistory.category')}
            value={category}
            onChange={(e) => filter(search, e.target.value)}
          >
            <option value="">{t('docHistory.all')}</option>
            {HISTORY_CATEGORIES.map((key) => (
              <option key={key} value={key}>
                {t(`docHistory.kind.${key}`)}
              </option>
            ))}
          </Select>
        </div>
        {filtered && (
          <Button variant="ghost" onClick={() => filter('', '')}>
            {t('docHistory.clear')}
          </Button>
        )}
        <ExportHistory
          projectId={projectId}
          docId={docId}
          doc={doc}
          q={q}
          category={category}
          onError={setExportError}
        />
      </div>
      {exportError && (
        <p role="alert" className="rounded-md bg-ui-err-bg p-2 text-sm text-ui-err">
          {exportError}
        </p>
      )}
      <div
        className={`ui-focus flex flex-wrap items-center gap-2 rounded-md text-xs text-ui-text-2 ${
          cursors.length > 1 || next ? 'sticky top-0 z-10 bg-ui-surface px-2 py-1' : ''
        }`}
        ref={pager}
        tabIndex={-1}
      >
        <HistoryStatus
          state={state}
          loadingKey="docHistory.loadingEvents"
          errorKey="docHistory.eventsError"
        />
        {data && (
          <span role="status">
            {t('docHistory.page', { page: cursors.length, count: data.items.length })}
          </span>
        )}
        {(cursors.length > 1 || next) && (
          <div className="ml-auto flex flex-wrap gap-2">
            <Button size="sm" disabled={loading || !after} onClick={() => turnPage(false)}>
              {t('docHistory.previousPage')}
            </Button>
            <Button
              size="sm"
              disabled={loading || !next || cursors.includes(next)}
              onClick={() => turnPage(true)}
            >
              {t('docHistory.nextPage')}
            </Button>
          </div>
        )}
      </div>
      {data?.items.length === 0 && (
        <p role="status" className="rounded-lg bg-ui-surface-2 p-6 text-center text-ui-text-2">
          {t(filtered ? 'docHistory.noMatches' : 'docHistory.emptyEvents')}
        </p>
      )}
      {data?.items.length > 0 && <Events items={data.items} documentLabel={documentLabel} />}
    </div>
  )
}

function Unavailable() {
  const { t } = useLang()
  return (
    <p role="alert" className="rounded-lg bg-ui-surface-2 p-4 text-ui-text-2">
      {t('docHistory.noAccess')}
    </p>
  )
}

/** `doc` verilirse indirme hakkı baştan bilinir ve düğme nedeniyle birlikte kapalı gelir. */
export default function DocumentTimeline({ projectId, docId, doc = null, documentLabel }) {
  const { currentUser, projectAccess, accessStatus, can } = useAuth()
  const { t } = useLang()
  const scope = useReadAccessScope(projectId)
  if (accessStatus === 'loading') return <p role="status">{t('docHistory.loadingEvents')}</p>
  if (!scope.enabled || !docId || !can('read')) return <Unavailable />
  const identity = [scope.key, docId, currentUser.clearanceLevel, projectAccess.clearanceLevel]
  return (
    <TimelinePages
      key={JSON.stringify(identity)}
      projectId={projectId}
      docId={docId}
      doc={doc}
      documentLabel={documentLabel}
      actor={currentUser.id}
    />
  )
}
