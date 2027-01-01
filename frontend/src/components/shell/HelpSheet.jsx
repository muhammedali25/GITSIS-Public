import { RouteButton } from '../common/ButtonMotions.jsx'
import useWindowDismiss from '../../hooks/useWindowDismiss.js'
// ============================================================================
//  HelpSheet.jsx — "Yardım" yan sayfası (madde 28, 48): sağdan açılır; aranabilir kısa "nasıl
//  yapılır" kartları + klavye kısayolları bağlantısı. Yönetim konsolu kendi kartlarını verir.
//  Arama sözcük sözcüktür; `help.card.<id>.words` yalnız aranır, ekranda yazılmaz.
//  Modal değildir: Esc kapatır, odak açılışta arama kutusuna gider ve kapanınca iade edilir.
//  U40: açılan her kartın altında anlattığı yere götüren tek "Oraya git" düğmesi vardır
//  (`onGo(page)` verilirse o; yoksa yönlendirici içinde etkin projenin sayfasına gidilir).
//  Durum sözlüğü doküman rozetleriyle aynı aşama adlarını kullanır.
// ============================================================================
import { Fragment, useEffect, useLayoutEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useInRouterContext, useNavigate, useLocation } from 'react-router-dom'
import { useLang } from '../../context/LanguageContext.jsx'
import { foldLoose } from '../../utils/search.js'
import { ShortcutSearch } from './ShortcutsHelp.jsx'
import PreferencesFrame, { FrameSearch } from '../common/PreferencesFrame.jsx'
import ToolbarIcon from './ToolbarIcon.jsx'
import { IconBook } from '../common/glyphs.jsx'
import { APP_VERSION_LABEL } from '../../utils/appVersion.js'
import { IconClose, IconKeyboard, IconHistory } from '../common/Icons.jsx'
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
  account: 'account?section=profile',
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
  onDismiss = onClose,
  guideRequest = null,
  initialSection = 'guide',
  projectTerms = [],
  fromSettings = false,
  signedIn = false,
  onShortcuts = null,
  onGlossary = null,
  onProfile = null,
  returnFocus = null,
  onGo = null,
  canGo = null,
  cards: allCards = HELP_CARDS,
  targets = HELP_TARGETS,
  showStatus = true,
  embedded = false,
}) {
  const { lang, t } = useLang()
  const uid = useId()
  const inRouter = useInRouterContext()
  const [query, setQuery] = useState('')
  const [openId, setOpenId] = useState(null)
  const [topic, setTopic] = useState('guide')
  const [closedMatches, setClosedMatches] = useState([])
  function changeQuery(value) {
    setQuery(value)
    setClosedMatches([])
    if (value && topic === 'notes') setTopic('about')
  }
  function selectTopic(next) {
    setTopic(['glossary', 'shortcuts', 'notes', 'extras', 'about'].includes(next) ? next : 'guide')
    setQuery('')
    setClosedMatches([])
    setOpenId(null)
  }
  const input = useRef(null)
  const opener = useRef(null)
  const interrupted = useRef(false)
  useWindowDismiss(open && !embedded, () => {
    interrupted.current = true
    onClose?.()
  })

  useLayoutEffect(() => {
    if (!open) return undefined
    opener.current = returnFocus?.current || document.activeElement
    if (returnFocus) returnFocus.current = null
    if (!interrupted.current) {
      setQuery('')
      if (embedded) selectTopic(initialSection)
    }
    interrupted.current = false
    const raf = requestAnimationFrame(() => {
      if (!interrupted.current) input.current?.querySelector('input')?.focus()
    })
    return () => {
      cancelAnimationFrame(raf)
      const el = opener.current
      if (!interrupted.current && el && typeof el.focus === 'function' && document.contains(el))
        el.focus({ preventScroll: true })
    }
  }, [open, embedded, returnFocus, initialSection])
  useEffect(() => {
    if (!guideRequest) return
    selectTopic(guideRequest.section)
    input.current?.querySelector('input')?.focus({ preventScroll: true })
  }, [guideRequest])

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
      <RouteButton
        type="button"
        onClick={go}
        data-testid={`help-go-${id}`}
        aria-label={t('eksikD.help.goAria', { place: t(`help.card.${id}.title`) })}
        className="ui-focus mx-3 mb-3 inline-flex items-center gap-1.5 rounded-md border border-ui-field bg-ui-surface px-2.5 py-1 text-[13px] font-semibold text-ui-accent-soft-fg hover:bg-ui-surface-3"
      >
        {t('eksikD.help.go')}
      </RouteButton>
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

  const filter = (
    <div ref={input} className={embedded ? 'gp-search-row' : 'border-b border-ui-line px-4 py-3'}>
      {embedded ? (
        <FrameSearch
          label={t('help.search')}
          value={query}
          onChange={changeQuery}
          data-testid="help-search"
        />
      ) : (
        <SearchInput
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('help.search')}
          aria-label={t('help.search')}
          data-testid="help-search"
        />
      )}
    </div>
  )
  const sections = (
    <>
      {cards.length === 0 && (embedded || !statusShown) && (
        <p
          role="status"
          className="py-6 text-center text-[13px] text-ui-text-3"
          data-testid="help-empty"
        >
          {t('help.none')}
        </p>
      )}
      {cards.map((id) => {
        const expanded = query ? !closedMatches.includes(id) : openId === id
        function toggleAnswer() {
          if (query)
            setClosedMatches((prev) =>
              prev.includes(id) ? prev.filter((key) => key !== id) : [...prev, id],
            )
          else setOpenId((prev) => (prev === id ? null : id))
        }
        const answer = (
          <>
            <p className="px-3 pb-3 text-[13px] leading-5 text-ui-text-2">
              {t(`help.card.${id}.body`)}
            </p>
            {goButton(id)}
          </>
        )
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
                onClick={toggleAnswer}
                className="ui-focus flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-[13px] font-semibold"
              >
                {t(`help.card.${id}.title`)}
                {embedded ? (
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    strokeWidth="2"
                    fill="none"
                    stroke="currentColor"
                    strokeLinecap="round"
                    aria-hidden="true"
                    data-still=""
                    className="gx-answer-mark"
                  >
                    <path d="M5 12h14" />
                    <path d="M12 5v14" />
                  </svg>
                ) : (
                  <span aria-hidden="true" className="text-ui-text-3">
                    {expanded ? '−' : '+'}
                  </span>
                )}
              </button>
            </h3>
            {embedded ? (
              <div
                className="gx-answer"
                id={uid + '-' + id}
                aria-hidden={!expanded}
                inert={expanded ? undefined : ''}
              >
                <div>{answer}</div>
              </div>
            ) : (
              expanded && <div id={uid + '-' + id}>{answer}</div>
            )}
          </section>
        )
      })}
      {!embedded && statusShown && (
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
    </>
  )
  const actions = !embedded && onShortcuts && (
    <div
      className={
        embedded
          ? 'gx-help-actions'
          : 'flex flex-wrap items-center gap-x-3 border-t border-ui-line px-4 py-3'
      }
    >
      {onGlossary && (
        <button
          type="button"
          onClick={onGlossary}
          data-testid="help-glossary"
          className="ui-focus inline-flex items-center gap-2 rounded-md px-1 py-1 text-[13px] font-semibold text-ui-accent-soft-fg hover:underline"
        >
          <IconBook size={embedded ? 16 : 14} />
          {t('nav.glossary')}
        </button>
      )}
      <button
        type="button"
        onClick={onShortcuts}
        data-testid="help-shortcuts"
        className="ui-focus inline-flex items-center gap-2 rounded-md px-1 py-1 text-[13px] font-semibold text-ui-accent-soft-fg hover:underline"
      >
        <IconKeyboard size={embedded ? 16 : 14} />
        {t('help.shortcuts')}
      </button>
    </div>
  )
  if (embedded) {
    const en = lang === 'en'
    const title = t('help.resources')
    const notesTitle = (en ? 'What’s new' : 'Yenilikler') + ' · GİTSİS ' + APP_VERSION_LABEL
    const guide = en ? 'User guide' : 'Kılavuz'
    const headings = {
      guide,
      glossary: t('nav.glossary'),
      shortcuts: t('help.shortcuts'),
      notes: notesTitle,
      extras: en ? 'Application resources' : 'Uygulama kaynakları',
      about: en ? 'About' : 'Hakkında',
    }
    const tabs = [
      ['guide', 'book'],
      ['glossary', 'glossary'],
      ['shortcuts', 'keys'],
      ...(onProfile ? [['extras', 'layers']] : []),
      ['about', 'info'],
    ]
    const current = topic === 'notes' ? 'about' : topic
    const statusTitle = t('eksikD.help.status.title')
    const matches = (row) =>
      hasWords(words, [row.code, row.label, row.description].filter(Boolean).join(' '))
    // Her bağlantı tek yerde: Yenilikler Hakkında'da, profil Uygulama kaynakları'nda.
    const releaseLinks = [
      {
        key: 'notes',
        label: en ? 'What’s new' : 'Yenilikler',
        description: notesTitle,
        icon: <IconHistory size={16} />,
        run: () => selectTopic('notes'),
      },
    ]
    const profileLinks = onProfile
      ? [
          {
            key: 'profile',
            label: en ? 'Profile and version' : 'Profil ve sürüm bilgisi',
            icon: <ToolbarIcon name="account" />,
            run: onProfile,
          },
        ]
      : []
    const about = [
      { key: 'app', label: en ? 'Application' : 'Uygulama', description: t('app.name') },
      { key: 'release', label: t('account.profile.version'), description: APP_VERSION_LABEL },
      ...(signedIn
        ? [
            {
              key: 'session',
              label: en ? 'Session' : 'Oturum',
              description:
                import.meta.env.VITE_GITSIS_DEMO === 'true'
                  ? en
                    ? 'Demo session'
                    : 'Deneme oturumu'
                  : en
                    ? 'Signed in'
                    : 'Oturum açık',
            },
          ]
        : []),
      // Ortam yalnız bilindiğinde yazılır.
      ...(import.meta.env.VITE_GITSIS_DEMO === 'true'
        ? [
            {
              key: 'environment',
              label: en ? 'Environment' : 'Ortam',
              description: en ? 'Demo' : 'Deneme ortamı',
            },
          ]
        : []),
    ].filter(matches)
    const resourceRows = (source) =>
      source.filter(matches).map((link) => (
        <RouteButton
          key={link.key}
          type="button"
          className="gx-resource-row ui-focus"
          onClick={link.run}
        >
          {link.icon}
          <span>{link.label}</span>
        </RouteButton>
      ))
    const releaseRows = resourceRows(releaseLinks)
    const profileRows = resourceRows(profileLinks)
    const extraRows =
      topic === 'about'
        ? releaseRows
        : topic === 'extras'
          ? profileRows
          : [...profileRows, ...releaseRows]
    const visibleTerms =
      topic === 'glossary'
        ? projectTerms
            .map((entry) => ({
              key: entry.id,
              label: entry.term || entry.title || entry.text_id,
              code: entry.text_id,
              description: entry.definition,
            }))
            .filter(matches)
        : []
    const visibleStages = showStatus
      ? terms.filter(
          (row) =>
            matches(row) ||
            hasWords(words, statusTitle) ||
            (lang === 'tr' && hasWords(words, 'inceleme')),
        )
      : []
    const vocabulary = (rows) => (
      <dl className="gx-definition-list">
        {rows.map((row) => (
          <div key={row.key}>
            <dt>{row.label}</dt>
            <dd>{row.description || '—'}</dd>
          </div>
        ))}
      </dl>
    )
    return (
      <div
        className="gx-guide"
        data-testid="help-sheet"
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing)
            return
          event.stopPropagation()
          event.preventDefault()
          if (query) changeQuery('')
          else if (topic === 'notes') selectTopic('extras')
          else onDismiss()
        }}
      >
        <PreferencesFrame
          guide
          active={topic}
          title={title}
          filter={filter}
          onDone={onDismiss}
          action={
            fromSettings && (
              <button
                type="button"
                onClick={onDismiss}
                className="ui-focus gp-help-link"
                aria-label={t('shell.rail.settings')}
              >
                <ToolbarIcon name="back" />
                <span>{t('shell.rail.settings')}</span>
              </button>
            )
          }
          nav={
            <nav className="gp-rail" data-settings-glass="" aria-label={title}>
              {tabs.map(([key, icon]) => (
                <Fragment key={key}>
                  {key === 'extras' && <span className="gx-guide-separator" aria-hidden="true" />}
                  <button
                    type="button"
                    aria-current={current === key ? 'location' : undefined}
                    data-testid={'help-' + key}
                    onClick={() => selectTopic(key)}
                  >
                    <ToolbarIcon name={icon} />
                    {headings[key]}
                  </button>
                </Fragment>
              ))}
            </nav>
          }
        >
          <section
            className="gp-section gx-guide-card"
            data-help-topic={topic}
            data-settings-glass=""
          >
            <h2>{headings[topic]}</h2>
            {topic === 'extras' || topic === 'about' ? (
              <>
                {topic === 'about' && about.length > 0 && vocabulary(about)}
                {extraRows}
                {!extraRows.length && (topic !== 'about' || !about.length) && (
                  <p role="status">{t('help.none')}</p>
                )}
              </>
            ) : topic === 'shortcuts' ? (
              <ShortcutSearch filter={query} />
            ) : topic === 'glossary' ? (
              <>
                {visibleTerms.length > 0 && vocabulary(visibleTerms)}
                {statusShown && (
                  <div data-testid="help-status-vocab">
                    <h3>{statusTitle}</h3>
                    {vocabulary(visibleStages)}
                    {hasWords(words, archive) && <p>{archive}</p>}
                  </div>
                )}
                {!visibleTerms.length && !statusShown && <p role="status">{t('help.none')}</p>}
                {onGlossary && (
                  <RouteButton
                    type="button"
                    className="ui-focus gx-open-vocabulary"
                    onClick={onGlossary}
                  >
                    {en ? 'Open project glossary' : 'Proje sözlüğünü aç'}{' '}
                  </RouteButton>
                )}
              </>
            ) : topic === 'notes' ? (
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
            ) : (
              <>
                {(!words.length || cards.length > 0 || !extraRows.length) && sections}
                {words.length > 0 && profileRows.length > 0 && (
                  <div className="gx-extra-results">
                    <h3>{headings.extras}</h3>
                    {profileRows}
                  </div>
                )}
                {words.length > 0 && releaseRows.length > 0 && (
                  <div className="gx-extra-results">
                    <h3>{headings.about}</h3>
                    {releaseRows}
                  </div>
                )}
              </>
            )}
          </section>
        </PreferencesFrame>
      </div>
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
          {onGlossary && (lang === 'en' ? ' · User guide' : ' · Kullanım kılavuzu')}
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
      {filter}
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-3">{sections}</div>
      {actions}
    </aside>,
    document.body,
  )
}
