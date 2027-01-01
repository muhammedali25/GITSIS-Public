// ============================================================================
//  ShortcutsHelp.jsx — `?` ile açılan kısayol listesi.
// ============================================================================
import FormCard from '../common/FormCard.jsx'
import { FrameSearch } from '../common/PreferencesFrame.jsx'
import { useId, useState, useSyncExternalStore } from 'react'
import Modal from '../common/Modal.jsx'
import { SearchInput } from '../ui/index.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { foldLoose } from '../../utils/search.js'
import { activePageShortcuts, keyCap, shortcutGroups, subscribePageShortcuts } from './shortcuts.js'

// Kayıtlı sayfa gruplarının değişmeyen anlık görüntüsü (useSyncExternalStore aynı değeri ister).
const pagesKey = () => activePageShortcuts().sort().join(',')

export default function ShortcutsHelp({ open, onClose }) {
  const { t } = useLang()
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('shell.sc.title')}
      subtitle={t('shell.sc.sub')}
      maxWidth="max-w-[45rem]"
    >
      <ShortcutSearch key={String(open)} />
      <p className="mt-4 text-xs text-ui-text-3">{t('shell.sc.note')}</p>
    </Modal>
  )
}

export function ShortcutSearch({ settings = false, filter } = {}) {
  const { t, lang } = useLang()
  const uid = useId()
  const [ownQuery, setQuery] = useState('')
  const query = filter ?? ownQuery
  const cap = (k) => (k === 'Space' ? t('spec.sc.key.Space') : keyCap(k, lang))
  const pages = useSyncExternalStore(subscribePageShortcuts, pagesKey, pagesKey)
  const needle = foldLoose(query.trim())
  const separator = (combo, i, n) => {
    if (i === 0) return n > 0 ? '/' : null
    if (/[←→↑↓]/.test(combo[i]) && /[←→↑↓]/.test(combo[i - 1])) return '/'
    return combo[0] === 'g' ? t('shell.sc.then') : null
  }
  const groups = shortcutGroups({ pages: pages ? pages.split(',') : [] })
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (!needle) return true
        const text = [
          t(group.titleKey || 'shell.sc.group.' + group.id),
          t(item.labelKey),
          ...item.keys.map(cap),
          ...(item.also || []).map(cap),
        ].join(' ')
        const value = foldLoose(text)
        return needle.split(/[+\s]+/).every((word) => value.includes(word))
      }),
    }))
    .filter((group) => group.items.length)
  const list = (
    <div className={settings || filter !== undefined ? 'gx-keyboard' : undefined}>
      {(settings || filter !== undefined) && (
        <p className="gx-shortcut-hint">
          {lang === 'en' ? 'Search by command name or key.' : 'Komut adına veya tuşa göre arayın.'}
        </p>
      )}
      <p role="status" className="text-[13px] text-ui-text-2">
        {!groups.length && t('ux262.e.noActions')}
      </p>
      <div className="gx-key-groups grid gap-5 sm:grid-cols-2" data-testid="shortcuts-help">
        {groups.map((g) => (
          <section key={g.id} aria-labelledby={`${uid}-sc-${g.id}`}>
            <h3
              id={`${uid}-sc-${g.id}`}
              className="mb-2 text-xs font-bold uppercase tracking-wide text-ui-text-3"
            >
              {t(g.titleKey || `shell.sc.group.${g.id}`)}
            </h3>
            <ul className="space-y-1.5">
              {g.items.map((it) => (
                <li
                  key={it.keys.join('+') + it.labelKey}
                  className="flex items-center justify-between gap-3 text-[13px]"
                >
                  <span className="text-ui-text">{t(it.labelKey)}</span>
                  <span className="gx-key-caps flex shrink-0 items-center gap-1">
                    {[it.keys, it.also].filter(Boolean).map((combo, n) =>
                      combo.map((k, i) => (
                        <span key={n + k + i} className="flex items-center gap-1">
                          {/* Birlikte basılanların arasına bir şey yazılmaz; yalnız seçenek (/) ve sıra. */}
                          {separator(combo, i, n) && (
                            <span className="text-xs text-ui-text-3">{separator(combo, i, n)}</span>
                          )}
                          <kbd className="ui-kbd">{cap(k)}</kbd>
                        </span>
                      )),
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  )
  if (filter !== undefined) return list
  if (settings) {
    return (
      <FormCard
        id="acc-shortcuts"
        data-testid="account-shortcuts"
        title={t('shell.sc.title')}
        action={
          <FrameSearch
            label={lang === 'en' ? 'Search shortcuts' : 'Kısayollarda ara'}
            value={query}
            onChange={setQuery}
          />
        }
      >
        {list}
        <p className="text-ui-text-2">{t('shell.sc.sub')}</p>
        <p className="text-ui-text-3">{t('shell.sc.note')}</p>
      </FormCard>
    )
  }
  return (
    <>
      <SearchInput
        className="mb-4"
        aria-label={t('ux262.e.searchActions')}
        placeholder={t('ux262.e.searchActions')}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {list}
    </>
  )
}
