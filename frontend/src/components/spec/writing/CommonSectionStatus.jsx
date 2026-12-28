import { useEffect, useRef, useState } from 'react'
import { useDocumentWindow } from '../../../context/DocumentWindow.jsx'
import { useLang } from '../../../context/LanguageContext.jsx'
import { hasDocumentChanges } from '../../../utils/unsavedChanges.js'
import { get, post } from '../../../services/apiClient.js'
import { sourceLabels, systemInfoError, systemInfoFields } from '../../../i18n/systemInfo.js'
import { ConfirmModal } from '../../common/ConfirmModal.jsx'
import { translate } from '../../../i18n/translate.js'

const copy = {
  tr: {
    title: 'Ortak bölümler',
    new: 'Metin eklenebilir',
    update: 'Güncelleme var',
    manual: 'Elle düzenlendi veya taşındı',
    cover: 'Kapak bilgisi kullanılıyor',
    current: 'Güncel',
    missing: 'Kaynak bilgi eksik',
    unavailable: 'Başlığa erişilemiyor',
    gaps: 'Eksik sistem bilgileri',
    configure: 'Proje ayarlarında sistem bilgilerini düzenle',
    hint: 'Yalnızca boş bölümlere ve değişmemiş otomatik metinlere uygulanır. Elle yazılan içerik korunur.',
    refresh: 'Metinleri güncelle',
    saved: 'Bölümler güncellendi.',
    finish: 'Önce açık düzenlemeyi tamamlayın.',
    retry: 'Bilgileri yeniden oku',
    error: 'Ortak bölümlerin durumu alınamadı.',
  },
  en: {
    title: 'Common sections',
    new: 'Ready to add',
    update: 'Update available',
    manual: 'Edited or moved',
    cover: 'Uses cover details',
    current: 'Up to date',
    missing: 'Missing source information',
    unavailable: 'Heading unavailable',
    gaps: 'Missing system information',
    configure: 'Edit system information in Project settings',
    hint: 'Applies only to empty sections and unmodified generated text. Manual edits are preserved.',
    refresh: 'Refresh text',
    saved: 'Sections updated.',
    finish: 'Finish the current edit first.',
    retry: 'Reload information',
    error: 'Could not load common section status.',
  },
}
const link =
  'ui-focus rounded font-semibold text-ui-accent-soft-fg hover:underline disabled:opacity-50'

export default function CommonSectionStatus({ projectId, doc, sections, blocked, onRefreshed }) {
  const { lang } = useLang()
  const { hostRef, onNavigate, paused } = useDocumentWindow()
  const t = copy[lang] || copy.tr
  const labels = sourceLabels[lang] || sourceLabels.tr
  const [restore, setRestore] = useState(null)
  const [view, setView] = useState(null)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [reload, setReload] = useState(0)
  const editing = useRef(false)
  editing.current = Boolean(blocked || paused)
  const path =
    '/projects/' +
    encodeURIComponent(projectId) +
    '/spec-documents/' +
    encodeURIComponent(doc.id) +
    '/common-sections'
  useEffect(() => {
    if (paused) return
    let active = true
    const timer = setTimeout(() => {
      get(path)
        .then((data) => {
          if (active) setView({ data, path })
        })
        .catch((error) => {
          if (active) setView({ error, path })
        })
    }, 250)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [path, doc, sections, paused, reload])

  const data = view?.path === path ? view.data : null
  const retry = () => {
    setNotice('')
    setReload((n) => n + 1)
  }
  if (view?.path === path && view.error) {
    if (view.error.status === 403 || view.error.code === 'COMMON_SECTIONS_UNAVAILABLE') return null
    return (
      <p className="mt-2 text-ui-text-3">
        {t.error}{' '}
        <button type="button" className={link} onClick={retry}>
          {t.retry}
        </button>
      </p>
    )
  }
  if (!data?.sections) return null
  const changes = data.sections.filter((s) => ['new', 'update'].includes(s.status))
  const canRefresh = data.canRefresh && !doc.narrativeLocked && doc.rights?.canEditContent !== false
  const missing = systemInfoFields
    .filter(([key]) => data.missing.includes(key))
    .map((field) => field[lang === 'en' ? 2 : 1])
  const refresh = async (action = 'refresh', key) => {
    if (busy || paused || blocked || !canRefresh || !onRefreshed) return
    const hasDraft = () =>
      editing.current ||
      hasDocumentChanges(hostRef) ||
      (hostRef?.current || document).querySelector('[data-unsaved-draft="true"]')
    if (hasDraft()) {
      setNotice(t.finish)
      return
    }
    setBusy(true)
    setNotice('')
    try {
      await post(path + '/' + action, { expectedRevision: data.revision, ...(key && { key }) })
      // Do not replace a draft opened while the transaction was in flight.
      if (!hasDraft()) {
        await onRefreshed()
        setNotice(action === 'override' ? labels.detached : t.saved)
      } else {
        setNotice(translate('spec.s.savedReopenTheDocumentAfterFinishing', undefined, lang))
      }
      setReload((n) => n + 1)
    } catch (error) {
      setNotice(systemInfoError(error, lang === 'en'))
      if (error.code === 'SYSTEM_INFO_STALE') setReload((n) => n + 1)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="mt-2 border-t border-ui-line pt-2 leading-relaxed">
      <details>
        <summary className="ui-focus cursor-pointer rounded font-semibold text-ui-text">
          {t.title} · {doc.purposeLanguage?.toUpperCase()}
          {Boolean(changes.length) && (
            <span className="ml-1 text-ui-accent-soft-fg">
              {t.update} ({changes.length})
            </span>
          )}
          {Boolean(missing.length) && (
            <span className="block font-normal text-ui-warn">
              {t.gaps} ({missing.length})
            </span>
          )}
        </summary>
        <ul className="my-1 space-y-1">
          {data.sections.map(
            ({
              key,
              status,
              mode,
              appliedVersion,
              sourceVersion,
              descriptionSource,
              appliedDescription,
              canRestore,
              canOverride,
            }) => {
              const section = sections.find((s) => s.key === key)
              const name = [section?.number, section?.title].filter(Boolean).join(' ') || key
              const pull = status === 'new' || status === 'update'
              return (
                <li key={key} className="[overflow-wrap:anywhere]">
                  <strong>{name}</strong>
                  {' · '}
                  {t[status]}
                  {mode && <span> · {mode === 'automatic' ? labels.auto : labels.manual}</span>}
                  {sourceVersion && (
                    <div className="text-xs text-ui-text-3">
                      {labels.version} <code>{sourceVersion}</code>
                      {appliedVersion && appliedVersion !== sourceVersion && (
                        <>
                          {' '}
                          · {labels.original} <code>{appliedVersion}</code>
                        </>
                      )}
                    </div>
                  )}
                  {descriptionSource && (
                    <div className="text-xs text-ui-text-3">
                      {labels.saved} · {labels[descriptionSource.scope]}{' '}
                      <code>{descriptionSource.version}</code>
                    </div>
                  )}
                  {appliedDescription &&
                    appliedDescription.version !== descriptionSource?.version && (
                      <div className="text-xs text-ui-text-3">
                        {labels.applied} · {labels[appliedDescription.scope]}{' '}
                        <code>{appliedDescription.version}</code>
                      </div>
                    )}
                  {canRefresh && onRefreshed && (pull || canRestore || canOverride) && (
                    <div className="flex flex-wrap gap-x-3">
                      {pull && (
                        <button
                          type="button"
                          className={link}
                          disabled={busy || paused || blocked}
                          aria-label={labels.pull + ' · ' + name}
                          onClick={() => refresh('refresh', key)}
                        >
                          {labels.pull}
                        </button>
                      )}
                      {canOverride && (
                        <button
                          type="button"
                          className={link}
                          disabled={busy || paused || blocked}
                          aria-label={labels.override + ' · ' + name}
                          onClick={() => refresh('override', key)}
                        >
                          {labels.override}
                        </button>
                      )}
                      {canRestore && (
                        <button
                          type="button"
                          className={link}
                          disabled={busy || paused || blocked}
                          aria-label={labels.restore + ' · ' + name}
                          onClick={() => setRestore({ key, name, revision: data.revision, path })}
                        >
                          {labels.restore}
                        </button>
                      )}
                    </div>
                  )}
                </li>
              )
            },
          )}
        </ul>
        {Boolean(missing.length) && <p className="my-1 text-ui-text-3">{missing.join(', ')}</p>}
        {data.canConfigure && onNavigate && (
          <button
            type="button"
            className={link + ' text-left'}
            disabled={paused || blocked || busy}
            onClick={() => onNavigate('project-settings', 'tab=general&section=system-info')}
          >
            {t.configure}
          </button>
        )}
        {canRefresh && Boolean(changes.length) && onRefreshed && (
          <>
            <p className="my-1 text-ui-text-3">{t.hint}</p>
            <button
              type="button"
              className="ui-focus rounded border border-ui-line px-2 py-1 font-semibold text-ui-text hover:bg-ui-surface-2 disabled:opacity-50"
              disabled={busy || paused || blocked}
              onClick={() => refresh()}
            >
              {t.refresh} ({changes.length})
            </button>
          </>
        )}
        <button
          type="button"
          className={link + ' mt-1 block'}
          disabled={busy || paused}
          onClick={retry}
        >
          {t.retry}
        </button>
      </details>
      {restore && restore.path === path && restore.revision === data.revision && canRefresh && (
        <ConfirmModal
          open
          title={labels.restore + ' · ' + restore.name}
          message={labels.confirm}
          confirmLabel={labels.restore}
          cancelLabel={labels.cancel}
          confirmDisabled={busy || blocked || paused}
          onClose={() => setRestore(null)}
          onConfirm={() => {
            setRestore(null)
            refresh('restore', restore.key)
          }}
        />
      )}
      {notice && <p role="status">{notice}</p>}
    </div>
  )
}
