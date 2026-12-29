import { InlineDraftList, useInlineDrafts } from '../spec/LiveComments.jsx'
// ============================================================================
//  DiscussionTab.jsx — Öğe (gereksinim, test, belge düğümü, sözlük) için zincirli
//  tartışmalar: zincir başlatma (isteğe bağlı metin çapasıyla), yanıt, `@` anma,
//  çözüldü / yeniden aç, kendi yorumunu düzenleme ("düzenlendi" + geçmiş), gerekçeli
//  silme (mezar taşı), süzgeçler (açık / çözülen / benim / beni anan), okunmamış göstergesi.
//  Düz yorum sekmesinin (CommentsTab) yerini alır. Metinler düz metin olarak çizilir.
// ============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useCommentDraft } from '../../context/DocumentWindow.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { roleDisplayName } from '../../utils/roles.js'
import { Badge, Button, EmptyState, Popover } from '../ui/index.js'
import ReasonModal from '../common/ReasonModal.jsx'
import { IconEdit, IconLoader, IconTrash } from '../common/Icons.jsx'
import { formatDateTime, formatRelativeTime } from '../../utils/format.js'
import {
  discussionErrorText,
  getCommentHistory,
  ANCHOR_FIELDS,
} from '../../services/discussionService.js'
import MentionTextarea from './MentionTextarea.jsx'
import MentionText from './MentionText.jsx'
import { THREAD_STATUS_VOCAB } from './reviewVocab.js'
import { captureAnchor, htmlToPlainText } from './anchor.js'
import { isUnread, markSeen, readSeen, useThreads } from './useThreads.js'
import { useCommentFocus, useDiscussionCtx } from './DiscussionContext.js'
import QuoteLink from './QuoteLink.jsx'
import ResolutionMotion from './ResolutionMotion.jsx'

const initialsOf = (name) =>
  String(name || '?')
    .trim()
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toLocaleUpperCase('tr-TR')

/** Çapa alıntısı: kısa alıntı + "eski sürüme bağlı" işareti. */
export function AnchorQuote({ anchor, onClick, selected = false, onPreview }) {
  const { t } = useLang()
  if (!anchor) return null
  const body = (
    <>
      <span aria-hidden="true" className="mr-1 text-ui-text-3">
        “
      </span>
      <span className="italic">{anchor.quote || t('review.anchor.noQuote')}</span>
      <span aria-hidden="true" className="ml-0.5 text-ui-text-3">
        ”
      </span>
    </>
  )
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid="anchor-quote">
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          aria-pressed={selected}
          data-quote-button=""
          onPointerEnter={(e) => {
            if (e.pointerType !== 'touch') onPreview?.(true)
          }}
          onPointerLeave={() => onPreview?.(false)}
          onPointerCancel={() => onPreview?.(false)}
          title={t('review.anchor.show')}
          className="ui-focus max-w-full truncate rounded border-l-2 border-ui-warn bg-ui-warn-bg/60 px-2 py-0.5 text-left text-xs text-ui-text hover:bg-ui-warn-bg"
        >
          {body}
        </button>
      ) : (
        <span className="max-w-full truncate rounded border-l-2 border-ui-warn bg-ui-warn-bg/60 px-2 py-0.5 text-xs text-ui-text">
          {body}
        </span>
      )}
      {anchor.field && (
        <span className="text-[10px] font-semibold uppercase tracking-wide text-ui-text-3">
          {t(`review.anchor.field.${anchor.field}`)}
        </span>
      )}
      {anchor.outdated && (
        <Badge
          tone="warn"
          glyph="!"
          data-testid="anchor-outdated"
          title={t('review.anchor.outdated.hint')}
        >
          {t('review.anchor.outdated')}
        </Badge>
      )}
    </div>
  )
}

function HistoryPopover({ projectId, threadId, comment, actionScope }) {
  const { t } = useLang()
  const [state, setState] = useState({ loading: false, data: null, error: null })
  const load = async () => {
    const scope = actionScope?.()
    setState({ loading: true, data: null, error: null })
    try {
      const data = await getCommentHistory(
        projectId,
        threadId,
        comment.id,
        ...(scope ? [scope] : []),
      )
      if (!scope?.signal.aborted) setState({ loading: false, data, error: null })
    } catch (error) {
      if (!scope?.signal.aborted) setState({ loading: false, data: null, error })
    }
  }
  return (
    <span
      onClickCapture={() => !state.data && !state.loading && load()}
      data-testid={`comment-history-${comment.id}`}
    >
      <Popover
        label={t('review.comment.history')}
        width={320}
        buttonClassName="!h-5 !w-auto px-1 text-xs italic text-ui-text-3"
        trigger={<span>({t('review.comment.edited')})</span>}
      >
        <div className="max-h-64 overflow-y-auto p-3 text-[13px]" data-testid="history-list">
          {state.loading && <IconLoader size={16} className="animate-spin" />}
          {state.error && (
            <p role="alert" className="text-ui-err">
              {state.error.message}
            </p>
          )}
          {state.data && (
            <ol className="space-y-2">
              {state.data.edits.map((e, i) => (
                <li key={i} className="rounded border border-ui-line bg-ui-surface-2 p-2">
                  <div className="text-[11px] text-ui-text-3">{formatDateTime(e.editedAt)}</div>
                  <p className="mt-0.5 whitespace-pre-wrap break-words text-ui-text-2">
                    {e.previousBody ?? t('review.comment.historyHidden')}
                  </p>
                </li>
              ))}
              <li className="rounded border border-ui-accent/40 bg-ui-accent-soft p-2">
                <div className="text-[11px] font-semibold text-ui-accent-soft-fg">
                  {t('review.comment.current')}
                </div>
                <p className="mt-0.5 whitespace-pre-wrap break-words text-ui-text">
                  {state.data.current ?? t('review.comment.deleted')}
                </p>
              </li>
            </ol>
          )}
        </div>
      </Popover>
    </span>
  )
}

function CommentRow({ c, thread, projectId, me, isLead, nameOf, api, onDelete, canComment }) {
  const { t } = useLang()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState({ text: '', picked: [] })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const mine = c.authorId === me
  const save = async () => {
    const text = draft.text.trim()
    if (!text) return
    setBusy(true)
    setErr('')
    try {
      await api.edit(thread.id, c.id, { body: text, mentions: draft.picked.map((p) => p.userId) })
      setEditing(false)
    } catch (e) {
      setErr(discussionErrorText(e, t))
    } finally {
      setBusy(false)
    }
  }
  return (
    <li
      className="flex gap-2.5 py-2.5 focus:ring-2 focus:ring-ui-accent"
      tabIndex={-1}
      data-testid="thread-comment"
      data-comment-id={c.id}
      data-unsaved-draft={canComment && (editing || busy) ? 'true' : undefined}
    >
      <span
        aria-hidden="true"
        className="gx-initials flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ui-accent-soft text-[11px] font-bold text-ui-accent-soft-fg"
      >
        {initialsOf(c.authorName)}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-[13px] font-semibold text-ui-text">{c.authorName}</span>
          {c.authorRole && (
            <span className="text-[11px] text-ui-text-3">
              {roleDisplayName(null, c.authorRole, t)}
            </span>
          )}
          <span className="text-[11px] text-ui-text-3" title={formatDateTime(c.createdAt)}>
            {formatRelativeTime(c.createdAt)}
          </span>
          {c.edited && !c.deleted && (
            <HistoryPopover
              projectId={projectId}
              threadId={thread.id}
              comment={c}
              actionScope={api.actionScope}
            />
          )}
        </div>
        {c.deleted ? (
          <p className="mt-1 text-[13px] italic text-ui-text-3" data-testid="comment-tombstone">
            {t('review.comment.deleted')}
          </p>
        ) : canComment && editing ? (
          <div className="mt-1">
            <MentionTextarea
              value={draft.text}
              picked={draft.picked}
              onChange={(text, picked) => setDraft({ text, picked })}
              projectId={projectId}
              entityType={thread.entityType}
              entityId={thread.entityId}
              actionScope={api.actionScope}
              disabled={busy}
              audience={null}
              testId={`comment-edit-input-${c.id}`}
              ariaLabel={t('review.comment.editAria')}
            />
            {err && (
              <p role="alert" className="mt-1 text-xs text-ui-err">
                {err}
              </p>
            )}
            <div className="ui-dialog-actions mt-1.5">
              <Button
                size="sm"
                variant="soft"
                onClick={save}
                disabled={busy || !draft.text.trim()}
                data-testid={`comment-edit-save-${c.id}`}
              >
                {t('review.comment.save')}
              </Button>
              <Button size="sm" onClick={() => setEditing(false)} disabled={busy}>
                {t('form.cancel')}
              </Button>
            </div>
          </div>
        ) : (
          <div className="mt-0.5">
            <MentionText body={c.body || ''} mentions={c.mentions} nameOf={nameOf} meId={me} />
          </div>
        )}
      </div>
      {canComment && !c.deleted && !editing && (
        <div className="flex shrink-0 gap-0.5">
          {mine && (
            <button
              type="button"
              onClick={() => {
                setDraft({
                  text: c.body || '',
                  picked: (c.mentions || []).map((id) => ({ userId: id, name: nameOf(id) || '' })),
                })
                setErr('')
                setEditing(true)
              }}
              aria-label={t('review.comment.edit')}
              title={t('review.comment.edit')}
              data-testid={`comment-edit-${c.id}`}
              className="ui-focus h-6 w-6 rounded text-ui-text-3 hover:bg-ui-surface-3"
            >
              <IconEdit size={13} className="mx-auto" />
            </button>
          )}
          {(mine || isLead) && (
            <button
              type="button"
              onClick={() => onDelete(c)}
              aria-label={t('review.comment.delete')}
              title={t('review.comment.delete')}
              data-testid={`comment-delete-${c.id}`}
              className="ui-focus h-6 w-6 rounded text-ui-err hover:bg-ui-err-bg"
            >
              <IconTrash size={13} className="mx-auto" />
            </button>
          )}
        </div>
      )}
    </li>
  )
}

function ThreadCard({
  thread,
  projectId,
  me,
  isLead,
  nameOf,
  api,
  canComment,
  canResolve,
  focused,
  focusCommentId,
  unread,
  onDelete,
  onFocus,
  onSeen,
  fieldFor,
}) {
  const { t, lang } = useLang()
  const [reply, setReply] = useState({ text: '', picked: [] })
  const [resolutionNote, setResolutionNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const ref = useRef(null)
  const [hovered, setHovered] = useState(false)
  const [quoteFocus, setQuoteFocus] = useState(false)
  const dismissQuote = useCallback(() => {
    setHovered(false)
    setQuoteFocus(false)
  }, [])
  const preview = fieldFor && thread.anchor?.quote && !thread.anchor.outdated
  useCommentFocus(ref, focused && focusCommentId, thread.comments)
  useEffect(() => {
    if (focused) ref.current?.scrollIntoView?.({ block: 'center' })
  }, [focused])
  const v = THREAD_STATUS_VOCAB[thread.status] || THREAD_STATUS_VOCAB.open
  const resolved = thread.status === 'resolved'

  const send = async () => {
    const body = reply.text.trim()
    if (!body) return
    setBusy(true)
    setErr('')
    try {
      await api.reply(thread.id, { body, mentions: reply.picked.map((p) => p.userId) })
      setReply({ text: '', picked: [] })
    } catch (e) {
      setErr(discussionErrorText(e, t))
    } finally {
      setBusy(false)
    }
  }
  const toggle = async () => {
    setBusy(true)
    setErr('')
    try {
      if (resolved) await api.reopen(thread.id)
      else await api.resolve(thread.id, resolutionNote.trim() || undefined)
      setResolutionNote('')
    } catch (e) {
      setErr(discussionErrorText(e, t))
    } finally {
      setBusy(false)
    }
  }

  return (
    <article
      ref={ref}
      data-testid="thread-card"
      data-unsaved-draft={
        canComment && (reply.text || reply.picked.length || (canResolve && resolutionNote) || busy)
          ? 'true'
          : undefined
      }
      data-thread-id={thread.id}
      data-resolution-source={thread.id}
      onFocus={(e) => setQuoteFocus(e.target.matches('[data-quote-button]:focus-visible'))}
      onBlur={() => setQuoteFocus(false)}
      data-status={thread.status}
      onClick={() => onSeen(thread)}
      className={`rounded-lg border bg-ui-surface ${
        focused ? 'border-ui-accent ring-2 ring-ui-accent/40' : 'border-ui-line'
      } ${resolved ? 'opacity-80' : ''}`}
    >
      <header className="flex flex-wrap items-center gap-1.5 border-b border-ui-line px-3 py-1.5">
        <Badge tone={v.tone} glyph={v.glyph} data-testid="thread-status">
          {t(`review.thread.status.${thread.status}`)}
        </Badge>
        {unread && (
          <Badge tone="accent" data-testid="thread-unread">
            {t('review.thread.unread')}
          </Badge>
        )}
        {thread.legacy && (
          <span className="text-[11px] text-ui-text-3">{t('review.thread.legacy')}</span>
        )}
        <span className="ml-auto text-[11px] text-ui-text-3">
          {t('review.thread.count', { n: thread.commentCount })}
        </span>
      </header>
      {thread.anchor && (
        <div className="px-3 pt-2">
          <AnchorQuote
            anchor={thread.anchor}
            onClick={() => onFocus(thread)}
            selected={focused}
            onPreview={preview ? setHovered : undefined}
          />
          {preview && (hovered || quoteFocus) && (
            <QuoteLink card={ref} fieldFor={fieldFor} thread={thread} onDismiss={dismissQuote} />
          )}
        </div>
      )}
      <ul className="divide-y divide-ui-line px-3">
        {thread.comments.map((c) => (
          <CommentRow
            key={c.id}
            c={c}
            thread={thread}
            projectId={projectId}
            me={me}
            isLead={isLead}
            nameOf={nameOf}
            api={api}
            canComment={canComment}
            onDelete={(cm) => onDelete(thread, cm)}
          />
        ))}
      </ul>
      {resolved && thread.resolvedAt && (
        <div
          className="border-t border-ui-line px-3 py-1.5 text-xs text-ui-ok"
          data-testid="thread-resolved-by"
        >
          ✓{' '}
          {t(thread.resolvedByName ? 'review.thread.resolvedBy' : 'review.resolvedAt', {
            name: thread.resolvedByName,
            at: formatDateTime(thread.resolvedAt),
          })}
          {thread.resolutionNote && (
            <p className="mt-1 whitespace-pre-wrap text-ui-text [overflow-wrap:anywhere]">
              <strong>{lang === 'en' ? 'Resolution reason' : 'Çözüm gerekçesi'}</strong>
              {' · '}
              {thread.resolutionNote}
            </p>
          )}
        </div>
      )}
      {!resolved && thread.status === 'reopened' && thread.reopenedBy && (
        <p className="border-t border-ui-line px-3 py-1.5 text-[11px] text-ui-warn">
          ↺{' '}
          {t(thread.reopenedByName ? 'review.thread.reopenedBy' : 'review.reopenedAt', {
            name: thread.reopenedByName,
            at: formatDateTime(thread.reopenedAt),
          })}
        </p>
      )}
      {canComment && (
        <footer className="border-t border-ui-line px-3 py-2">
          {!resolved && (
            <MentionTextarea
              value={reply.text}
              picked={reply.picked}
              onChange={(text, picked) => setReply({ text, picked })}
              projectId={projectId}
              entityType={thread.entityType}
              entityId={thread.entityId}
              actionScope={api.actionScope}
              rows={2}
              disabled={busy}
              placeholder={t('review.reply.placeholder')}
              ariaLabel={t('review.reply.aria')}
              audience={null}
              testId={`reply-input-${thread.id}`}
              onSubmit={send}
            />
          )}
          {!resolved && canResolve && (
            <details className="mt-2 text-xs text-ui-text-2">
              <summary className="ui-focus cursor-pointer rounded py-1">
                {t('review.thread.resolutionNote')}
              </summary>
              <textarea
                className="ui-focus mt-1 w-full rounded border border-ui-line bg-ui-surface p-2 text-[13px] text-ui-text"
                aria-label={t('review.thread.resolutionNote')}
                rows={2}
                maxLength={500}
                disabled={busy}
                value={resolutionNote}
                onChange={(event) => setResolutionNote(event.target.value)}
              />
            </details>
          )}
          {err && (
            <p role="alert" className="mt-1 text-xs text-ui-err" data-testid="thread-error">
              {err}
            </p>
          )}
          <div className="mt-1.5 flex justify-between gap-2">
            {canResolve && (
              <Button
                size="sm"
                onClick={toggle}
                disabled={busy}
                data-resolution-action=""
                data-testid={`thread-toggle-${thread.id}`}
              >
                {resolved ? t('review.thread.reopen') : t('review.thread.resolve')}
              </Button>
            )}
            {!resolved && (
              <Button
                size="sm"
                variant="soft"
                onClick={send}
                disabled={busy || !reply.text.trim()}
                data-testid={`reply-send-${thread.id}`}
              >
                {t('review.reply.send')}
              </Button>
            )}
          </div>
        </footer>
      )}
    </article>
  )
}

/** Yeni zincir yazım alanı; çapa, öğenin alan metinlerinden seçimle bağlanır. */
function NewThread({
  compact,
  projectId,
  entityType,
  entityId,
  fields,
  anchor,
  setAnchor,
  api,
  draftKey,
}) {
  const { t } = useLang()
  const [form, setForm] = useCommentDraft(draftKey, { text: '', picked: [] })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [picking, setPicking] = useState(false)
  const pickRef = useRef(null)
  const fieldKeys = ANCHOR_FIELDS[entityType] || []
  const texts = fieldKeys
    .map((k) => ({ k, text: htmlToPlainText(fields?.[k]) }))
    .filter((f) => f.text.trim())

  const bind = () => {
    const a = captureAnchor(pickRef.current)
    if (a) {
      setErr('')
      setAnchor(a)
      setPicking(false)
    } else setErr(t('review.anchor.selectFirst'))
  }
  const submit = async () => {
    const body = form.text.trim()
    if (picking) {
      setErr(t('review.anchor.selectFirst'))
      return
    }
    if (!body) return
    setBusy(true)
    setErr('')
    try {
      await api.start({
        body,
        mentions: form.picked.map((p) => p.userId),
        ...(anchor
          ? {
              anchor: {
                field: anchor.field,
                start: anchor.start,
                end: anchor.end,
                quote: anchor.quote,
              },
            }
          : {}),
      })
      setForm(null)
      setAnchor(null)
    } catch (e) {
      setErr(discussionErrorText(e, t))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section
      aria-label={t('review.thread.new')}
      className={
        compact
          ? 'rounded-xl border border-ui-line bg-ui-surface-2/60 p-2.5 focus-within:border-ui-accent'
          : 'rounded-lg border border-ui-line bg-ui-surface-2 p-2.5'
      }
      data-testid="new-thread"
      data-window-draft={draftKey && !busy && !picking && !anchor ? '' : undefined}
      data-unsaved-draft={
        form.text.length > 0 || form.picked.length > 0 || anchor || picking || busy
          ? 'true'
          : undefined
      }
    >
      {anchor && (
        <div className="mb-1.5 flex items-center gap-2" data-testid="draft-anchor">
          <AnchorQuote anchor={anchor} />
          <button
            type="button"
            onClick={() => setAnchor(null)}
            className="ui-focus ml-auto rounded px-1.5 text-xs font-semibold text-ui-text-2 hover:bg-ui-surface-3"
          >
            {t('review.anchor.remove')}
          </button>
        </div>
      )}
      <MentionTextarea
        value={form.text}
        picked={form.picked}
        onChange={(text, picked) => setForm(text || picked.length ? { text, picked } : null)}
        projectId={projectId}
        entityType={entityType}
        entityId={entityId}
        actionScope={api.actionScope}
        rows={3}
        disabled={busy}
        placeholder={t(compact ? 'spec.review.placeholder' : 'review.thread.placeholder')}
        ariaLabel={t(compact ? 'spec.review.add' : 'review.thread.new')}
        audience="item"
        testId="new-thread-input"
        onSubmit={submit}
      />
      {picking && texts.length > 0 && (
        <div
          ref={pickRef}
          data-testid="anchor-picker"
          className="mt-2 space-y-1.5 rounded-md border border-ui-line bg-ui-surface p-2 text-[13px]"
        >
          <p className="text-[11px] text-ui-text-3">{t('review.anchor.pickHint')}</p>
          {texts.map((f) => (
            <div key={f.k}>
              <div className="text-[10px] font-semibold uppercase tracking-wide text-ui-text-3">
                {t(`review.anchor.field.${f.k}`)}
              </div>
              <div data-anchor-field={f.k} className="select-text whitespace-pre-wrap break-words">
                {f.text}
              </div>
            </div>
          ))}
          <div className="ui-dialog-actions">
            <Button
              size="sm"
              variant="soft"
              onMouseDown={(e) => e.preventDefault()}
              onClick={bind}
              data-testid="anchor-bind"
            >
              {t('review.anchor.bind')}
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setErr('')
                setPicking(false)
              }}
            >
              {t('form.cancel')}
            </Button>
          </div>
        </div>
      )}
      {err && (
        <p role="alert" className="mt-1 text-xs text-ui-err" data-testid="new-thread-error">
          {err}
        </p>
      )}
      <div className="mt-1.5 flex items-center justify-between gap-2">
        {texts.length > 0 && !anchor ? (
          <Button
            size="sm"
            onClick={() => {
              setErr('')
              setPicking((p) => !p)
            }}
            data-testid="anchor-pick"
          >
            {t('review.anchor.add')}
          </Button>
        ) : (
          <span />
        )}
        <Button
          size="sm"
          variant="soft"
          onClick={submit}
          disabled={busy || picking || !form.text.trim()}
          data-testid="new-thread-send"
        >
          {t(compact ? 'spec.review.add' : 'review.thread.start')}
        </Button>
      </div>
    </section>
  )
}

const FILTERS = ['open', 'unanswered', 'resolved', 'mine', 'mentions', 'all']
const isResolved = (thread) => thread.status === 'resolved'

function isUnanswered({ status, comments }) {
  if (status !== 'open' && status !== 'reopened') return false
  const root = comments[0]
  if (!root || root.deleted || root.parentId) return false
  return !comments.some((comment, index) => index > 0 && !comment.deleted)
}

// Only the owner receives live previews. When a preview disappears, fetch
// committed comments once. Blur precedes submit, so allow the write to finish.
// Do not retain or promote the draft itself, including on cancel or disconnect.
function useDraftHandoff(scope, writers, reload) {
  const previous = useRef(null)
  useEffect(() => {
    const before = previous.current
    previous.current = { scope, writers }
    if (!reload || !before || before.scope !== scope || before.writers <= writers) return
    let waiting = false
    const refresh = () => {
      if (document.hidden) {
        waiting = true
        return
      }
      waiting = false
      void reload()
    }
    const resume = () => {
      if (waiting && !document.hidden) refresh()
    }
    const timer = setTimeout(refresh, 850)
    document.addEventListener('visibilitychange', resume)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [scope, writers, reload])
}

export default function DiscussionTab({
  compact = false,
  focusComposer = false,
  entityType,
  entityId,
  fields = null,
  canComment = true,
  canResolve = true,
  onChange,
  api: apiProp = null,
  actionScope,
}) {
  const { t } = useLang()
  const { projectId, personnel } = useApp()
  const { currentUser, isProjectLead } = useAuth()
  const ctx = useDiscussionCtx()
  const me = currentUser?.id
  const own = useThreads(projectId, entityType, entityId, { enabled: !apiProp, actionScope })
  const api = apiProp || own
  const [filter, setFilter] = useState('open')
  const discussion = useRef(null)
  const focusedComposer = useRef(null)
  useEffect(() => {
    if (!focusComposer || api.loading || !canComment || focusedComposer.current === entityId) return
    const field = discussion.current?.querySelector('[data-testid="new-thread-input"]')
    if (!field) return
    focusedComposer.current = entityId
    field.scrollIntoView?.({ block: 'nearest' })
    field.focus({ preventScroll: true })
  }, [focusComposer, api.loading, canComment, entityId])
  const completed = useRef(null)
  const previews = useInlineDrafts(entityId)
  useDraftHandoff(
    JSON.stringify([projectId, me, entityType, entityId]),
    compact && canComment ? previews.filter((d) => !d.demo).length : 0,
    api.reload,
  )
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [seen, setSeen] = useState(() => readSeen(me))
  const draftKey =
    compact && canComment && entityId ? JSON.stringify([projectId, me, entityType, entityId]) : null
  const [localAnchor, setLocalAnchor] = useCommentDraft(draftKey && draftKey + ':anchor', null)
  const anchor =
    ctx?.draftAnchor && ctx.draftAnchor.entityId === entityId ? ctx.draftAnchor : localAnchor
  const setAnchor = (a) => {
    setLocalAnchor(a)
    if (!a) ctx?.setDraftAnchor?.(null)
  }
  const names = useMemo(() => new Map((personnel || []).map((p) => [p.id, p.name])), [personnel])
  const nameOf = useCallback((id) => names.get(id), [names])

  const { threads } = api
  useEffect(() => {
    onChange?.(threads)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threads])

  const markSeenLocal = useCallback(
    (th) => {
      markSeen(me, th)
      setSeen(readSeen(me))
    },
    [me],
  )
  const focusId = ctx?.focusThreadId || null
  useEffect(() => {
    // Odaklanan zincir süzgeçte görünmüyorsa süzgeç "tümü" olur.
    if (focusId && threads.some((x) => x.id === focusId)) setFilter('all')
  }, [focusId, threads])

  const filtered = useMemo(() => {
    const by = {
      open: (x) => x.status !== 'resolved',
      unanswered: isUnanswered,
      resolved: isResolved,
      mine: (x) => x.createdBy?.id === me || x.comments.some((c) => c.authorId === me),
      mentions: (x) => x.comments.some((c) => (c.mentions || []).includes(me)),
      all: () => true,
    }
    return Object.fromEntries(FILTERS.map((key) => [key, threads.filter(by[key])]))
  }, [threads, me])
  const visible = filtered[filter]

  if (api.loading)
    return (
      <div className="flex items-center justify-center gap-2 py-8 text-ui-text-3" role="status">
        <IconLoader size={16} className="animate-spin" />
        <span className="text-[13px]">{t('review.thread.loading')}</span>
      </div>
    )
  if (api.error && (api.error.status === 403 || api.error.status === 404))
    return (
      <p
        role="alert"
        data-testid="threads-error"
        className="rounded-md bg-ui-err-bg px-3 py-2 text-[13px] text-ui-err"
      >
        {t(api.error.status === 403 ? 'comments.forbidden' : 'comments.notFound')}
      </p>
    )

  return (
    <div ref={discussion} className="space-y-3" data-testid="discussion-tab">
      <ResolutionMotion
        root={discussion}
        target={completed}
        rows={threads}
        scope={JSON.stringify([projectId, me, entityType, entityId, filter])}
        isClosed={isResolved}
      />
      {canComment && (
        <NewThread
          compact={compact}
          draftKey={draftKey}
          projectId={projectId}
          entityType={entityType}
          entityId={entityId}
          fields={fields}
          anchor={anchor}
          setAnchor={setAnchor}
          api={api}
        />
      )}
      {compact && canComment && <InlineDraftList drafts={previews} />}
      {(!compact || threads.length > 0) && (
        <div role="group" aria-label={t('review.thread.filters')} className="flex flex-wrap gap-1">
          {FILTERS.map((f) => (
            <button
              key={f}
              ref={f === 'resolved' ? completed : undefined}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              data-testid={`thread-filter-${f}`}
              className={`ui-focus h-6 rounded-full border px-2 text-[11px] font-semibold ${
                filter === f
                  ? 'border-ui-accent bg-ui-accent-soft text-ui-accent-soft-fg'
                  : 'border-ui-line text-ui-text-2 hover:bg-ui-surface-3'
              }`}
            >
              {t(`review.thread.filter.${f}`)}{' '}
              <span className="tabular-nums">{filtered[f].length}</span>
            </button>
          ))}
        </div>
      )}
      {compact && !threads.length && canComment && previews.length ? null : compact &&
        !threads.length ? (
        <p className="py-3 text-center text-[13px] text-ui-text-2">{t('spec.review.empty')}</p>
      ) : visible.length === 0 ? (
        <EmptyState
          title={t('review.thread.empty')}
          hint={threads.length ? t('review.thread.emptyFiltered') : t('review.thread.emptyHint')}
        />
      ) : (
        <div className="space-y-2.5" data-testid="thread-list">
          {visible.map((th) => (
            <ThreadCard
              key={JSON.stringify([projectId, me, entityType, entityId, th.id])}
              thread={th}
              projectId={projectId}
              me={me}
              isLead={isProjectLead}
              nameOf={nameOf}
              api={api}
              canComment={canComment}
              canResolve={canResolve}
              focused={focusId === th.id}
              focusCommentId={ctx?.focusCommentId}
              fieldFor={ctx?.fieldFor}
              unread={isUnread(th, me, seen)}
              onDelete={(thread, c) => setDeleteTarget({ thread, c })}
              onFocus={(thread) => {
                ctx?.focusThread?.(thread)
                markSeenLocal(thread)
              }}
              onSeen={markSeenLocal}
            />
          ))}
        </div>
      )}
      <ReasonModal
        open={canComment && Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={t('review.comment.delete.title')}
        itemLabel={deleteTarget?.c?.authorName || ''}
        warning={t('review.comment.delete.warning')}
        onConfirm={async (reason) => {
          await api.remove(deleteTarget.thread.id, deleteTarget.c.id, reason)
          setDeleteTarget(null)
        }}
      />
    </div>
  )
}
