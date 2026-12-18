// ============================================================================
//  NoReadAccess.jsx  —  Okuma izni olmayan sayfa icin bos durum.
//  Menude gizlenen sayfaya dogrudan URL ile gelinirse gosterilir.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'

export default function NoReadAccess() {
  const { t } = useLang()
  return (
    <div
      data-testid="no-read-access"
      className="card flex flex-col items-center justify-center gap-2 py-16 text-center"
    >
      <p className="text-base font-semibold text-slate-600 dark:text-slate-300">
        {t('access.noRead')}
      </p>
    </div>
  )
}
