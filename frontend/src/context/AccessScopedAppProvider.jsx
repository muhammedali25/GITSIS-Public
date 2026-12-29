import { useEffect, useState } from 'react'
import { useAuth } from './AuthContext.jsx'
import { useProject } from './ProjectContext.jsx'
import { AppProvider } from './AppContext.jsx'
import useReadAccessScope from '../hooks/useReadAccessScope.js'
import { setActiveProject as setActiveModelProject, syncModel } from '../utils/dataModelStore.js'
import { setReadScope } from '../utils/readCache.js'

/**
 * A new authorization identity must never inherit the previous reader's collections.
 *
 * The scope key also covers the project data model's permission components, so the fetching
 * provider is mounted only once the model of a ready scope has settled. Otherwise the model's
 * first arrival would change the key and run the whole-project fetch wave a second time.
 * Later published component remaps still replace the provider (and its collections).
 */
export default function AccessScopedAppProvider({ children }) {
  const { currentUser } = useAuth()
  const { activeProjectId } = useProject()
  const scope = useReadAccessScope(activeProjectId)
  // Paylaşılan kısa ömürlü okumalar (utils/readCache.js) ve belge listesi önbelleği bu kapsama
  // bağlıdır: çocuklar çizilmeden ÖNCE bildirilir, böylece yeni kimlik eski kimliğin yanıtını
  // tek bir çizimde bile okuyamaz. Aynı anahtarla çağrı etkisizdir.
  setReadScope(scope.key)
  // Identity (without the model) whose project model has settled in this mount.
  const [settled, setSettled] = useState(null)
  const gate = scope.enabled ? scope.identityKey : null
  const pending = Boolean(gate) && settled !== gate

  useEffect(() => {
    if (!gate) {
      // Leaving the ready scope (access refresh, project switch): settle again on return.
      setSettled(null)
      return undefined
    }
    let alive = true
    // Only an authorized scope may read the model (never before project access is ready).
    setActiveModelProject(activeProjectId)
    Promise.resolve(syncModel(activeProjectId))
      .catch(() => {})
      .then(() => {
        if (!alive) return
        // A gated provider may have pointed the store elsewhere meanwhile; the key must be
        // computed from this project's model before the fetching provider mounts.
        setActiveModelProject(activeProjectId)
        setSettled(gate)
      })
    return () => {
      alive = false
    }
  }, [gate, activeProjectId])

  return (
    <AppProvider
      appearanceId={currentUser?.id}
      key={pending ? `pending:${scope.identityKey}` : scope.key}
      projectReady={scope.enabled && !pending}
      pending={pending}
    >
      {children}
    </AppProvider>
  )
}
