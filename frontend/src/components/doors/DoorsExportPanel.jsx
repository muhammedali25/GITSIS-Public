// ============================================================================
//  DoorsExportPanel.jsx — "DOORS'a geri dışa aktar" (18 §7.3, §11): profil + kapsam (tüm modüller ya da tek
//  modül) + biçim (.reqifz önerilir / .reqif) seçilir, dosya indirilir. Dosya kimliği olan, okunabilir
//  gereksinimleri kayıtlı DOORS kimlikleriyle taşır; DOORS'ta AYNI exchange ile "update" olarak içe alınmalıdır
//  (kılavuz sekmesi). İndirme denetim kaydı (DOORS_EXPORT) yazar.
// ============================================================================
import { useId, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button, Field, Input, Select } from '../ui/index.js'
import { exportToDoors } from '../../services/integrationService.js'
import { integrationErrorText } from '../../utils/integrationUtils.js'
import { saveBlob } from '../../utils/download.js'

export default function DoorsExportPanel({ projectId, profiles }) {
  const { t } = useLang()
  const listId = useId()
  const [profileId, setProfileId] = useState('')
  const [scope, setScope] = useState('all') // 'all' | 'module'
  const [module, setModule] = useState('')
  const [format, setFormat] = useState('reqifz')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(null)
  const profile = profiles.find((p) => p.id === profileId) || profiles[0] || null
  const modules = (profile?.content?.modules || []).map((m) => m.match).filter(Boolean)

  if (profiles.length === 0)
    return (
      <p
        className="rounded-md border border-ui-warn/40 bg-ui-warn-bg px-3 py-2 text-[13px] text-ui-text"
        data-testid="doors-export-noprofile"
      >
        {t('int.doors.import.noProfile')}
      </p>
    )
  const canRun = profile && (scope === 'all' || module.trim())
  const run = async () => {
    setBusy(true)
    setError('')
    setDone(null)
    try {
      const f = await exportToDoors(projectId, profile.id, {
        format,
        module: scope === 'module' ? module.trim() : undefined,
      })
      saveBlob(f.blob, f.filename || `doors.${format}`)
      setDone({ name: f.filename, size: f.blob?.size ?? 0 })
    } catch (e) {
      setError(integrationErrorText(e, t, t('int.doors.export.error')))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="space-y-4" data-testid="doors-export" aria-labelledby="doors-export-h">
      <div>
        <h2 id="doors-export-h" className="text-sm font-bold text-ui-text">
          {t('int.doors.export.title')}
        </h2>
        <p className="text-[13px] text-ui-text-3">{t('int.doors.export.intro')}</p>
      </div>
      <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
        <Field label={t('int.doors.import.profile')}>
          <Select
            value={profile?.id || ''}
            onChange={(e) => setProfileId(e.target.value)}
            data-testid="doors-export-profile"
          >
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.key}){p.isActive ? '' : ` — ${t('int.ep.statePassive')}`}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('int.doors.export.format')}>
          <Select
            value={format}
            onChange={(e) => setFormat(e.target.value)}
            data-testid="doors-export-format"
          >
            <option value="reqifz">{t('int.doors.export.reqifz')}</option>
            <option value="reqif">{t('int.doors.export.reqif')}</option>
          </Select>
        </Field>
        <fieldset className="sm:col-span-2">
          <legend className="mb-1 text-xs font-semibold text-ui-text-2">
            {t('int.doors.export.scope')}
          </legend>
          <label className="flex items-center gap-2 py-0.5 text-[13px]">
            <input
              type="radio"
              name="doors-scope"
              checked={scope === 'all'}
              onChange={() => setScope('all')}
              data-testid="doors-scope-all"
            />
            {t('int.doors.export.scopeAll')}
          </label>
          <label className="flex items-center gap-2 py-0.5 text-[13px]">
            <input
              type="radio"
              name="doors-scope"
              checked={scope === 'module'}
              onChange={() => setScope('module')}
              data-testid="doors-scope-module"
            />
            {t('int.doors.export.scopeModule')}
          </label>
          {scope === 'module' && (
            <div className="mt-1 max-w-md">
              <label htmlFor={`${listId}-m`} className="sr-only">
                {t('int.doors.export.moduleName')}
              </label>
              <Input
                id={`${listId}-m`}
                list={listId}
                value={module}
                placeholder="/Example/SRS"
                onChange={(e) => setModule(e.target.value)}
                data-testid="doors-export-module"
              />
              <datalist id={listId}>
                {modules.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
              <p className="mt-1 text-[12px] text-ui-text-3">{t('int.doors.export.moduleHint')}</p>
            </div>
          )}
        </fieldset>
      </div>
      <p className="max-w-3xl rounded-md bg-ui-info-bg px-3 py-2 text-[12px] text-ui-info">
        {t('int.doors.export.promise')}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="primary"
          disabled={!canRun}
          loading={busy}
          onClick={run}
          data-testid="doors-export-run"
        >
          {t('int.doors.export.run')}
        </Button>
        {done && (
          <span
            role="status"
            className="text-[13px] font-medium text-ui-ok"
            data-testid="doors-export-done"
          >
            <span aria-hidden="true">✓ </span>
            {t('int.doors.export.done', { name: done.name })}
          </span>
        )}
      </div>
      {error && (
        <p
          role="alert"
          className="text-[13px] font-medium text-ui-err"
          data-testid="doors-export-error"
        >
          {error}
        </p>
      )}
    </section>
  )
}
