// ============================================================================
//  ExternalStatusCell.jsx — "Dış durum" sütunu hücresi (18 §11): dış durum adı (düz metin); bağ kuyruktayken
//  "kuyrukta", hata / dış kayıt yokken uyarı. Durum yalnız renkle anlatılmaz: simge + metin birlikte.
//  `cell` = utils/integrationUtils.js pickExternalCell çıktısı.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge } from '../ui/Badge.jsx'

export default function ExternalStatusCell({ cell }) {
  const { t } = useLang()
  if (!cell) return <span className="text-ui-text-3">—</span>
  const label =
    cell.kind === 'status' ? cell.text || t('int.col.noStatus') : t(`int.link.state.${cell.key}`)
  return (
    <Badge
      tone={cell.kind === 'status' ? 'neutral' : cell.tone}
      glyph={cell.kind === 'status' ? '↗' : cell.icon}
      title={t(`int.link.state.${cell.key}`)}
      data-testid="external-status-cell"
      data-kind={cell.kind}
    >
      {label}
    </Badge>
  )
}
