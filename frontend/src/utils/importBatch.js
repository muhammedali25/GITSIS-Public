// ============================================================================
//  importBatch.js  —  Birden cok maddeyi sirayla ice aktarir ve KISMI basariyi
//  korur: hata ortasinda olursa o ana kadar kaydedilen maddelerin kimlikleri
//  dondurulur. Cagiran bunlari listeden dusurmelidir; aksi halde "yeniden dene"
//  ayni maddeleri cift kaydederdi (FE-22).
// ============================================================================

/**
 * @param {Array<{id:string}>} items   aktarilacak maddeler
 * @param {(item:object)=>Promise<any>} addOne  tek madde kaydi (hata firlatabilir)
 * @returns {Promise<{ doneIds:Set<string>, error:Error|null, failedId:string|null }>}
 */
export async function importSequentially(items, addOne) {
  const doneIds = new Set()
  for (const item of items) {
    try {
      await addOne(item)
      doneIds.add(item.id)
    } catch (error) {
      return { doneIds, error, failedId: item.id }
    }
  }
  return { doneIds, error: null, failedId: null }
}
