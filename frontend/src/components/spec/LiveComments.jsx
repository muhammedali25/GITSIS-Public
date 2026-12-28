import {
  createContext,
  forwardRef,
  useId,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useDocumentWindow } from '../../context/DocumentWindow.jsx'
import { post } from '../../services/apiClient.js'
import { getSessionNotice, subscribeSessionClock } from '../../utils/sessionClock.js'
import { IconComment } from '../common/Icons.jsx'
import { LiveExample } from './CoffeeSnapshot.jsx'
import { motionOff, onMotionStop } from './liveEffects.js'

export const LiveCommentContext = createContext(null)
const visible = () => !document.hidden && !getSessionNotice() && navigator.onLine !== false
const empty = []
export const LiveDraftContext = createContext(null)
export function useInlineDrafts(entityId) {
  const ctx = useContext(LiveDraftContext)
  if (!ctx) return empty
  const matches = (d) => {
    if (!entityId) return !d.nodeId
    const node = ctx.byId.get(d.nodeId)
    return !!node && [node.id, node.requirementId, node.testCaseId].includes(entityId)
  }
  const rows = ctx.drafts.filter(matches)
  if (ctx.guest && matches(ctx.guest) && !rows.length) return [{ ...ctx.guest, paused: ctx.paused }]
  return rows
}
const inks = ['text-ui-violet', 'text-ui-info', 'text-ui-ok', 'text-ui-accent', 'text-ui-warn']
function inkFor(userId) {
  let index = 0
  for (const char of String(userId)) index = (index * 31 + char.charCodeAt(0)) % inks.length
  return inks[index]
}

function DraftCaret({ text, ink }) {
  const caret = useRef(null)
  const idleTimer = useRef(null)
  const { paused } = useDocumentWindow()
  useEffect(() => {
    const el = caret.current
    // Tercih yazım sırasında değişirse eski vurguyu yeniden oynatma.
    const stop = () => {
      clearTimeout(idleTimer.current)
      el.classList.remove('gs-caret-write')
    }
    const unsubscribe = onMotionStop(stop)
    return () => {
      unsubscribe()
      stop()
    }
  }, [])
  useEffect(() => {
    const el = caret.current
    clearTimeout(idleTimer.current)
    if (paused || motionOff()) {
      el.classList.remove('gs-caret-write')
      return
    }
    // Keep one steady caret throughout a burst of incoming text.
    el.classList.add('gs-caret-write')
    idleTimer.current = setTimeout(() => el.classList.remove('gs-caret-write'), 320)
  }, [text, paused])
  return <span ref={caret} aria-hidden="true" className={'gs-draft-caret ' + ink} />
}

function DraftExample({ text }) {
  const [still, setStill] = useState(motionOff)
  useEffect(() => {
    if (!still) return onMotionStop(() => setStill(true))
  }, [still])
  return still ? <>“{text}”</> : <LiveExample text={text} />
}

export function InlineDraftList({ drafts }) {
  const { t } = useLang()
  const reader = useContext(LiveDraftContext)
  const shared = useMemo(() => new Set(reader?.drafts), [reader?.drafts])
  return drafts.map((d) => {
    // Only the owner provider contains real previews. No selection or keystroke data.
    const ink = !d.demo && shared.has(d) ? inkFor(d.userId) : null
    return (
      <article
        key={d.userId}
        data-testid="live-comment-preview"
        className="rounded-xl border border-ui-line bg-ui-surface-2 p-3 text-[13px]"
      >
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <IconComment size={14} />
          <strong className={`min-w-0 [overflow-wrap:anywhere] ${ink || ''}`}>{d.name}</strong>
          {d.demo && <span className="text-ui-warn">Demo</span>}
          <span className="text-ui-text-2">{t('docLive.pending')}</span>
        </div>
        <p dir="auto" className="mt-1.5 whitespace-pre-wrap leading-5 [overflow-wrap:anywhere]">
          {d.demo && !d.paused ? <DraftExample key={d.nodeId + d.text} text={d.text} /> : d.text}
          {ink && d.text && <DraftCaret text={d.text} ink={ink} />}
        </p>
      </article>
    )
  })
}
function subscribe(sync) {
  const unsubscribe = subscribeSessionClock(sync)
  document.addEventListener('visibilitychange', sync)
  window.addEventListener('online', sync)
  window.addEventListener('offline', sync)
  window.addEventListener('pagehide', sync)
  return () => {
    unsubscribe()
    document.removeEventListener('visibilitychange', sync)
    window.removeEventListener('online', sync)
    window.removeEventListener('offline', sync)
    window.removeEventListener('pagehide', sync)
  }
}

// Only a visible owner view listens. No message text is returned by a presence request.
export function useLiveComments({
  projectId,
  docId,
  ownerId,
  userId,
  tab,
  people,
  nodes,
  enabled,
}) {
  const active = !!(enabled && projectId && docId && ownerId && userId)
  const owner = active && ownerId === userId && !!tab
  const path = '/projects/' + encodeURIComponent(projectId) + '/document-presence/live-comment'
  const scope = JSON.stringify([path, docId, userId, ownerId])
  const [received, setReceived] = useState(null)
  useEffect(() => {
    if (!owner) return
    let stopped = false,
      timer,
      request,
      rev
    const clear = () => {
      clearTimeout(timer)
      request?.abort()
      request = null
      rev = undefined
      if (!stopped) setReceived(null)
    }
    async function listen() {
      if (stopped || !visible() || request) return
      const controller = new AbortController()
      request = controller
      let delay = 0
      try {
        const data = await post(
          path,
          { documentId: docId, watch: true, tab, rev },
          { signal: controller.signal, timeout: 7000, expectedActorId: userId },
        )
        if (stopped || controller.signal.aborted) return
        if (!Number.isInteger(data?.rev)) throw Error('invalid preview')
        if (data.waiting) delay = 600
        rev = data.waiting ? undefined : data.rev
        setReceived({ scope, drafts: data.drafts || empty })
      } catch (e) {
        if (stopped || controller.signal.aborted) return
        setReceived(null)
        if ([401, 403, 404].includes(e.status)) return
        delay = 3500
      } finally {
        if (request === controller) request = null
      }
      if (!stopped && visible()) timer = setTimeout(listen, delay)
    }
    const un = subscribe((e) => {
      if (!visible() || e?.type === 'pagehide') clear()
      else void listen()
    })
    void listen()
    return () => {
      stopped = true
      un()
      clear()
    }
  }, [owner, path, scope, userId, docId, tab])
  const present =
    active &&
    !owner &&
    people.some((p) => !p.demo && p.userId === ownerId && !['history', 'table'].includes(p.mode))
  const writer = useMemo(() => {
    if (!active || owner) return null
    // Serialize updates so a delayed response cannot put back a cleared draft.
    let pending,
      busy = false
    const publish = async (payload) => {
      pending = payload
      if (busy) return
      busy = true
      try {
        while (pending) {
          const next = pending
          pending = null
          if (next.text && !visible()) continue
          try {
            await post(
              path,
              { documentId: docId, ownerId, ...next },
              { timeout: 2200, expectedActorId: userId },
            )
          } catch {
            /* This preview never blocks sending the actual comment. */
          }
        }
      } finally {
        busy = false
      }
    }
    return { publish }
  }, [active, owner, path, userId, docId, ownerId])
  const channel = useMemo(
    () => (writer ? { ...writer, present, nodes } : null),
    [writer, present, nodes],
  )
  return { channel, drafts: owner && received?.scope === scope ? received.drafts : empty }
}

// Only the controlled value of a visibly labelled comment field can be previewed.
// No keyboard listener, composition buffer, selection, or other form fields.
// `audience`: gönderilen yorumu kim görür. 'item' maddeyi okuyabilenler, 'process' süreçtekiler.
// null (yanıt ve düzeltme kutusu) cümleyi yalnız ekran okuyucuya bırakır.
export const LiveCommentInput = forwardRef(function LiveCommentInput(
  { review = false, audience = review ? 'process' : 'item', onFocus, onBlur, ...props },
  ref,
) {
  const notice = useId()
  const { paused } = useDocumentWindow()
  const channel = useContext(LiveCommentContext)
  const { t } = useLang()
  const [focused, focus] = useState(false)
  const shared = useRef(false)
  const key = props['data-presence-comment']
  const node =
    key &&
    channel?.nodes?.find((n) => n.id === key || n.requirementId === key || n.testCaseId === key)
  const announce = !!channel && key != null && (!key || !!node) && !props.disabled
  const publish = paused ? null : channel?.publish
  const active = announce && channel.present && focused
  const text = active ? props.value : ''
  const nodeId = node?.id || null
  useEffect(() => {
    if (paused) focus(false)
  }, [paused])
  useEffect(() => {
    if (!publish) return
    function clear() {
      if (shared.current) void publish({ text: '' })
      shared.current = false
    }
    const off = subscribe((e) => {
      if (!visible() || e?.type === 'pagehide') {
        clear()
        focus(false)
      }
    })
    return () => {
      off()
      clear()
    }
  }, [publish])
  useEffect(() => {
    if (!publish) return
    if (!text?.trim() || !visible()) {
      if (shared.current) void publish({ text: '' })
      shared.current = false
      return
    }
    shared.current = true
    void publish({ text, nodeId, review })
  }, [text, publish, nodeId, review])
  return (
    <>
      <textarea
        {...props}
        ref={ref}
        aria-describedby={
          [props['aria-describedby'], announce ? notice : null].filter(Boolean).join(' ') ||
          undefined
        }
        onFocus={(e) => {
          focus(true)
          onFocus?.(e)
        }}
        onBlur={(e) => {
          focus(false)
          onBlur?.(e)
        }}
      />
      {announce && (
        <span
          id={notice}
          className={
            audience
              ? 'mt-1 flex items-start gap-1 text-xs font-normal leading-4 text-ui-text-2'
              : 'sr-only'
          }
        >
          <IconComment aria-hidden="true" size={13} className="mt-0.5 shrink-0" />
          {t(`docLive.audience.${audience || (review ? 'process' : 'item')}`)}
        </span>
      )}
    </>
  )
})
