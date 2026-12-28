// ============================================================================
//  FormCard.jsx — Başlıklı form kartı: başlık solda, varsa tek işi (`action`) aynı satırın sağında,
//  altında alanlar. Dört yanda 16 px iç boşluk; `help` başlığın yanındaki ⓘ düğmesindedir.
//    <FormCard id="acc-email" title={t('…')} help={t('…')} action={<Button …/>}>…</FormCard>
// ============================================================================
import HeadingHelp from './HeadingHelp.jsx'

export default function FormCard({
  id,
  title,
  help = null,
  intro = null,
  action = null,
  as: Heading = 'h2',
  className = '',
  children = null,
  ...rest
}) {
  return (
    <section
      aria-labelledby={id}
      className={`card flex min-w-0 flex-col gap-3 p-4 ${className}`}
      {...rest}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        {/* Yardım düğmesi 28 px'tir; başlık, yardımı olmayan komşu kartınkiyle aynı çizgide kalır. */}
        <div className={`min-w-0 flex-1 basis-60 ${help ? '-my-1' : ''}`}>
          <HeadingHelp title={title} help={help}>
            <Heading id={id} className="text-sm font-bold text-ui-text">
              {title}
            </Heading>
          </HeadingHelp>
          {intro && <p className="mt-1 text-[13px] text-ui-text-3">{intro}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}
