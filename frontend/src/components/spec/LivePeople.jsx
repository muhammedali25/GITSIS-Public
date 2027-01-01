import { motionDuration, sure } from '../../utils/motionTempo.js'
import { createContext, useContext, useId, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLang } from '../../context/LanguageContext.jsx'
import { useDocumentWindow } from '../../context/DocumentWindow.jsx'
import { IconUsers } from '../common/Icons.jsx'
import useViewportPopup from '../../hooks/useViewportPopup.js'
import { motionOff, onMotionStop } from './liveEffects.js'

export const ActivityNavigation = createContext(null)
const modes = ['edit', 'comment', 'read']
const tone = {
  edit: 'text-ui-violet',
  comment: 'text-ui-info',
  read: 'text-ui-ok',
}

// One silhouette for all activities. Keep the shoulder mark distinct at map scale.
function ActivityIcon({ mode, paused }) {
  const mark = useRef(null)
  useEffect(() => {
    if (paused || motionOff()) return
    const el = mark.current
    // The first two typing dots finish before the gesture is complete.
    const last = el.querySelector('.gs-typing circle:last-child') || el
    el.classList.add('gs-gesture')
    let finished = false
    function finish() {
      if (finished) return
      finished = true
      clearTimeout(timer)
      unsubscribe()
      last.removeEventListener('animationend', finish)
      el.removeEventListener('animationcancel', finish)
      el.classList.remove('gs-gesture')
    }
    const unsubscribe = onMotionStop(finish)
    const timer = setTimeout(finish, sure(motionDuration(700)))
    last.addEventListener('animationend', finish)
    el.addEventListener('animationcancel', finish)
    return finish
  }, [mode, paused])
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="7.5" cy="8.3" r="4" />
      <path d="M1.4 21v-1.6c0-3.3 2.9-5 6.3-5s6.3 1.7 6.3 5V21" />
      <g ref={mark} transform="translate(12.7 1.6) scale(.9)">
        {mode === 'edit' ? (
          <path className="gs-pencil" d="M1 11.4l.8-3.4L8.2 1.6a1.8 1.8 0 0 1 2.6 2.6l-6.4 6.4Z" />
        ) : mode === 'comment' ? (
          <>
            <path
              strokeWidth="1.4"
              d="M3.3 1H9a2.7 2.7 0 0 1 2.8 2.7v3A2.7 2.7 0 0 1 9 9.4H6.2l-4.4 2.5.1-2.8A2.7 2.7 0 0 1 .4 6.7v-3A2.7 2.7 0 0 1 3.3 1Z"
            />
            <g className="gs-typing" fill="currentColor" stroke="none">
              <circle cx="3.4" cy="5.3" r="1" />
              <circle cx="6.1" cy="5.3" r="1" />
              <circle cx="8.8" cy="5.3" r="1" />
            </g>
          </>
        ) : (
          <g className="gs-eye">
            <path
              d="M.5 6S2.6 2.3 6 2.3 11.5 6 11.5 6 9.4 9.7 6 9.7 .5 6 .5 6Z"
              strokeWidth="1.6"
            />
            <circle cx="6" cy="6" r="1.85" fill="currentColor" stroke="none" />
          </g>
        )}
      </g>
    </svg>
  )
}

// Only copy names and authorized navigation targets. Never pass drafts to the popover.
function groupsFor(people, lock, nodeId) {
  const groups = new Map(modes.map((mode) => [mode, new Map()]))
  if (lock?.name) groups.get('edit').set(lock.userId, { name: lock.name, nodeId })
  for (const person of people || []) {
    if (lock?.userId && person.userId === lock.userId && person.mode !== 'comment') continue
    const mode = modes.includes(person.mode) ? person.mode : 'read'
    groups.get(mode).set(person.userId, {
      name: person.name,
      nodeId: person.nodeId || nodeId,
      sample: person.demo ? person.sample : undefined,
    })
  }
  return modes
    .filter((mode) => groups.get(mode).size)
    .map((mode) => ({ mode, names: groups.get(mode) }))
}

function PeopleByActivity({ groups, kind, lock, mine, onJump }) {
  const { t } = useLang()
  const { paused } = useDocumentWindow()
  const id = useId()
  const root = useRef(null)
  const button = useRef(null)
  const panel = useRef(null)
  const closing = useRef()
  const [shown, setShown] = useState(null)
  const current = paused ? null : groups.find(({ mode }) => mode === shown)
  const active = current?.mode
  const canJump = (entry, mode) =>
    !!onJump && mode !== 'read' && (entry.nodeId || entry.sample != null)
  const go = (entry, mode) => {
    setShown(null)
    onJump({ ...entry, mode })
  }
  const choose = (group, target) => {
    const entries = [...group.names.values()]
    const first = entries[0]
    if (
      canJump(first, group.mode) &&
      entries.every((p) => p.nodeId === first.nodeId && p.sample === first.sample)
    ) {
      go(first, group.mode)
      return
    }
    show(group.mode, target)
    if (entries.some((p) => canJump(p, group.mode)))
      requestAnimationFrame(() => {
        // Hızlı bir grup değişimi veya Tab sonrasında eski tıklama odağı geri almasın.
        if (button.current !== target || document.activeElement !== target) return
        panel.current?.querySelector('button')?.focus({ preventScroll: true })
      })
  }
  useViewportPopup(active, button, panel, { align: 'center' })
  const cancel = () => clearTimeout(closing.current)
  const show = (mode, target) => {
    cancel()
    button.current = target
    setShown(mode)
  }
  const leave = (event) => {
    cancel()
    const pointer = event.type === 'pointerleave'
    closing.current = setTimeout(() => {
      if (pointer && panel.current?.contains(document.activeElement)) return
      if (pointer && button.current?.matches(':focus-visible')) return
      setShown(null)
    }, 160)
  }
  useEffect(() => {
    if (!active) {
      setShown(null)
      return
    }
    const dismiss = (e) => {
      if (!root.current?.contains(e.target) && !panel.current?.contains(e.target)) setShown(null)
    }
    const escape = (e) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      if (panel.current?.contains(document.activeElement))
        button.current?.focus({ preventScroll: true })
      setShown(null)
    }
    const clear = () => setShown(null)
    window.addEventListener('blur', clear)
    document.addEventListener('pointerdown', dismiss, true)
    document.addEventListener('focusin', dismiss, true)
    document.addEventListener('keydown', escape, true)
    return () => {
      clearTimeout(closing.current)
      window.removeEventListener('blur', clear)
      document.removeEventListener('pointerdown', dismiss, true)
      document.removeEventListener('focusin', dismiss, true)
      document.removeEventListener('keydown', escape, true)
    }
  }, [active])
  // Maddeyi yazan başkasıysa adı simgenin yanında durur.
  const named = Boolean(lock) && !mine && kind === 'item'
  return (
    <span
      ref={root}
      data-live-item={kind === 'item' ? '' : undefined}
      data-dm-overlay=""
      data-testid={'live-people-' + kind}
      className={
        'inline-flex shrink-0 items-center ' +
        (kind === 'map' ? 'absolute bottom-1.5 right-2 z-[1]' : '')
      }
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {groups.map(({ mode, names }) => (
        <button
          key={mode}
          data-activity={mode}
          type="button"
          aria-label={t('docLive.' + mode)}
          aria-expanded={mode === active}
          aria-describedby={mode === active ? id : undefined}
          data-dm-overlay=""
          className={
            (named && mode === 'edit'
              ? 'ui-focus inline-flex h-6 items-center rounded-md px-1 hover:bg-ui-surface-2 '
              : 'ui-focus inline-grid h-6 w-6 place-items-center rounded-md hover:bg-ui-surface-2 ') +
            tone[mode]
          }
          onPointerEnter={(e) => {
            if (e.pointerType !== 'touch' && !panel.current?.contains(document.activeElement))
              show(mode, e.currentTarget)
          }}
          onPointerLeave={leave}
          onFocus={(e) => show(mode, e.currentTarget)}
          onBlur={leave}
          onClick={(e) => choose({ mode, names }, e.currentTarget)}
        >
          <ActivityIcon key={JSON.stringify([...names.keys()])} mode={mode} paused={paused} />
          {mode === 'edit' && lock && (
            <span
              className={named ? 'ml-1 text-xs font-medium max-sm:sr-only' : 'sr-only'}
              data-testid="edit-lock-badge"
              data-mine={mine ? 'true' : 'false'}
            >
              {t(mine ? 'spec.lock.editingMine' : 'spec.lock.editingOther', { name: lock.name })}
            </span>
          )}
        </button>
      ))}
      {current &&
        createPortal(
          <div
            ref={panel}
            id={id}
            role="group"
            aria-label={t('docLive.' + active)}
            onFocus={cancel}
            onBlur={leave}
            data-dm-overlay=""
            className="fixed z-[1500] w-max overflow-auto rounded-lg border border-ui-line bg-ui-surface px-3 py-2 text-left text-[13px] leading-5 text-ui-text shadow-e3"
            style={{ visibility: 'hidden' }}
            onPointerEnter={cancel}
            onPointerLeave={leave}
          >
            <div className="max-h-56 max-w-64 [overflow-wrap:anywhere]">
              <div className={'text-xs font-semibold ' + tone[active]}>
                {t('docLive.' + active)}
              </div>
              {[...current.names].map(([userId, entry]) =>
                canJump(entry, active) ? (
                  <button
                    type="button"
                    key={userId}
                    className="ui-focus block w-full rounded py-0.5 text-left hover:underline"
                    onClick={() => go(entry, active)}
                  >
                    {entry.name}
                  </button>
                ) : (
                  <div key={userId}>{entry.name}</div>
                ),
              )}
            </div>
          </div>,
          document.fullscreenElement || document.body,
        )}
    </span>
  )
}

export default function LivePeople({
  people,
  kind = 'header',
  unavailable,
  lock,
  mine,
  nodeId,
  onJump,
}) {
  const { t } = useLang()
  const navigate = useContext(ActivityNavigation)
  const groups = groupsFor(people, lock, nodeId)
  if (!groups.length)
    return unavailable ? (
      <span
        title={t('docLive.stale')}
        aria-label={t('docLive.stale')}
        className="inline-flex items-center text-ui-text-3"
      >
        <IconUsers size={14} />
      </span>
    ) : null
  return (
    <PeopleByActivity
      onJump={onJump || navigate}
      groups={groups}
      kind={kind}
      lock={lock}
      mine={mine}
    />
  )
}
