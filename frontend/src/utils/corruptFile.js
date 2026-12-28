// ============================================================================
//  corruptFile.js: açılamayan Word ve Excel dosyası her yükleme yolunda aynı iletiyi verir.
//  packageState dosyaya sunucuya göndermeden bakar, isCorruptError sunucunun aynı anlama
//  gelen yanıtını tanır. rejectedText açılan ama içeriği kabul edilmeyen Excel dosyasının
//  hangi hücresinin düzeltileceğini söyler.
// ============================================================================
import { extOf, readBuffer, zipEnd, ZIP_TAIL } from './importSniff.js'

const MAX_SIZE = 20 * 1024 * 1024
const MAX_DIRECTORY = 4 * 1024 * 1024

export function corruptText(t, name) {
  const ext = extOf(name)
  const kind = ['.docx', '.dotx'].includes(ext)
    ? 'word'
    : ['.xlsx', '.xls'].includes(ext)
      ? 'excel'
      : 'other'
  return t(`file.corrupt.${kind}`, { name })
}

export const isCorruptError = (err) =>
  ['INVALID_FORMAT', 'EXTRACT_FAILED'].includes(err?.code) ||
  (['EURO_INVALID_DOCX', 'EURO_INVALID_XLSX'].includes(err?.code) &&
    err.data?.problem === 'corrupt')

/** Sunucunun bildirdiği hücreler: "Sayfa1 B4, C7 ve 3 hücre daha". Hücre bilgisi yoksa boş. */
export function rejectedCells(t, data) {
  const cells = Array.isArray(data?.cells) ? data.cells : []
  const names = cells.map(({ sheet, ref }, i) =>
    sheet === cells[i - 1]?.sheet ? ref : `${sheet} ${ref}`,
  )
  const more = Number(data?.total) - cells.length
  return names.join(', ') + (names.length && more > 0 ? t('file.rejected.more', { n: more }) : '')
}

/**
 * Excel hücresindeki bağlantı veya kullanılamayan formül için ileti. Sunucu yanıtındaki
 * `{ reason, cells, total }` alanlarını okur, başka nedende boş döner ve genel ileti kalır.
 */
export function rejectedText(t, data) {
  const key = { hyperlink: 'file.rejected.link', formula: 'file.rejected.formula' }[data?.reason]
  const cells = key ? rejectedCells(t, data) : ''
  return cells ? t(key, { cells }) : ''
}

const view = async (file, start, end) => new DataView(await readBuffer(file.slice(start, end)))

/**
 * Word veya Excel paketi açılabilir mi: 'ok' | 'corrupt' | 'unknown'.
 * Yalnız dosyanın başı ve parça listesi okunur. 'unknown' dosyayı durdurmaz. Boş ya da boyut
 * sınırını aşan dosya da 'unknown' olur, çünkü onların kendi iletisi vardır.
 */
export async function packageState(file) {
  if (!['.docx', '.dotx', '.xlsx'].includes(extOf(file?.name))) return 'unknown'
  if (!file.size || file.size > MAX_SIZE) return 'unknown'
  try {
    const head = await view(file, 0, 4)
    if (head.byteLength < 4 || head.getUint32(0, true) !== 0x04034b50) return 'corrupt'
    const from = Math.max(0, file.size - ZIP_TAIL)
    const tail = await view(file, from, file.size)
    const end = zipEnd(tail)
    if (end < 0) return 'corrupt'
    const count = tail.getUint16(end + 10, true)
    const size = tail.getUint32(end + 12, true)
    const start = tail.getUint32(end + 16, true)
    // ZIP64 gerçek değerleri başka bir kayıtta tutar.
    if (count === 0xffff || size === 0xffffffff || start === 0xffffffff) return 'unknown'
    if (start + size > from + end) return 'corrupt'
    if (size > MAX_DIRECTORY) return 'unknown'
    const directory = await view(file, start, start + size)
    let types = false
    let at = 0
    for (let n = 0; n < count; n++) {
      if (at + 46 > size || directory.getUint32(at, true) !== 0x02014b50) return 'corrupt'
      const next =
        at +
        46 +
        directory.getUint16(at + 28, true) +
        directory.getUint16(at + 30, true) +
        directory.getUint16(at + 32, true)
      if (next > size) return 'corrupt'
      const name = new Uint8Array(directory.buffer, at + 46, directory.getUint16(at + 28, true))
      types ||= new TextDecoder().decode(name).toLowerCase() === '[content_types].xml'
      at = next
    }
    return types ? 'ok' : 'corrupt'
  } catch {
    return 'unknown'
  }
}
