export default function WorkbookLossNotice({ structure, en, preview = false, rowImport = false }) {
  const extras = structure?.appendices
  const labels = [
    ['mergedRanges', 'birleşik alan', 'merged ranges'],
    ['images', 'görsel', 'images'],
    ['drawings', 'çizim katmanı', 'drawing layers'],
    ['hyperlinks', 'bağlantı', 'links'],
    ['formulas', 'formül', 'formulas'],
  ]
  // The row importer can verify counts for an unambiguous sheet only.
  // A missing count is not evidence that the workbook contains none.
  if (rowImport) {
    const known = []
    const unknown = []
    for (const [key, tr, english] of labels) {
      if (!structure || !['mergedRanges', 'images', 'hyperlinks'].includes(key)) continue
      const label = en ? english : tr
      const count = structure[key]
      if (Number.isSafeInteger(count) && count >= 0) known.push(count + ' ' + label)
      else unknown.push(label)
    }
    return (
      <div
        className="my-2 space-y-1 rounded-md border border-ui-line bg-ui-surface-2 px-3 py-2 text-xs text-ui-text-2"
        data-testid="workbook-loss"
      >
        {known.length > 0 && (
          <p className="font-semibold">
            {en ? 'Source sheet' : 'Kaynak sayfa'} · {known.join(' · ')}
          </p>
        )}
        {unknown.length > 0 && (
          <p className="font-semibold text-ui-warn">
            {en ? 'Counts unavailable' : 'Sayısı belirlenemedi'} · {unknown.join(' · ')}
          </p>
        )}
        <p>
          {en
            ? 'Rows are imported as field values. Merged cells, images, active links and formulas are not preserved. Keep the original workbook for its layout.'
            : 'Satırlar alan değerleri olarak aktarılır. Hücre birleşimleri, görseller, etkin bağlantılar ve formüller korunmaz. Düzeni korumak için özgün Excel dosyasını saklayın.'}
        </p>
      </div>
    )
  }
  const items = labels
    .filter(([key]) => structure?.[key] > 0)
    .map(([key, tr, english]) => structure[key] + ' ' + (en ? english : tr))
  return (
    <div
      className="my-2 rounded-md border border-ui-line bg-ui-surface-2 px-3 py-2 text-xs text-ui-text-2"
      data-testid="workbook-loss"
    >
      {items.length > 0 && (
        <p className="mb-1 font-semibold text-ui-warn">
          {structure.sample
            ? en
              ? 'Previewed sheet'
              : 'Örnek sayfada'
            : preview
              ? en
                ? 'Visible sheets in preview'
                : 'Önizlemedeki görünür sayfalarda'
              : en
                ? 'Imported sheets'
                : 'Aktarılacak sayfalarda'}{' '}
          · {items.join(' · ')}
        </p>
      )}
      {extras && (
        <p className="mb-1 font-semibold" data-testid="workbook-appendices">
          {en
            ? `Appendix preview · ${extras.tables} tables · ${extras.mergedRanges} merged ranges in tables · ${extras.images} images · ${extras.captions} text captions`
            : `Ek önizlemesi · ${extras.tables} tablo · tablo içinde ${extras.mergedRanges} birleşim · ${extras.images} görsel · ${extras.captions} metin başlığı`}
        </p>
      )}
      {extras && structure.images > extras.images && (
        <p className="mb-1 text-ui-warn">
          {en
            ? `${structure.images - extras.images} image(s) could not be placed. Check the original and insert visible PNG or JPEG copies.`
            : `${structure.images - extras.images} görsel yerleştirilemedi. Kaynağı kontrol edip görünür kopyaları PNG veya JPEG olarak ekleyin.`}
        </p>
      )}
      {extras?.plainTables && (
        <p className="mb-1 text-ui-warn">
          {en
            ? 'Some appendix rows were read as text. Check the cell boundaries and merges before saving.'
            : 'Bazı ek satırları metin olarak okundu. Kaydetmeden önce hücre sınırlarını ve birleşimleri kontrol edin.'}
        </p>
      )}
      {en
        ? 'Merges and images are kept only in supported appendix blocks shown in the editable document preview. Check image positions. Formulas, automatic captions and live references are not retained. Formula results may be skipped to protect hidden data. Keep the original workbook for exact layout.'
        : 'Birleşimler ve görseller yalnızca düzenlenebilir doküman önizlemesindeki desteklenen ek bloklarında korunur. Görsellerin konumunu kontrol edin. Formüller, otomatik başlıklar ve canlı çapraz referanslar korunmaz. Gizli verileri korumak için formül sonuçları atlanabilir. Tam yerleşim için özgün Excel dosyasını saklayın.'}
    </div>
  )
}
