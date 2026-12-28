import { useLang } from '../../context/LanguageContext.jsx'
import {
  ALL_COMPONENTS,
  VISIBLE_PERMISSION_DEFS,
  scopeComponents,
} from '../../utils/permissions.js'

// Presentation only. Unmapped controls stay in catalogue order, including future additions.
export const permissionTasks = [
  ['Görüntüleme', 'Viewing', ['read']],
  [
    'Oluşturma / İçe Aktarma',
    'Creation / Import',
    ['add_requirement', 'add_test', 'ingest_document'],
  ],
  ['Düzenleme', 'Editing', ['write']],
  ['Onaylama', 'Approval', ['approve']],
  ['Doküman Yönetimi', 'Document Management', ['manage_documents', 'manage_fields']],
  ['Konfigürasyon', 'Configuration', ['manage_baselines', 'manage_data_model']],
  ['Silme', 'Deletion', ['delete']],
  ['Proje Yönetimi', 'Project Management', ['manage_projects', 'manage_change_requests']],
]
const byTask = permissionTasks.map(([tr, en, keys]) => ({
  tr,
  en,
  entries: VISIBLE_PERMISSION_DEFS.filter((def) => keys.includes(def.key)),
}))
const specialized = VISIBLE_PERMISSION_DEFS.filter(
  (def) => !byTask.some(({ entries }) => entries.includes(def)),
)
const groups = [
  ...byTask,
  ...(specialized.length
    ? [{ tr: 'Uzmanlık izinleri', en: 'Specialized controls', entries: specialized, extra: true }]
    : []),
]

function summarize(entries, perms, en) {
  const active = entries.filter(({ key }) => perms[key]?.enabled)
  const complete = active.filter(({ key, scope }) =>
    scopeComponents(scope).every((c) => perms[key].components?.includes(c.key)),
  )
  const partial = active.length > 0 && complete.length !== entries.length
  const label = !active.length
    ? en
      ? 'Off'
      : 'Kapalı'
    : partial
      ? en
        ? 'Partial'
        : 'Kısmi'
      : en
        ? 'Full'
        : 'Tam'
  return (
    <span className={partial ? 'text-ui-warn' : 'text-ui-text-2'} data-testid="permission-state">
      {label} · {active.length}/{entries.length} {en ? 'enabled' : 'açık'}
    </span>
  )
}

export default function RolePermissionMatrix({
  perms,
  setEnabled,
  toggleComponent,
  setAllComponents,
  Toggle,
}) {
  const { lang, t } = useLang()
  const en = lang === 'en'
  return (
    <>
      <p className="mb-2 text-xs leading-5 text-ui-text-2">{t('roleMatrix.intro')}</p>
      <table
        className="w-full table-fixed text-left text-xs text-ui-text"
        data-testid="role-permission-matrix"
      >
        <caption className="sr-only">{en ? 'Role permission matrix' : 'Rol izin matrisi'}</caption>
        <thead className="sticky top-0 z-10 bg-ui-surface text-ui-text-2">
          <tr>
            <th scope="col" className="py-3">
              {en ? 'Permission' : 'İzin'}
            </th>
            <th scope="col" className="w-14 text-center sm:w-20">
              {en ? 'Enabled' : 'Açık'}
            </th>
            {ALL_COMPONENTS.map((c) => (
              <th
                key={c.key}
                scope="col"
                className="w-24 px-0.5 text-center [overflow-wrap:anywhere] last:w-12 sm:w-28 sm:last:w-28"
              >
                {t(c.labelKey)}
              </th>
            ))}
          </tr>
        </thead>
        {groups.map((group) => (
          <tbody
            key={group.en}
            data-testid={group.extra ? 'permission-specialized' : 'permission-group'}
          >
            <tr>
              <th
                scope="rowgroup"
                colSpan={2 + ALL_COMPONENTS.length}
                className="bg-ui-surface-2 px-2 py-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="text-[13px] font-semibold">{en ? group.en : group.tr}</span>
                  {summarize(group.entries, perms, en)}
                </div>
              </th>
            </tr>
            {group.entries.map((def) => {
              const state = perms[def.key]
              const label = t(def.labelKey)
              const scopes = scopeComponents(def.scope)
              const count = scopes.filter((c) => state.components?.includes(c.key)).length
              const all = count === scopes.length
              return (
                <tr
                  key={def.key}
                  data-permission={def.key}
                  data-testid="permission-entry"
                  className="border-b border-ui-line"
                >
                  <th
                    scope="row"
                    className="py-2 pr-1 font-medium leading-5 [overflow-wrap:anywhere]"
                  >
                    <details>
                      <summary className="ui-focus cursor-pointer rounded">{label}</summary>
                      <p className="pt-1 font-normal text-ui-text-2">{t(def.descKey)}</p>
                    </details>
                    {state.enabled && scopes.length > 0 && (
                      <div className="flex flex-wrap items-center gap-x-2 font-normal">
                        <span className={count ? 'text-ui-text-2' : 'text-ui-warn'}>
                          {count ? count + '/' + scopes.length : t('roleMatrix.noScope')}
                        </span>
                        {scopes.length > 1 && (
                          <button
                            type="button"
                            className="ui-focus py-1 text-ui-accent underline"
                            aria-label={
                              label + ' · ' + t(all ? 'perm.editor.none' : 'perm.editor.all')
                            }
                            onClick={() => setAllComponents(def.key, scopes, !all)}
                          >
                            {t(all ? 'perm.editor.none' : 'perm.editor.all')}
                          </button>
                        )}
                      </div>
                    )}
                  </th>
                  <td className="text-center">
                    <Toggle
                      label={label}
                      on={state.enabled}
                      onChange={(value) => setEnabled(def.key, value)}
                    />
                  </td>
                  {ALL_COMPONENTS.map((c) => (
                    <td key={c.key} className="text-center">
                      {scopes.some((s) => s.key === c.key) ? (
                        <label className="inline-grid h-10 w-10 place-items-center">
                          <input
                            type="checkbox"
                            className="ui-focus h-4 w-4 accent-brand-600 disabled:opacity-40"
                            aria-label={label + ' · ' + t(c.labelKey)}
                            checked={state.components?.includes(c.key) ?? false}
                            disabled={!state.enabled}
                            onChange={() => toggleComponent(def.key, c.key)}
                          />
                        </label>
                      ) : (
                        <span className="sr-only">{t('roleMatrix.na')}</span>
                      )}
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        ))}
      </table>
      <p className="mt-3 text-xs leading-5 text-ui-text-2">{t('roleMatrix.closing')}</p>
    </>
  )
}
