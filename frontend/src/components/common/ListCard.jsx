// ============================================================================
//  ListCard.jsx — Başlıklı liste kartı: üst şeritte başlık (solda, yanında `count`) ve araçlar
//  (sağda), altında çizgiyle ayrılan satırlar. `lead` tümünü seçen kutudur; başlık satırlardaki yazıyla aynı düşey
//  çizgide başlar.
//    <ListCard id="out-documents" title={t('…')} help={t('…')} tools={…}><ul>…</ul></ListCard>
// ============================================================================
import HeadingHelp from './HeadingHelp.jsx'
import { LIST_HEAD } from './pageClasses.js'

export default function ListCard({
  id,
  title,
  help = null,
  as: Heading = 'h2',
  lead = null,
  count = null,
  tools = null,
  className = '',
  children,
  ...rest
}) {
  return (
    <section aria-labelledby={id} className={`card overflow-hidden ${className}`} {...rest}>
      <div className={LIST_HEAD}>
        {lead}
        <HeadingHelp title={title} help={help}>
          <Heading id={id} className="text-sm font-bold text-ui-text">
            {title}
          </Heading>
        </HeadingHelp>
        {count != null && <span className="text-[13px] text-ui-text-2">{count}</span>}
        {tools && <div className="ml-auto flex items-center gap-2">{tools}</div>}
      </div>
      {children}
    </section>
  )
}
