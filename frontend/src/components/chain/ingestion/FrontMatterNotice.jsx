import { useLang } from '../../../context/LanguageContext.jsx'

const names = {
  body: ['Ana içerik', 'Main content'],
  title: ['Doküman adı', 'Document title'],
  cover: ['Kapak', 'Cover'],
  approval: ['Onay', 'Approval'],
  revision: ['Revizyon', 'Revisions'],
  index: ['İçindekiler ve listeler', 'Contents and lists'],
  header: ['Üst ve alt bilgi', 'Headers and footers'],
  uncertain: ['İncelenecek', 'Needs review'],
}

function nameOf(kind, en) {
  return (names[kind] || names.uncertain)[en ? 1 : 0]
}

export function FrontKind({ kind }) {
  const { lang } = useLang()
  return (
    <span className="mb-1 inline-flex rounded bg-ui-surface-3 px-2 text-xs font-semibold text-ui-warn">
      {nameOf(kind, lang === 'en')}
    </span>
  )
}

export default function FrontMatterNotice({
  report,
  rows = [],
  selected,
  toggle,
  disabled,
  onlyBody,
}) {
  const { lang } = useLang()
  const en = lang === 'en'
  const counts = report?.counts || {}
  const groups = new Map()
  for (const row of rows) {
    const kind = row.frontKind || 'body'
    if (!groups.has(kind)) groups.set(kind, [])
    groups.get(kind).push(row)
  }
  if (!Object.values(counts).some(Boolean) && !rows.some((row) => row.frontKind)) return null
  const reviewCount = counts.uncertain || groups.get('uncertain')?.length
  return (
    <section
      aria-label={en ? 'Source sections' : 'Kaynak bölümleri'}
      className="mx-4 my-2 rounded-lg border border-ui-line bg-ui-surface-2 px-3 py-2 text-xs text-ui-text-2"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <strong className="text-ui-text">{en ? 'Source sections' : 'Kaynak bölümleri'}</strong>
        {toggle && groups.has('body') && (
          <button
            type="button"
            onClick={onlyBody}
            disabled={disabled}
            className="ui-focus rounded-md border border-ui-line bg-ui-surface px-2 py-1 font-semibold text-ui-accent"
          >
            {en ? 'Select body only' : 'Yalnızca ana içeriği seç'}
          </button>
        )}
        {Object.keys(names).map((kind) => {
          const items = groups.get(kind)
          if (!items?.length || !toggle)
            return counts[kind] ? (
              <span key={kind}>
                {nameOf(kind, en)} · {counts[kind]}
              </span>
            ) : null
          const n = items.filter((row) => selected.has(row.id)).length
          return (
            <label key={kind} className="inline-flex min-h-7 cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={n === items.length}
                ref={(el) => {
                  if (el) el.indeterminate = n > 0 && n < items.length
                }}
                onChange={() => toggle(items)}
                disabled={disabled}
                className="ui-focus h-3.5 w-3.5"
                aria-label={nameOf(kind, en)}
              />
              {nameOf(kind, en)} · {n}/{items.length}
            </label>
          )
        })}
      </div>
      {reviewCount > 0 && (
        <p role="status" className="mt-1 text-ui-warn">
          {en
            ? 'Check unclassified content individually before continuing.'
            : 'Belirsiz içeriği ilerlemeden önce tek tek kontrol edin.'}
        </p>
      )}
      <details className="mt-1">
        <summary className="w-fit cursor-pointer font-medium text-ui-accent">
          {en ? 'How are sections handled?' : 'Bölümler nasıl aktarılır?'}
        </summary>
        <p className="mt-1">
          {en
            ? 'Cover fields are suggestions. Source approvals and revisions do not create approval or history records. Generated lists and page headers stay out of the main selection.'
            : 'Kapak bilgileri öneri olarak sunulur. Kaynaktaki onay ve revizyonlar süreç kaydı oluşturmaz. Otomatik listeler ve sayfa antetleri ana seçime girmez.'}
        </p>
        {toggle && (
          <p>
            {en
              ? 'The checkboxes select filtered rows for bulk actions. Change a row’s decision to include or omit it.'
              : 'Kutular, süzgece uyan satırları toplu işlem için seçer. Aktarılacak içeriği satırdaki kararla değiştirebilirsiniz.'}
          </p>
        )}
      </details>
    </section>
  )
}
