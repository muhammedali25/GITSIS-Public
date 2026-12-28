// ============================================================================
//  writingService.js — Belgede kesintisiz yazım (A3) için toplu "düzenlenebilirlik" sorgusu.
//  Sözleşme: denetim/yol-haritasi/19-sorgu-ve-kullanim-destekleri-api-sozlesmesi.md §4.2
//  (`POST /editability { entity, ids }`, en çok 1000 kimlik; blok başına istek ATILMAZ).
//  Gereksinim, test ve heading/text/clause belge düğümleri ayrı toplu gruplarda sorulur.
//  Yerel izin ve canlı kilit haritası korunur; asıl sınır yine normal yazma isteğinin sunucu denetimidir.
// ============================================================================
import * as api from './apiClient.js'
import { updateRequirement, updateTestCase } from './dataService.js'
import { saveVerification } from './verifiesLinkWrite.js'

export const EDITABILITY_MAX_IDS = 1000

const base = (pid) => `/projects/${pid}`

/** Tek istek: { entity, fields, items: [{ id, editable, needsChangeRequest, version, reasons }], summary } */
export const postEditability = (pid, entity, ids) =>
  api.post(`${base(pid)}/editability`, { entity, ids })

/**
 * Kimlik listesini 1000'lik parçalara bölüp sorar; sonucu kimliğe göre Map olarak verir.
 * Bir parça başarısız olursa o parçanın kimlikleri haritada yer almaz (yerel kurallara düşülür).
 */
export async function getEditability(pid, entity, ids) {
  const out = new Map()
  const unique = [...new Set(ids || [])].filter(Boolean)
  for (let i = 0; i < unique.length; i += EDITABILITY_MAX_IDS) {
    const chunk = unique.slice(i, i + EDITABILITY_MAX_IDS)
    try {
      const res = await postEditability(pid, entity, chunk)
      for (const it of res?.items || []) out.set(it.id, it)
    } catch {
      /* ağ / izin hatası: bu parça için yerel kurallar geçerli kalır */
    }
  }
  return out
}

/**
 * Yerinde düzenleyicide kayıt: NORMAL güncelleme uçları (PUT /requirements|testcases/:id; belge düğümü için
 * specDocumentsService.patchNode). AppContext.editRequirement burada kullanılmaz: o her kayıtta bütün projeyi
 * yeniden çekmeyi BEKLER ve "Kaydedildi" bildirimi çıkarır; akış kesintisiz ilerlesin diye yenileme arkada yapılır.
 * `ownNote`: gerekçeyi bu uçları çağıran düzenleyici ve değiştirme penceresi bir kez sorar, kayıtların hepsine yazar.
 * Ortak pencere burada açılsaydı her otomatik kayıtta yeniden sorulurdu. Aynı kural patchNode içinde de geçerlidir.
 */
const OWN_NOTE = { ownNote: true }
export const saveRequirement = (pid, id, body) =>
  updateRequirement(pid, id, body, undefined, OWN_NOTE)
export const saveTestCase = async (pid, id, body) => {
  const { tadLinks, ...test } = body
  if (tadLinks || test.attributes?.tad_refs?.trim()) {
    // Include the test patch in the same transaction as the picker delta.
    const result = await saveVerification(pid, id, tadLinks ?? {}, test, undefined, OWN_NOTE)
    return result.test
  }
  return updateTestCase(pid, id, body, undefined, OWN_NOTE)
}
