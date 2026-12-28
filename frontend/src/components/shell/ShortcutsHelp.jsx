// ============================================================================
//  ShortcutsHelp.jsx — `?` ile açılan kısayol listesi.
// ============================================================================
import { useState, useSyncExternalStore } from 'react'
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

function ShortcutSearch() {
  const { t, lang } = useLang()
  const [query, setQuery] = useState('')
  const pages = useSyncExternalStore(subscribePageShortcuts, pagesKey, pagesKey)
  const needle = foldLoose(query.trim())
  const groups = shortcutGroups({ pages: pages ? pages.split(',') : [] })
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => !needle || foldLoose(t(item.labelKey)).includes(needle)),
    }))
    .filter((group) => group.items.length)
  const cap = (k) => (k === 'Space' ? t('spec.sc.key.Space') : keyCap(k, lang))
  return (
    <>
      <SearchInput
        className="mb-4"
        aria-label={t('ux262.e.searchActions')}
        placeholder={t('ux262.e.searchActions')}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <p role="status" className="text-[13px] text-ui-text-2">
        {!groups.length && t('ux262.e.noActions')}
      </p>
      <div className="grid gap-5 sm:grid-cols-2" data-testid="shortcuts-help">
        {groups.map((g) => (
          <section key={g.id} aria-labelledby={`sc-${g.id}`}>
            <h3
              id={`sc-${g.id}`}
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
                  <span className="flex shrink-0 items-center gap-1">
                    {[it.keys, it.also].filter(Boolean).map((combo, n) =>
                      combo.map((k, i) => (
                        <span key={n + k + i} className="flex items-center gap-1">
                          {(i > 0 || n > 0) && (
                            <span className="text-xs text-ui-text-3">
                              {i === 0 ? '/' : combo[0] === 'g' ? t('shell.sc.then') : '+'}
                            </span>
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
    </>
  )
}
