// ============================================================================
//  RolePicker.jsx — Kişinin rollerini onay kutularıyla seçme (yönetim konsolu).
//    * Roller başlıklarına göre gruplanır, üstte tek arama kutusu vardır. Aramada
//      görünmeyen seçim korunur; seçilen roller arama kutusunun altında yazar.
//    * `admin` tek başınadır: seçilince diğer seçimler kalkar ve kapanır.
//    * Eski ya da devre dışı rol yalnız kişi onu zaten taşıyorsa görünür.
//    * `carried` rol kişiye projesinden gelmiştir ve yeni proje açtırmaz; bu yetki
//      satırdaki düğmeyle ayrıca verilir (`grants`).
// ============================================================================
import { useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { groupRoles, roleDescription, roleDisplayName } from '../../utils/roles.js'
import { foldLoose } from '../../utils/search.js'
import { SearchInput } from '../ui/index.js'

const ADMIN = 'admin'
const MANAGER = 'yonetici'
// Yönetim rolleri uzun listenin sonunda kaybolmasın.
const systemFirst = (a, b) => (b.key === 'system') - (a.key === 'system')
const opensProjects = (role) =>
  role.key === 'pm' || Boolean(role.permissions?.create_project?.enabled)

/**
 * @param roles    GET /admin/system-roles
 * @param value    seçili rol anahtarları
 * @param held     kişinin kayıtlı rolleri (kapalı ve eski roller bu listeden görünür kalır)
 * @param carried  yalnız projeden gelen roller
 * @param grants   kaydedince tam role çevrilecek `carried` roller
 */
export default function RolePicker({
  id = 'role-picker',
  roles,
  value,
  onChange,
  held = [],
  carried = [],
  grants = [],
  onGrantsChange,
}) {
  const { t } = useLang()
  const [query, setQuery] = useState('')
  // Yanlışlıkla işaretlenen Admin geri alınınca önceki seçim döner.
  const beforeAdmin = useRef([])
  const known = new Set(roles.map((r) => r.key))
  const offered = [
    ...roles.filter((r) => (r.isActive && !r.legacy) || held.includes(r.key)),
    ...held.filter((k) => !known.has(k)).map((key) => ({ key })),
  ]
  const nameOf = (role) => roleDisplayName(role.key, role.name, t)
  const needle = foldLoose(query).trim()
  const groups = groupRoles(
    needle
      ? offered.filter((r) => foldLoose(`${nameOf(r)} ${roleDescription(r, t)}`).includes(needle))
      : offered,
  ).sort(systemFirst)
  const adminAlone = value.includes(ADMIN)

  const toggle = (key, on) => {
    if (key !== ADMIN) onChange(on ? [...value, key] : value.filter((k) => k !== key))
    else if (on) {
      beforeAdmin.current = value
      onChange([ADMIN])
    } else onChange(beforeAdmin.current)
  }

  const row = (role) => {
    const inputId = `${id}-${role.key}`
    const noteId = `${inputId}-note`
    const checked = value.includes(role.key)
    const fromProject = checked && carried.includes(role.key) && opensProjects(role)
    const granted = grants.includes(role.key)
    const notes = []
    if (role.key === MANAGER) notes.push(t('admin.user.managerNote'))
    else if (checked) notes.push(roleDescription(role, t))
    if (role.key === ADMIN && checked) notes.push(t('admin.user.adminAlone'))
    if (fromProject) notes.push(t(`admin.user.${granted ? 'roleGrantPending' : 'roleCarried'}`))
    const shown = notes.filter(Boolean)
    return (
      <div key={role.key} data-testid={`role-row-${role.key}`} className="min-w-0 py-1">
        <label htmlFor={inputId} className="flex items-start gap-2 text-sm text-ui-text">
          <input
            id={inputId}
            type="checkbox"
            className="mt-0.5 h-4 w-4 shrink-0 accent-brand-600"
            checked={checked}
            disabled={adminAlone && role.key !== ADMIN}
            aria-describedby={shown.length ? noteId : undefined}
            onChange={(e) => toggle(role.key, e.target.checked)}
          />
          <span className="min-w-0 break-words">
            {nameOf(role)}
            {role.isActive === false && (
              <span className="ml-1.5 text-xs text-ui-text-3">({t('admin.user.roleClosed')})</span>
            )}
          </span>
        </label>
        {shown.length > 0 && (
          <div id={noteId} className="ml-6 mt-0.5 space-y-0.5 text-xs text-ui-text-3">
            {shown.map((note) => (
              <p key={note}>{note}</p>
            ))}
          </div>
        )}
        {fromProject && !granted && (
          <button
            type="button"
            data-testid={`role-grant-${role.key}`}
            className="ui-focus ml-6 mt-0.5 rounded text-xs font-semibold text-ui-accent hover:underline"
            onClick={() => {
              onGrantsChange?.([...grants, role.key])
              // Düğme kalkar, klavye odağı aynı satırda kalır.
              document.getElementById(inputId)?.focus()
            }}
          >
            {t('admin.user.roleGrant')}
          </button>
        )}
      </div>
    )
  }

  const selectedNames = offered.filter((r) => value.includes(r.key)).map(nameOf)
  return (
    <fieldset data-testid={id} aria-describedby={`${id}-help`}>
      <legend className="label">{t('admin.user.roles')}</legend>
      <p id={`${id}-help`} className="mb-2 text-xs text-ui-text-3">
        {t('admin.user.projectNote')}
      </p>
      <SearchInput
        aria-label={t('role.search')}
        placeholder={t('role.search')}
        data-testid={`${id}-search`}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        // Arama kutusundaki Enter formu kaydetmez.
        onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
      />
      {selectedNames.length > 0 && (
        <p className="mt-2 text-xs text-ui-text-2" data-testid={`${id}-selected`}>
          {t('admin.user.rolesSelected', { roles: selectedNames.join(', ') })}
        </p>
      )}
      {groups.length === 0 && (
        <p role="status" className="mt-2 text-sm text-ui-text-2">
          {t('role.noMatch')}
        </p>
      )}
      {groups.map((g) => (
        <fieldset key={g.key} className="mt-3 border-t border-ui-line pt-2">
          <legend className="pr-2 text-xs font-semibold text-ui-text-2">
            {t(`role.group.${g.key}`)}
          </legend>
          <div className="grid gap-x-4 sm:grid-cols-2">{g.roles.map(row)}</div>
        </fieldset>
      ))}
    </fieldset>
  )
}
