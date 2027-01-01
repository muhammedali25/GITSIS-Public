import { motionDuration, sure } from '../../utils/motionTempo.js'
import { createContext, useContext, useEffect, useState } from 'react'
import { versionNumber } from '../../utils/docRevision.js'
import { motionOff, onMotionStop } from '../spec/liveEffects.js'
import './workflow-handoff.css'

export const LocalHandoff = createContext(null)

// The panel can remount while the last successful receipt remains in the
// workflow. Reopening it must not replay a completed transfer or approval.
const presented = new WeakSet()

function DocumentRoute() {
  return (
    <svg
      viewBox="0 0 100 46"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="10" cy="23" r="3" />
      <path d="M14 23h51" strokeDasharray="2 5" opacity=".6" />
      <path d="m60 19 5 4-5 4" />
      <g className="wf-document">
        <path d="M73 10h13l7 7v19H73Z" fill="rgb(var(--ui-surface))" />
        <path d="M86 10v8h7M78 23h10M78 28h7" />
      </g>
    </svg>
  )
}

function VersionShelf({ version }) {
  return (
    <svg
      viewBox="0 0 100 46"
      aria-hidden="true"
      stroke="currentColor"
      fill="none"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M8 40h86M16 40v3M86 40v3" />
      <path d="M14 39V13h8v26m3 0V8h9v31M14 18h8m3-4h9" opacity=".6" />
      <g className="wf-book">
        <rect x="38" y="5" width="30" height="34" rx="3" fill="rgb(var(--ui-surface))" />
        <path className="wf-fold" d="M59 5v9h9M44 21h17m-17 6h12" />
        <g className="wf-spine">
          <path d="M39 11h28M39 33h28" opacity=".7" />
          <text
            x="53"
            y="25.5"
            fontSize="12"
            textAnchor="middle"
            fill="currentColor"
            stroke="none"
            textLength={version.length > 3 ? 24 : undefined}
            lengthAdjust="spacingAndGlyphs"
          >
            {version}
          </text>
        </g>
      </g>
      <g className="wf-padlock">
        <path className="wf-shackle" d="M78 23v-5a5 5 0 0 1 10 0v5" />
        <rect x="74" y="23" width="18" height="13" rx="3" />
        <path d="M83 28v3" strokeWidth="3" />
      </g>
    </svg>
  )
}

// `onlyMoving`: kişiler panelde zaten yazıyorsa şerit yalnız geçiş hareketi için görünür.
export default function WorkflowHandoff({ workflow, pending, q, onlyMoving = false }) {
  const local = useContext(LocalHandoff)
  const { data, handoff, unavailable, error } = workflow || local || {}
  const [finished, setFinished] = useState(() => (presented.has(handoff) ? handoff : null))
  useEffect(() => {
    if (!handoff || handoff === finished) return
    presented.add(handoff)
    const finish = () => setFinished(handoff)
    if (motionOff()) {
      finish()
      return
    }
    const unsubscribe = onMotionStop(finish)
    // Fallback for a hidden panel or a stage with no visible recipient chips.
    const timer = setTimeout(finish, sure(motionDuration(1200)))
    return () => {
      unsubscribe()
      clearTimeout(timer)
    }
  }, [handoff, finished])
  if (!data?.managed || unavailable || error || data.pendingAction || (data.local && !data.visible))
    return null
  const moving =
    handoff &&
    handoff !== finished &&
    handoff.stage === data.stage &&
    handoff.revision === data.revision &&
    !motionOff()
  const finishMotion = (event) => {
    if (event.animationName === 'wf-lock' || event.animationName === 'wf-recipient')
      setFinished(handoff)
  }
  if (data.stage === 'published') {
    // A draft label, a queued transfer or an approval alone cannot seal a version.
    if (!data.baselineId || typeof data.versionLabel !== 'string' || !data.versionLabel.trim())
      return null
    const version = versionNumber(data.versionLabel)
    return (
      <div
        className="wf-handoff text-ui-ok"
        data-moving={moving || undefined}
        onAnimationEnd={finishMotion}
        role="status"
      >
        <VersionShelf version={version} />
        <span className="truncate">
          {q('version')} {version}
        </span>
      </div>
    )
  }

  if (onlyMoving && !moving) return null
  const recipients = {
    review: pending ?? data.reviewerIds,
    control: pending ?? data.controllerIds,
    approval: [data.approverId],
    approved: [data.publisherId],
  }[data.stage]
  if (!recipients) return null
  const assigned = new Set(recipients.filter(Boolean))
  // Yerel süreçte yayımlayacak kişi önceden atanmaz, sunucu yayımlayabilecekleri gönderir.
  const publishers = data.local && data.stage === 'approved' ? data.publishers : undefined
  const names = publishers || (data.members || []).filter((m) => assigned.has(m.id) && m.name)
  const role = {
    review: 'reviewers',
    control: 'localCheck',
    approval: 'localApprover',
    approved: publishers ? 'localPublisherNext' : 'publisher',
  }[data.stage]
  if (!names.length && !(data.local && data.stage === 'approved')) return null
  return (
    <div
      className="wf-handoff text-ui-accent-soft-fg"
      data-moving={moving || undefined}
      onAnimationEnd={finishMotion}
      role="status"
    >
      <DocumentRoute key={data.stage} />
      <div className="min-w-0">
        <div className="truncate text-xs text-ui-text-2">{q(role)}</div>
        <div key={data.stage} className="wf-next" title={names.map((m) => m.name).join(', ')}>
          {publishers?.length === 0 && <span className="truncate">{q('localNoPublisher')}</span>}
          {names.slice(0, 3).map((member) => (
            <span key={member.id} className="truncate">
              {member.name}
            </span>
          ))}
          {names.length > 3 && <span>+{names.length - 3}</span>}
        </div>
      </div>
    </div>
  )
}
