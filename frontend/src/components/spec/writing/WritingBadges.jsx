// ============================================================================
//  WritingBadges.jsx — Yerinde düzenlemede bloğun yanındaki küçük durum rozetleri:
//    * "Atlanır: <neden>"  — onay kilidi, başkasının düzenleme kilidi, yaşam döngüsü kilidi / yazma rolü
//    * "Kaydedildi"       — kayıttan hemen sonra kısa süre
//  Durum yalnız renkle anlatılmaz: simge + metin vardır.
// ============================================================================
import { useLang } from '../../../context/LanguageContext.jsx'
import { Badge } from '../../ui/index.js'

export default function WritingBadges({ state }) {
  const { t } = useLang()
  if (!state) return null
  return (
    <>
      {state.skip && (
        <Badge
          tone="warn"
          glyph="⤼"
          title={state.skip.text}
          data-testid="writing-skip-badge"
          data-code={state.skip.code}
        >
          {t('wr.badge.skip')}: {state.skip.text}
        </Badge>
      )}
      {state.saved && (
        <Badge tone="ok" glyph="✓" data-testid="writing-saved-badge" role="status">
          {t('wr.saved')}
        </Badge>
      )}
    </>
  )
}
