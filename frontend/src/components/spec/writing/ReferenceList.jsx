import { useLang } from '../../../context/LanguageContext.jsx'
import { relationDirection, relationLabel } from '../../../utils/documentRelations.js'
import { SPEC_BOX } from '../WritingLayout.jsx'

export function referenceHeading(doc, nodes) {
  if (!doc?.linkedReferences) return null
  if (doc.purposeKey)
    return doc.purposeGuide?.find((s) => s.nodeId && s.auto === 'references')?.nodeId ?? null
  const headings = (nodes || []).filter(
    (n) =>
      n.kind === 'heading' &&
      /^(?:referanslar|ilgili dokümanlar|references|referenced documents)$/iu.test(
        n.heading?.trim(),
      ),
  )
  return headings.length === 1 ? headings[0].id : null
}

/** Bağlı dokümanın kodu ya da adı. Açılabiliyorsa düğmedir. */
function Open({ row, onOpen, className = 'text-ui-accent-soft-fg', children }) {
  if (!onOpen || !children) return children || null
  return (
    <button
      type="button"
      className={`ui-focus rounded text-left hover:underline ${className}`}
      onClick={() => onOpen(row.id)}
    >
      {children}
    </button>
  )
}

/** `framed`: doküman sayfasındaki kutu. Çıktıda ve pencerede tablo çerçevesiz ve ortalı durur. */
export default function ReferenceList({ rows, onOpen, onManage, framed = false }) {
  const { lang, t } = useLang()
  if (!rows || (!rows.length && !onManage)) return null
  const title = t('spec.s.linkedDocuments')
  const cell = framed ? 'py-1.5 pr-2 leading-6 last:pr-0 sm:pr-4' : 'p-2'
  const manage = onManage && (
    <button
      type="button"
      className={`ui-focus rounded font-medium text-ui-accent-soft-fg hover:underline ${framed ? 'text-[13px]' : 'py-2'}`}
      onClick={onManage}
    >
      {t('spec.s.reviewStandardsAndReferences')}
    </button>
  )
  return (
    <section
      className={framed ? SPEC_BOX : 'spec-column mx-auto my-3 max-w-[880px] text-sm'}
      aria-label={title}
    >
      {framed && (
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-x-4">
          <h2 className="font-semibold">{title}</h2>
          {manage}
        </div>
      )}
      {rows.length > 0 && (
        <table className="w-full table-fixed border-collapse text-left [overflow-wrap:anywhere]">
          <caption className={framed ? 'sr-only' : 'pb-1 text-left font-semibold'}>{title}</caption>
          <thead>
            <tr
              className={`border-b border-ui-line text-xs text-ui-text-2 ${framed ? '[&>th]:font-medium' : ''}`}
            >
              <th scope="col" className={`${framed ? 'w-16 sm:w-[18%]' : 'w-1/5'} ${cell}`}>
                {t('spec.s.code')}
              </th>
              <th scope="col" className={cell}>
                {t('spec.s.documentName')}
              </th>
              <th scope="col" className={`${framed ? 'w-[27%] sm:w-[30%]' : 'w-[30%]'} ${cell}`}>
                {t('spec.s.relationAndDirection')}
              </th>
              <th
                scope="col"
                className={`${cell} ${framed ? 'w-14 text-right sm:w-16' : 'w-16 sm:w-[15%]'}`}
              >
                {t('spec.s.version')}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.id}
                className={`border-b border-ui-line ${framed ? 'align-top last:border-b-0' : ''}`}
              >
                <td className={`${cell} font-mono ${framed ? 'text-[13px]' : ''}`}>
                  <Open row={row} onOpen={onOpen}>
                    {row.code}
                  </Open>
                </td>
                <td className={cell}>
                  <Open row={row} onOpen={onOpen} className={framed ? 'text-ui-text' : undefined}>
                    {row.title}
                  </Open>
                </td>
                <td className={`space-y-1 ${cell}`}>
                  {row.relations?.length
                    ? row.relations.map((link) => (
                        <div key={link.kind + ':' + link.outgoing}>
                          <span className={framed ? undefined : 'font-medium'}>
                            {relationLabel(t, link)}
                          </span>
                          {framed && <span className="text-ui-text-3 max-sm:hidden"> · </span>}
                          <span
                            className={
                              framed
                                ? 'text-ui-text-2 max-sm:block'
                                : 'block text-xs text-ui-text-2'
                            }
                          >
                            {relationDirection(link.kind, link.outgoing, lang)}
                          </span>
                        </div>
                      ))
                    : '—'}
                </td>
                <td
                  className={`${cell} ${framed ? 'whitespace-nowrap text-right tabular-nums' : ''}`}
                >
                  {row.versionLabel || '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!framed && manage}
    </section>
  )
}
