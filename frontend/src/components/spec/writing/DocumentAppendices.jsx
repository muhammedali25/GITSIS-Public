import { useLang } from '../../../context/LanguageContext.jsx'
import { SPEC_BOX } from '../WritingLayout.jsx'

// The map stores an appendix as source and its main document as target.
export function appendixHeading(nodes) {
  return nodes?.find(
    (n) =>
      n.kind === 'heading' &&
      /^(?:\d+(?:\.\d+)*\.?\s+)?(?:ekler|ekler ve doküman atıfları|appendices|annexes|attachments|appendices and document references)$/iu.test(
        n.heading?.trim(),
      ),
  )?.id
}

export default function DocumentAppendices({ rows, standalone, onOpen }) {
  const { t } = useLang()
  const items = rows?.filter((row) =>
    row.relations?.some(({ kind, outgoing }) => kind === 'appendix' && outgoing === false),
  )
  if (!items?.length) return null
  const title = t('spec.s.appendices')
  return (
    <section
      aria-label={title}
      className={onOpen ? SPEC_BOX : 'spec-column mx-auto my-3 max-w-[880px] text-sm'}
    >
      {standalone && <h2 className="mb-2 text-base font-semibold">{title}</h2>}
      <ol className="space-y-1">
        {items.map((item, i) => {
          const text = [item.documentNumber || item.code, item.title, item.versionLabel]
            .filter(Boolean)
            .join(' · ')
          return (
            <li key={item.id} className="flex items-baseline gap-3 py-1 [break-inside:avoid]">
              <span className="shrink-0 font-medium">
                {t('spec.s.appendix')} {i + 1}
              </span>
              {onOpen ? (
                <button
                  type="button"
                  onClick={() => onOpen(item.id)}
                  className="ui-focus text-left text-ui-accent-soft-fg [overflow-wrap:anywhere] hover:underline"
                >
                  {text}
                </button>
              ) : (
                <span className="[overflow-wrap:anywhere]">{text}</span>
              )}
            </li>
          )
        })}
      </ol>
    </section>
  )
}
