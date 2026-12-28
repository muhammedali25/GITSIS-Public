// Isolated development entry. No application shell, API client or session provider.
import { createRoot } from 'react-dom/client'
import { useState } from 'react'
import {
  Button,
  IconButton,
  Badge,
  SearchInput,
  Tabs,
  tabPanelProps,
  SkeletonRows,
} from '../components/ui/index.js'
import { IconMoon, IconSun, IconEdit, IconCheck, IconClose } from '../components/common/Icons.jsx'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '../index.css'
import '../styles/motion-feedback.css'

const examples = [
  ['Kütüphane kullanım rehberi', 'Taslak', 'neutral'],
  ['Okuma salonu kuralları', 'İncelemede', 'accent'],
  ['Üyelik formu', 'Düzeltme istendi', 'warn'],
  ['Kitap iade çizelgesi', 'Onaylandı', 'ok'],
]
const tabs = [
  { key: 'list', label: 'Belge listesi' },
  { key: 'style', label: 'Renk ve yazı' },
  { key: 'loading', label: 'Yükleme' },
]
const tokens = [
  'bg',
  'surface',
  'surface-2',
  'line',
  'text',
  'text-2',
  'accent',
  'focus',
  'ok',
  'warn',
  'err',
  'info',
]

function UiCatalog() {
  const [dark, setDark] = useState(false)
  const [tab, setTab] = useState('list')
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState(null)
  const [titles, setTitles] = useState(examples.map(([title]) => title))
  const [message, setMessage] = useState('')
  const visible = examples
    .map((_, i) => i)
    .filter((i) => titles[i].toLocaleLowerCase('tr').includes(query.trim().toLocaleLowerCase('tr')))
  return (
    <main className="min-h-screen bg-ui-bg px-4 py-8 text-ui-text md:px-10">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-ui-accent-soft-fg">GİTSİS · YEREL ÖRNEKLER</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight">Bileşen kataloğu</h1>
          </div>
          <Button onClick={() => setDark(document.documentElement.classList.toggle('dark'))}>
            {dark ? <IconSun size={16} /> : <IconMoon size={16} />}
            {dark ? 'Açık tema' : 'Koyu tema'}
          </Button>
        </header>
        <p className="text-sm text-ui-text-2">
          Bu örnekler yalnızca bu sayfada çalışır. Yenilediğinizde değişiklikler silinir.
        </p>
        <Tabs idPrefix="gallery" tabs={tabs} value={tab} onChange={setTab} ariaLabel="Örnekler" />
        <section {...tabPanelProps('gallery', tab)} className="space-y-4">
          {tab === 'style' ? (
            <>
              <h2 className="text-xl font-semibold">Bölüm başlığı</h2>
              <p>Gövde metni · Çığ, ölçü, ışık, İstanbul, 0123456789</p>
              <p className="text-sm text-ui-text-2">Yardımcı bilgi · Şube 03</p>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                {tokens.map((token) => (
                  <div key={token}>
                    <div
                      className="h-12 rounded-lg border border-ui-line"
                      style={{ backgroundColor: 'rgb(var(--ui-' + token + '))' }}
                    />
                    <code className="text-xs">--ui-{token}</code>
                  </div>
                ))}
              </div>
            </>
          ) : tab === 'loading' ? (
            <SkeletonRows rows={4} label="Yükleme örneği" />
          ) : (
            <>
              <SearchInput
                aria-label="Belge ara"
                value={query}
                placeholder="Belge ara"
                onChange={(event) => setQuery(event.target.value)}
              />
              <ul className="divide-y divide-ui-line rounded-xl bg-ui-surface px-3">
                {visible.map((i) => (
                  <li key={i} className="flex flex-wrap items-center gap-2 py-3">
                    {editing?.index === i ? (
                      <form
                        className="flex w-full flex-wrap items-center gap-2"
                        onSubmit={(event) => {
                          event.preventDefault()
                          if (!editing.title.trim()) return
                          setTitles(
                            titles.map((title, j) => (j === i ? editing.title.trim() : title)),
                          )
                          setEditing(null)
                          setMessage('Örnek başlık güncellendi.')
                        }}
                      >
                        <input
                          autoFocus
                          aria-label="Belge başlığı"
                          className="ui-focus min-w-0 flex-1 rounded border border-ui-field bg-ui-surface p-1"
                          value={editing.title}
                          onChange={(e) => setEditing({ index: i, title: e.target.value })}
                        />
                        <Button type="submit" variant="primary" disabled={!editing.title.trim()}>
                          <IconCheck size={15} />
                          Kaydet
                        </Button>
                        <IconButton label="Vazgeç" onClick={() => setEditing(null)}>
                          <IconClose size={16} />
                        </IconButton>
                      </form>
                    ) : (
                      <>
                        <span className="min-w-32 flex-1 break-words text-sm font-medium">
                          {titles[i]}
                        </span>
                        <Badge tone={examples[i][2]}>{examples[i][1]}</Badge>
                        <IconButton
                          label={'Düzenle · ' + titles[i]}
                          onClick={() => {
                            setEditing({ index: i, title: titles[i] })
                            setMessage('')
                          }}
                        >
                          <IconEdit size={16} />
                        </IconButton>
                      </>
                    )}
                  </li>
                ))}
              </ul>
              {!visible.length && <Button onClick={() => setQuery('')}>Aramayı temizle</Button>}
              <p role="status" className="text-sm text-ui-text-2">
                {message}
              </p>
            </>
          )}
        </section>
      </div>
    </main>
  )
}

createRoot(document.getElementById('root')).render(<UiCatalog />)
