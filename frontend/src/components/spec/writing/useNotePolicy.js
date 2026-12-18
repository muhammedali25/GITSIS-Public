// ============================================================================
//  useNotePolicy.js — Projenin değişiklik notu politikası ('never' | 'approved_documents' | 'always'),
//  proje başına bir kez okunur (GET /approval-policy, okuma izniyle). Otomatik kayıt ve "tümünü
//  değiştir" notun gerekip gerekmediğini önceden bilmek için kullanır; okunamazsa null (sunucu yine
//  400 CHANGE_NOTE_REQUIRED ile söyler ve akış açık kayda döner).
// ============================================================================
import { useEffect, useState } from 'react'
import { getApprovalPolicy } from '../../../services/dataService.js'

const cache = new Map() // projectId -> Promise<string|null>

export function readNotePolicy(projectId) {
  if (!projectId) return Promise.resolve(null)
  if (!cache.has(projectId))
    cache.set(
      projectId,
      Promise.resolve()
        .then(() => getApprovalPolicy(projectId))
        .then((p) =>
          ['never', 'approved_documents', 'always'].includes(p?.changeNoteRequired)
            ? p.changeNoteRequired
            : 'never',
        )
        .catch(() => {
          cache.delete(projectId)
          return null
        }),
    )
  return cache.get(projectId)
}

/** Test yardımcısı. */
export const clearNotePolicyCache = () => cache.clear()

/** Not bu belgede zorunlu mu? */
export const noteRequiredBy = (policy, doc) =>
  policy === 'always' || (policy === 'approved_documents' && doc?.status === 'approved')

export default function useNotePolicy(projectId) {
  const [policy, setPolicy] = useState(null)
  useEffect(() => {
    let live = true
    setPolicy(null)
    readNotePolicy(projectId).then((p) => live && setPolicy(p))
    return () => {
      live = false
    }
  }, [projectId])
  return policy
}
