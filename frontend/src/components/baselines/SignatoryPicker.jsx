// ============================================================================
//  SignatoryPicker.jsx — İmza anlamı başına üye seçici. Her anlam (Hazırlayan / Kontrol eden /
//  Onaylayan ...) için bir üye açılır listesi ve seçilenlerin kaldırılabilir listesi. Değer:
//  [{ userId, meaning }]. `existing` (zaten atanmış) çiftler seçilemez.
// ============================================================================
import Mark from '../common/Mark.jsx'
import { useId } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Select } from '../ui/index.js'

export const memberLabel = (m) => m?.name || m?.username || m?.id || ''

export default function SignatoryPicker({ roles, members, value, onChange, existing = [] }) {
  const { t, lang } = useLang()
  const uid = useId()
  const has = (userId, meaning) =>
    value.some((v) => v.userId === userId && v.meaning === meaning) ||
    existing.some((v) => v.userId === userId && v.meaning === meaning)
  const nameOf = (id) => memberLabel(members.find((m) => m.id === id)) || id
  const roleLabel = (r) => (lang === 'en' ? r.labelEn || r.label : r.label || r.labelEn)
  return (
    <div className="space-y-2" data-testid="signatory-picker">
      {roles.map((r) => {
        const mine = value.filter((v) => v.meaning === r.key)
        const id = `${uid}-${r.key}`
        return (
          <div
            key={r.key}
            data-testid={`signatory-role-${r.key}`}
            className="grid items-start gap-2 sm:grid-cols-[170px_1fr]"
          >
            <label htmlFor={id} className="pt-1.5 text-xs font-semibold text-ui-text-2">
              {roleLabel(r)}
              {r.required && (
                <span className="ml-1 font-normal text-ui-text-3">({t('bl.role.required')})</span>
              )}
            </label>
            <div className="min-w-0">
              <Select
                id={id}
                value=""
                onChange={(e) => {
                  const userId = e.target.value
                  if (userId) onChange([...value, { userId, meaning: r.key }])
                }}
                data-testid={`signatory-add-${r.key}`}
                aria-label={t('bl.take.addSignatory', { role: roleLabel(r) })}
              >
                <option value="">{t('bl.take.pickMember')}</option>
                {members
                  .filter((m) => !has(m.id, r.key))
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {memberLabel(m)}
                    </option>
                  ))}
              </Select>
              {mine.length > 0 && (
                <ul className="mt-1 flex flex-wrap gap-1.5">
                  {mine.map((v) => (
                    <li
                      key={v.userId}
                      className="inline-flex items-center gap-1 rounded-full bg-ui-surface-3 px-2 py-0.5 text-xs"
                    >
                      {nameOf(v.userId)}
                      <button
                        type="button"
                        className="min-w-6 ui-focus rounded px-0.5 text-ui-text-3 hover:text-ui-err"
                        aria-label={t('bl.take.removeSignatory', { name: nameOf(v.userId) })}
                        onClick={() =>
                          onChange(
                            value.filter(
                              (x) => !(x.userId === v.userId && x.meaning === v.meaning),
                            ),
                          )
                        }
                      >
                        <Mark>×</Mark>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
