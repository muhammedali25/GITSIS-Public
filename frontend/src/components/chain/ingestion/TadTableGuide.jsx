import WorkbookLossNotice from '../../importHub/WorkbookLossNotice.jsx'

const fields = [
  ['id', 'Test ID', 'Test ID'],
  ['title', 'Test Adı', 'Test Name'],
  ['text', 'Test Amacı', 'Test Objective'],
  ['preconditions', 'Önkoşullar', 'Preconditions'],
  ['stepNo', 'Adım No', 'Step No'],
  ['action', 'Test Adımı', 'Test Step'],
  ['expected', 'Beklenen Sonuç', 'Expected Result'],
]

export function columnSettings(values) {
  const columns = Object.fromEntries(
    fields.flatMap(([key]) => {
      const name = values[key]?.trim()
      return name ? [[key, name]] : []
    }),
  )
  const names = Object.values(columns).map((s) =>
    s
      .toLowerCase()
      .normalize('NFD')
      .replaceAll('ı', 'i')
      .replace(/[^a-z0-9]/g, ''),
  )
  return {
    conflict: names.includes('') || new Set(names).size !== names.length,
    maps: names.length ? [{ columns }] : null,
  }
}

export function TadWorkbookReview({ review, en }) {
  if (!review) return null
  if (!Array.isArray(review.sheets))
    return <WorkbookLossNotice structure={review.structure} en={en} />
  const fieldLabel = (key) => fields.find(([name]) => name === key)?.[en ? 2 : 1] ?? key
  return (
    <section
      className="rounded-xl border border-ui-line p-3 text-[13px]"
      data-testid="tad-workbook-review"
    >
      <h3 className="font-semibold">
        {en ? 'Excel Worksheets and Columns' : 'Excel Sayfaları ve Sütunları'}
      </h3>
      <p>
        {en
          ? 'Only mapped cell values will be imported. Go back to match columns manually.'
          : 'Yalnızca eşlenen hücre değerleri alınır. Sütunları elle eşleştirmek için kaynak adımına dönün.'}
      </p>
      <WorkbookLossNotice structure={review.structure} en={en} />
      {Boolean(review.hidden || review.covers) && (
        <p className="text-ui-warn">
          {en ? 'Excluded' : 'Dışarıda kalan'} · {review.hidden} {en ? 'hidden' : 'gizli sayfa'} ·{' '}
          {review.covers} {en ? 'cover' : 'kapak'}
        </p>
      )}
      {review.sheets.map((sheet) => (
        <details key={sheet.name} className="mt-2" open={!!sheet.unused.length || !!sheet.skipped}>
          <summary className="cursor-pointer break-words font-semibold">
            {sheet.name} · {sheet.mapped.length} {en ? 'matched' : 'eşleşen'} ·{' '}
            {sheet.unused.length} {en ? 'unmatched' : 'eşleşmeyen'}
          </summary>
          <ul className="list-inside list-disc break-words">
            {sheet.mapped.map((c) => (
              <li key={c.column}>
                {c.column}. {c.title} → {fieldLabel(c.field)}
              </li>
            ))}
            {sheet.unused.map((c) => (
              <li key={c.column} className="text-ui-warn">
                {c.column}. {c.title} · {en ? 'Excluded' : 'Aktarılmayacak'}
              </li>
            ))}
          </ul>
          {sheet.skipped > 0 && (
            <p className="text-ui-warn">
              {en ? 'Rows outside the test table' : 'Test tablosu dışında kalan satır sayısı'} ·{' '}
              {sheet.skipped}
            </p>
          )}
        </details>
      ))}
    </section>
  )
}

export default function TadTableGuide({ en, values, onChange }) {
  const sample = en
    ? [
        ['Test ID', 'Test Step', 'Expected Result'],
        ['OFF-TC-101', 'Open the stock list.', 'The list is visible.'],
        ['OFF-TC-101', 'Add a cup.', 'The count increases by one.'],
      ]
    : [
        ['Test ID', 'Test Adımı', 'Beklenen Sonuç'],
        ['OFS-TC-101', 'Stok listesini açın.', 'Liste görünür.'],
        ['OFS-TC-101', 'Bir fincan ekleyin.', 'Sayı bir artar.'],
      ]
  const { conflict, maps } = columnSettings(values || {})
  return (
    <details className="mt-2 text-[13px]">
      <summary className="cursor-pointer font-semibold text-ui-accent">
        {en ? 'Example Word or Excel Table' : 'Örnek Word veya Excel Tablosu'}
        {onChange && (en ? ' · Match Columns' : ' · Sütunları Eşleştir')}
        {maps && (en ? ' (manual)' : ' (elle)')}
      </summary>
      <div className="my-2 overflow-auto">
        <table className="w-full text-left text-xs">
          <caption className="pb-1 text-left">
            {en ? 'One test with two steps' : 'Bir test ve iki adım'}
          </caption>
          <thead>
            <tr>
              {sample[0].map((s) => (
                <th key={s} scope="col" className="border border-ui-line p-1.5">
                  {s}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sample.slice(1).map((row) => (
              <tr key={row[1]}>
                {row.map((s) => (
                  <td key={s} className="border border-ui-line p-1.5">
                    {s}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        {en
          ? 'Use the same test ID on each step. Include the title, purpose and preconditions where available. Check the fields in the preview before saving.'
          : 'Aynı testin her adımında aynı kimliği kullanın. Varsa test adı, amaç ve önkoşulları ekleyin. Kaydetmeden önce önizlemedeki alanları kontrol edin.'}
      </p>
      {onChange ? (
        <>
          <p className="my-2 text-ui-text-2">
            {en
              ? 'Enter only the column headings that differ in your file. Empty fields are matched automatically.'
              : 'Yalnızca dosyanızda farklı olan sütunların başlıklarını yazın. Boş bıraktığınız alanlar otomatik eşleştirilir.'}
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {fields.map(([key, tr, label]) => (
              <label key={key}>
                {en ? label : tr}
                <input
                  className="input w-full"
                  value={values[key] || ''}
                  maxLength={200}
                  placeholder={en ? 'Automatic' : 'Otomatik'}
                  onChange={(e) => onChange({ ...values, [key]: e.target.value })}
                />
              </label>
            ))}
          </div>
          {conflict && (
            <p className="text-ui-warn" role="alert">
              {en
                ? 'Use a different, valid heading for each field.'
                : 'Her alana farklı, geçerli bir sütun başlığı yazın.'}
            </p>
          )}
          {maps && (
            <button type="button" className="mt-2 underline" onClick={() => onChange({})}>
              {en ? 'Use automatic matching' : 'Otomatik eşleştirmeye dön'}
            </button>
          )}
        </>
      ) : (
        <p className="mt-1">
          {en
            ? 'Different headings? Choose Match Columns on the next screen.'
            : 'Başlıklar farklıysa sonraki ekranda Sütunları Eşleştir bölümünü açın.'}
        </p>
      )}
    </details>
  )
}
