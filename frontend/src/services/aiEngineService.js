// ============================================================================
//  aiEngineService.js  —  Online AI motoru (LM Studio + Gemma) istemcisi.
// ----------------------------------------------------------------------------
//  Bu servis SADECE gereksinim CIKARIR (online motor). Veritabanina yazmaz,
//  test eslestirmesi yapmaz. Cikan adaylar DocumentAnalysis sayfasindaki ayni
//  tablo/secim akisiyla, mevcut addRequirement (gercek backend) uzerinden
//  sisteme eklenir. Yani calisan duzen bozulmaz; burasi yalniz bir "kaynak".
//
//  ARTIK TARAYICI AI KOPRUSUNE DOGRUDAN GITMEZ. Tum cagrilar backend vekiline
//  gider: /api/projects/:pid/ai/{health,analyze,regenerate} (normal JWT, proje
//  korumasi, izin ve gizlilik tavani sunucuda). Kopru adresi ve paylasilan sir
//  yalniz backend ortamindadir (AI_BRIDGE_URL / AI_BRIDGE_TOKEN); frontend'de
//  VITE_AI_URL YOKTUR. Offline (regex) motor documentService.js'te, ayri.
// ============================================================================
import { get, post, upload } from './apiClient.js'
import { REQ_TYPE, CATEGORY, PRIORITY, STATUS, DAL } from '../utils/constants.js'

/** Basit olculebilirlik sezgisi (oncelik/DAL tahmini icin). */
const MEASURE_RE =
  /\d+\s*(ms|sn|s\b|saniye|dk|dakika|saat|mb|gb|kb|hz|mhz|ghz|%|db|volt|v\b|bar|°c|mm|cm|metre|m\b|w\b|rpm|pulse|step|kg|g\b)/i
const CRITICAL_RE =
  /\b(kritik|guvenli|g[uü]venli|ariza|ar[iı]za|acil|emniyet|tasma|ta[şs]ma|kilit)\b/i

/**
 * Motorun dondurdugu ham maddeyi, DocumentAnalysis tablosunun bekledigi
 * gereksinim taslagi sekline getirir (offline motorla ayni alanlar).
 */
export function toDraft(item, idx) {
  const desc = item.description || item.title || ''
  const type = REQ_TYPE.GENERIC
  const isCritical = CRITICAL_RE.test(desc)
  const measurable = MEASURE_RE.test(desc)
  return {
    id: item.id ?? idx + 1,
    level: item.level || null, // regenerate icin seviye korunur
    raw: desc,
    title: item.title || desc.slice(0, 60),
    description: desc,
    type,
    category: CATEGORY.GENERAL,
    priority: isCritical ? PRIORITY.HIGH : measurable ? PRIORITY.MEDIUM : PRIORITY.LOW,
    status: STATUS.DRAFT,
    dal_level: isCritical ? DAL.B : DAL.C,
    // Online motorda ayrintili kalite skoru yok; UI kirilmasin diye notr deger.
    quality: { status: 'ok', score: 100, messages: [], vagueWords: [] },
    source: 'gemma',
  }
}

// Zaman asimlari (ms). Backend vekili kopruyu 250 sn'de keser; istemci ondan SONRA vazgecer.
export const ENGINE_TIMEOUT_MS = { health: 20_000, analyze: 270_000, regenerate: 270_000 }

const aiPath = (projectId, tail) => {
  if (!projectId) throw new Error('Aktif proje yok.')
  return `/projects/${encodeURIComponent(projectId)}/ai/${tail}`
}

/**
 * Backend hata kodunu (veya HTTP durumunu) i18n anahtarina cevirir. Bilinmeyen
 * hatalar icin null doner: cagiran sunucu mesajini / genel mesaji gosterir.
 */
export function aiErrorKey(e) {
  const code = e?.code
  const status = e?.status
  if (code === 'AI_DISABLED') return 'doc.ai.err.disabled'
  if (code === 'AI_CLEARANCE') return 'doc.ai.err.clearance'
  if (code === 'AI_TOO_LARGE' || status === 413) return 'doc.ai.err.tooLarge'
  if (code === 'AI_BUSY' || status === 429) return 'doc.ai.err.busy'
  if (code === 'AI_TIMEOUT' || status === 504) return 'doc.ai.err.timeout'
  if (!status && /timeout/i.test(e?.message || '')) return 'doc.ai.err.timeout'
  if (
    status === 502 ||
    code === 'AI_UNREACHABLE' ||
    code === 'AI_BRIDGE_ERROR' ||
    code === 'AI_BRIDGE_AUTH' ||
    code === 'AI_LLM_UNAVAILABLE'
  ) {
    return 'doc.ai.err.unavailable'
  }
  if (code === 'PERMISSION_DENIED') return 'doc.ai.err.forbidden'
  return null
}

/** Motor + LM Studio ayakta mi? (backend vekili uzerinden) */
export async function pingEngine(projectId) {
  return get(aiPath(projectId, 'health')) // { ok, model, lmstudio_reachable, pymupdf }
}

/**
 * Belgeyi vekile gonderir, gereksinim adaylarini alir.
 * @param {{ projectId:string, file?:File, text?:string, documentId?:string,
 *           counts:{user:number,system:number,subsystem:number} }} args
 * @returns {Promise<{ summary:object, requirements:Array, sourceText:string }>}
 */
export async function analyzeWithEngine({ projectId, file, text, documentId, counts }) {
  const n = {
    n_user: counts?.user ?? 0,
    n_system: counts?.system ?? 0,
    n_subsystem: counts?.subsystem ?? 0,
  }
  const config = { timeout: ENGINE_TIMEOUT_MS.analyze }
  let data
  if (file) {
    const form = new FormData()
    form.append('file', file)
    if (text) form.append('text', text)
    for (const [k, v] of Object.entries(n)) form.append(k, String(v))
    data = await upload(aiPath(projectId, 'analyze'), form, config)
  } else {
    const body = { ...n, ...(documentId ? { documentId } : { text }) }
    data = await post(aiPath(projectId, 'analyze'), body, config)
  }
  const requirements = (data.requirements || []).map(toDraft)
  return {
    summary: data.summary || {},
    requirements,
    // regenerate icin belge metnini sakla (dosya yuklendiyse UI'da metin olmayabilir).
    sourceText: text || '',
  }
}

/**
 * Tek bir maddeyi ayni belge baglaminda yeniden uretir.
 * @param {{ projectId:string, level:string, sourceText?:string, documentId?:string, avoid?:string[] }} args
 * @returns {Promise<object>} yeni taslak (toDraft ciktisi)
 */
export async function regenerateItem({ projectId, level, sourceText, documentId, avoid }) {
  // Kitaplik dokumaniyla uretilmisse metin yine sunucuda okunur (documentId).
  const data = await post(
    aiPath(projectId, 'regenerate'),
    {
      level,
      ...(documentId ? { documentId } : { source_text: sourceText }),
      avoid: avoid || [],
    },
    { timeout: ENGINE_TIMEOUT_MS.regenerate },
  )
  return toDraft(data.requirement, 0)
}
