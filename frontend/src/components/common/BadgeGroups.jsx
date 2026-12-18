// ============================================================================
//  BadgeGroups.jsx — Durum rozetlerini iki ETİKETLİ gruba ayırır (Y-5):
//    <BadgeGroup group="lifecycle">…</BadgeGroup>   Yaşam döngüsü (onay durumu + onay kilidi)
//    <BadgeGroup group="verification">…</BadgeGroup> Doğrulama · iz (sonuç + işaretler)
//  <StatusBadgeGroups lifecycle={…} verification={…}/> iki grubu SABİT sırada çizer; boş grup
//  hiç çizilmez. Grup başlığı küçük harfli bir etiket + ekran okuyucu için role="group".
//  Renk tek başına anlam taşımaz: her rozetin kendi simgesi var, grup ise ayrı çerçeve ve etiket.
// ============================================================================
import { Children } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'

const hasContent = (children) =>
  Children.toArray(children).filter((c) => c !== false && c !== null && c !== undefined).length > 0

export function BadgeGroup({ group, children, compact = false }) {
  const { t } = useLang()
  if (!hasContent(children)) return null
  const label = t(`badge.group.${group}`)
  return (
    <span
      role="group"
      aria-label={label}
      title={t(`badge.group.${group}.hint`)}
      data-badge-group={group}
      className="inline-flex items-center gap-1 rounded-md border border-ui-line bg-ui-surface-2 py-px pl-1.5 pr-0.5"
    >
      {!compact && (
        <span
          aria-hidden="true"
          className="whitespace-nowrap text-[9px] font-bold uppercase tracking-wide text-ui-text-3"
        >
          {label}
        </span>
      )}
      {children}
    </span>
  )
}

// `approval` (5b): oy birliği onayı + onay kilidi AYRI üçüncü grup — yaşam döngüsü durumu ayrıdır.
// Verilmezse (yaşam döngüsü yüklenmedi / eski çağıran) onay rozeti `lifecycle` içinde kalır.
export default function StatusBadgeGroups({
  lifecycle = null,
  approval = null,
  verification = null,
  compact,
}) {
  return (
    <>
      <BadgeGroup group="lifecycle" compact={compact}>
        {lifecycle}
      </BadgeGroup>
      <BadgeGroup group="approval" compact={compact}>
        {approval}
      </BadgeGroup>
      <BadgeGroup group="verification" compact={compact}>
        {verification}
      </BadgeGroup>
    </>
  )
}
