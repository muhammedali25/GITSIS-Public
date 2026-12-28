import { useEffect, useState } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import { get, post } from '../../../services/apiClient.js'
import { Button, Input } from '../../ui/index.js'

export default function StandardCatalog({ projectId, documentId, onLinked }) {
  const { t } = useLang()
  const [view, setView] = useState('general')
  const [search, setSearch] = useState('')
  const [result, setResult] = useState(null)
  const [choice, setChoice] = useState(null)
  const [category, setCategory] = useState('')
  const [revision, setRevision] = useState(0)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState(null)
  const path =
    '/projects/' +
    encodeURIComponent(projectId) +
    '/spec-documents/' +
    encodeURIComponent(documentId) +
    '/standards'
  const query = search.trim()
  const needSearch = !query && (view === 'technical' || view === 'register')
  const key = JSON.stringify([path, view, query, revision])
  const current = result?.key === key ? result : null
  const selected = current?.entries?.find((entry) => entry.stamp === choice)
  const action = view === 'register' ? 'register' : view === 'registered' ? 'remove' : 'link'
  const general = t('spec.s.generalDocumentStandard')
  const technical = t('spec.s.technicalStandard')
  const labels = {
    register: t('spec.s.registerInCatalog'),
    remove: t('spec.s.removeFromCatalog'),
    link: t('spec.s.linkAsAReference'),
  }

  useEffect(() => {
    if (needSearch) return
    let active = true
    const timer = setTimeout(
      async () => {
        try {
          const data = await get(path, { view, search: query })
          if (active) setResult({ ...data, key })
        } catch {
          if (active) setResult({ key, error: true })
        }
      },
      query ? 250 : 0,
    )
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [path, key, view, query, needSearch])

  const reset = () => {
    setChoice(null)
    setCategory('')
    setMessage(null)
  }
  async function save() {
    if (!selected || saving || (!selected.category && !category)) return
    setSaving(true)
    try {
      await post(path, {
        id: selected.id,
        category: selected.category || category,
        stamp: selected.stamp,
        action,
        confirm: true,
      })
      if (action === 'link') return onLinked()
      reset()
      setMessage(
        action === 'register'
          ? t('spec.s.registeredSelectAndConfirmTheEntry')
          : t('spec.s.removedFromTheCatalogExistingLinks'),
      )
    } catch {
      reset()
      setMessage(t('spec.s.couldNotConfirmTheChangeCheck'))
    } finally {
      setSaving(false)
      setRevision((v) => v + 1)
    }
  }

  return (
    <fieldset disabled={saving} className="mt-4 min-w-0 space-y-3 border-t border-ui-line pt-3">
      <legend className="font-semibold">{t('spec.s.projectStandardsCatalog')}</legend>
      <label className="block">
        {t('spec.s.list')}
        <select
          className="ui-focus mt-1 block w-full rounded border border-ui-line bg-ui-surface p-2"
          value={view}
          onChange={(e) => {
            reset()
            setView(e.target.value)
            setSearch('')
          }}
        >
          <option value="general">{t('spec.s.suggestedDocumentStandards')}</option>
          <option value="technical">{t('spec.s.findATechnicalStandardManually')}</option>
          <option value="register">{t('spec.s.registerAProjectDocument')}</option>
          <option value="registered">{t('spec.s.catalogEntries')}</option>
        </select>
      </label>
      <label className="block">
        {t('spec.s.documentNameCodeOrNumber')}
        <Input
          value={search}
          maxLength={100}
          onChange={(e) => {
            reset()
            setSearch(e.target.value)
          }}
        />
      </label>
      {message && <p role="status">{message}</p>}
      {needSearch ? (
        <p>{t('spec.s.enterANameOrCodeTo')}</p>
      ) : !current ? (
        <p role="status">{t('app.loading')}</p>
      ) : current.error ? (
        <p role="alert">{t('spec.view.error')}</p>
      ) : !current.entries.length ? (
        <p>{t('spec.s.noEligibleEntries')}</p>
      ) : (
        <>
          <div className="max-h-52 divide-y divide-ui-line overflow-auto">
            {current.entries.map((entry) => (
              <label
                key={entry.id}
                className="flex items-start gap-2 py-2 [overflow-wrap:anywhere]"
              >
                <input
                  type="radio"
                  name="standard"
                  checked={choice === entry.stamp}
                  onChange={() => {
                    reset()
                    setChoice(entry.stamp)
                  }}
                />
                {[
                  entry.code,
                  entry.title,
                  entry.versionLabel,
                  entry.category && (entry.category === 'general' ? general : technical),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </label>
            ))}
          </div>
          {current.more && <p>{t('spec.s.showingTheFirst50EntriesRefine')}</p>}
        </>
      )}
      {selected && (
        <div className="space-y-2 rounded border border-ui-line p-3">
          {action === 'register' && (
            <label className="block">
              {t('spec.s.entryType')}
              <select
                className="ui-focus ml-2 rounded border border-ui-line bg-ui-surface p-1"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="">{t('spec.s.select')}</option>
                <option value="general">{general}</option>
                <option value="technical">{technical}</option>
              </select>
            </label>
          )}
          <p className="[overflow-wrap:anywhere]">
            {[selected.code, selected.title, selected.versionLabel].join(' · ')}
          </p>
          <p>
            {action === 'link'
              ? t('spec.s.confirmToAddAReferenceLink')
              : t('spec.s.onlyTheCatalogEntryWillChange')}
          </p>
          <Button
            type="button"
            variant="primary"
            disabled={saving || !(category || selected.category)}
            onClick={save}
          >
            {labels[action]}
          </Button>
        </div>
      )}
    </fieldset>
  )
}
