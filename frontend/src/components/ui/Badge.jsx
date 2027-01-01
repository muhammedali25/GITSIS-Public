// ============================================================================
//  Badge.jsx — Rozet. <Badge tone glyph>metin</Badge> ya da sözlükten:
//  <VocabBadge family="verification" value="verified" /> (badgeVocab.js).
// ============================================================================
import { useLangOptional } from '../../context/LanguageContext.jsx'
import { TONE_CLASS, vocabEntry } from './badgeVocab.js'

export function Badge({ tone = 'neutral', glyph = '', title, className = '', children, ...rest }) {
  return (
    <span
      title={title}
      {...rest}
      className={`gx-badge inline-flex h-5 items-center gap-1 whitespace-nowrap rounded px-1.5 text-[11px] font-semibold leading-none ${TONE_CLASS[tone] || TONE_CLASS.neutral} ${className}`}
    >
      {glyph && (
        <span aria-hidden="true" data-glyph="" className="text-[10px]">
          {glyph}
        </span>
      )}
      {children}
    </span>
  )
}

// Sayaç ve sınıf aileleri (öncelik, gizlilik, seviye) durum bildirmez.
const STATUS_FAMILIES = ['verification', 'testResult', 'lifecycle', 'trace']

export function VocabBadge({ family, value, label = null, title, className = '', ...rest }) {
  const lang = useLangOptional()
  const e = vocabEntry(family, value, lang?.t)
  return (
    <Badge
      tone={e.tone}
      glyph={e.glyph}
      title={title}
      data-family={family}
      data-value={value}
      data-durum={STATUS_FAMILIES.includes(family) ? '' : undefined}
      className={className}
      {...rest}
    >
      {label ?? e.label}
    </Badge>
  )
}

export default Badge
