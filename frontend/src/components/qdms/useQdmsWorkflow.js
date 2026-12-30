import { useCallback, useEffect, useRef, useState } from 'react'
import * as api from '../../services/apiClient.js'
import { saveBlob } from '../../utils/download.js'

const editable = ['draft', 'review', 'review_closed', 'control', 'control_closed']
const fixedStages = ['preparing', 'approval', 'approved', 'publishing', 'published']
const actionErrors = {
  REVIEW_CONTENT_CHANGED: 'localContentChanged',
  REVIEW_RETURN_REQUIRED: 'localReturnRequired',
  REVIEW_DEADLINE: 'localDeadlineError',
  REVIEW_EXPIRED: 'localExpired',
  EDITOR_ACTIVE: 'localEditorActive',
  ALREADY_SIGNED: 'localAlreadySigned',
  SIGNATURE_INVALID: 'localInvalidSignature',
  REVIEW_INCOMPLETE: 'outstanding',
  REVIEW_NOTE_REQUIRED: 'localNoteRequired',
  REVIEW_TEXT_SELECTION: 'officeSelectHint',
  REVIEW_SUGGESTION: 'localSuggestInvalid',
  DOCUMENT_EMPTY: 'localEmptyError',
  BASELINE_PRECONDITIONS: 'baselineBlocked',
  DOCUMENT_REVIEW_REQUIRED: 'reviewAction',
  QDMS_RETRY_REQUIRED: 'retryHint',
  QDMS_RECOVERY_REASON: 'recoverReasonError',
  QDMS_RECOVERY_BLOCKED: 'recoverBlocked',
  VERIFICATION_INCOMPLETE: 'evidenceMissing',
  QDMS_REVISION_CONFLICT: 'conflict',
  QDMS_SOURCE_CHANGED: 'sourceChanged',
  QDMS_NOT_READY: 'missing',
  REVIEW_GUARDS_MISSING: 'guardsMissing',
  QDMS_PARTICIPANTS: 'incompatible',
  QDMS_COMMENT_CLOSED: 'forbidden',
  FOUR_EYES: 'incompatible',
  APPROVER_MINIMUM: 'minimum',
  PENDING_CHANGES: 'changes',
  QUALITY_REQUIRED: 'quality',
  QDMS_FORBIDDEN: 'forbidden',
  QDMS_FILE_SIZE: 'size',
  QDMS_INCOMPLETE: 'artifactIncomplete',
  QDMS_APPROVAL_MISMATCH: 'approvalMismatch',
  QDMS_FILE_MISMATCH: 'fileMismatch',
  QDMS_OWNER_ONLY: 'forbidden',
  QDMS_PUBLISHER_REQUIRED: 'forbidden',
  QDMS_TOO_LARGE: 'size',
  HIDDEN_CONTENT: 'accessMissing',
  CMS_ALLOCATION_REQUIRED: 'cmsMissing',
  QDMS_CONFLICT: 'conflict',
}

export function qdmsPolicy(data, userId, ownerId) {
  const managed = data?.managed === true
  const owner = Boolean(userId && (!ownerId || ownerId === userId))
  const stage = data?.stage
  const rights = data?.rights || {}
  const expires = Date.parse(data?.deadlineAt)
  const members =
    stage === 'review' ? data?.reviewerIds : stage === 'control' ? data?.controllerIds : []
  return {
    managed,
    // Mevcut belgelerde ilk okumayı bekletme. Yetkilendirme her zaman sunucuda.
    classic: !managed,
    locked: managed && !(owner && rights.canEdit && editable.includes(stage)),
    manage: Boolean(owner && rights.canManage),
    fixed: fixedStages.includes(stage),
    comment: Boolean(
      managed &&
      rights.canComment &&
      members?.includes(userId) &&
      ((data.local && !data.deadlineAt) || expires > Date.now()),
    ),
    advance:
      managed &&
      owner &&
      (stage === 'draft' && rights.canReview
        ? 'review'
        : (stage === 'review_closed' || (data.local && stage === 'review')) && rights.canControl
          ? 'control'
          : (stage === 'control_closed' || (data.local && stage === 'control')) && rights.canSubmit
            ? 'submit'
            : null),
    approve: managed && stage === 'approval' && data.approverId === userId && rights.canApprove,
    publish:
      managed &&
      stage === 'approved' &&
      (data.local || data.publisherId === userId) &&
      rights.canPublish,
  }
}

// Her okuma ve yazma yalnız başlatıldığı kullanıcı, proje ve belgeye aittir.
// Eski bir GET, daha yeni POST yanıtını veya başka bir oturumu güncelleyemez.
export default function useQdmsWorkflow(projectId, docId, userId, paused = false) {
  const scope = JSON.stringify([projectId, docId, userId])
  const path =
    projectId && docId && userId
      ? `/projects/${encodeURIComponent(projectId)}/spec-documents/${encodeURIComponent(docId)}/qdms`
      : null
  const [state, setState] = useState(null)
  const current = useRef(null)
  const view = state?.scope === scope ? state : null
  const data = view?.data
  const refresh = useCallback(
    async (manual = false) => {
      const session = current.current
      if (!path || session?.scope !== scope || session.writing) return
      // Arka plan okuması, pencere açılırken başlayan okumanın yerini alamaz.
      if (!manual && session.reading) return
      const request = ++session.sequence
      if (manual) session.reading = request
      if (manual) setState((s) => ({ ...s, refreshing: true, handoff: null }))
      try {
        const dto = await api.get(path)
        if (current.current !== session || request !== session.sequence) return
        if (typeof dto?.managed !== 'boolean' || (session.managed && !dto.managed)) {
          setState((s) => ({ ...s, refreshing: false, unavailable: true }))
          return
        }
        session.managed = dto.managed
        setState((s) => ({
          ...s,
          data: dto,
          refreshing: false,
          unavailable: false,
          error: manual ? null : s?.error,
        }))
        return dto
      } catch {
        if (current.current === session && request === session.sequence)
          setState((s) => ({ ...s, refreshing: false, unavailable: true }))
      } finally {
        if (session.reading === request) session.reading = 0
      }
    },
    [path, scope],
  )

  useEffect(() => {
    current.current = { scope, sequence: 0, writing: false }
    setState({ scope })
    return () => {
      current.current = null
    }
  }, [scope, refresh])

  useEffect(() => {
    if (paused) return
    void refresh()
    const focus = () => void refresh()
    window.addEventListener('focus', focus)
    return () => {
      window.removeEventListener('focus', focus)
    }
  }, [scope, refresh, paused])

  useEffect(() => {
    if (paused || (!data?.enabled && !data?.managed && !view?.unavailable)) return
    const timer = setInterval(() => {
      if (!document.hidden) void refresh()
    }, 45000)
    return () => clearInterval(timer)
  }, [data?.enabled, data?.managed, view?.unavailable, refresh, paused])

  useEffect(() => {
    if (paused || !['review', 'control'].includes(data?.stage)) return
    const delay = Date.parse(data.deadlineAt) - Date.now()
    if (!(delay > 0)) return
    const timer = setTimeout(
      () => {
        setState((s) => ({ ...s })) // Ağ gecikse bile yorum alanını kapat.
        void refresh()
      },
      Math.min(delay + 25, 2147483647),
    )
    return () => clearTimeout(timer)
  }, [data, refresh, paused])

  // `basis`: aynı işlemin içinde az önce okunan güncel yanıt. Verilmezse ekrandaki kopya geçerlidir.
  async function run(action, payload = {}, basis = null) {
    const session = current.current
    const data = basis || view?.data
    if (!data || session?.scope !== scope || session.writing || view.busy || view.unavailable)
      return false
    if (!data.local && (data.enabled !== true || data.ready !== true)) return false
    const publication =
      data.local &&
      action === 'wordPublication' &&
      data.wordPublications?.find((row) => row.baselineId === payload.baselineId)
    if (action === 'wordPublication' && !publication) return false
    session.writing = true
    session.reading = 0
    session.failure = null
    session.sequence++
    setState((s) => ({ ...s, busy: action, refreshing: false, error: null, handoff: null }))
    try {
      if (publication || action === 'file') {
        const suffix = publication
          ? '/local/publications/' + encodeURIComponent(publication.baselineId) + '/file'
          : '/file'
        const blob = await api.downloadBlob(path + suffix, { timeout: 120000 })
        if (current.current !== session) return false
        saveBlob(blob, publication ? publication.fileName : 'GITSIS-QDMS.docx')
      } else {
        const body = {
          ...payload,
          revision: data.revision,
          ...(data.local && data.contentHash ? { contentHash: data.contentHash } : {}),
        }
        const options = { timeout: 120000 }
        // A retry after a lost acknowledgement must not insert the same note
        // twice. This reference only lives in the current document session.
        if (
          data.local &&
          action !== 'approve' &&
          !Object.hasOwn(body, 'password') &&
          globalThis.crypto?.getRandomValues
        ) {
          const intent = JSON.stringify([action, body])
          if (session.pendingWrite?.intent !== intent) {
            const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (v) =>
              v.toString(16).padStart(2, '0'),
            ).join('')
            session.pendingWrite = { intent, id }
          }
          options.headers = { 'Idempotency-Key': session.pendingWrite.id }
        }
        const dto = await api.post(path + (data.local ? '/local/' : '/') + action, body, options)
        session.pendingWrite = null
        if (current.current !== session) return false
        if (!dto?.managed) throw new Error()
        session.managed = true
        // Only an acknowledged write can start a handoff. Polls and error recovery
        // may update the same stage but must never manufacture a new receipt.
        const command = action === 'retry' || action === 'recover' ? data.pendingAction : action
        const target = {
          review: 'review',
          control: 'control',
          submit: 'approval',
          approve: 'approved',
          publish: 'published',
        }[command]
        const handoff =
          target &&
          dto.stage === target &&
          data.stage !== target &&
          !dto.pendingAction &&
          dto.revision > data.revision
            ? { stage: target, revision: dto.revision }
            : null
        setState((s) => ({ ...s, data: dto, handoff }))
      }
      return true
    } catch (err) {
      if (current.current === session) {
        session.writing = false
        session.failure = err?.code || 'FAILED'
        const error =
          data.local && err?.code === 'QDMS_PARTICIPANTS'
            ? 'localPeople'
            : data.local && err?.code === 'APPROVER_MINIMUM'
              ? 'localMinimum'
              : actionErrors[err?.code] || 'failed'
        setState((s) => ({ ...s, error }))
        const latest = await refresh()
        // Another tab may already have signed this same fixed copy.
        if (
          current.current === session &&
          data.local &&
          action === 'approve' &&
          latest?.approvalSummary?.approvedAt &&
          latest.approvalSummary.hash &&
          latest.approvalSummary.hash === data.approvalSummary?.hash
        )
          setState((s) => ({ ...s, error: 'localAlreadySigned' }))
      }
      return false
    } finally {
      session.writing = false
      if (current.current === session) setState((s) => ({ ...s, busy: null }))
    }
  }

  // Son yazmanın sunucu hata kodu. Durumun yeniden çizilmesi beklenmeden okunur.
  const lastError = useCallback(() => current.current?.failure ?? null, [])

  return { ...view, scope, data, userId, refresh, run, lastError }
}
