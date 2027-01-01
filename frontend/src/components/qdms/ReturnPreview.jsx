import { motionDuration, sure } from '../../utils/motionTempo.js'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { animate } from 'animejs/animation'
import { cubicBezier } from 'animejs/easings/cubic-bezier'
import { useLang } from '../../context/LanguageContext.jsx'
import { motionOff, onMotionStop } from '../spec/liveEffects.js'
import { Button } from '../ui/index.js'
import { transition } from './localReview.js'
import './return-preview.css'

const ease = cubicBezier(0.22, 0.75, 0.19, 1)
const position = '--qdms-return-position'
const reveal = '--qdms-return-reveal'

// Only the preview button starts motion. The CSS endpoints also work without
// animation, including when the application or OS preference changes mid-flight.
function play(panel, after) {
  const from = panel.style.getPropertyValue(position) || (after ? '0' : '1')
  panel.style.removeProperty(position)
  panel.style.removeProperty(reveal)
  if (motionOff()) return
  const animation = animate(panel, {
    [position]: [Number(from), after ? 1 : 0],
    ...(after
      ? {
          [reveal]: {
            from: 0,
            to: 1,
            delay: sure(motionDuration(210)),
            duration: sure(motionDuration(430)),
          },
        }
      : {}),
    duration: sure(motionDuration(640)),
    ease,
    onComplete: finish,
  })
  let unsubscribe = onMotionStop(finish)
  function cancel() {
    if (!unsubscribe) return
    unsubscribe()
    unsubscribe = null
    animation.cancel()
  }
  function finish() {
    cancel()
    panel.style.removeProperty(position)
    panel.style.removeProperty(reveal)
  }
  // Keep the current percentage for an immediate reversal.
  return cancel
}

function Person({ role, name, active, lang }) {
  const words = (name?.split(',')[0].split('(')[0].trim() || role).split(/\s+/)
  const initials = [words[0], words.length > 1 && words.at(-1)]
    .filter(Boolean)
    .map((word) => Array.from(word)[0])
    .join('')
    .toLocaleUpperCase(lang)
  return (
    <div className="qd-return-person" data-active={active}>
      <span aria-hidden="true">{initials}</span>
      <strong className="truncate" title={name}>
        {name || role}
      </strong>
      {name && <span className="text-xs text-ui-text-2">{role}</span>}
    </div>
  )
}

export default function ReturnPreview({ doc, data, userId, status, reason, disabled, q }) {
  const { lang } = useLang()
  const [after, setAfter] = useState(false)
  const panel = useRef(null)
  const cancel = useRef(null)
  const id = useId()
  const blocked = disabled || !reason
  const control = data.stage === 'control'
  const next = transition({ action: 'return', stage: data.stage })
  const name = (id) => data.members.find((m) => m.id === id)?.name?.trim()
  const owner = name(doc.ownerId) || doc.ownerName
  // The owner acts for an approver who can no longer decide. Avoid
  // showing them as both the sender and the recipient.
  const byOwner = doc.ownerId === userId
  const senderId = byOwner ? data.approverId : userId
  const sender = senderId === doc.ownerId ? '' : name(senderId)
  const role = control
    ? 'localReturnController'
    : data.stage === 'approval'
      ? 'localApprover'
      : 'localReturnPublisher'
  const senderName = sender || (byOwner ? undefined : q('localReturnYou'))
  const responsibility = after
    ? [q('localAfterReturn'), q(next), q('localReturnOwner'), owner]
    : [q('localReturnCurrent'), q(data.stage), senderName]

  useLayoutEffect(() => {
    const details = panel.current.closest('details')
    function reset() {
      // Karar bölümünde katlanan kutu yoktur, önizleme yalnız gerekçe silinince başa döner.
      if (!blocked && (!details || details.open)) return
      cancel.current?.()
      cancel.current = null
      panel.current.style.removeProperty(position)
      panel.current.style.removeProperty(reveal)
      setAfter(false)
    }
    if (blocked) reset()
    details?.addEventListener('toggle', reset)
    return () => {
      details?.removeEventListener('toggle', reset)
      cancel.current?.()
    }
  }, [blocked])

  function toggle() {
    cancel.current?.()
    cancel.current = play(panel.current, !after)
    setAfter(!after)
  }

  return (
    <section
      ref={panel}
      aria-label={q('localReturnPreview')}
      className="qd-return mb-3 rounded-xl border border-ui-line bg-ui-surface-2 p-3"
      data-testid="local-return-preview"
      data-side={after ? 'owner' : 'sender'}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold">{q('localReturnPreview')}</h3>
          <div className="text-xs text-ui-text-2">
            {q(data.stage)} → {q(next)}
          </div>
        </div>
        <Button
          type="button"
          data-testid="local-return-toggle"
          aria-expanded={after}
          aria-controls={id}
          disabled={blocked}
          onClick={toggle}
        >
          {q(after ? 'localResetReturn' : 'localShowReturn')}
        </Button>
      </div>
      <div className="mt-2 grid grid-cols-2">
        <Person role={q('localReturnOwner')} name={owner} active={after} lang={lang} />
        <Person role={q(role)} name={senderName} active={!after} lang={lang} />
      </div>
      <div className="qd-return-lane">
        <div className="qd-return-slip" data-testid="local-return-slip">
          <strong>
            {doc.code || doc.title} · {status.version || q('localAutoVersion')}
          </strong>
          <span className="text-xs text-ui-text-2">
            {status.open} {q(status.open === 1 ? 'localOpenOne' : 'localOpenMany')}
          </span>
        </div>
      </div>
      <div role="status" aria-atomic="true" className="mt-2 text-center text-xs text-ui-text-2">
        {responsibility.filter(Boolean).join(' · ')}
      </div>
      <div
        id={id}
        hidden={!after}
        className="qd-return-note text-xs"
        data-testid="local-return-note"
      >
        <strong>{q('localReturnReason')}</strong>
        {after && <p className="whitespace-pre-wrap">{reason}</p>}
      </div>
    </section>
  )
}
