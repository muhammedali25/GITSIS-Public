// ============================================================================
//  ArchivedProjectBanner.jsx — Madde 42: arşivdeki proje içinde sakin bir şerit.
//  Proje salt okunurdur; değişiklik denemeleri sunucuda 409 PROJECT_ARCHIVED alır.
//  Arşivden çıkarma proje seçme ekranından (Proje Yürütücüsü) ya da yönetim
//  konsolundan (admin) yapılır.
// ============================================================================
import { useLang } from '../context/LanguageContext.jsx'
import { formatDateTime } from '../utils/format.js'
import { IconLock } from '../components/common/Icons.jsx'
import '../styles/admin-plus.css'

export default function ArchivedProjectBanner({ project }) {
  const { t } = useLang()
  if (!project?.archivedAt) return null
  return (
    <div className="ap-archive-banner" role="status" data-testid="archived-banner">
      <IconLock size={15} aria-hidden="true" />
      <span>
        {t('adp.archive.banner', { at: formatDateTime(project.archivedAt) })}
        {project.archiveReason
          ? ` ${t('adp.archive.bannerReason', { reason: project.archiveReason })}`
          : ''}
      </span>
    </div>
  )
}
