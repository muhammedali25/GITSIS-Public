// ============================================================================
//  useHazardModule.js — Tehlike / risk modülü okuyucusu (hazardStore.js). Ağ çağrısı yapmaz.
//    const { enabled, loaded, settings, classes, canManage, canConfigure, reload, apply } = useHazardModule()
//  `enabled` yalnız sunucu modülün açık olduğunu bildirdiyse true'dur; yükleme sürerken / hata varsa false.
// ============================================================================
import { useCallback, useSyncExternalStore } from 'react'
import {
  applyHazardSettings,
  getSnapshot,
  loadHazardModule,
  subscribe,
} from '../utils/hazardStore.js'

export default function useHazardModule() {
  const snap = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const pid = snap.pid
  const data = snap.data
  const reload = useCallback(() => loadHazardModule(pid), [pid])
  const apply = useCallback((res) => applyHazardSettings(pid, res), [pid])
  return {
    projectId: pid,
    loaded: snap.loaded,
    error: snap.error,
    data,
    enabled: Boolean(data?.enabled),
    settings: data?.settings || null,
    version: data?.version ?? 0,
    recommended: Boolean(data?.recommended),
    profile: data?.profile || null,
    canManage: Boolean(data?.permissions?.canManage),
    canConfigure: Boolean(data?.permissions?.canConfigure),
    reload,
    apply,
  }
}
