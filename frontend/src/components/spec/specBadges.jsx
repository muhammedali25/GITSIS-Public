// ============================================================================
//  specBadges.jsx — Şartname görünümünün küçük rozetleri.
//  İKİ KİLİT AYRI GÖSTERİLİR (karıştırılmamalı):
//    * ONAY kilidi  : "Onaylı ve kilitli" — kayıt onaylandı, değişiklik yetki ister. Ayrı
//                      rozet değil, durum rozetindeki (ItemStatusBadge) asma kilit simgesidir.
//    * DÜZENLEME kilidi: "<ad> düzenliyor" — biri şu an yazıyor, bitince kendiliğinden
//                      açılır (kalem simgesi, mor ton, süre bilgisi).
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge } from '../ui/index.js'
import LivePeople from './LivePeople.jsx'
import {
  canonicalPlannedMethods,
  plannedMethodCodes,
  plannedMethodNames,
  plannedMethodsLabel,
} from '../../utils/plannedMethods.js'

export function EditLockBadge({ lock, mine = false }) {
  return lock ? <LivePeople kind="item" lock={lock} mine={mine} /> : null
}

/** Planlanan doğrulama yöntemi çipi: bir ya da birkaç yöntem (dile göre kod + ad; "T, G  Test, Gösterim"). */
export function PlannedMethodChip({ method, label, compact = false }) {
  const { t, lang } = useLang()
  if (!method) return null
  const codes = plannedMethodCodes(method, lang) || String(method)
  const names = label || plannedMethodNames(method, lang) || String(method)
  return (
    <span
      data-testid="planned-method-chip"
      data-value={canonicalPlannedMethods(method) || String(method)}
      title={`${t('spec.method.label')}: ${plannedMethodsLabel(method, lang) || names}`}
      className="inline-flex min-h-5 items-center gap-1 rounded border border-ui-field/60 px-1.5 text-[11px] font-semibold text-ui-text-2"
    >
      <span className="font-mono text-ui-accent-soft-fg">{codes}</span>
      {!compact && <span>{names}</span>}
    </span>
  )
}

const STATUS_TONE = {
  draft: ['neutral', '○'],
  in_review: ['info', '◐'],
  approved: ['ok', '✓'],
  obsolete: ['err', '✕'],
}

/** Belge durumu: nokta/simge + metin (renk tek başına değil). */
export function DocStatusBadge({ status }) {
  const { t } = useLang()
  const [tone, glyph] = STATUS_TONE[status] || STATUS_TONE.draft
  return (
    <Badge tone={tone} glyph={glyph} data-testid="doc-status" data-status={status}>
      {t(`spec.status.${status}`)}
    </Badge>
  )
}
