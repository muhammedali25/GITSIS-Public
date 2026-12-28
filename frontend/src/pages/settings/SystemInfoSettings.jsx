import { useEffect, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { get, put } from '../../services/apiClient.js'
import { sourceLabels, systemInfoError, systemInfoFields } from '../../i18n/systemInfo.js'
import HeadingHelp from '../../components/common/HeadingHelp.jsx'
import { IconChevron } from '../../components/common/Icons.jsx'
import { TEXTAREA } from '../../components/common/pageClasses.js'
import { Button, Input, Select } from '../../components/ui/index.js'
import useUnsavedGuard from '../../hooks/useUnsavedGuard.jsx'

const LABEL = 'block min-w-0 text-xs font-semibold text-ui-text-2'
const VALUE = 'mt-1 font-normal'

export default function SystemInfoSettings({
  project,
  initiallyOpen = false,
  initialComponentId = '',
}) {
  const { lang } = useLang()
  const en = lang === 'en'
  const heading = en ? 'System information' : 'Sistem bilgileri'
  const labels = sourceLabels[lang] || sourceLabels.tr
  const [open, setOpen] = useState(initiallyOpen)
  const [language, setLanguage] = useState(en ? 'en' : 'tr')
  const [componentId, setComponentId] = useState(initialComponentId)
  const [saved, setSaved] = useState(null)
  const [draft, setDraft] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [done, setDone] = useState(false)
  const [reload, setReload] = useState(0)
  const dirty = Boolean(draft && JSON.stringify(draft) !== JSON.stringify(saved?.values))
  const source = saved?.descriptionSources?.[language]
  const existing = componentId ? saved?.componentDescription : project.description
  const path = '/projects/' + encodeURIComponent(project.id) + '/system-info'
  useUnsavedGuard({ open: true, dirty: dirty || busy })

  useEffect(() => {
    if (!open) return
    let active = true
    get(path, componentId ? { componentId } : undefined)
      .then((view) => {
        if (!active) return
        setSaved(view)
        setDraft(view.values)
      })
      .catch((e) => {
        if (active) setError(e)
      })
    return () => {
      active = false
    }
  }, [open, path, componentId, reload])

  const reset = (id) => {
    setSaved(null)
    setDraft(null)
    setError(null)
    setDone(false)
    setComponentId(id)
    setReload((n) => n + 1)
  }
  const save = async (event) => {
    event.preventDefault()
    if (!dirty || busy) return
    setError(null)
    setBusy(true)
    try {
      const view = await put(path, {
        componentId: componentId || null,
        values: draft,
        expectedRevision: saved.revision,
      })
      setSaved(view)
      setDraft(view.values)
      setDone(true)
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card p-4 text-[13px] text-ui-text-2">
      <div className="-my-1">
        <HeadingHelp
          title={heading}
          help={
            en
              ? 'New documents use these values in sections 1.1–1.3 of matching templates. Owners can refresh existing drafts in Section Content. Manual edits are preserved.'
              : 'Yeni dokümanlarda bu bilgiler uygun şablonların 1.1–1.3 bölümlerine eklenir. Doküman sahibi mevcut taslakları Bölüm Doluluğu panelinden güncelleyebilir. Elle yapılan değişiklikler korunur.'
          }
        >
          <h2>
            <button
              type="button"
              className="ui-focus flex items-center gap-2 rounded text-sm font-bold text-ui-text"
              aria-expanded={open}
              onClick={() => {
                if (open && !dirty && !busy) reset(componentId)
                setOpen(!open)
              }}
              disabled={busy || (open && dirty)}
            >
              <IconChevron
                size={16}
                className={`shrink-0 motion-safe:transition-transform ${open ? 'rotate-90' : ''}`}
              />
              {heading}
            </button>
          </h2>
        </HeadingHelp>
      </div>
      {open && (
        <form className="mt-4 space-y-3" onSubmit={save}>
          {saved && draft ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className={LABEL}>
                  {en ? 'Apply to' : 'Kapsam'}
                  <Select
                    className={VALUE}
                    value={componentId}
                    disabled={dirty || busy}
                    onChange={(event) => reset(event.target.value)}
                  >
                    <option value="">{en ? 'Project defaults' : 'Proje genelinde'}</option>
                    {saved.components.map((c) => (
                      <option key={c.id} value={c.id}>
                        {[c.partNo, c.name].filter(Boolean).join(' · ')}
                      </option>
                    ))}
                  </Select>
                </label>
                <label className={LABEL}>
                  {en ? 'Document language' : 'Doküman dili'}
                  <Select
                    className={VALUE}
                    value={language}
                    disabled={busy}
                    onChange={(event) => setLanguage(event.target.value)}
                  >
                    <option value="tr">Türkçe</option>
                    <option value="en">English</option>
                  </Select>
                </label>
              </div>
              <p className="text-xs text-ui-text-3">
                {componentId
                  ? en
                    ? 'Applies only when this is the primary component. Blank fields inherit the project values shown below.'
                    : 'Yalnızca bu bileşenin birincil olduğu dokümanlarda geçerlidir. Boş alanlarda aşağıda gösterilen proje değerleri kullanılır.'
                  : en
                    ? 'Enter only information suitable for all project documents. Each language is saved separately.'
                    : 'Yalnızca tüm proje dokümanlarında kullanılabilecek bilgileri girin. Her dilin metni ayrı tutulur.'}
              </p>
              <fieldset className="grid gap-3 sm:grid-cols-2" disabled={busy}>
                <legend className="mb-2 text-[13px] font-semibold text-ui-text">
                  {labels.library}
                </legend>
                {systemInfoFields.map(([key, tr, english, maxLength]) => {
                  const change = (value) => {
                    setError(null)
                    setDone(false)
                    setDraft({
                      ...draft,
                      [language]: { ...draft[language], [key]: value },
                    })
                  }
                  const props = {
                    className: VALUE,
                    value: draft[language]?.[key] || '',
                    maxLength,
                    placeholder: saved.defaults?.[language]?.[key] || '',
                    onChange: (e) => change(e.target.value),
                  }
                  if (key === 'generalDescription')
                    return (
                      <div key={key} className="space-y-1 sm:col-span-2">
                        <label className={LABEL}>
                          {en ? english : tr}
                          <textarea {...props} className={`${TEXTAREA} ${VALUE}`} rows={4} />
                        </label>
                        <p className="text-xs text-ui-text-3">{labels.hint}</p>
                        {source && (
                          <p className="text-xs text-ui-text-2">
                            {labels.saved} · {labels[source.scope]} <code>{source.version}</code>
                          </p>
                        )}
                        {componentId && !props.value.trim() && props.placeholder && (
                          <p className="text-xs text-ui-text-2">{labels.inherited}</p>
                        )}
                        <div className="flex flex-wrap gap-2">
                          {!props.value.trim() &&
                            existing?.trim() &&
                            existing.length <= maxLength && (
                              <Button type="button" onClick={() => change(existing)}>
                                {componentId ? labels.fromProduct : labels.fromProject}
                              </Button>
                            )}
                          {componentId && props.value && (
                            <Button type="button" onClick={() => change('')}>
                              {labels.inherit}
                            </Button>
                          )}
                        </div>
                      </div>
                    )
                  return (
                    <label
                      key={key}
                      className={`${LABEL} ${key === 'purpose' || key === 'distribution' ? 'sm:col-span-2' : ''}`}
                    >
                      {en ? english : tr}
                      {maxLength <= 200 ? (
                        <Input {...props} />
                      ) : (
                        <textarea {...props} className={`${TEXTAREA} ${VALUE}`} rows={3} />
                      )}
                    </label>
                  )
                })}
              </fieldset>
              <div className="flex flex-wrap items-center justify-end gap-3">
                {done && (
                  <span className="text-ui-ok" role="status">
                    {en
                      ? 'Saved. Existing documents are unchanged.'
                      : 'Kaydedildi. Mevcut dokümanlar değişmedi.'}
                  </span>
                )}
                {dirty && (
                  <Button variant="ghost" disabled={busy} onClick={() => reset(componentId)}>
                    {en ? 'Discard edits and reload' : 'Değişiklikleri bırak ve yeniden yükle'}
                  </Button>
                )}
                <Button type="submit" variant="soft" loading={busy} disabled={!dirty || busy}>
                  {en ? 'Save system information' : 'Sistem bilgilerini kaydet'}
                </Button>
              </div>
            </>
          ) : !error ? (
            <p role="status" className="gx-wait">
              {en ? 'Loading…' : 'Yükleniyor…'}
            </p>
          ) : null}
          {error && (
            <div role="alert" className="text-ui-err">
              {systemInfoError(error, en)}{' '}
              {!saved && (
                <Button onClick={() => reset('')}>
                  {en ? 'Reload defaults' : 'Proje bilgilerini yükle'}
                </Button>
              )}
            </div>
          )}
        </form>
      )}
    </section>
  )
}
