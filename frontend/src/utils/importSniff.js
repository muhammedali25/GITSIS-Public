// ============================================================================
//  importSniff.js — İçe aktar merkezi (2b-3, K-1): dosya türünü uzantı + hızlı içerik bakışıyla sezer.
//  Akışlar: customerDoc (müşteri belgesinden madde çıkar) · requirementSheet (tablodan gereksinim al) ·
//  viewUpdate (dışa aktarılan görünümden güncelle) · traceability (ReqIF / izlenebilirlik Excel) ·
//  ai (yapay zekâ ile belge analizi). Sonuç kesin değildir: kullanıcı merkezde değiştirebilir.
//  XLSX içeriği: ZIP merkez dizininden xl/workbook.xml okunur (tarayıcının DecompressionStream'i;
//  yoksa ya da bozuksa uzantıya düşülür). Yeni bağımlılık yoktur.
// ============================================================================
export const IMPORT_FLOWS = [
  'customerDoc',
  'requirementSheet',
  'reimport',
  'viewUpdate',
  'traceability',
  'roundTrip',
  'doors',
  'captureRules',
  'ai',
]

export const extOf = (name) => {
  const i = String(name || '').lastIndexOf('.')
  return i < 0 ? '' : String(name).slice(i).toLowerCase()
}

export const readBuffer = (file) =>
  typeof file.arrayBuffer === 'function'
    ? file.arrayBuffer()
    : new Promise((resolve, reject) => {
        const r = new FileReader()
        r.onload = () => resolve(r.result)
        r.onerror = () => reject(r.error)
        r.readAsArrayBuffer(file)
      })

const readHead = async (file, n = 4096) => {
  const buf = await readBuffer(file.slice(0, n))
  return new TextDecoder('utf-8').decode(new Uint8Array(buf))
}

async function inflateRaw(bytes) {
  // Blob.stream() her ortamda yok (jsdom); ReadableStream her yerde var.
  const source = new ReadableStream({
    start(c) {
      c.enqueue(bytes)
      c.close()
    },
  })
  const stream = source.pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** Uç kayıt (EOCD, imza 0x06054b50) en çok 64 KB'lık not taşır, bu yüzden yalnız dosyanın sonunda aranır. */
export const ZIP_TAIL = 65557

/** Uç kaydın görünümdeki yeri (yoksa -1). */
export function zipEnd(dv) {
  for (let i = dv.byteLength - 22; i >= Math.max(0, dv.byteLength - ZIP_TAIL); i--)
    if (dv.getUint32(i, true) === 0x06054b50) return i
  return -1
}

/** ZIP içinden tek bir girdinin ham baytları (yoksa null). */
export async function readZipEntry(buffer, wanted) {
  const u8 = new Uint8Array(buffer)
  const dv = new DataView(buffer)
  const eocd = zipEnd(dv)
  if (eocd < 0) return null
  const count = dv.getUint16(eocd + 10, true)
  let at = dv.getUint32(eocd + 16, true)
  for (let n = 0; n < count && at + 46 <= u8.length; n++) {
    if (dv.getUint32(at, true) !== 0x02014b50) return null
    const method = dv.getUint16(at + 10, true)
    const csize = dv.getUint32(at + 20, true)
    const nameLen = dv.getUint16(at + 28, true)
    const extraLen = dv.getUint16(at + 30, true)
    const commentLen = dv.getUint16(at + 32, true)
    const local = dv.getUint32(at + 42, true)
    const name = new TextDecoder().decode(u8.subarray(at + 46, at + 46 + nameLen))
    if (name === wanted) {
      const lhName = dv.getUint16(local + 26, true)
      const lhExtra = dv.getUint16(local + 28, true)
      const start = local + 30 + lhName + lhExtra
      const data = u8.subarray(start, start + csize)
      if (method === 0) return data
      if (method === 8) return inflateRaw(data)
      return null
    }
    at += 46 + nameLen + extraLen + commentLen
  }
  return null
}

/** XLSX sayfa adları ve gizlilikleri: [{ name, hidden }] ya da okunamazsa null. */
export async function xlsxSheets(file) {
  try {
    const bytes = await readZipEntry(await readBuffer(file), 'xl/workbook.xml')
    if (!bytes) return null
    const xml = new TextDecoder('utf-8').decode(bytes)
    const out = []
    for (const m of xml.matchAll(/<sheet\b[^>]*>/g)) {
      const tag = m[0]
      const name = /\bname="([^"]*)"/.exec(tag)?.[1]
      if (name == null) continue
      out.push({
        name: name.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'),
        hidden: /\bstate="(hidden|veryHidden)"/.test(tag),
      })
    }
    return out
  } catch {
    return null
  }
}

/**
 * Word dosyası bir gidiş-dönüş dışa aktarımı mı? word/document.xml içinde `gitsis:` etiketli
 * içerik denetimleri (13 §8.1) ya da docProps/custom.xml içinde GitsisRoundTripId aranır
 * (bağımlılıksız ZIP okuma; okunamazsa false).
 */
export async function docxIsRoundTrip(file) {
  try {
    const buf = await readBuffer(file)
    const doc = await readZipEntry(buf, 'word/document.xml')
    if (doc && /<w:tag\b[^>]*w:val="gitsis:/.test(new TextDecoder('utf-8').decode(doc))) return true
    const custom = await readZipEntry(buf, 'docProps/custom.xml')
    return Boolean(custom && /GitsisRoundTripId/.test(new TextDecoder('utf-8').decode(custom)))
  } catch {
    return false
  }
}

/**
 * @returns {Promise<{flow: string|null, alternatives: string[], reason: string}>}
 *   reason: i18n anahtarı soneki (nav2.imp.reason.<reason>)
 */
export async function sniffImportFile(file) {
  const ext = extOf(file?.name)
  const none = { flow: null, alternatives: IMPORT_FLOWS.slice(), reason: 'unknown' }
  if (!file || !ext) return none
  if (ext === '.dotx') return { flow: null, alternatives: [], reason: 'template' }
  if (['.png', '.jpg', '.jpeg', '.tif', '.tiff'].includes(ext))
    return { flow: null, alternatives: [], reason: 'image' }
  if (ext === '.reqif' || ext === '.reqifz')
    return { flow: 'traceability', alternatives: ['reimport', 'doors'], reason: 'reqif' }
  if (ext === '.xml') {
    const head = await readHead(file).catch(() => '')
    return /<REQ-IF[\s>]/i.test(head)
      ? { flow: 'traceability', alternatives: ['reimport', 'doors'], reason: 'reqif' }
      : none
  }
  if (ext === '.json') {
    const head = await readHead(file).catch(() => '')
    return /gitsis-capture-rules/.test(head)
      ? { flow: 'captureRules', alternatives: [], reason: 'ruleJson' }
      : none
  }
  if (ext === '.xlsx') {
    const sheets = await xlsxSheets(file)
    if (sheets) {
      const names = sheets.map((s) => s.name)
      if (names.includes('Traceability Matrix') || names.includes('Summary'))
        return {
          flow: 'traceability',
          alternatives: ['requirementSheet', 'reimport'],
          reason: 'traceXlsx',
        }
      if (
        sheets.length >= 3 &&
        sheets.some((s) => s.hidden) &&
        ['Görünüm', 'View'].includes(names[0])
      )
        return {
          flow: 'viewUpdate',
          alternatives: ['requirementSheet', 'reimport'],
          reason: 'viewXlsx',
        }
    }
    return {
      flow: null,
      alternatives: ['requirementSheet', 'reimport', 'viewUpdate', 'traceability', 'customerDoc'],
      reason: 'workbook',
    }
  }
  if (ext === '.xls')
    return { flow: null, alternatives: ['requirementSheet', 'reimport'], reason: 'workbook' }
  if (ext === '.csv' || ext === '.tsv')
    return {
      flow: 'requirementSheet',
      alternatives: ['reimport', 'traceability', 'customerDoc'],
      reason: 'ext',
    }
  if (ext === '.docx' && (await docxIsRoundTrip(file)))
    return { flow: 'roundTrip', alternatives: ['customerDoc'], reason: 'roundTrip' }
  if (ext === '.docx' || ext === '.pdf')
    return {
      flow: 'customerDoc',
      alternatives: ext === '.pdf' ? ['ai'] : [],
      reason: 'document',
    }
  if (['.txt', '.md'].includes(ext))
    return { flow: 'customerDoc', alternatives: ['ai'], reason: 'text' }
  return none
}
