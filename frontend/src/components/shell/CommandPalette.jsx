import { flyTo, point, cancelFlight } from '../../utils/buttonMotion.js'
import { Segments } from '../common/ButtonMotions.jsx'
import useWindowDismiss from '../../hooks/useWindowDismiss.js'
// Ctrl/⌘ K — komut paleti ve genel arama.
import { motionDuration } from '../../utils/motionTempo.js'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { canMove, easeOut, rememberCommand } from '../../utils/navigationMotion.js'
import { subscribeMotion } from '../../utils/motion.js'
import { themeTraits } from '../../utils/themeTraits.js'
import { useLang } from '../../context/LanguageContext.jsx'
import ToolbarIcon from './ToolbarIcon.jsx'
import { IconLayers, IconHistory, IconBell } from '../common/Icons.jsx'
import { IconBolt, IconForm, IconBook, IconBookmark } from '../common/glyphs.jsx'
import HighlightedText from '../search/HighlightedText.jsx'
import StageBadge from '../spec/StageBadge.jsx'
import { isAbort } from '../../services/searchService.js'
import { parseCommandIntent } from './actions/commandIntents.js'
import { isDefectCode } from './defectSearch.js'
import { mapFinder } from '../docmap/mapFinder.js'
import { StarGlyph } from './FavoriteStar.jsx'
import { favoriteKey } from './useFavorites.js'
import {
  buildResults,
  currentFavorites,
  groupServerResults,
  matchRanges,
  paletteQuery,
  recordKey,
} from './paletteResults.js'
import '../../styles/motion-shell.css'

export { buildResults, groupServerResults }

const SERVER_MIN_CHARS = 2
const SERVER_DEBOUNCE_MS = 250
const MAP_ROWS = 5
const FILTERS = [
  ['all', 'palette.all'],
  ['pages', 'shell.palette.group.pages'],
  ['actions', 'shell.palette.group.actions'],
  ['records', 'palette.records'],
]

const RESULT_SYMBOLS = {
  account: 'account',
  'account:appearance': 'palette',
  'account:accessibility': 'globe',
  'account:shortcuts': 'keys',
  'project-settings': 'settings',
  glossary: 'glossary',
  'act:guide': 'help',
  'act:shortcuts': 'keys',
  search: 'search',
}

function ResultMark({ group, item }) {
  if (group === 'actions' || group === 'pages') {
    const target = item.page ?? item.run?.page
    const symbol = RESULT_SYMBOLS[item.id] || RESULT_SYMBOLS[target]
    if (symbol) return <ToolbarIcon name={symbol} />
    if (String(item.id).startsWith('new:')) return <ToolbarIcon name="plus" />
    if (target === 'notifications') return <IconBell size={16} />
    if (target === 'audit') return <IconHistory size={16} />
  }
  const Icon = RESULT_ICONS[group] || IconForm
  return <Icon size={16} />
}

const RESULT_ICONS = {
  actions: IconBolt,
  command: IconBolt,
  recent: IconHistory,
  glossary: IconBook,
  pages: IconLayers,
  favorites: IconBookmark,
}

function groupLabel(group, t) {
  if (group.id === 'command') return t('cmd.group')
  if (group.id === 'map') return t('palette.onMap')
  if (group.id === 'specDocuments') return t('sn.ws.docs')
  if (group.id === 'srv-all') return t('nav2.pal.group.all')
  if (group.id === 'srv:defect') return t('s10.def.nav')
  if (group.type) return t(`nav2.pal.group.${group.type}`)
  return t(`shell.palette.group.${group.id}`)
}

function commandOption(intent, t) {
  const { kind, codes } = intent
  const labels = {
    open: () => t('cmd.palette.open', { code: codes[0] }),
    link: () => t('cmd.palette.link', { source: codes[0], target: codes[1] }),
  }
  return { id: `cmd:${kind}`, intent, label: labels[kind]() }
}

// Ölçümleri palete göre al. Pencerenin girişi ve listenin kayması sıralama değişikliği değildir.
function useResultMotion(listRef, entries) {
  const positions = useRef(null)
  const animations = useRef(new Map())
  useLayoutEffect(() => {
    const list = listRef.current
    const running = animations.current
    const stop = () => {
      for (const effect of running.values()) effect.cancel()
      running.clear()
    }
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const unsubscribe = subscribeMotion(stop)
    media?.addEventListener?.('change', stop)
    list.addEventListener('scroll', stop)
    return () => {
      unsubscribe()
      media?.removeEventListener?.('change', stop)
      list.removeEventListener('scroll', stop)
      positions.current = null
      stop()
    }
  }, [listRef])

  useLayoutEffect(() => {
    const list = listRef.current
    const running = animations.current
    if (!list || !entries.length || !canMove()) {
      for (const effect of running.values()) effect.cancel()
      running.clear()
      positions.current = null
      return
    }
    // Saydam camda kayan satırların yazıları üst üste biner; Modern'de satır doğrudan yerine gelir.
    const slides = !themeTraits().glass
    const before = positions.current
    const top = list.scrollTop
    const bounds = list.getBoundingClientRect()
    const rows = list.getElementsByClassName('gx-palette-option')
    const after = new Map()
    const changes = []
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]
      const y = row.offsetTop - top
      if (y >= bounds.height) break
      if (y + row.offsetHeight <= 0) continue
      const key = row.dataset.optionKey
      after.set(key, y)
      if (before && top !== before.top) continue
      const old = before?.rows.get(key)
      if (!slides) continue
      if (old == null) changes.push([row, 4, true])
      else if (old !== y) {
        // Hızlı yazarken son hedef yerine o anda görünen konumdan devam et.
        const offset = running.has(row) ? row.getBoundingClientRect().top - bounds.top - y : 0
        changes.push([row, old + offset - y, false])
      }
    }
    positions.current = { top, rows: after }
    // Dosya ve sunucu yanıtı ayrı gelir. Yerinde kalan satırın girişini kesme.
    for (const [row, effect] of running) {
      if (row.isConnected && after.has(row.dataset.optionKey)) continue
      effect.cancel()
      running.delete(row)
    }
    // Simge ve işlem hedefleri görünür sonuçla aynı konumda kalır.
    changes.forEach(([row, dy, entering], i) => {
      running.get(row)?.cancel()
      const effect = row.animate(
        [
          { transform: `translateY(${dy}px)`, opacity: entering ? 0.7 : 1 },
          { transform: 'none', opacity: 1 },
        ],
        {
          duration: motionDuration(entering ? 270 : 295),
          delay: entering && !before ? (i * motionDuration(120)) / changes.length : 0,
          easing: easeOut,
          fill: 'backwards',
        },
      )
      running.set(row, effect)
      effect.onfinish = () => {
        if (running.get(row) === effect) running.delete(row)
      }
    })
  }, [entries, listRef])
}

export default function CommandPalette({ open, ...props }) {
  // Her açılış kendi sorgusuyla başlar. Kapanan paletin yanıtları yeni palete taşınmaz.
  const draft = useRef(null)
  return open ? <PaletteDialog {...props} draft={draft} /> : null
}

function PaletteDialog({
  draft,
  onClose,
  pages,
  actions,
  records,
  recent,
  loadDocuments,
  onRun,
  searchText,
  commandCapabilities,
  // Sık kullanılanlar (madde 23): satırlar + yıldız anahtarları (`tür:kimlik`) + değiştirici.
  favorites,
  favoriteKeys,
  onToggleFavorite,
  serverDebounceMs = SERVER_DEBOUNCE_MS,
  // "Etki analizi" uzman modülü kapalıyken kayıt satırlarında etki kısayolu (Alt+Enter) sunulmaz.
  impactEnabled = true,
}) {
  const { t } = useLang()
  const uid = useId()
  const inputRef = useRef(null)
  const panelRef = useRef(null)
  const listRef = useRef(null)
  const flight = useRef(null)
  useLayoutEffect(() => {
    const owner = listRef.current
    return () => {
      flight.current = null
      cancelFlight(owner)
    }
  }, [])
  async function favorite(button, item, starred) {
    const owner = listRef.current
    const token = Symbol()
    flight.current = token
    cancelFlight(owner)
    const star = button.querySelector('svg')
    const origin = point(button)
    const group = () => owner.querySelector('[data-favorites-heading]')
    const from = starred ? point(group()) || origin : origin
    const result = await onToggleFavorite(item.fav, item)
    if (flight.current !== token || !owner?.isConnected || typeof result !== 'boolean') return
    const heading = group()
    const target = result && point(heading) ? heading : button
    if (target.isConnected) flyTo(from, target, star, !result, null, owner)
  }
  const keyboardSelection = useRef(false)
  const [query, setQuery] = useState(() => draft.current?.query || '')
  const [filter, setFilter] = useState(() => draft.current?.filter || 'all')
  const lostWindow = useRef(false)
  useWindowDismiss(true, () => {
    draft.current = { query, filter }
    lostWindow.current = true
    onClose()
  })
  // On touch devices the keyboard can shrink the visual viewport without changing dvh.
  useLayoutEffect(() => {
    const viewport = window.visualViewport
    const panel = panelRef.current
    if (!viewport || !panel) return
    const fit = () => {
      panel.style.setProperty('--search-height', viewport.height + 'px')
      panel.style.setProperty('--search-offset', viewport.offsetTop + 'px')
    }
    fit()
    viewport.addEventListener('resize', fit)
    viewport.addEventListener('scroll', fit)
    return () => {
      viewport.removeEventListener('resize', fit)
      viewport.removeEventListener('scroll', fit)
    }
  }, [])
  const [activeKey, setActiveKey] = useState(null)
  const [files, setFiles] = useState(null)
  const [fileAttempt, setFileAttempt] = useState(0)
  const [server, setServer] = useState(null)
  const [finder] = useState(mapFinder)
  const { mode, text, prefix } = paletteQuery(query, filter)
  // Kabuk, geçerli proje ve okuma yetkisi hazır olduğunda kayıt açmaya izin verir.
  const canRead = commandCapabilities?.open !== false
  const fileLoader = canRead ? loadDocuments : undefined
  const fileResult = files?.loader === fileLoader && files?.attempt === fileAttempt ? files : null
  const documents = fileResult?.items

  useLayoutEffect(() => {
    draft.current = null
    const opener = document.activeElement
    inputRef.current?.focus({ preventScroll: true })
    return () => {
      if (!lostWindow.current && opener?.isConnected) opener.focus?.({ preventScroll: true })
    }
  }, [draft])

  useEffect(() => {
    setFiles(null)
    if (!fileLoader) return
    let alive = true
    const load = async () => {
      let items
      try {
        items = await fileLoader()
      } catch {
        // Sunucu ayrıntılarını göstermeden yalnızca dosyalar için yeniden deneme sun.
        items = null
      }
      if (alive) {
        setFiles({
          loader: fileLoader,
          attempt: fileAttempt,
          items: Array.isArray(items) ? items : undefined,
        })
      }
    }
    load()
    return () => {
      alive = false
    }
  }, [fileLoader, fileAttempt])

  const parsedIntent = useMemo(() => {
    if (!canRead || !commandCapabilities || mode === 'records' || mode === 'pages') return null
    const result = parseCommandIntent(mode === 'actions' ? `> ${text}` : text)
    return result && commandCapabilities[result.kind] ? result : null
  }, [canRead, commandCapabilities, mode, text])
  const hiddenDefects =
    canRead &&
    commandCapabilities?.defects === 'hidden' &&
    ((mode !== 'pages' && isDefectCode(text)) ||
      (parsedIntent?.kind === 'open' && isDefectCode(parsedIntent.codes[0])))
  const intent = hiddenDefects ? null : parsedIntent

  const visibleFavorites = useMemo(
    () => (commandCapabilities ? currentFavorites(favorites, pages, records) : favorites),
    [commandCapabilities, favorites, pages, records],
  )
  const instantGroups = useMemo(
    () =>
      buildResults({
        query,
        filter,
        pages,
        actions,
        records,
        documents,
        recent,
        favorites: visibleFavorites,
        canRead,
      }),
    [query, filter, pages, actions, records, documents, recent, visibleFavorites, canRead],
  )

  const canSearchText =
    canRead && Boolean(searchText) && !intent && (mode === 'all' || mode === 'records')
  const serverEligible = canSearchText && text.length >= SERVER_MIN_CHARS
  useEffect(() => {
    setServer(null)
    if (!serverEligible) return
    const ctl = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const res = await searchText(text, { signal: ctl.signal })
        if (ctl.signal.aborted) return
        const items = res?.items || []
        setServer({
          searchText,
          text,
          items,
          total: Number(res?.total ?? items.length),
          defects: res?.defects,
          similar: res?.similar === true,
          error: res?.error,
        })
      } catch (e) {
        if (!ctl.signal.aborted) setServer({ searchText, text, error: !isAbort(e) })
      }
    }, serverDebounceMs)
    return () => {
      clearTimeout(timer)
      ctl.abort()
    }
  }, [serverEligible, text, searchText, serverDebounceMs])

  const response =
    serverEligible && server?.text === text && server.searchText === searchText ? server : null
  const serverGroups = useMemo(() => {
    if (!response?.items) return []
    const seen = new Set(instantGroups.flatMap((g) => g.items.map(recordKey)))
    const groups = groupServerResults(response.items, seen)
    const defects =
      commandCapabilities?.defects === 'enabled' && isDefectCode(text) && response.defects?.length
    // Sonuç çıkmasa da aynı sözcükle arama sayfasına geçilebilir. Hata, gizli modül ve tam bulunan
    // kusur kodunda bu satırın gideceği yer boş kalırdı.
    if (response.total > 0 || (!response.error && !hiddenDefects && !defects))
      groups.push({
        id: 'srv-all',
        items: [
          {
            id: 'srv-all',
            label:
              response.total > 0
                ? t('nav2.pal.allResults', { n: response.total })
                : t('nav2.pal.openSearch'),
            query: text,
          },
        ],
      })
    if (defects) groups.unshift({ id: 'srv:defect', items: response.defects })
    return groups
  }, [response, text, instantGroups, t, commandCapabilities?.defects, hiddenDefects])

  // Harita açıksa eşleşen dokümanlar haritada gösterilebilir; yazdıkça ötekiler soluklaşır.
  const mapQuery = finder && mode === 'all' && !intent ? text : ''
  useEffect(() => {
    finder?.preview(mapQuery)
  }, [finder, mapQuery])
  useEffect(() => () => finder?.preview(''), [finder])
  const onMap = useMemo(
    () =>
      (mapQuery.trim() ? finder.find(mapQuery) : [])
        .slice(0, MAP_ROWS)
        .map((d) => ({ id: d.id, code: d.shortCode || d.code, title: d.title, mapId: d.id })),
    [finder, mapQuery],
  )

  const groups = useMemo(() => {
    if (intent) return [{ id: 'command', items: [commandOption(intent, t)] }]
    return [
      ...(onMap.length ? [{ id: 'map', items: onMap }] : []),
      ...instantGroups.filter((g) => g.id !== 'modules'),
      ...serverGroups,
      ...instantGroups.filter((g) => g.id === 'modules'),
    ]
  }, [instantGroups, intent, onMap, serverGroups, t])

  // Sonradan eklenen dosyalar veya metin sonuçları klavyeyle seçilen satırı kaydırmasın.
  const flat = useMemo(
    () =>
      groups.flatMap((g) =>
        g.items.map((item) => ({
          key: `${g.id}:${item.id}`,
          group: g.id === 'specDocuments' ? 'pages' : g.id,
          item,
        })),
      ),
    [groups],
  )
  const active = Math.max(
    0,
    flat.findIndex((entry) => entry.key === activeKey),
  )
  const serverBusy = serverEligible && !response
  // An instant title match can also have an authorized full-text result.
  // Enrich the existing row without changing its action or its position.
  const contextByRecord = useMemo(
    () => new Map((response?.items || []).map((r) => [`${r.type}:${r.id}`, r])),
    [response],
  )
  // Doküman satırında aşama simgesi görünür. Durum yalnız bu projenin güncel doküman listesinden okunur.
  const documentById = useMemo(
    () => new Map(pages.filter((p) => p.doc).map((p) => [p.doc.id, p.doc])),
    [pages],
  )
  const documentOf = (item) =>
    item.doc ||
    (item.fav?.entityType === 'document' && documentById.get(item.fav.entityId)) ||
    (item.result?.type === 'document' && documentById.get(item.result.id)) ||
    null
  // Yalnız "Arama sayfasında aç" satırı kaldıysa eşleşme yoktur.
  const noMatches = flat.every((entry) => entry.item.id === 'srv-all') && !(response?.total > 0)
  const similar =
    response?.similar && serverGroups.some((g) => g.id !== 'srv-all' && g.id !== 'srv:defect')
  const showFiles = Boolean(fileLoader) && !intent && (mode === 'all' || mode === 'records')
  const filesBusy = showFiles && !fileResult && Boolean(text || mode === 'records')
  const filesFailed = showFiles && fileResult && !documents

  // Yalnız klavyeyle izlenen sonucu görünür tut. Geç gelen yanıtlar fareyle okunan
  // listeyi başa döndürmesin ve paletin arkasındaki dokümanı kaydırmasın.
  useLayoutEffect(() => {
    if (!keyboardSelection.current) return
    const list = listRef.current
    const selected = list.querySelector('[aria-selected="true"]')
    if (!selected) return
    const bottom = selected.offsetTop + selected.offsetHeight
    if (selected.offsetTop < list.scrollTop) list.scrollTop = selected.offsetTop
    else if (bottom > list.scrollTop + list.clientHeight)
      list.scrollTop = bottom - list.clientHeight
  }, [active, flat])
  useResultMotion(listRef, flat)

  const resetSelection = () => {
    keyboardSelection.current = false
    listRef.current.scrollTop = 0
    setActiveKey(null)
  }

  const optId = (i) => `${uid}-opt-${i}`
  const run = (entry, { impact = false } = {}) => {
    if (!entry || entry.item.disabled) return
    if (entry.group === 'map') {
      if (impact) return
      onClose()
      // Kapanan pencere odağı geri verir; kart odağı ondan sonra alır.
      setTimeout(() => finder.go(entry.item.mapId))
      return
    }
    // Dialog-only commands must not leave an origin for a later page change.
    const navigates = entry.group !== 'command' && !entry.item.run?.special
    if (navigates && canMove() && (!impact || (impactEnabled && entry.item.impact))) {
      const option = document.getElementById(optId(flat.indexOf(entry)))
      const row = option?.getBoundingClientRect()
      const bounds = listRef.current.getBoundingClientRect()
      if (row && row.top >= bounds.top && row.bottom <= bounds.bottom) rememberCommand(option)
    }
    if (impact) {
      if (!impactEnabled || !entry.item.impact) return
      onClose()
      onRun(entry.group, { ...entry.item, link: entry.item.impact, impactRun: true })
      return
    }
    onClose()
    onRun(entry.group, entry.item)
  }
  const chooseFilter = (next) => {
    if (prefix) setQuery(text)
    setFilter(next)
    resetSelection()
    inputRef.current?.focus({ preventScroll: true })
  }
  const onKeyDown = (e) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onClose()
    } else if (e.key === 'Tab') {
      const controls = Array.from(
        e.currentTarget.querySelectorAll('input, button:not([tabindex="-1"])'),
      )
      const index = controls.indexOf(e.target)
      e.preventDefault()
      e.stopPropagation()
      controls[(index + (e.shiftKey ? -1 : 1) + controls.length) % controls.length].focus()
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      keyboardSelection.current = true
      inputRef.current?.focus({ preventScroll: true })
      const step = e.key === 'ArrowDown' ? 1 : -1
      if (flat.length) setActiveKey(flat[(active + step + flat.length) % flat.length].key)
    } else if (e.target === inputRef.current) {
      if (e.key === 'Home' && e.ctrlKey) {
        e.preventDefault()
        resetSelection()
      } else if (e.key === 'Enter') {
        e.preventDefault()
        if (!e.repeat) run(flat[active], { impact: e.altKey })
      }
    }
  }

  let index = -1
  return createPortal(
    <div
      className="gx-palette-shade fixed inset-0 z-[70] bg-slate-950/50"
      onMouseDown={(e) => {
        if (e.target !== e.currentTarget) return
        e.preventDefault()
        onClose()
      }}
      data-testid="command-palette-backdrop"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('shell.palette.title')}
        ref={panelRef}
        data-testid="command-palette"
        onKeyDown={onKeyDown}
        className="gx-palette sx-pop-in text-ui-text"
      >
        <div className="gx-palette-bar">
          <ToolbarIcon name="search" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls={`${uid}-list`}
            aria-describedby={canSearchText ? `${uid}-phrase` : undefined}
            aria-autocomplete="list"
            aria-activedescendant={flat.length ? optId(active) : undefined}
            aria-label={t('shell.palette.input')}
            placeholder={t('shell.palette.placeholder')}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              resetSelection()
            }}
            data-testid="command-palette-input"
            title={canSearchText ? t('palette.phraseHint') : undefined}
            className="placeholder:text-ui-text-3"
          />
          <button
            type="button"
            aria-label={t('common.close')}
            aria-keyshortcuts="Escape"
            onClick={() => onClose()}
            className="gx-palette-close ui-focus"
          >
            <ToolbarIcon name="close" />
          </button>
        </div>
        <div className="gx-palette-body">
          <Segments
            value={mode}
            role="group"
            aria-label={t('palette.scope')}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
              e.preventDefault()
              const buttons = Array.from(e.currentTarget.querySelectorAll('button'))
              const step = e.key === 'ArrowRight' ? 1 : -1
              buttons[(buttons.indexOf(e.target) + step + buttons.length) % buttons.length].focus()
            }}
            className="gx-palette-tabs"
          >
            {FILTERS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={mode === id}
                aria-controls={`${uid}-list`}
                onClick={() => chooseFilter(id)}
                className="ui-focus"
              >
                {t(label)}
              </button>
            ))}
          </Segments>
          <div
            ref={listRef}
            className="gx-palette-scroll"
            onPointerDown={() => {
              keyboardSelection.current = false
            }}
            onWheel={() => {
              keyboardSelection.current = false
            }}
          >
            {similar && (
              <p
                role="status"
                data-testid="palette-similar"
                className="shrink-0 px-4 py-2 text-xs text-ui-text-2"
              >
                {t('nav2.search.similar')}
              </p>
            )}
            <div
              id={`${uid}-list`}
              role="listbox"
              aria-label={t('shell.palette.results')}
              aria-busy={serverBusy || filesBusy}
            >
              {groups.map((g) => (
                <div
                  key={g.id}
                  role="group"
                  aria-labelledby={`${uid}-g-${g.id}`}
                  className="gx-result-group"
                >
                  <div
                    id={`${uid}-g-${g.id}`}
                    className="gx-result-heading"
                    data-favorites-heading={g.id === 'favorites' ? '' : undefined}
                  >
                    {groupLabel(g, t)}
                  </div>
                  {g.items.map((item) => {
                    index += 1
                    const i = index
                    const entry = flat[i]
                    const selected = i === active
                    const label = item.title ?? item.label
                    const detail = item.result || contextByRecord.get(recordKey(item))
                    const trail = detail?.breadcrumb?.join(' › ')
                    const snippet = item.snippet || detail?.snippet
                    const hint = g.id !== 'documents' && g.id !== 'specDocuments' && item.hint
                    const stageDoc = documentOf(item)
                    const starred = Boolean(
                      item.fav &&
                      favoriteKeys?.has(favoriteKey(item.fav.entityType, item.fav.entityId)),
                    )
                    return (
                      <div
                        key={entry.key}
                        id={optId(i)}
                        role="option"
                        aria-selected={selected}
                        aria-disabled={item.disabled || undefined}
                        data-testid="palette-option"
                        data-shortcut={item.shortcut || undefined}
                        data-option-key={entry.key}
                        data-group={g.id}
                        onMouseMove={(event) => {
                          if (keyboardSelection.current && !event.movementX && !event.movementY)
                            return
                          keyboardSelection.current = false
                          if (activeKey !== entry.key) setActiveKey(entry.key)
                        }}
                        onClick={() => run(entry)}
                        className="gx-palette-option"
                      >
                        <ResultMark group={g.id} item={item} />
                        <span
                          data-result-title=""
                          className="pointer-events-none flex min-w-0 flex-1 items-center gap-2"
                        >
                          {item.code && (
                            <span className="min-w-24 max-w-[40%] shrink-0 truncate font-mono text-xs font-bold">
                              <HighlightedText
                                text={item.code}
                                ranges={matchRanges(item.code, text)}
                              />
                            </span>
                          )}
                          <span className="min-w-0 flex-1">
                            <span className="block truncate">
                              <HighlightedText
                                text={label}
                                ranges={
                                  item.titleRanges?.length
                                    ? item.titleRanges
                                    : matchRanges(label, text)
                                }
                              />
                            </span>
                            {trail && (
                              <span
                                data-testid="palette-section"
                                className="block truncate text-xs text-ui-accent-soft-fg"
                                title={trail}
                              >
                                {trail}
                              </span>
                            )}
                            {snippet?.text && (
                              <span
                                data-testid="palette-snippet"
                                className="block truncate text-xs font-normal text-ui-text-2"
                              >
                                {snippet.before ? '… ' : ''}
                                <HighlightedText text={snippet.text} ranges={snippet.ranges} />
                                {snippet.after ? ' …' : ''}
                              </span>
                            )}
                          </span>
                        </span>
                        {stageDoc && <StageBadge doc={stageDoc} compact />}
                        {item.fav && onToggleFavorite && (
                          <button
                            type="button"
                            tabIndex={selected ? 0 : -1}
                            data-testid="palette-fav"
                            aria-pressed={starred}
                            aria-label={starred ? t('fav.remove') : t('fav.add')}
                            onClick={(e) => {
                              e.stopPropagation()
                              inputRef.current?.focus({ preventScroll: true })
                              favorite(e.currentTarget, item, starred)
                            }}
                            className={`ui-focus shrink-0 rounded p-0.5 hover:bg-ui-surface-3 ${
                              starred ? 'text-ui-warn' : 'text-ui-text-3'
                            }`}
                          >
                            <StarGlyph size={14} filled={starred} />
                          </button>
                        )}
                        {impactEnabled && item.impact && selected && (
                          <button
                            type="button"
                            aria-keyshortcuts="Alt+Enter"
                            data-testid="palette-impact"
                            aria-label={`${t('sr.impact')}: ${item.code || item.title || ''}`}
                            onClick={(e) => {
                              e.stopPropagation()
                              run(entry, { impact: true })
                            }}
                            className="ui-focus shrink-0 rounded border border-ui-field bg-ui-surface px-1.5 py-0.5 text-xs font-semibold text-ui-text-2 hover:border-ui-accent"
                          >
                            {t('sr.impact')}
                          </button>
                        )}
                        <span className="gx-result-meta" title={hint || groupLabel(g, t)}>
                          {hint ? (
                            <HighlightedText text={hint} ranges={matchRanges(hint, text)} />
                          ) : (
                            <span aria-hidden="true">{groupLabel(g, t)}</span>
                          )}
                        </span>
                        {item.shortcut && <kbd className="ui-kbd">{item.shortcut}</kbd>}
                      </div>
                    )
                  })}
                </div>
              ))}
            </div>
            {filesFailed && (
              <div className="flex shrink-0 items-center justify-between gap-3 border-t border-ui-line px-4 py-2 text-xs">
                <span id={`${uid}-file-error`} role="status" className="text-ui-text-2">
                  {t('docs.loadError')}
                </span>
                <button
                  type="button"
                  aria-describedby={`${uid}-file-error`}
                  className="ui-focus shrink-0 rounded-md px-2 py-1.5 font-semibold text-ui-accent hover:bg-ui-surface-2"
                  onClick={() => {
                    inputRef.current?.focus({ preventScroll: true })
                    setFileAttempt((n) => n + 1)
                  }}
                >
                  {t('app.retry')}
                </button>
              </div>
            )}
            {hiddenDefects && (
              <p role="status" className="shrink-0 px-4 py-2 text-sm text-ui-text-2">
                {t('s10.def.hiddenSearch')}
              </p>
            )}
            {serverBusy || response?.error ? (
              <p
                role="status"
                data-testid="palette-server-status"
                className="shrink-0 px-4 py-2 text-xs text-ui-text-2"
              >
                {serverBusy ? t('nav2.pal.searching') : t('nav2.pal.error')}
              </p>
            ) : filesBusy && noMatches ? (
              <p role="status" className="shrink-0 px-4 py-2 text-xs text-ui-text-2">
                {t('docs.loading')}
              </p>
            ) : !hiddenDefects && !filesFailed && noMatches ? (
              <p role="status" className="px-4 py-6 text-center text-[13px] text-ui-text-2">
                {t('shell.palette.empty')}
              </p>
            ) : null}
          </div>
          <footer className="gx-palette-keys">
            <span>
              <kbd>↑</kbd>
              <kbd>↓</kbd> {t('palette.navigate')}
            </span>
            <span>
              <kbd>↵</kbd> {t('palette.open')}
            </span>
            {canSearchText && (
              <span className="gx-phrase-hint" id={`${uid}-phrase`} title={t('palette.phraseHint')}>
                {t('palette.phraseHint')}
              </span>
            )}
            <span>
              <kbd>Esc</kbd> {t('common.close')}
            </span>
          </footer>
        </div>
      </div>
    </div>,
    document.fullscreenElement || document.body,
  )
}
