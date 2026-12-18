// ============================================================================
//  useDataModel.js — Veri modeli okuyucusu. Aktif proje modeli (dataModelStore.js) değişince bileşeni
//  yeniden çizer. `model` her zaman doludur: yüklenemezse yerleşik taksonomi.
//    const { model, version, loading, error, reload, afterMutation } = useDataModel()
// ============================================================================
import { useCallback, useSyncExternalStore } from 'react'
import { getSnapshot, subscribe, loadModel, noteMutation } from '../utils/dataModelStore.js'

export default function useDataModel() {
  const snap = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const pid = snap.pid
  const reload = useCallback(() => loadModel(pid), [pid])
  const afterMutation = useCallback((version) => noteMutation(pid, version), [pid])
  return {
    projectId: pid,
    model: snap.model,
    version: snap.model.version,
    loading: snap.loading,
    error: snap.error,
    reload,
    afterMutation,
  }
}
