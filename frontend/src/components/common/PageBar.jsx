// ============================================================================
//  PageBar.jsx — Sayfanın ilk satırı: solda başlık (açıklaması "i" düğmesinin arkasında), sağda
//  sayfanın kendi işleri. Kenar boşluğunu kabuk verir; başlık her sayfada aynı yerde başlar.
//    <PageBar title={t('…')} help={t('…')}>
//      <div className="ml-auto flex items-center gap-2"> …düğmeler… </div>
//    </PageBar>
// ============================================================================
import HeadingHelp from './HeadingHelp.jsx'

export default function PageBar({ title, help = null, as: Heading = 'h1', children = null }) {
  return (
    <div className="gx-page-bar">
      <HeadingHelp title={title} help={help}>
        <Heading className="text-base font-bold tracking-tight text-ui-text">{title}</Heading>
      </HeadingHelp>
      {children}
    </div>
  )
}
