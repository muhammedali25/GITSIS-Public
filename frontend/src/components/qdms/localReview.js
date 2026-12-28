import { versionNumber } from '../../utils/docRevision.js'
import { stripHtml } from '../../utils/format.js'

export const actionLabel = {
  revise: 'localRevise',
  review: 'reviewAction',
  control: 'controlAction',
  submit: 'submit',
  approve: 'localDecide',
  publish: 'localLibrary',
  shareChanges: 'localShare',
  recheck: 'localComplete',
  resubmit: 'localResubmit',
  extend: 'localExtend',
  return: 'localCheckBack',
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

/** Adresle ve bildirimle açılabilen panel bölümleri (`target.review`). */
export const REVIEW_SECTIONS = new Set([
  'summary',
  'people',
  'participants',
  'comments',
  'changes',
  'fixed',
  'finish',
  'roster',
  'shareChanges',
  'extend',
  'resubmit',
  'return',
  'withdraw',
  'revise',
])

/** Sıradaki işin panelde durduğu bölüm. */
export const sectionOf = {
  review: 'roster',
  control: 'roster',
  submit: 'roster',
  approve: 'fixed',
  publish: 'fixed',
  finish: 'finish',
  recheck: 'finish',
  shareChanges: 'shareChanges',
  extend: 'extend',
  return: 'return',
  resubmit: 'resubmit',
  revise: 'revise',
}

const nameList = (names) =>
  names.slice(0, 3).join(', ') + (names.length > 3 ? ` +${names.length - 3}` : '')
export const namesOf = (data, ids, q) =>
  nameList([...new Set(ids)].filter(Boolean).map((id) => nameOf(data, id, q)))

// Paragraf sonları satır olarak kalır, biçim düşer.
const plainLines = (html) =>
  String(html || '')
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .split('\n')
    .map(stripHtml)
    .filter(Boolean)
    .join('\n')

/**
 * Önerilebilen metin: maddenin bugünkü düz hali ve yazılacağı alan. Önerilemeyen türde null.
 * Öneriyi uygulayan sayfa da aynı alanı kullanır. `rich`: düz metin yazılırsa tablo, görsel veya
 * bağlantı kaybolur, öneri elle uygulanır.
 */
export function suggestionSource(node) {
  if (node?.kind === 'heading') return { field: 'heading', text: node.heading || '', rich: false }
  const [field, html] =
    node?.kind === 'text' || node?.kind === 'clause'
      ? ['body', node.body]
      : node?.kind === 'requirement'
        ? ['description', node.requirement?.description]
        : []
  if (!field) return null
  return { field, text: plainLines(html), rich: /<(img|table|a)\b/i.test(html || '') }
}

/** Salt okunur dokümanda yazara yeni sürüm yolunu anlatan cümle. Diğer aşamalarda null. */
export function nextVersionNote(data, q) {
  if (data.stage === 'published')
    return data.rights?.canRevise
      ? q('localReviseWhere').replace('{action}', () => q('localRevise'))
      : null
  if (data.stage !== 'approved') return null
  const people = data.publishers
  // Alan yoksa sunucu kişi bilgisi vermemiştir. Boş dizi, yayımlayabilecek kimse yok demektir.
  if (!people) return q('localNewVersionLater')
  if (!people.length) return `${q('localNewVersionLater')} ${q('localNoPublisherHelp')}`
  const names = nameList(people.map((p) => p.name))
  return `${q('localNewVersionLater')} ${q('localPublishBy').replace('{names}', () => names)}`
}

export const blockerLabel = {
  REVIEW_EXPIRED: 'localExpired',
  REVIEW_RETURN_REQUIRED: 'localReturnRequired',
  CONTROL_RETURN_REQUIRED: 'localControlReturnRequired',
  EDITOR_ACTIVE: 'localEditorActive',
  QUALITY_REQUIRED: 'quality',
  APPROVER_MINIMUM: 'localMinimum',
  HIDDEN_CONTENT: 'accessMissing',
  PENDING_CHANGES: 'changes',
}
export const blockerText = (code, q, office) =>
  q(code === 'EDITOR_ACTIVE' && office ? 'officeUnsaved' : blockerLabel[code] || 'baselineBlocked')

/**
 * Kapalı düğmenin yanında yazan neden. İlk uyan neden yazılır, engel yoksa null döner.
 * `missing`: formda eksik kalanın metin anahtarı. `status`: yalnız aşama ilerleten işte verilir.
 */
export function disabledReason({ workflow, changed, draft, missing, status, office }, q) {
  if (workflow.unavailable) return q('localStale')
  // Sunucu yanıtı gelince düğme kendiliğinden açılır.
  if (workflow.busy || workflow.refreshing) return null
  if (changed || workflow.error === 'localContentChanged') return q('localContentChanged')
  if (draft) return q('localDraftFirst')
  if (status) {
    const { pending, open, blockers } = status
    if (pending.length) return q('localWaitCount').replace('{n}', pending.length)
    if (open) return q('localOpenFirst').replace('{n}', open)
    const [code] = blockers
    if (code) return blockerText(code, q, office)
  }
  return missing ? q(missing) : null
}

/** Bu turda kişinin kendi yazdığı, henüz çözülmemiş yorumu var mı? */
export const hasOwnOpenComment = (data, userId) =>
  (data.comments || []).some(
    (c) => !c.legacy && !c.resolvedAt && c.userId === userId && c.round === data.round,
  )

/** Panelin üstündeki tek cümle: sıra kimde ve ne yapacak. */
export function turnSentence(data, status, { userId, ownerId, ownerName }, q) {
  const { stage, rights, returned } = data
  const { next, active, pending, stale, open, closed, blockers, version } = status
  const owner = userId === ownerId
  const person = data.members?.find((m) => m.id === ownerId)?.name || ownerName || q('localOwner')
  const say = (key, values = {}) =>
    Object.entries({ owner: person, ...values }).reduce(
      (text, [name, value]) => text.replace(`{${name}}`, () => value),
      q(key),
    )
  const names = namesOf(data, pending, q)
  if (stage === 'draft') return owner && rights.canReview ? q('localTurnDraft') : null
  if (stage === 'published') return version ? say('localTurnPublished', { version }) : null
  if (stage === 'approved') {
    if (blockers.has('CONTROL_RETURN_REQUIRED')) return q('localTurnBlocked')
    if (rights.canPublish) return q('localTurnPublish')
    if (!data.publishers) return q('localTurnPublishWait')
    return data.publishers.length
      ? say('localTurnPublisher', { names: nameList(data.publishers.map((p) => p.name)) })
      : `${q('localTurnPublishWait')} ${q('localNoPublisherHelp')}`
  }
  if (stage === 'approval') {
    if (blockers.has('CONTROL_RETURN_REQUIRED')) return q('localTurnBlocked')
    if (rights.canApprove) return q('localTurnApprove')
    return say('localTurnApprover', { approver: nameOf(data, data.approverId, q) })
  }
  if (!isRound(stage)) return null
  if (returned)
    return owner
      ? say('localTurnReturned', { name: returned.name || q('localMissing') })
      : say('localTurnReturnedWait')
  if (blockers.has('REVIEW_RETURN_REQUIRED'))
    return owner ? q('localReturnRequired') : say('localTurnReturnedWait')
  if (closed && pending.length)
    return owner ? say('localTurnOverdue', { names }) : say('localTurnOverdueWait', { names })
  // Projeden çıkan kişi beklenirse süreç durur. Yerine birini yalnız sahip seçer.
  if (owner && pending.some((id) => !data.members?.some((m) => m.id === id)))
    return q('localTurnGone')
  if (next === 'finish' || next === 'recheck') return q('localTurnYou')
  if (next === 'shareChanges') return say('localTurnShare', { names: namesOf(data, stale, q) })
  if (stale.has(userId)) return q('localWaitingShare')
  if (pending.length) return say('localTurnWaiting', { names })
  if (!active.length) return null
  if (!owner) return say('localTurnOwner')
  if (open) return say('localTurnComments', { n: open })
  return q(stage === 'review' ? 'localTurnControl' : 'localTurnSubmit')
}

export function localStatus(data, doc, editing, userId, { officeIdle = false } = {}) {
  const { stage, rights, approvalSummary, sinceYou } = data
  const fixed = ['approval', 'approved', 'published'].includes(stage)
  // Kişi daha önce baktıysa kendi son bakışından bu yana değişenleri görür.
  const comparison =
    !sinceYou &&
    fixed &&
    Array.isArray(approvalSummary?.changes) &&
    approvalSummary.changes.length > 0
  const changes = comparison ? approvalSummary.changes : data.changes
  // Yayımlanmış sürüm yoksa ve kişi ilk kez bakıyorsa karşılaştıracak eski kopya yoktur.
  const events = data.history || []
  const noBase =
    !sinceYou &&
    !changes?.length &&
    !events.some((e) => e.action === 'publish') &&
    (fixed || !events.some((e) => ['return', 'resubmit', 'shareChanges'].includes(e.action)))
  const label =
    (fixed && approvalSummary?.versionLabel) ||
    data.versionLabel ||
    doc.versionLabel ||
    approvalSummary?.versionLabel
  const version = label ? versionNumber(label) : null
  const active =
    (stage === 'control' ? data.controllerIds : stage === 'review' ? data.reviewerIds : []) || []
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
  // Değişikliği olmayan editör, işlemden hemen önce kendiliğinden kapatılır.
  if (officeIdle) blockers.delete('EDITOR_ACTIVE')
  const returnRequired =
    blockers.has('REVIEW_RETURN_REQUIRED') || blockers.has('CONTROL_RETURN_REQUIRED')
  const closed = blockers.has('REVIEW_EXPIRED')
  const open = data.open ?? data.comments.filter((c) => !c.resolvedAt).length
  // A published decision belongs to its fixed version only.
  const signed = fixed && !!approvalSummary?.approvedAt
  const next = [
    [rights.canRevise, 'revise'],
    [rights.canResubmit, 'resubmit'],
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
    sinceYou,
    noBase,
    version,
    fixed,
    signed,
    blockers,
    returnRequired,
    closed,
    next,
    // Sıra sahipteyken yeni tarih gönderim formunda seçilir, ikinci bir tarih alanı açılmaz.
    canExtend: !!rights.canExtend && !['resubmit', 'control', 'submit'].includes(next),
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
    resubmit: event.nextStage !== event.stage ? event.nextStage : undefined,
    withdraw: event.nextStage,
  })[event.action]
