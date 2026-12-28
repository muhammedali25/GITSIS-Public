// ============================================================================
//  DynamicAttributeFields.jsx  —  Projenin tanimladigi TUM oznitelikler
//  (Priority dahil — artik o da sabit degil, sadece varsayilan olarak
//  gelen, silinebilir bir oznitelik tanimidir) icin otomatik form alanlari
//  uretir. Requirement/TestCase formlarinda tek, birlesik oznitelik blogu
//  olarak gosterilir.
//  dataType -> input eslemesi: select -> <select>, boolean -> checkbox,
//  number -> number input, date -> date input, text -> metin input.
// ============================================================================
import { useId } from 'react'
import MultiSelect from './MultiSelect.jsx'
import { labelLang } from '../../utils/lang.js'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'

export default function DynamicAttributeFields({ entityType, values, onChange, renderText }) {
  const { attributeDefs } = useApp()
  const { t, lang } = useLang()
  const uid = useId()

  const defs = (attributeDefs || [])
    .filter((d) => d.entityType === entityType || d.entityType === 'both')
    .slice()
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  if (defs.length === 0) return null

  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
      {defs.map((d) => {
        const val = values?.[d.key] ?? ''
        const fid = `${uid}-${d.id}`
        const multi = d.dataType === 'select' && d.multiple
        const customText = d.dataType === 'text' && renderText?.(d, fid, val)
        return (
          <div key={d.id} className={customText ? 'col-span-full min-w-0' : undefined}>
            <label
              className="label"
              id={`${fid}-label`}
              htmlFor={multi ? undefined : fid}
              lang={labelLang(d.label, lang)}
            >
              {d.label}
              {d.required ? ' *' : ''}
            </label>
            {customText ? (
              customText
            ) : d.dataType === 'select' && d.multiple ? (
              <MultiSelect
                emptyLabel={t('multi.choose')}
                label={d.label}
                value={val}
                onChange={(next) => onChange(d.key, next)}
                options={d.options || []}
              />
            ) : d.dataType === 'select' ? (
              <select
                id={fid}
                className="input"
                value={val}
                onChange={(e) => onChange(d.key, e.target.value)}
              >
                <option value="">—</option>
                {(d.options || []).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : d.dataType === 'boolean' ? (
              <div className="flex h-[42px] items-center">
                <label className="ui-check-hit">
                  <input
                    id={fid}
                    type="checkbox"
                    checked={Boolean(val)}
                    onChange={(e) => onChange(d.key, e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                </label>
              </div>
            ) : d.dataType === 'number' ? (
              <input
                id={fid}
                type="number"
                className="input"
                value={val}
                onChange={(e) => onChange(d.key, e.target.value)}
              />
            ) : d.dataType === 'date' ? (
              <input
                id={fid}
                type="date"
                className="input"
                value={val ? String(val).slice(0, 10) : ''}
                onChange={(e) => onChange(d.key, e.target.value)}
              />
            ) : (
              <input
                id={fid}
                type="text"
                className="input"
                value={val}
                onChange={(e) => onChange(d.key, e.target.value)}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}

// Verilen oznitelik tanimlari icin varsayilan degerlerden olusan bir baslangic
// nesnesi uretir (yeni kayit formu acildiginda kullanilir).
export function defaultAttributeValues(attributeDefs, entityType) {
  const out = {}
  for (const d of attributeDefs) {
    if (d.entityType !== entityType && d.entityType !== 'both') continue
    if (d.defaultValue != null) {
      if (d.multiple) {
        try {
          const value = JSON.parse(d.defaultValue)
          out[d.key] = Array.isArray(value) ? value : [String(value)]
        } catch {
          out[d.key] = [d.defaultValue]
        }
      } else out[d.key] = d.defaultValue
    }
  }
  return out
}
