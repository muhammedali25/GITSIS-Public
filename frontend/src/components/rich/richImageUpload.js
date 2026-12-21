// ============================================================================
//  richImageUpload.js — Metne görsel yüklemenin ortak yolu (14 §2.4).
//  Görsel ekle penceresi (ImageDialog) ile düzenleyiciye yapıştırma / sürükle-bırak aynı
//  kuralları kullanır:
//   - yalnız PNG / JPEG (sunucu da uzantıyı ve içerik imzasını denetler);
//   - görselin sınıfı öğenin sınıfını aşamaz.
//   - dosya kütüphaneye yüklenir, metne yalnız dönen kimlik yazılır.
// ============================================================================
import { uploadDocument } from '../../services/dataService.js'
import { upload } from '../../services/apiClient.js'
import { CLEARANCE_LEVELS, isValidClearanceLevel } from '../../utils/clearance.js'

export const RICH_IMAGE_EXT = /\.(png|jpe?g)$/i
const RICH_IMAGE_TYPE = /^image\/(png|jpeg)$/i

/** PNG ya da JPEG mi? (ad uzantısı ya da tarayıcının bildirdiği tür) */
export const isRichImageFile = (f) =>
  Boolean(f) && (RICH_IMAGE_EXT.test(f.name || '') || RICH_IMAGE_TYPE.test(f.type || ''))

/** Yalnızca öğenin sınıfı görsel seçimini sınırlar. */
export function richImageMaxLevel({ itemClearance } = {}) {
  const highest = CLEARANCE_LEVELS.at(-1)
  return isValidClearanceLevel(itemClearance) ? Math.min(Number(itemClearance), highest) : highest
}

/** Yapıştırılan görsel öğenin sınıfını devralır. Sınıf bilinmiyorsa en düşük sınıf kullanılır. */
export function richImageAutoLevel({ itemClearance } = {}) {
  return isValidClearanceLevel(itemClearance) ? Number(itemClearance) : 1
}

export function richImageLevels(itemClearance = null) {
  return {
    maxLevel: richImageMaxLevel({ itemClearance }),
    autoLevel: richImageAutoLevel({ itemClearance }),
  }
}

/**
 * Görseli kütüphaneye yükler, kimliğini döndürür. `level` verilmezse otomatik seviye; verilirse
 * sınıra kırpılır. Hata olduğu gibi fırlatılır (ileti apiClient'ta arayüz diline çevrilmiştir).
 */
export async function uploadRichImage(
  projectId,
  file,
  { level = null, itemClearance = null, documentId = null, diagramTarget = null } = {},
) {
  if (diagramTarget) {
    const form = new FormData()
    form.append('file', file)
    if (documentId) form.append('documentId', documentId)
    const { kind, id } = diagramTarget
    const result = await upload(
      `/projects/${projectId}/documents/diagrams/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`,
      form,
      { timeout: 120000 },
    )
    if (!result?.id) throw new Error('')
    return result.id
  }
  const { maxLevel, autoLevel } = richImageLevels(itemClearance)
  const lvl = level == null ? autoLevel : Math.min(Math.max(1, Number(level) || 1), maxLevel)
  const up = documentId
    ? await uploadDocument(projectId, file, '', undefined, autoLevel, documentId)
    : await uploadDocument(projectId, file, '', undefined, lvl)
  if (!up?.id) throw new Error('')
  return up.id
}

const pad = (n) => String(n).padStart(2, '0')
/** Dosya adına uygun zaman damgası: "2026-12-07 15.30.12" (":" Windows'ta dosya adında geçersiz). */
export const fileStamp = (d = new Date()) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}.${pad(d.getMinutes())}.${pad(d.getSeconds())}`

/**
 * Yüklenecek dosya: sunucu türü ada bakarak belirlediği için ad uzantısı türle uyumlu olmalı.
 * `name` verilirse (yapıştırılan görsel) o ad + uzantı kullanılır; yoksa uygun adlı dosya aynen döner.
 */
export function richImageUploadFile(file, name = null) {
  const ext = RICH_IMAGE_EXT.exec(file.name || '')?.[0]
  const typeExt = /jpeg/i.test(file.type || '') ? '.jpg' : '.png'
  if (!name && ext) return file
  const base = name || String(file.name || '').replace(/\.[^.]*$/, '') || 'image'
  const finalName = `${base}${name ? ext || typeExt : typeExt}`
  const type = file.type || (/\.jpe?g$/i.test(finalName) ? 'image/jpeg' : 'image/png')
  return new File([file], finalName, { type })
}

/** Metindeki görsele verilecek alternatif metin: dosya adı (uzantısız). */
export const richImageAlt = (file) => String(file?.name || '').replace(/\.[^.]*$/, '')
