// ============================================================================
//  useWorkflowStates.js — Tablo / belge görünümü için yaşam döngüsü durumları.
//    const { stateOf, index, options, ready, lifecycleInUse } = useWorkflowStates('requirement', { rev })
//  Rozet politikası: `stateOf(row)` varsa yerleşik / özel ayrımı olmadan gösterilir.
//  `lifecycleInUse` yalnız özel tanım bulunduğunu bildirir; rozet görünürlük kapısı değildir.
//  Tek çağrı (toplu `item-states`) + tanımlar; `rev` değişince (liste tazelendi, oy/kilit değişti)
//  yeniden okunur. `stateOf(row)` -> { key, name, category, color, locksContent } | null
//  (satır görünmüyorsa ya da henüz yüklenmediyse null: yaşam döngüsü rozeti uydurulmaz).
//  Onay ve doğrulama rozetleri ayrı eksenlerdir. Yerleşikte de sunucu etkin durumu hesaplar.
// ============================================================================
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useLang } from '../context/LanguageContext.jsx'
import { useApp } from '../context/AppContext.jsx'
import {
  cachedDefinitions,
  cachedStates,
  getEpoch,
  loadDefinitions,
  loadStates,
  subscribe,
} from '../utils/workflowStore.js'
import { useCollectionsLoading } from '../utils/collectionsStatus.js'
import { indexItemStates, stateFilterOptions } from '../utils/workflow.js'

/** Liste imzası: satır sayısı + onaylı/kilitli sayısı + sürüm toplamı (ucuz, O(n)). */
export function workflowRev(rows) {
  let approved = 0
  let locked = 0
  let ver = 0
  for (const r of rows || []) {
    if (r.approvalStatus === 'Approved') approved += 1
    if (r.locked) locked += 1
    ver += Number(r.version) || 0
  }
  return `${rows?.length || 0}:${approved}:${locked}:${ver}`
}

export default function useWorkflowStates(entityType, { rev = '', enabled = true } = {}) {
  const { lang } = useLang()
  const { projectId: pid } = useApp()
  const collectionsLoading = useCollectionsLoading()
  const epoch = useSyncExternalStore(subscribe, getEpoch, getEpoch)
  const [, setTick] = useState(0)

  useEffect(() => {
    if (!enabled || !pid || !entityType) return
    let alive = true
    Promise.all([loadDefinitions(pid), loadStates(pid, entityType)]).then(
      () => alive && setTick((n) => n + 1),
    )
    return () => {
      alive = false
    }
  }, [enabled, pid, entityType, epoch])

  // `rev` değişince (liste yenilendi) durumları yeniden oku; ilk yükleme zaten yukarıda.
  // Proje koleksiyonları arka planda gelirken (AppContext `loading`) `rev` boş listeden hesaplanır;
  // koleksiyonların GELİŞİ bir veri değişikliği değildir, ikinci toplu okuma açmaz.
  const lastRev = useRef({ rev, provisional: Boolean(collectionsLoading) })
  useEffect(() => {
    const prev = lastRev.current
    if (prev.rev === rev) {
      if (prev.provisional && !collectionsLoading) lastRev.current = { rev, provisional: false }
      return undefined
    }
    lastRev.current = { rev, provisional: Boolean(collectionsLoading) }
    if (prev.provisional) return undefined
    if (!enabled || !pid || !entityType || !rev) return undefined
    let alive = true
    loadStates(pid, entityType, { force: true }).then(() => alive && setTick((n) => n + 1))
    return () => {
      alive = false
    }
  }, [rev, enabled, pid, entityType, collectionsLoading])

  const rows = enabled ? cachedStates(pid, entityType) : null
  const defsData = cachedDefinitions(pid)
  const workflows = defsData?.workflows
  // Projede TANIMLI bir yaşam döngüsü var (sunucunun `isBuiltin` bayrağının tersi) VE durum verisi
  // yüklendi. Yerleşik (tanımsız) yaşam döngüsünde, tanımlar ya da toplu durum yüklenemediğinde false:
  // bu bayrak özel tanım bilgisidir; okunabilir etkin durumun rozetini gizlemez.
  const lifecycleInUse = enabled && Boolean(rows) && defsData?.isBuiltin === false
  const index = useMemo(
    () => (rows ? indexItemStates(rows, workflows, lang) : new Map()),
    [rows, workflows, lang],
  )
  const options = useMemo(() => stateFilterOptions(index), [index])
  const stateOf = useMemo(() => (row) => (row ? index.get(row.id) || null : null), [index])
  return {
    stateOf,
    index,
    options,
    ready: Boolean(rows),
    workflows: workflows || [],
    lifecycleInUse,
  }
}
