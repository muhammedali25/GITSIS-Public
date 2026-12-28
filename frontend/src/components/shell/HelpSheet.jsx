// ============================================================================
//  HelpSheet.jsx — "Yardım" yan sayfası (madde 28, 48): sağdan açılır; aranabilir kısa "nasıl
//  yapılır" kartları + klavye kısayolları bağlantısı. Yönetim konsolu kendi kartlarını verir.
//  Arama sözcük sözcüktür; `help.card.<id>.words` yalnız aranır, ekranda yazılmaz.
//  Modal değildir: Esc kapatır, odak açılışta arama kutusuna gider ve kapanınca iade edilir.
//  U40: açılan her kartın altında anlattığı yere götüren tek "Oraya git" düğmesi vardır
//  (`onGo(page)` verilirse o; yoksa yönlendirici içinde etkin projenin sayfasına gidilir).
//  Durum sözlüğü doküman rozetleriyle aynı aşama adlarını kullanır.
// ============================================================================
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useInRouterContext, useNavigate, useLocation } from 'react-router-dom'
import { useLang } from '../../context/LanguageContext.jsx'
import { foldLoose } from '../../utils/search.js'
import { IconArrowRight, IconClose, IconKeyboard } from '../common/Icons.jsx'
import { projectPath, projectsPath } from '../../utils/routes.js'
import { SearchInput } from '../ui/index.js'
import { stages as STATUS_TERMS, stageText } from '../spec/docStage.js'
import '../../styles/shell-plus.css'

// Günlük işten uzman konulara.
export const HELP_CARDS = [
  'openProject',
  'addMember',
  'reader',
  'createDoc',
  'writeItem',
  'approval',
  'work',
  'versions',
  'linkDocs',
  'suspect',
  'mapWork',
  'groups',
  'import',
  'export',
  'matrix',
  'trash',
  'search',
  'account',
  'vModel',
]

/** Proje listesi; proje sayfası değildir. */
export const PROJECTS_TARGET = 'projects'

/** Kartın anlattığı yer: sayfa anahtarı (utils/routes.js), gerekirse `?sorgu` ile. */
export const HELP_TARGETS = {
  openProject: PROJECTS_TARGET,
  addMember: 'project-settings?tab=members',
  reader: 'spec-documents',
  createDoc: 'spec-documents',
  writeItem: 'spec-documents',
  approval: 'spec-documents',
  work: 'review',
  versions: 'snapshots',
  linkDocs: 'spec-documents',
  suspect: 'link-workbench',
  mapWork: 'spec-documents',
  groups: 'spec-documents',
  import: 'import',
  export: 'outputs',
  matrix: 'link-matrix',
  trash: 'trash',
  search: 'search',
  account: 'account',
  vModel: 'v-model-guide',
}

/** Yönetim konsolunun kartları; hedef konsolun sekmesidir. */
export const ADMIN_HELP_CARDS = [
  'adminUser',
  'adminPassword',
  'adminLead',
  'adminBackup',
  'adminLogs',
]
export const ADMIN_HELP_TARGETS = {
  adminUser: 'users',
  adminPassword: 'users',
  adminLead: 'projects',
  adminBackup: 'backup',
  adminLogs: 'logs',
}

export { STATUS_TERMS }

/** Yönlendirici içinde etkin projenin sayfasına giden düğme (yönlendirici yoksa çizilmez). */
function RouterGo({ page, search, onDone, children }) {
  const navigate = useNavigate()
  const pid = /^\/p\/([^/]+)/.exec(useLocation().pathname)?.[1] || null
  if (!pid) return null
  return children(() => {
    navigate(
      page === PROJECTS_TARGET
        ? projectsPath()
        : projectPath(decodeURIComponent(pid), page) + (search ? `?${search}` : ''),
    )
    onDone?.()
  })
}

const wordsIn = (query) =>
  foldLoose(String(query || '').trim())
    .split(/\s+/)
    .filter(Boolean)
const hasWords = (words, text) => {
  const hay = foldLoose(text)
  return words.every((word) => hay.includes(word))
}
// Eş anlamlısı yazılmamış kartta `t` anahtarı geri döner; anahtar aranmaz.
const synonymsOf = (id, t) => {
  const key = `help.card.${id}.words`
  const value = t(key)
  return value === key ? '' : value
}

/** Sorgunun her sözcüğü başlıkta, gövdede ya da eş anlamlılarda geçen kartlar (i/ı duyarsız). */
export function filterHelpCards(cards, query, t) {
  const words = wordsIn(query)
  if (!words.length) return cards
  return cards.filter((id) =>
    hasWords(
      words,
      `${t(`help.card.${id}.title`)} ${t(`help.card.${id}.body`)} ${synonymsOf(id, t)}`,
    ),
  )
}

/**
 * `onGo(page, search)`: "Oraya git" düğmesinin gezinmesi. `canGo(id)`: kişinin açamayacağı yerin
 * düğmesi çizilmez, kart kalır.
 */
export default function HelpSheet({
  open,
  onClose,
  onShortcuts = null,
  onGo = null,
  canGo = null,
  cards: allCards = HELP_CARDS,
  targets = HELP_TARGETS,
  showStatus = true,
}) {
  const { lang, t } = useLang()
  const uid = useId()
  const inRouter = useInRouterContext()
  const [query, setQuery] = useState('')
  const [openId, setOpenId] = useState(null)
  const input = useRef(null)
  const opener = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    opener.current = document.activeElement
    setQuery('')
    const raf = requestAnimationFrame(() => input.current?.querySelector('input')?.focus())
    return () => {
      cancelAnimationFrame(raf)
      const el = opener.current
      if (el && typeof el.focus === 'function' && document.contains(el)) el.focus()
    }
  }, [open])

  const cards = useMemo(() => filterHelpCards(allCards, query, t), [allCards, query, t])
  if (!open) return null

  const terms = STATUS_TERMS.map((key) => ({
    key,
    label: stageText(key, t),
    description:
      key === 'approval'
        ? t('eksikD.help.status.approval', {
            open: t('bo.state.open'),
            changes: t('bo.st.changes'),
          })
        : t(`eksikD.help.status.${key}`),
  }))
  const archive = t('eksikD.help.status.archive', { archive: t('adp.archive.tag') })
  const words = wordsIn(query)
  const statusShown =
    showStatus &&
    [
      t('eksikD.help.status.title'),
      // Arama eş anlamlıyı da bulsun, ekranda standart durum adı kalsın.
      ...(lang === 'tr' ? ['inceleme'] : []),
      ...terms.map((term) => `${term.label} ${term.description}`),
      archive,
    ].some((text) => hasWords(words, text))

  const goButton = (id) => {
    if (!targets[id] || (canGo && !canGo(id))) return null
    const [page, search = ''] = targets[id].split('?')
    const render = (go) => (
      <button
        type="button"
        onClick={go}
        data-testid={`help-go-${id}`}
        aria-label={t('eksikD.help.goAria', { place: t(`help.card.${id}.title`) })}
        className="ui-focus mx-3 mb-3 inline-flex items-center gap-1.5 rounded-md border border-ui-field bg-ui-surface px-2.5 py-1 text-[13px] font-semibold text-ui-accent-soft-fg hover:bg-ui-surface-3"
      >
        {t('eksikD.help.go')}
        <IconArrowRight size={13} />
      </button>
    )
    if (onGo)
      return render(() => {
        onGo(page, search)
        onClose?.()
      })
    if (!inRouter) return null
    return (
      <RouterGo page={page} search={search} onDone={onClose}>
        {render}
      </RouterGo>
    )
  }

  return createPortal(
    <aside
      role="complementary"
      aria-labelledby={`${uid}-title`}
      data-testid="help-sheet"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onClose()
        }
      }}
      className="gx-help-sheet fixed inset-y-0 right-0 z-[65] flex w-[min(24rem,100vw)] flex-col border-l border-ui-line bg-ui-surface text-ui-text shadow-e3"
    >
      <header className="flex items-center gap-2 border-b border-ui-line px-4 py-3">
        <h2 id={`${uid}-title`} className="min-w-0 flex-1 text-sm font-bold">
          {t('help.title')}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('help.close')}
          title={t('help.close')}
          data-testid="help-close"
          className="ui-focus inline-flex h-7 w-7 items-center justify-center rounded-md text-ui-text-2 hover:bg-ui-surface-3"
        >
          <IconClose size={14} />
        </button>
      </header>
      <div ref={input} className="border-b border-ui-line px-4 py-3">
        <SearchInput
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('help.search')}
          aria-label={t('help.search')}
          data-testid="help-search"
        />
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-3">
        {cards.length === 0 && !statusShown && (
          <p
            role="status"
            className="py-6 text-center text-[13px] text-ui-text-3"
            data-testid="help-empty"
          >
            {t('help.none')}
          </p>
        )}
        {cards.map((id) => {
          const expanded = Boolean(query) || openId === id
          return (
            <section
              key={id}
              data-testid={`help-card-${id}`}
              className="rounded-lg border border-ui-line bg-ui-surface-2"
            >
              <h3 className="m-0">
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={`${uid}-${id}`}
                  onClick={() => setOpenId(openId === id ? null : id)}
                  className="ui-focus flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-[13px] font-semibold"
                >
                  {t(`help.card.${id}.title`)}
                  <span aria-hidden="true" className="text-ui-text-3">
                    {expanded ? '−' : '+'}
                  </span>
                </button>
              </h3>
              {expanded && (
                <div id={`${uid}-${id}`}>
                  <p className="px-3 pb-3 text-[13px] leading-5 text-ui-text-2">
                    {t(`help.card.${id}.body`)}
                  </p>
                  {goButton(id)}
                </div>
              )}
            </section>
          )
        })}
        {statusShown && (
          <section
            data-testid="help-status-vocab"
            aria-labelledby={`${uid}-status`}
            className="rounded-lg border border-ui-line bg-ui-surface-2 px-3 py-2"
          >
            <h3 id={`${uid}-status`} className="m-0 text-[13px] font-semibold">
              {t('eksikD.help.status.title')}
            </h3>
            <dl className="mt-1 space-y-1 text-[13px] leading-5">
              {terms.map(({ key, label, description }) => (
                <div key={key}>
                  <dt className="font-semibold text-ui-text">{label}</dt>
                  <dd className="m-0 text-ui-text-2">{description}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-2 text-[13px] leading-5 text-ui-text-2">{archive}</p>
          </section>
        )}
      </div>
      {onShortcuts && (
        <footer className="border-t border-ui-line px-4 py-3">
          <button
            type="button"
            onClick={onShortcuts}
            data-testid="help-shortcuts"
            className="ui-focus inline-flex items-center gap-2 rounded-md px-1 py-1 text-[13px] font-semibold text-ui-accent-soft-fg hover:underline"
          >
            <IconKeyboard size={14} />
            {t('help.shortcuts')}
          </button>
        </footer>
      )}
    </aside>,
    document.body,
  )
}
