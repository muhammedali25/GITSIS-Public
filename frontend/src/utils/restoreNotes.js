/** Geri yüklenen bölümün eskisinden farklı dönen yanları (trash-plus yanıtı -> bildirim cümleleri). */
export function restoreNotes(out, t) {
  const notes = []
  if (out?.atEnd) notes.push(t('trashPlus.atEnd'))
  if (out?.skippedItems) notes.push(t('trashPlus.itemsSkipped', { n: out.skippedItems }))
  if (out?.keptBlocks) notes.push(t('trashPlus.blocksKept', { n: out.keptBlocks }))
  if (out?.missingFiles) notes.push(t('trashPlus.filesMissing', { n: out.missingFiles }))
  return notes
}
