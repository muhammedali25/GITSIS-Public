import { useSyncExternalStore } from 'react'
import { builtinModel } from '../utils/dataModel.js'
import { getSnapshot, subscribe } from '../utils/dataModelStore.js'
import { useAuth } from '../context/AuthContext.jsx'

export default function useReadAccessScope(projectId) {
  const { currentUser, accessStatus, projectAccess } = useAuth()
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const model = snapshot.pid === projectId ? snapshot.model : builtinModel()
  // Component remaps change access to existing records, including inactive types.
  // Names, rank and model revision alone must not discard unchanged-scope drafts.
  const modelComponents = model.itemTypes
    .filter((type) => type.kind === 'requirement' || type.kind === 'test')
    .map((type) => JSON.stringify([type.kind, type.key, type.permissionComponent ?? null]))
    .sort()

  const enabled = Boolean(
    projectId &&
    currentUser?.id &&
    accessStatus === 'ready' &&
    projectAccess?.projectId === projectId,
  )
  // Token renewal alone does not change the scope. A refreshed permission matrix can.
  const identity = [
    projectId,
    currentUser?.id,
    currentUser?.roleKey,
    currentUser?.role,
    currentUser?.permissions,
    accessStatus,
    projectAccess?.projectId,
    projectAccess?.roleKey,
    projectAccess?.permissions,
  ]
  // `identityKey` is the authorization identity alone; `key` adds the model's permission components.
  return {
    key: JSON.stringify([...identity, modelComponents]),
    identityKey: JSON.stringify(identity),
    enabled,
  }
}
