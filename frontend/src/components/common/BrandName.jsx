// Uygulama adı ve altında, adla aynı çizgide başlayan sürüm numarası (tek yerden yönetilir).
import { useLang } from '../../context/LanguageContext.jsx'
import { APP_VERSION } from '../../utils/appVersion.js'

export default function BrandName({ as: Tag = 'span', className = 'inline-flex', nameClassName }) {
  const { t } = useLang()
  return (
    <div className={`min-w-0 flex-col leading-tight ${className}`}>
      <Tag className={nameClassName}>{t('app.name')}</Tag>
      <span
        data-testid="app-version"
        className="self-start text-xs font-medium tabular-nums text-ui-text-3"
      >
        v{APP_VERSION}
      </span>
    </div>
  )
}
