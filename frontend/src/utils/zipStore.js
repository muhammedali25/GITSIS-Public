// ============================================================================
//  zipStore.js — Dosyaları sıkıştırmadan tek ZIP'te toplar. Word, Excel ve PDF zaten sıkıştırılmıştır.
// ============================================================================
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

export function crc32(bytes) {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i += 1) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** Dosya adında kullanılamayan karakterleri değiştirir, yinelenen ada " (2)" ekler. */
export function zipNames(names) {
  const used = new Set()
  return names.map((raw) => {
    const name =
      String(raw || '')
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u001f\\/:*?"<>|]+/g, '_')
        .replace(/^\.+/, '_') || 'dosya'
    const dot = name.lastIndexOf('.')
    const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
    let out = name
    for (let n = 2; used.has(out.toLowerCase()); n += 1) out = `${base} (${n})${ext}`
    used.add(out.toLowerCase())
    return out
  })
}

const block = (size, fields) => {
  const bytes = new Uint8Array(size)
  const view = new DataView(bytes.buffer)
  for (const [at, length, value] of fields)
    if (length === 4) view.setUint32(at, value, true)
    else view.setUint16(at, value, true)
  return bytes
}

/** @param files [{ name, bytes: Uint8Array }] @returns {Blob} */
export function zipStore(files, date = new Date()) {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1)
  const day =
    (Math.max(0, date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  const names = zipNames(files.map((f) => f.name))
  const parts = []
  const central = []
  let offset = 0
  let centralSize = 0
  files.forEach(({ bytes }, i) => {
    const name = new TextEncoder().encode(names[i])
    // Sürüm 2.0, 0x0800: ad UTF-8, yöntem 0: sıkıştırma yok. İki başlıkta da aynı sırayladır.
    const common = (at) => [
      [at, 2, 20],
      [at + 2, 2, 0x0800],
      [at + 4, 2, 0],
      [at + 6, 2, time],
      [at + 8, 2, day],
      [at + 10, 4, crc32(bytes)],
      [at + 14, 4, bytes.length],
      [at + 18, 4, bytes.length],
      [at + 22, 2, name.length],
    ]
    parts.push(block(30, [[0, 4, 0x04034b50], ...common(4)]), name, bytes)
    central.push(block(46, [[0, 4, 0x02014b50], [4, 2, 20], ...common(6), [42, 4, offset]]), name)
    offset += 30 + name.length + bytes.length
    centralSize += 46 + name.length
  })
  const end = block(22, [
    [0, 4, 0x06054b50],
    [8, 2, files.length],
    [10, 2, files.length],
    [12, 4, centralSize],
    [16, 4, offset],
  ])
  return new Blob([...parts, ...central, end], { type: 'application/zip' })
}
