import { useCallback, useEffect, useRef, useState } from 'react'
import * as api from '../../services/apiClient.js'
import { saveBlob } from '../../utils/download.js'

const editable = ['draft', 'review', 'review_closed', 'control', 'control_closed']
const fixedStages = ['preparing', 'approval', 'approved', 'publishing', 'published']
const actionErrors = {
  REVIEW_INCOMPLETE: 'outstanding',
  REVIEW_NOTE_REQUIRED: 'localNoteRequired',
  BASELINE_PRECONDITIONS: 'baselineBlocked',
  DOCUMENT_REVIEW_REQUIRED: 'reviewAction',
  QDMS_RETRY_REQUIRED: 'retryHint',
  QDMS_RECOVERY_REASON: 'recoverReasonError',
  QDMS_RECOVERY_BLOCKED: 'recoverBlocked',
  VERIFICATION_INCOMPLETE: 'evidenceMissing',
  QDMS_REVISION_CONFLICT: 'conflict',
  QDMS_SOURCE_CHANGED: 'sourceChanged',
  QDMS_NOT_READY: 'missing',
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
      managed && rights.canComment && members?.includes(userId) && expires > Date.now(),
    ),
    advance:
      managed &&
      owner &&
      (stage === 'draft' && rights.canReview
        ? 'review'
        : stage === 'review_closed' && rights.canControl
          ? 'control'
          : stage === 'control_closed' && rights.canSubmit
            ? 'submit'
            : null),
    approve: managed && stage === 'approval' && data.approverId === userId && rights.canApprove,
    publish: managed && stage === 'approved' && data.publisherId === userId && rights.canPublish,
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
      const request = ++session.sequence
      if (manual) setState((s) => ({ ...s, refreshing: true }))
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
          error: manual ? null : s.error,
        }))
      } catch {
        if (current.current === session && request === session.sequence)
          setState((s) => ({ ...s, refreshing: false, unavailable: true }))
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

  async function run(action, payload = {}) {
    const session = current.current
    if (!data || session?.scope !== scope || session.writing || view.busy || view.unavailable)
      return false
    if (!data.local && (data.enabled !== true || data.ready !== true)) return false
    session.writing = true
    session.sequence++
    setState((s) => ({ ...s, busy: action, refreshing: false, error: null }))
    try {
      if (action === 'file') {
        const blob = await api.downloadBlob(path + '/file', { timeout: 120000 })
        if (current.current !== session) return false
        saveBlob(blob, 'GITSIS-QDMS.docx')
      } else {
        const dto = await api.post(
          path + (data.local ? '/local/' : '/') + action,
          { ...payload, revision: data.revision },
          { timeout: 120000 },
        )
        if (current.current !== session) return false
        if (!dto?.managed) throw new Error()
        session.managed = true
        setState((s) => ({ ...s, data: dto }))
      }
      return true
    } catch (err) {
      if (current.current === session) {
        session.writing = false
        const error =
          data.local && err?.code === 'QDMS_PARTICIPANTS'
            ? 'localPeople'
            : actionErrors[err?.code] || 'failed'
        setState((s) => ({ ...s, error }))
        await refresh()
      }
      return false
    } finally {
      session.writing = false
      if (current.current === session) setState((s) => ({ ...s, busy: null }))
    }
  }

  return { ...view, scope, data, userId, refresh, run }
}
