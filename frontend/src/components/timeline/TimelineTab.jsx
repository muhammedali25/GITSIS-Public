import { useId, useLayoutEffect, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { approvalText } from '../baselines/baselineUtils.js'
import useReadAccessScope from '../../hooks/useReadAccessScope.js'
import { loadStoryPage, mergeStoryEvents, storySnapshot } from './itemStory.js'
import { getItemVersion, getItemVersionDiff } from '../../services/docBaselineService.js'
import ContextActions, { actionTarget } from '../ui/ContextActions.jsx'
import { Badge, Button } from '../ui/index.js'
import { actionLabel as auditActionLabel, auditText, fixedReason } from '../../utils/serverText.js'
import { formatDate, formatDateTime, withoutOperationIds } from '../../utils/format.js'
import { sameRun } from '../../utils/versionRuns.js'

export const TIMELINE_KINDS = [
  'version',
  'vote',
  'workflow',
  'review',
  'finding',
  'verdict',
  'proposal',
  'changeRequest',
  'testRun',
  'defect',
  'baseline',
  'suspect',
  'thread',
  'structure',
]

const OTHER_KINDS = TIMELINE_KINDS.filter((kind) => kind !== 'version')

const INITIAL_REQUEST = { kind: null, cursor: null }
const EMPTY_RESULT = { request: null, events: [], nextCursor: null, error: null, snapshot: null }

// Use only explicit version metadata. Neither a change note nor a suspect link
// identifies what changed in an older version.
const CONTENT_CHANGES = [
  ['diagramRemoved', 'Diyagram kaldırıldı', 'Diagram removed', 'diagrams removed'],
  ['diagramAdded', 'Diyagram eklendi', 'Diagram added', 'diagrams added'],
  ['diagramEdited', 'Diyagram düzenlendi', 'Diagram edited', 'diagrams edited'],
  ['diagramResized', 'Diyagram yeniden boyutlandırıldı', 'Diagram resized', 'diagrams resized'],
  ['imageRemoved', 'Görsel kaldırıldı', 'Image removed', 'images removed'],
  ['imageAdded', 'Görsel eklendi', 'Image added', 'images added'],
  ['tableRemoved', 'Tablo kaldırıldı', 'Table removed', 'tables removed'],
  ['tableAdded', 'Tablo eklendi', 'Table added', 'tables added'],
  ['tableEdited', 'Tablo düzenlendi', 'Table edited', 'tables edited'],
  ['text', 'Metin değişti', 'Text changed'],
  ['title', 'Başlık değişti', 'Title changed'],
  ['format', 'Biçimlendirme değişti', 'Formatting changed'],
  ['other', 'Diğer değişiklikler', 'Other changes'],
]

function VersionChanges({ changes, lang, version, item }) {
  const valid = changes && typeof changes === 'object' && !Array.isArray(changes)
  const labels = CONTENT_CHANGES.flatMap(([key, tr, en, plural]) => {
    const count = valid && changes[key]
    if (!Number.isSafeInteger(count) || count <= 0) return []
    let label = lang === 'en' ? en : tr
    if (count > 1) {
      const multiple = lang === 'en' ? plural : tr.toLocaleLowerCase('tr-TR')
      label = plural ? `${count} ${multiple}` : `${label} (${count})`
    }
    const tone = key.endsWith('Removed')
      ? 'bg-ui-err-bg text-ui-err'
      : key.endsWith('Added')
        ? 'bg-ui-ok-bg text-ui-ok'
        : 'bg-ui-surface text-ui-text'
    return [
      <span key={key} className={`rounded px-1.5 py-0.5 ${tone}`}>
        {label}
      </span>,
    ]
  })
  return (
    <>
      {labels.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1 text-[13px] font-semibold">{labels}</div>
      )}
      {item && Number.isSafeInteger(version) && version >= 1 && (
        <VersionDiff
          key={version}
          version={version}
          compare={labels.length > 0 && version > 1}
          {...item}
        />
      )}
    </>
  )
}

function VersionDiff({ projectId, entityType, entityId, version, compare }) {
  const { lang, t } = useLang()
  const id = useId()
  const [view, setView] = useState(null)
  const from = version - 1
  const en = lang === 'en'
  const show = en ? 'View changes' : 'Değişiklikleri gör'
  const hide = en ? 'Hide changes' : 'Değişiklikleri gizle'
  const openLabel = en ? 'View version' : 'Sürümü görüntüle'
  const activeLabel = view?.single ? (en ? 'Hide version' : 'Sürümü gizle') : openLabel
  const title = t('bl.ver.diffTitle', { a: from, b: version })

  async function load(single = false) {
    // Each opening gets a fresh permission-checked comparison. Closing or retrying
    // replaces this token, so a late response cannot reopen or overwrite the row.
    const pending = { loading: true, single }
    setView(pending)
    const finish = (next) =>
      setView((current) => (current === pending ? { ...next, single } : current))
    try {
      if (single) {
        const [detail, { VersionView }] = await Promise.all([
          getItemVersion(projectId, entityType, entityId, version),
          import('../baselines/ItemVersionsTab.jsx'),
        ])
        if (
          detail?.itemId !== entityId ||
          detail?.itemKind !== entityType ||
          detail?.version !== version
        )
          return finish({ unavailable: true })
        return finish({ detail, VersionView })
      }
      if (!compare) return finish({ unavailable: true })
      const [diff, fields] = await Promise.all([
        getItemVersionDiff(projectId, entityType, entityId, { from, to: version }),
        import('../baselines/FieldChanges.jsx'),
      ])
      if (
        (diff.itemKind != null && diff.itemKind !== entityType) ||
        (diff.itemId != null && diff.itemId !== entityId) ||
        diff.from?.version !== from ||
        diff.to?.version !== version
      ) {
        finish({ unavailable: true })
        return
      }
      finish({ diff, fields })
    } catch (error) {
      finish({ unavailable: [401, 403, 404].includes(error?.status) })
    }
  }

  const toggleSingle = () => (view?.single ? setView(null) : load(true))
  const toggleDiff = () => (view && !view.single ? setView(null) : load())
  const primarySingle = !compare || view?.single
  return (
    <div className="mt-1.5 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <Button
          data-context-delegate=""
          size="sm"
          aria-expanded={Boolean(view)}
          aria-controls={id}
          aria-describedby={primarySingle ? undefined : `${id}-title`}
          onClick={primarySingle ? toggleSingle : toggleDiff}
        >
          {primarySingle ? activeLabel : view ? hide : show}
        </Button>
        <ContextActions
          label={`${en ? 'Version' : 'Sürüm'} v${version}`}
          items={[
            { key: 'read', label: activeLabel, onSelect: toggleSingle },
            compare && {
              key: 'diff',
              label: view && !view.single ? hide : show,
              onSelect: toggleDiff,
            },
          ]}
        />
      </div>
      {compare && (
        <span
          id={`${id}-title`}
          className={view?.diff ? 'mt-2 block text-[13px] font-semibold' : 'sr-only'}
        >
          {title}
        </span>
      )}
      <div id={id} hidden={!view} aria-busy={Boolean(view?.loading)}>
        {view?.loading ? (
          <p role="status" className="mt-2 text-xs text-ui-text-3">
            {t('app.loading')}
          </p>
        ) : view?.detail ? (
          <view.VersionView detail={view.detail} kind={entityType} projectId={projectId} />
        ) : view?.diff ? (
          <DiffBody {...view} title={title} projectId={projectId} entityType={entityType} />
        ) : view ? (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <p role="alert" className="text-[13px] text-ui-err">
              {view.single
                ? en
                  ? 'This version is unavailable.'
                  : 'Bu sürüm görüntülenemiyor.'
                : view.unavailable
                  ? en
                    ? 'This comparison is unavailable.'
                    : 'Bu sürüm farkı görüntülenemiyor.'
                  : en
                    ? 'Could not load changes.'
                    : 'Değişiklikler yüklenemedi.'}
            </p>
            {!view.unavailable && (
              <Button size="sm" onClick={() => load(view.single)}>
                {t('itemTimeline.retry')}
              </Button>
            )}
          </div>
        ) : null}
      </div>
    </div>
  )
}

function DiffBody({ diff, fields, title, projectId, entityType }) {
  const { t } = useLang()
  const { FieldChangeView, AttributeChanges, ApprovalChange } = fields
  return (
    <section aria-label={title} className="mt-2 min-w-0 space-y-2 overflow-x-auto text-[13px]">
      {diff.partial && <p className="text-ui-warn">{t('bl.ver.partialDiff')}</p>}
      {!diff.partial && !diff.fields?.length && !diff.attributes?.length && !diff.approval && (
        <p className="text-ui-text-3">{t('bl.ver.noDiff')}</p>
      )}
      {diff.fields?.map((field) => (
        <FieldChangeView
          key={field.field}
          fc={field}
          entityType={entityType}
          projectId={projectId}
        />
      ))}
      <AttributeChanges attributes={diff.attributes} entityType={entityType} />
      <ApprovalChange approval={diff.approval} />
    </section>
  )
}

function localized(t, key, vars) {
  const text = t(key, vars)
  return text === key ? null : text
}

function actionLabel(t, event) {
  return localized(t, `itemTimeline.${event.kind}.${event.action}`, {
    n: event.version,
    from: event.revertedFromVersion,
  })
}

function eventDetails(event, t, lang) {
  if (event.historyId) {
    const reply =
      event.reply && ['COMMENT_CREATE', 'DOCUMENT_REVIEW_COMMENT'].includes(event.action)
    const label = reply
      ? t(
          event.action === 'COMMENT_CREATE'
            ? 'itemTimeline.thread.reply'
            : 'itemTimeline.thread.reviewReply',
        )
      : auditActionLabel(event.action, t)
    if (lang === 'tr' && event.summary) return [event.summary, event.actor]
    const lead = label && label !== event.action ? label : t(`itemTimeline.kind.${event.kind}`)
    // The server's localized summary may include authorized placement and reply context.
    const context = event.summary?.split(' · ').slice(1).join(' · ')
    return [lead, event.actor, context]
  }
  const codeAndTitle = [event.code, event.title].filter(Boolean).join(' · ')
  switch (event.kind) {
    case 'version':
      return [actionLabel(t, event), event.changedByName, fixedReason(event.changeNote, t)]
    case 'vote':
      return [localized(t, `itemTimeline.vote.${event.decision}`), event.voterName, event.comment]
    case 'workflow':
      return [
        [event.fromState, event.toState].filter(Boolean).join(' → '),
        event.actorName,
        fixedReason(event.reason, t),
      ]
    case 'review':
      return [codeAndTitle, actionLabel(t, event)]
    case 'finding':
      return [event.code, event.authorName, event.text]
    case 'verdict':
      return [
        event.code,
        event.userName,
        localized(t, `review.verdict.${event.verdict}`),
        event.verdictComment,
      ]
    case 'proposal':
      return [event.code, actionLabel(t, event), event.decidedByName || event.proposerName]
    case 'changeRequest':
      return [codeAndTitle, actionLabel(t, event)]
    case 'testRun':
      return [
        event.testCode,
        localized(t, `s10.cyc.row.${event.result}`),
        event.executedByName,
        event.build,
        event.environment,
      ]
    case 'defect':
      return [codeAndTitle, localized(t, `s10.def.status.${event.status}`)]
    case 'baseline':
      return [
        event.name,
        event.documentVersionLabel || event.label,
        event.approval && approvalText(event.approval, t),
        // İmzacısı olmamak eksik değildir. Süreçte onaylanan sürümde de elektronik imza istenmez.
        event.signatureStatus !== 'unsigned' &&
          localized(t, `bl.sig.status.${event.signatureStatus}`),
      ]
    case 'suspect':
      return [actionLabel(t, event), event.originCode, event.clearResolution]
    case 'thread':
      return [actionLabel(t, event), event.createdByName, event.anchorQuote]
    case 'structure':
      return [withoutOperationIds(auditText(event.message, t, lang)), event.actorName]
    default:
      return []
  }
}

function eventDate(event) {
  const at = event.at ? new Date(event.at) : null
  return Number.isFinite(at?.getTime()) ? at : null
}

function suspectSecond(event, date) {
  return event.kind === 'suspect' && date ? Math.floor(date.getTime() / 1000) : null
}

// Group after appending pages. An intervening event always ends a run.
// Aynı kişinin kısa aralıklı kayıtları da tek satırdır (sürüm listesiyle aynı kural).
function groupByDay(events) {
  const days = new Map()
  let previous = null
  for (const event of events) {
    const date = eventDate(event)
    const second = suspectSecond(event, date)
    const before = previous?.items.at(-1).event
    if (
      (second !== null && second === previous?.second) ||
      (event.kind === 'version' &&
        before?.kind === 'version' &&
        previous.date?.toDateString() === date?.toDateString() &&
        sameRun(before, event))
    ) {
      previous.items.push({ event, date })
      continue
    }
    const key = date?.toDateString() ?? 'unknown'
    if (!days.has(key)) days.set(key, { key, date, rows: [] })
    previous = { second, date, items: [{ event, date }] }
    days.get(key).rows.push(previous)
  }
  return [...days.values()]
}

function TimelineRow({ items, t, lang, item }) {
  const [first] = items
  if (items.length === 1) return <TimelineEvent {...first} t={t} lang={lang} item={item} />
  const versions = first.event.kind === 'version'
  const label = versions
    ? [
        t('bl.ver.run', { from: items.at(-1).event.version, to: first.event.version }),
        first.event.changedByName,
      ]
        .filter(Boolean)
        .join(' · ')
    : `${items.length} ${lang === 'en' ? 'suspect link events' : 'şüpheli bağ olayı'}`
  return (
    <li className="min-w-0 border-l border-ui-line pb-3 pl-3">
      <details>
        <summary className="ui-focus cursor-pointer rounded py-1 text-[13px] font-medium text-ui-text">
          {label}{' '}
          <time dateTime={first.event.at} className="ml-1 text-xs font-normal text-ui-text-3">
            {formatDateTime(first.event.at)}
          </time>
        </summary>
        <ol className="ml-1.5 mt-2">
          {items.map(({ event, date }, index) => (
            <TimelineEvent
              key={index}
              event={event}
              date={date}
              t={t}
              lang={lang}
              item={versions ? item : undefined}
            />
          ))}
        </ol>
      </details>
    </li>
  )
}

function TimelineEvent({ event, date, t, lang, item }) {
  const [lead, ...details] = eventDetails(event, t, lang)
  const description = details.filter(Boolean).join(' · ')
  // Yapı ve doküman olaylarında gerekçe kendi satırında okunur.
  const reason = (event.historyId || event.kind === 'structure') && event.reason
  return (
    <li
      {...(event.kind === 'version' && actionTarget)}
      className="relative min-w-0 border-l border-ui-line pb-3 pl-4"
    >
      <span
        aria-hidden="true"
        className="absolute -left-1 top-2 h-2 w-2 rounded-full border border-ui-field bg-ui-surface"
      />
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Badge>{t(`itemTimeline.kind.${event.kind}`)}</Badge>
        {date && (
          <time dateTime={event.at} className="text-xs text-ui-text-3">
            {formatDateTime(event.at)}
          </time>
        )}
      </div>
      {lead && <p className="mt-1 break-words text-[13px] font-medium text-ui-text">{lead}</p>}
      {event.kind === 'version' && (
        <VersionChanges
          changes={event.contentChanges}
          lang={lang}
          version={event.version}
          item={item}
        />
      )}
      {description && (
        <p className="mt-0.5 whitespace-pre-wrap break-words text-xs text-ui-text-2">
          {description}
        </p>
      )}
      {reason && (
        <p className="mt-0.5 whitespace-pre-wrap break-words text-xs text-ui-text-2">
          {fixedReason(reason, t)}
        </p>
      )}
    </li>
  )
}

function ItemTimeline({ projectId, documentId, entityType, entityId, hideVersions }) {
  const { lang, t } = useLang()
  const kinds = hideVersions ? OTHER_KINDS : TIMELINE_KINDS
  const [request, setRequest] = useState(INITIAL_REQUEST)
  const [result, setResult] = useState(EMPTY_RESULT)

  useLayoutEffect(() => {
    const controller = new AbortController()
    const { kind, cursor } = request
    loadStoryPage(
      { projectId, documentId, entityType, entityId },
      request,
      controller.signal,
      kinds,
      !hideVersions,
    )
      .then(({ events, nextCursor, counts, total, redacted }) => {
        if (controller.signal.aborted) return
        // Older redacted DTOs carry a category/date. Never render those rows.
        const visible = events.filter(
          (event) =>
            kinds.includes(event.kind) && !event.redacted && (!kind || event.kind === kind),
        )
        setResult((previous) => {
          const page = cursor ? [...previous.events, ...visible] : visible
          const combined = documentId ? mergeStoryEvents(page) : page
          const snapshot = kind
            ? previous.snapshot
            : documentId
              ? storySnapshot(
                  cursor ? previous.snapshot : null,
                  combined,
                  nextCursor,
                  counts,
                  redacted,
                )
              : cursor
                ? previous.snapshot
                : {
                    counts,
                    total: hideVersions ? total - (counts?.version || 0) : total,
                    redacted,
                  }
          return { request, events: combined, nextCursor, error: null, snapshot }
        })
        // One burst can fill the entire first page ahead of its version.
        // Follow just one cursor, retaining the first page even if that request fails.
        if (
          !hideVersions &&
          !kind &&
          !cursor &&
          nextCursor &&
          counts?.version > 0 &&
          visible.length > 1
        ) {
          const second = suspectSecond(visible[0], eventDate(visible[0]))
          if (second !== null && visible.every((e) => suspectSecond(e, eventDate(e)) === second)) {
            setRequest({ kind, cursor: nextCursor })
          }
        }
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        const unavailable = error.status === 404 || error.status === 403 || error.status === 401
        setResult((previous) => ({
          ...(unavailable || !cursor ? EMPTY_RESULT : previous),
          snapshot: unavailable ? null : previous.snapshot,
          request,
          error: unavailable ? 'unavailable' : 'error',
        }))
      })
    return () => controller.abort()
  }, [documentId, entityId, entityType, projectId, request, kinds, hideVersions])

  const pending = result.request !== request
  const sameFilter = result.request?.kind === request.kind
  const events = sameFilter ? result.events : []
  const error = pending ? null : result.error
  const { snapshot } = result
  const counts = snapshot?.counts
  const redacted = snapshot?.redacted ?? 0

  return (
    <section aria-label={t('itemTimeline.tab')} className="min-w-0 space-y-3 p-3">
      {snapshot && (
        <div role="group" aria-label={t('itemTimeline.filters')} className="flex flex-wrap gap-1.5">
          {[null, ...kinds.filter((kind) => counts[kind] === null || counts[kind] > 0)].map(
            (kind) => (
              <Button
                key={kind || 'all'}
                variant={request.kind === kind ? 'primary' : 'secondary'}
                size="sm"
                aria-pressed={request.kind === kind}
                onClick={() => {
                  if (request.kind !== kind) setRequest({ kind, cursor: null })
                }}
              >
                {t(kind ? `itemTimeline.kind.${kind}` : 'itemTimeline.all')}{' '}
                {kind ? counts[kind] : snapshot.total}
              </Button>
            ),
          )}
        </div>
      )}
      {redacted > 0 && (
        <p className="text-xs text-ui-text-3" data-testid="timeline-redacted">
          {t(redacted === 1 ? 'itemTimeline.redacted.one' : 'itemTimeline.redacted.many', {
            n: redacted,
          })}
        </p>
      )}
      {events.length > 0 && (
        <div aria-busy={pending} className="space-y-2" data-testid="timeline-events">
          {groupByDay(events).map(({ key, date, rows }) => (
            <section key={key}>
              <h3 className="mb-2 text-xs font-bold text-ui-text-2">
                {date ? formatDate(date) : t('ux262.e.unknownDate')}
              </h3>
              <ol className="ml-1.5">
                {rows.map(({ items }, index) => (
                  <TimelineRow
                    key={
                      items[0].event.historyId ??
                      `${items[0].event.kind}:${items[0].event.at}:${items[0].event.version ?? index}`
                    }
                    items={items}
                    item={{ projectId, entityType, entityId }}
                    t={t}
                    lang={lang}
                  />
                ))}
              </ol>
            </section>
          ))}
        </div>
      )}
      {pending && (
        <p role="status" className="text-xs text-ui-text-3">
          {t('itemTimeline.loading')}
        </p>
      )}
      {error && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-[13px] text-ui-err">
            {t(`itemTimeline.${error}`)}
          </p>
          <Button
            size="sm"
            onClick={() => setRequest(snapshot ? { ...request } : { ...INITIAL_REQUEST })}
          >
            {t('itemTimeline.retry')}
          </Button>
        </div>
      )}
      {!pending && !error && !events.length && (!documentId || !result.nextCursor) && (
        <p role="status" className="text-[13px] text-ui-text-3">
          {t(request.kind ? 'itemTimeline.filteredEmpty' : 'itemTimeline.empty')}
        </p>
      )}
      {sameFilter && !error && result.nextCursor && (
        <Button
          size="sm"
          aria-disabled={pending}
          onClick={() => {
            if (!pending) setRequest({ kind: request.kind, cursor: result.nextCursor })
          }}
        >
          {t('itemTimeline.more')}
        </Button>
      )}
    </section>
  )
}

// `hideVersions`: sürümler hemen üstte ayrı listedeyse burada tekrar edilmez, sayılara da girmez.
export default function TimelineTab({
  projectId,
  documentId,
  entityType,
  entityId,
  itemVersion,
  hideVersions = false,
}) {
  const access = useReadAccessScope(projectId)
  if (!access.enabled || !entityId || !['requirement', 'testcase'].includes(entityType)) return null

  return (
    <ItemTimeline
      key={JSON.stringify([access.key, projectId, documentId, entityType, entityId, itemVersion])}
      projectId={projectId}
      documentId={documentId}
      entityType={entityType}
      entityId={entityId}
      hideVersions={hideVersions}
    />
  )
}
