// ============================================================================
//  NoReadAccess.jsx  —  Okuma izni olmayan sayfa icin bos durum.
//  Menude gizlenen sayfaya dogrudan URL ile gelinirse gosterilir.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import EmptyState from '../ui/EmptyState.jsx'
import { IconLock } from './Icons.jsx'

export default function NoReadAccess() {
  const { t } = useLang()
  return (
    <div data-testid="no-read-access" className="card">
      <EmptyState
        icon={<IconLock size={32} />}
        title={t('access.noReadTitle')}
        hint={t('access.noRead')}
      />
    </div>
  )
}
