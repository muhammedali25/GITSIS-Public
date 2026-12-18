import HeadingHelp from '../../../components/common/HeadingHelp.jsx'
// ============================================================================
//  dmShared.jsx — "Veri modeli" sekmesinin ortak parçaları: hata metni, kullanım özeti, renk/ad yardımcıları.
//  Metinler i18n/modelKeys.js (dm.*). Sunucu kodları: 10-veri-modeli-api-sozlesmesi.md §5.
// ============================================================================
import { COLOR_STYLES, COLOR_HEX } from '../../../utils/dataModel.js'
import { typeLabel } from '../../../utils/valueLabels.js'

/** Hata -> kullanıcı dilinde metin (kod -> dm.err.<kod>; yoksa sunucu metni). */
export function errText(err, t) {
  const code = err?.code
  if (code) {
    const k = `dm.err.${code}`
    const m = t(k)
    if (m !== k) return m
  }
  return err?.serverMessage || err?.message || t('dm.err.generic')
}

/** TYPE_IN_USE.usage / RULE_IN_USE.violations sayılarını okunur cümleye çevirir. */
export function usageSentence(usage, t) {
  if (!usage) return ''
  const parts = []
  const add = (n, key) => {
    if (n > 0) parts.push(t(key, { n }))
  }
  add(usage.requirements, 'dm.usage.requirements')
  add(usage.testCases, 'dm.usage.testCases')
  add(usage.trashed, 'dm.usage.trashed')
  add(usage.links, 'dm.usage.links')
  add(usage.rules, 'dm.usage.rules')
  add(usage.documentTypes, 'dm.usage.documentTypes')
  if (usage.hiddenUsage) parts.push(t('dm.usage.hidden'))
  return parts.join(', ')
}

/**
 * Madde tipinin görünen adı: uygulamanın geri kalanıyla AYNI (valueLabels: yerleşik tipte yerel çeviri,
 * özel/yeniden adlandırılmış tipte model adı); sözlük terimi model adıyla.
 */
export function typeName(model, key, lang, t) {
  if (key === 'glossary') return model.nameOf(key, lang) || key
  return t ? typeLabel(key, t) : model.nameOf(key, lang) || key
}

export function ColorDot({ color, className = '' }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${className}`}
      style={{ backgroundColor: COLOR_HEX[color] || COLOR_HEX.slate }}
    />
  )
}

/** Tip rozeti (rengi modelden). */
export function TypeChip({ color, children }) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${COLOR_STYLES[color] || COLOR_STYLES.slate}`}
    >
      {children}
    </span>
  )
}

export function SectionCard({ id, title, desc, action, children }) {
  return (
    <section
      data-testid={`dm-${id}`}
      aria-labelledby={`dm-${id}-h`}
      className="rounded-lg border border-ui-line bg-ui-surface p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <HeadingHelp title={title} help={desc}>
            <h2 id={`dm-${id}-h`} className="text-sm font-bold text-ui-text">
              {title}
            </h2>
          </HeadingHelp>
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

export const TH =
  'whitespace-nowrap border-b border-ui-line px-2 py-1.5 text-left text-xs font-bold uppercase tracking-wide text-ui-text-3'
export const TD = 'border-b border-ui-line px-2 py-1.5 align-middle text-[13px] text-ui-text'

/** Anahtar biçimi (sunucuyla aynı): küçük harf ile başlar, küçük harf/rakam/tire, 2-48 karakter. */
export const KEY_RE = /^[a-z][a-z0-9-]{1,47}$/
export const PREFIX_RE = /^[A-ZÇĞİÖŞÜ0-9][A-ZÇĞİÖŞÜ0-9-]{0,11}$/
/** Ad -> önerilen anahtar (Türkçe karakterler sadeleştirilir). */
export function slugKey(name) {
  return String(name || '')
    .toLocaleLowerCase('tr')
    .replace(/ç/g, 'c')
    .replace(/ğ/g, 'g')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ş/g, 's')
    .replace(/ü/g, 'u')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
}
