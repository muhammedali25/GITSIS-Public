import { versionNumber } from '../../utils/docRevision.js'

export const actionLabel = {
  revise: 'localRevise',
  review: 'reviewAction',
  control: 'controlAction',
  submit: 'submit',
  approve: 'localApprove',
  publish: 'localLibrary',
  shareChanges: 'localShare',
  recheck: 'localRecheck',
  extend: 'localExtend',
  return: 'localBack',
  finish: 'localComplete',
}

export const muted = 'text-xs leading-5 text-ui-text-2'
export const card = 'rounded-xl border border-ui-line bg-ui-surface p-3'
export const nameOf = (data, id, q) =>
  data.members.find((m) => m.id === id)?.name || q('localMissing')
export const isRound = (stage) => stage === 'review' || stage === 'control'
export const expired = (data) =>
  isRound(data.stage) &&
  (data.blockers?.includes('REVIEW_EXPIRED') || Date.parse(data.deadlineAt) <= Date.now())

export function localStatus(data, doc, editing, userId) {
  const { stage, rights, approvalSummary } = data
  const fixed = ['approval', 'approved', 'published'].includes(stage)
  const comparison =
    fixed && Array.isArray(approvalSummary?.changes) && approvalSummary.changes.length > 0
  const changes = comparison ? approvalSummary.changes : data.changes
  const label =
    (fixed && approvalSummary?.versionLabel) ||
    data.versionLabel ||
    doc.versionLabel ||
    approvalSummary?.versionLabel
  const version = label ? versionNumber(label) : null
  const active =
    stage === 'control' ? data.controllerIds : stage === 'review' ? data.reviewerIds : []
  const stale = new Set(data.staleIds)
  const pending = active.filter((id) => {
    if (data.done[id]?.stale) stale.add(id)
    return stale.has(id) || !data.done[id]
  })
  const blockers = new Set(data.blockers)
  if (expired(data) && !rights.finished) blockers.add('REVIEW_EXPIRED')
  if (data.needsReviewReturn) blockers.add('REVIEW_RETURN_REQUIRED')
  if (data.minApprovers > 1 && (rights.canManage || rights.canApprove || rights.canPublish))
    blockers.add('APPROVER_MINIMUM')
  if (editing && (rights.canManage || rights.canApprove || rights.canPublish))
    blockers.add('EDITOR_ACTIVE')
  const returnRequired =
    blockers.has('REVIEW_RETURN_REQUIRED') || blockers.has('CONTROL_RETURN_REQUIRED')
  const closed = blockers.has('REVIEW_EXPIRED')
  const open = data.open ?? data.comments.filter((c) => !c.resolvedAt).length
  // A published decision belongs to its fixed version only.
  const signed = fixed && !!approvalSummary?.approvedAt
  const next = [
    [rights.canRevise, 'revise'],
    [rights.canReturn && returnRequired, 'return'],
    [rights.canExtend && closed, 'extend'],
    [rights.canShareChanges && !closed && !returnRequired, 'shareChanges'],
    [rights.canRecheck && !closed && !returnRequired, 'recheck'],
    [rights.canFinish && !closed && !stale.has(userId), 'finish'],
    [rights.canReview, 'review'],
    [rights.canControl, 'control'],
    [rights.canSubmit, 'submit'],
    [rights.canApprove && !signed, 'approve'],
    [rights.canPublish, 'publish'],
  ].find(([allowed]) => allowed)?.[1]
  const blocked = blockers.size > 0 || open > 0 || pending.length > 0
  return {
    active,
    pending,
    stale,
    open,
    changes,
    changeCount: changes?.length || (stale.size || !changes ? '—' : 0),
    comparison,
    version,
    fixed,
    signed,
    blockers,
    returnRequired,
    closed,
    next,
    blocked,
  }
}

export const transition = (event) =>
  ({
    review: 'review',
    control: 'control',
    submit: 'approval',
    approve: 'approved',
    publish: 'published',
    revise: 'draft',
    return: event.stage === 'control' ? 'review' : 'control',
  })[event.action]
