import { Fragment, useEffect, useId, useRef, useState } from 'react'
import { Menu } from '../ui/index.js'
import Modal from './Modal.jsx'
import { useShell } from '../shell/ShellContext.jsx'
import { IconBook } from './glyphs.jsx'
import { APP_VERSION } from '../../utils/appVersion.js'
import { useLang } from '../../context/LanguageContext.jsx'

const normalize = (value) =>
  value
    .toLocaleLowerCase('tr-TR')
    .replaceAll('ı', 'i')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

// Navigation only. The selected account form remains mounted when the user
// visits a different category, and the preview links to the same controls.
export default function SettingsRail({ items, active, onSelect, children }) {
  const { lang } = useLang(),
    en = lang === 'en'
  const { setHelpSheetOpen, setHelpOpen } = useShell()
  const help = en ? 'Help and resources' : 'Yardım ve kaynaklar'
  const id = useId()
  const [query, setQuery] = useState('')
  const [notes, setNotes] = useState(false)
  const notesTitle = (en ? 'What’s new' : 'Yenilikler') + ' · GİTSİS ' + APP_VERSION
  const rail = useRef(null)
  useEffect(() => {
    if (query) return
    const nav = rail.current
    const selected = nav?.querySelector('[aria-current]')
    if (!selected) return
    const outer = nav.getBoundingClientRect()
    const inner = selected.getBoundingClientRect()
    nav.scrollTop +=
      Math.max(0, inner.bottom - outer.bottom + 4) + Math.min(0, inner.top - outer.top - 4)
    nav.scrollLeft +=
      Math.max(0, inner.right - outer.right + 4) + Math.min(0, inner.left - outer.left - 4)
  }, [active, query])
  const needle = normalize(query.trim())
  const found = items.filter(([key, label, terms, group]) =>
    normalize([key, label, terms, group].join(' ')).includes(needle),
  )
  function select(key) {
    onSelect(key, needle)
    setQuery('')
  }
  function move(event, group) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const keys = ['ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'Home', 'End']
    if (!keys.includes(event.key)) return
    // Stay in the active form's group. Selecting a row must still run the form's unsaved-change guard.
    const rows = Array.from(rail.current.querySelectorAll('button:not(:disabled)')).filter(
      (button) => button.dataset.group === group,
    )
    const current = rows.indexOf(event.currentTarget)
    if (current < 0) return
    event.preventDefault()
    const last = rows.length - 1
    const delta = event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 1
    const next = (current + rows.length + delta) % rows.length
    const target = rows[event.key === 'Home' ? 0 : event.key === 'End' ? last : next]
    if (target === event.currentTarget) return
    target.focus()
    target.click()
  }
  return (
    <div className="gp-settings-layout">
      <div className="gp-search-row">
        <input
          type="search"
          autoComplete="off"
          aria-label={en ? 'Search settings' : 'Ayarlarda ara'}
          placeholder={en ? 'Search settings' : 'Ayarlarda ara'}
          aria-controls={id}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && found.length) {
              e.preventDefault()
              const option = found.find((item) => !item[4])
              if (option) select(option[0])
            }
            if (e.key === 'Escape' && query) {
              e.stopPropagation()
              e.preventDefault()
              setQuery('')
            }
          }}
        />
        {setHelpSheetOpen && (
          <Menu
            label={help}
            align="start"
            tooltip={false}
            triggerClassName="ui-focus gp-help-link"
            trigger={
              <>
                <IconBook size={15} />
                {help}
              </>
            }
            header={'GİTSİS · ' + APP_VERSION}
            items={[
              {
                key: 'guide',
                label: en ? 'User guide' : 'Kullanım kılavuzu',
                onSelect: () => setHelpSheetOpen(true),
              },
              {
                key: 'keys',
                label: en ? 'Keyboard shortcuts' : 'Klavye kısayolları',
                onSelect: () => setHelpOpen(true),
              },
              { key: 'notes', label: notesTitle, onSelect: () => setNotes(true) },
              ...(items.some(([key]) => key === 'account/profile')
                ? [
                    {
                      key: 'version',
                      label: en ? 'Profile and version' : 'Profil ve sürüm bilgisi',
                      onSelect: () => select('account/profile'),
                    },
                  ]
                : []),
            ]}
          />
        )}
        {needle && (
          <span role="status">
            {found.length === 0
              ? en
                ? 'No matching settings'
                : 'Eşleşen ayar yok'
              : en
                ? found.length + ' results'
                : found.length + ' sonuç'}
          </span>
        )}
      </div>
      <nav
        id={id}
        ref={rail}
        className="gp-rail"
        data-settings-glass=""
        aria-label={en ? 'Settings sections' : 'Ayar bölümleri'}
      >
        {found.map(([key, label, , group, disabled], index) => (
          <Fragment key={key}>
            {group && group !== found[index - 1]?.[3] && (
              <span className="gp-category">{group}</span>
            )}
            <button
              disabled={disabled}
              data-group={group}
              onKeyDown={(event) => move(event, group)}
              data-testid={key.startsWith('project/') ? 'settings-tab-' + key.slice(8) : undefined}
              type="button"
              key={key}
              aria-current={key === active ? 'location' : undefined}
              onClick={() => select(key)}
            >
              {label}
            </button>
          </Fragment>
        ))}
        {!found.length && (
          <button type="button" onClick={() => setQuery('')}>
            {en ? 'Clear search' : 'Aramayı temizle'}
          </button>
        )}
      </nav>
      <div className="gp-settings-content">{children}</div>
      {notes && (
        <Modal open onClose={() => setNotes(false)} title={notesTitle}>
          <ul className="list-disc space-y-2 pl-5 text-sm text-ui-text">
            <li>
              {en
                ? 'In Modern, move over the narrow sidebar to see the project name and navigation together.'
                : 'Modern temada dar menünün üzerine geldiğinizde proje adı ve menü birlikte açılır.'}
            </li>
            <li>
              {en
                ? 'The palette and color mode are available from the top bar. Use Appearance for backgrounds and glass.'
                : 'Üst çubuktan paleti ve renk modunu seçebilirsiniz. Arka plan ve cam ayarları Görünüm bölümündedir.'}
            </li>
            <li>
              {en
                ? 'The document list now shows counts for each status after filtering.'
                : 'Doküman listesinde durum sayıları uyguladığınız filtrelere göre güncellenir.'}
            </li>
            <li>
              {en
                ? 'Jump to a pending document task or assignment directly from My work.'
                : 'İşlerim sayfasından bekleyen doküman görevlerine ve atandığınız maddelere doğrudan gidebilirsiniz.'}
            </li>
          </ul>
        </Modal>
      )}
    </div>
  )
}
