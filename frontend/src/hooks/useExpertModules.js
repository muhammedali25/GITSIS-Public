// ============================================================================
//  useExpertModules.js — "Uzman modüller" okuyucusu (utils/expertModules.js). Ağ çağrısı yapmaz.
//    const { isOn, map, set, scoped } = useExpertModules()      // etkin proje
//    const on = useExpertModule('query')
//  Kapsam yokken (kabuk kurulmamış; yalıtılmış bileşen) her modül açık görünür.
// ============================================================================
import { useCallback, useMemo, useSyncExternalStore } from 'react'
import {
  expertModuleMap,
  expertVersion,
  getExpertScope,
  setModuleOn,
  subscribeExpertModules,
} from '../utils/expertModules.js'

export default function useExpertModules(projectId) {
  const version = useSyncExternalStore(subscribeExpertModules, expertVersion, expertVersion)
  const scope = getExpertScope()
  const pid = projectId || scope?.projectId || null
  // version: tercih ya da kapsam değişince yeniden hesaplanır
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const map = useMemo(() => expertModuleMap(pid), [pid, version])
  const isOn = useCallback((key) => map[key] === true, [map])
  const set = useCallback((key, on) => setModuleOn(pid, key, on), [pid])
  return { map, isOn, set, scoped: Boolean(scope), projectId: pid }
}

export function useExpertModule(key, projectId) {
  return useExpertModules(projectId).isOn(key)
}
