// ============================================================================
//  HelpSheet.jsx — "Yardım" yan sayfası (madde 28): sağdan açılır; aranabilir kısa "nasıl yapılır"
//  kartları (belge oluştur, belgeleri bağla, madde yaz, içe aktar, onaya gönder, matris al, dışa
//  aktar, haritada çalışma, hesap ve görünüm) + klavye kısayolları bağlantısı. Kullanım kılavuzu PDF'i yalnız çalışan arayüzü anlatmaz
//  ve sunucudan sunulmaz; bu yüzden bağlantısı YOKTUR (kartlar arayüzden yazıldı).
//  Modal değildir: Esc kapatır, odak açılışta arama kutusuna gider ve kapanınca iade edilir.
//  U40: açılan her kartın altında anlattığı yere götüren tek "Oraya git" düğmesi vardır
//  (`onGo(page)` verilirse o; yoksa yönlendirici içinde etkin projenin sayfasına gidilir).
//  Kartların sonunda belge onayı durum sözlüğü vardır (Taslak, Onayda, Düzeltme istendi, Onaylandı,
//  Geçersiz); onay belge düzeyindedir, madde başı "reddedildi" yoktur (07-belge-onayi).
// ============================================================================
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useInRouterContext, useNavigate, useLocation } from 'react-router-dom'
import { useLang } from '../../context/LanguageContext.jsx'
import { foldLoose } from '../../utils/search.js'
import { IconArrowRight, IconClose, IconKeyboard } from '../common/Icons.jsx'
import { projectPath } from '../../utils/routes.js'
import { SearchInput } from '../ui/index.js'
import '../../styles/shell-plus.css'

export const HELP_CARDS = [
  'createDoc',
  'linkDocs',
  'mapWork',
  'vModel',
  'writeItem',
  'import',
  'approval',
  'matrix',
  'export',
  'account',
]

/** Kartın anlattığı yer (sayfa anahtarı, utils/routes.js). */
export const HELP_TARGETS = {
  createDoc: 'spec-documents',
  linkDocs: 'spec-documents',
  mapWork: 'spec-documents',
  vModel: 'v-model-guide',
  writeItem: 'spec-documents',
  import: 'import',
  approval: 'spec-documents',
  matrix: 'outputs',
  export: 'spec-documents',
  account: 'account',
}

/** Durum sözlüğü: belge onayının durum adları (ad: eksikD.help.term.*, açıklama: eksikD.help.status.*). */
export const STATUS_TERMS = ['draft', 'open', 'changes', 'completed', 'obsolete']

/** Yönlendirici içinde etkin projenin sayfasına giden düğme (yönlendirici yoksa çizilmez). */
function RouterGo({ page, onDone, children }) {
  const navigate = useNavigate()
  const pid = /^\/p\/([^/]+)/.exec(useLocation().pathname)?.[1] || null
  if (!pid) return null
  return children(() => {
    navigate(projectPath(decodeURIComponent(pid), page))
    onDone?.()
  })
}

/** Kart listesi, sorguya göre süzülmüş (başlık + gövde; Türkçe i/ı duyarsız). */
export function filterHelpCards(cards, query, t) {
  const q = foldLoose(String(query || '').trim())
  if (!q) return cards
  return cards.filter((id) =>
    foldLoose(`${t(`help.card.${id}.title`)} ${t(`help.card.${id}.body`)}`).includes(q),
  )
}

export default function HelpSheet({ open, onClose, onShortcuts, onGo = null }) {
  const { t } = useLang()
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

  const cards = useMemo(() => filterHelpCards(HELP_CARDS, query, t), [query, t])
  const statusShown = useMemo(() => {
    const q = foldLoose(String(query || '').trim())
    if (!q) return true
    const text = [
      t('eksikD.help.status.title'),
      ...STATUS_TERMS.map((k) => `${t(`eksikD.help.term.${k}`)} ${t(`eksikD.help.status.${k}`)}`),
    ].join(' ')
    return foldLoose(text).includes(q)
  }, [query, t])
  if (!open) return null

  const goButton = (id) => {
    const page = HELP_TARGETS[id]
    if (!page) return null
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
        onGo(page)
        onClose?.()
      })
    if (!inRouter) return null
    return (
      <RouterGo page={page} onDone={onClose}>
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
              {STATUS_TERMS.map((k) => (
                <div key={k}>
                  <dt className="inline font-semibold text-ui-text">
                    {t(`eksikD.help.term.${k}`)}:
                  </dt>{' '}
                  <dd className="inline text-ui-text-2">{t(`eksikD.help.status.${k}`)}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
      </div>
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
    </aside>,
    document.body,
  )
}
