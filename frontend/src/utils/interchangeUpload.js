// Busboy sınır değerine ulaştığında da Multer LIMIT_FILE_SIZE döndürür.
// nginx/default.conf içindeki multipart payı dosya boyutuna eklenmez.
const MIB = 1024 * 1024

// reimport.js → xlsxProcess.js: dosyanın önüne UTF-8 ayar satırı eklenir.
function tableInputBytes(file, { sheetName, headerRow } = {}) {
  const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase()
  const meta = JSON.stringify({
    ext,
    sheetName: sheetName || undefined,
    headerRow: headerRow ? String(Number(headerRow)) : undefined,
    reimport: true,
  })
  return file.size + new TextEncoder().encode(meta).length + 1
}

export function interchangeSizeError(file, lang, kind, settings) {
  if (kind === 'spreadsheet' && tableInputBytes(file, settings) > 20 * MIB) {
    return lang === 'en'
      ? 'Choose a smaller spreadsheet. The file and its import settings together cannot exceed 20 MiB.'
      : 'Daha küçük bir tablo seçin. Dosya ve içe aktarma ayarları birlikte 20 MiB sınırını aşamaz.'
  }
  if (file.size >= 32 * MIB) {
    return lang === 'en'
      ? 'Choose a file smaller than 32 MiB.'
      : '32 MiB’tan küçük bir dosya seçin.'
  }
  return ''
}
