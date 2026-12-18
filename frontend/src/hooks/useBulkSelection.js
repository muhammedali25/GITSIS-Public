// ============================================================================
//  useBulkSelection.js  —  Tablo/kart listelerinde coklu secim durumu.
//  `visibleIds` (o an gorunen satirlarin id'leri) ile calisir; gorunmeyen
//  (silinmis/filtrelenmis) id'ler otomatik olarak secimden duser (effective).
// ============================================================================
import { useState, useMemo, useCallback } from 'react'

export function useBulkSelection(visibleIds, lockedIds = null) {
  const [selected, setSelected] = useState(() => new Set())

  // Yalnizca hala gorunur olan secimler gecerlidir.
  // Kilitli (onayli) satirlar toplu islemlere GIRMEZ: "tumunu sec" onlari
  // isaretlemez, hicbir yoldan secimde kalmazlar.
  const selectableIds = useMemo(
    () =>
      lockedIds && lockedIds.size ? visibleIds.filter((id) => !lockedIds.has(id)) : visibleIds,
    [visibleIds, lockedIds],
  )
  const effective = useMemo(
    () => selectableIds.filter((id) => selected.has(id)),
    [selectableIds, selected],
  )
  const selectedSet = useMemo(() => new Set(effective), [effective])
  const count = effective.length
  const allSelected = selectableIds.length > 0 && count === selectableIds.length
  const someSelected = count > 0 && !allSelected

  const toggleRow = useCallback((id) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  // Shift+tik: bir aralik (gorunmeyen/cizilmeyen satirlar dahil) tek seferde secilir/birakilir.
  // Kilitli satirlar toplu islemlere girmedigi icin atlanir.
  const selectMany = useCallback(
    (ids, select) => {
      const allowed = lockedIds && lockedIds.size ? ids.filter((id) => !lockedIds.has(id)) : ids
      setSelected((prev) => {
        const next = new Set(prev)
        for (const id of allowed) {
          if (select) next.add(id)
          else next.delete(id)
        }
        return next
      })
    },
    [lockedIds],
  )

  const toggleAll = useCallback(() => {
    setSelected((prev) => {
      const allSel = selectableIds.length > 0 && selectableIds.every((id) => prev.has(id))
      const next = new Set(prev)
      if (allSel) selectableIds.forEach((id) => next.delete(id))
      else selectableIds.forEach((id) => next.add(id))
      return next
    })
  }, [selectableIds])

  const clear = useCallback(() => setSelected(new Set()), [])

  return {
    selectedSet,
    selectedIds: effective,
    count,
    allSelected,
    someSelected,
    toggleRow,
    selectMany,
    toggleAll,
    clear,
  }
}
