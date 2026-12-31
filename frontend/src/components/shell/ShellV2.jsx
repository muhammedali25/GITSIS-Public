import HeadingHelp from '../common/HeadingHelp.jsx'
// ============================================================================
//  ShellV2.jsx — Uygulama kabuğu. Sayfa içeriği (`children`) App.jsx'ten gelir; kabuk çevresindeki
//  gezinmeyi çizer: üst çubuk + üç yerli ray (Belgeler · İşlerim · Çıktılar) + araçlar + alt gezinme +
//  komut paleti + kısayollar. Uzman modüller (utils/expertModules.js) kapalıyken sayfaları ne rayda
//  ne alt gezinmede ne de palette görünür; adresleri çalışmaya devam eder.
// ============================================================================
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useApp } from '../../context/AppContext.jsx'
import ListTruncatedBanner from '../common/ListTruncatedBanner.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useProject } from '../../context/ProjectContext.jsx'
import { listDocuments } from '../../services/dataService.js'
import { componentKeyOf } from '../../utils/permissions.js'
import { LINK_PERMISSION_KEYS } from '../../utils/dataModel.js'
import { getDisplayLabel } from '../../utils/format.js'
import { sharedCodePrefix } from '../../utils/traceState.js'
import { pushRecent, readRecent, useUiPref } from '../../utils/uiPrefs.js'
import { emitNotice } from '../../utils/notify.js'
import { TITLE_KEY } from './pageTitles.js'
import { chainPageAllowed, chainPageOf } from './chainRegistry.js'
import { DELIVERABLE_PRESETS } from '../../pages/matrix/deliverables.js'
import useExpertModules from '../../hooks/useExpertModules.js'
import { EXPERT_MODULE_KEYS } from '../../utils/expertModules.js'
import { loadHazardModule, setActiveHazardProject } from '../../utils/hazardStore.js'
import { useSpecDocuments } from '../spec/useSpecResources.js'
import { useWorkCounts } from '../../hooks/useWorkCounts.js'
import { groupBadge, workBadges } from './WorkBadge.jsx'
import { useMediaQuery } from '../ui/index.js'
import CommandPalette from './CommandPalette.jsx'
import TopProgress from './TopProgress.jsx'
import '../../styles/motion-shell.css'
import { openQueryQuestion, useAvailableQueryQuestion } from '../query/useQuestionAvailability.js'
import CommandActionDialog from './actions/CommandActionDialog.jsx'
import { commandRecordLocation } from './actions/commandIntents.js'
import { defectAccess, searchPalette } from './defectSearch.js'
import PresentationBar, { presentationPages } from './PresentationBar.jsx'
import useEdgeRail, { hasOpenLayer } from './useEdgeRail.js'
import ShellRail, { useRailPeek } from './ShellRail.jsx'
import { useNotifications } from '../../hooks/useNotifications.js'
import ShellTopbar from './ShellTopbar.jsx'
import ShortcutsHelp from './ShortcutsHelp.jsx'
import { personalSections } from '../../pages/settings/personalSections.js'
import { settingsTabs } from '../../pages/settings/settingsTabs.js'
import HelpSheet, { PROJECTS_TARGET } from './HelpSheet.jsx'
import { PAGE_WORDS, SETTINGS_WORDS } from './searchWords.js'
import { libraryFile } from '../../utils/libraryFile.js'
import ConnectionBanner from './ConnectionBanner.jsx'
import { favoriteKey, useFavorites } from './useFavorites.js'
import SubNav from './SubNav.jsx'
import { ShellContext } from './ShellContext.jsx'
import { buildCreateActions } from './createActions.js'
import { useShellShortcuts } from './shortcuts.js'
import { useThemeTraits } from '../../utils/themeTraits.js'
import { arrive, useFloatingBars } from '../../utils/glassMotion.js'
import {
  RAIL_DRAWER,
  MODERN_RAIL_DRAWER,
  UTILITY_PAGES,
  buildWorkspaceNav,
  visibleWorkspaces,
  workspaceById,
  workspaceOfPage,
} from './workspaces.js'

const EMPTY = []

// Sayfanın KENDİ görünür başlığı olanlar: kabuk ikinci bir başlık çizmez (klasik görünümdeki
// çift başlık sadeleşir). OWN_H1: sayfa h1 çizer; OWN_H2: yalnız h2 çizer -> kabuk görünmez h1 ekler.
const OWN_H1 = new Set([
  'glossary',
  'spec-documents',
  'product-tree',
  'document-library',
  'snapshots',
  'outputs',
  'traceability-export',
  'traceability-import',
  'review',
  'my-work',
])
const OWN_H2 = new Set(['pbs-tree', 'suspect', 'documents'])

// Teslim edilen üç matris, Bağlantı Tablosu sayfasının paletteki hazır görünüm eylemleridir.
const OUTPUT_MATRIX_PAGE = 'link-matrix'
// "Bana atananlar" adresi İşlerim sayfasını açar; gezinmede İşlerim etkin görünür.
const NAV_ALIAS = { 'my-work': 'review', 'spec-baselines': 'snapshots' }
// Kendi sekmesi olmayan bildirim listesinde İşlerim sekmesi etkin kalır, sayfa adı değişmez.
const TAB_ALIAS = { notifications: 'review' }

/** Kayıt -> sayfa anahtarı (komut paleti ve `?item=` bağı). */
export function pageOfRecord(kind, record) {
  if (kind === 'glossary') return 'glossary'
  return componentKeyOf(kind === 'testcase' ? 'testcase' : 'requirement', record.type)
}

export default function ShellV2({
  page,
  pageKey,
  componentNode,
  onNavigate,
  loadError,
  refresh,
  fill,
  children,
}) {
  const app = useApp()
  const { nav, components, projectId } = app
  // Savunmaci varsayilanlar (saplama/eksik baglam): koleksiyonlar her zaman dizi.
  const requirements = app.requirements || EMPTY
  const testCases = app.testCases || EMPTY
  const glossary = app.glossary || EMPTY
  const { can, currentUser, accessStatus, projectAccess, isProjectLead } = useAuth()
  // Proje ayarları (Y-6): menü düzeni, öznitelikler, konu alanları, belge tipleri — yalnız yetkililere.
  // V3: "Uzman modüller" sekmesi kullanıcının kendi görünümünü ayarlar ve her üyeye açıktır; bu yüzden
  // "Proje ayarları" girişi herkese görünür. Diğer sekmeler eskisi gibi yetkiye bağlıdır.
  const showSettings = true
  const { closeProject } = useProject()
  const { t, lang } = useLang()
  const [params] = useSearchParams()
  const [railPref, setRailPref] = useUiPref('railCollapsed')
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [commandAction, setCommandAction] = useState(null)
  const commandId = useRef(0)
  const [helpOpen, setHelpOpen] = useState(false)
  const [directHelpOpen, setHelpSheetOpen] = useState(false)
  const location = useLocation()
  const navigate = useNavigate()
  // Only choosing a destination creates a history entry. Keep the underlying
  // URL, mounted workspace and saved scroll position intact for Back.
  const menuHelp = location.state?.gitsisHelp
  const helpSheetOpen = directHelpOpen || Boolean(menuHelp)
  const [guideRequest, setGuideRequest] = useState(null)
  const openMenuHelp = (section) => {
    if (helpSheetOpen) {
      setGuideRequest({ section })
      shellRef.current?.querySelector('.gx-guide input')?.focus({ preventScroll: true })
      return
    }
    const { pathname, search, hash, state } = location
    navigate(
      { pathname, search, hash },
      {
        state: { ...state, gitsisHelp: section },
        preventScrollReset: true,
      },
    )
  }
  const dismissGuide = useCallback(() => {
    setHelpSheetOpen(false)
    if (menuHelp) navigate(-1)
  }, [menuHelp, navigate])
  const guideFocus = useRef(null)
  const settingsPage = pageKey === 'account' || pageKey === 'project-settings'
  useLayoutEffect(() => setHelpSheetOpen(false), [pageKey, params])
  const favorites = useFavorites()
  const [connection, setConnection] = useState('ok')
  const [drawer, setDrawer] = useState(false)
  const [displayMode, setDisplayMode] = useState('')
  const [, setPanelOpen] = useState(false)
  const [recentTick, setRecentTick] = useState(0)
  // Sayfanın bildirdiği konum izi (belge sayfası): çalışma alanından sonraki parçalar.
  const [pageCrumbs, setPageCrumbs] = useState(null)
  // Sayfanın açık kayıt için bildirdiği arama eylemleri (belge sayfası): `run.open` sayfada çalışır.
  const [pageActions, setPageActions] = useState(null)
  // V3: üç yerin ADI 1366 px'te de görünmeli (yalnız simge yeni kullanıcıya bir şey söylemez); ray
  // ancak 1280 px'in altında kendiliğinden daralır. Kullanıcı yine elle daraltabilir ( [ ).
  const compact = useMediaQuery('(max-width: 1279px)')
  const { glass } = useThemeTraits()
  const railIsDrawer = useMediaQuery(glass ? MODERN_RAIL_DRAWER : RAIL_DRAWER)

  const { documents: specDocuments } = useSpecDocuments(projectId, can('read'))
  const openDocId = pageKey === 'spec-document' ? params.get('doc') : null
  // Tehlike / risk modülü (17): proje değişince sunucu ayarı okunur (sayfa ve görev kutusu kullanır).
  useEffect(() => {
    setActiveHazardProject(projectId || null)
    if (projectId && can('read')) loadHazardModule(projectId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId])
  // Uzman modüller (varsayılan kapalı): yalnız açık olanların sayfaları gezinmede ve palette görünür.
  const { map: features } = useExpertModules(projectId)
  const navByWs = useMemo(
    () => buildWorkspaceNav({ nav, components, requirements, can, t, features }),
    [nav, components, requirements, can, t, features],
  )
  const workspaces = useMemo(() => visibleWorkspaces(navByWs), [navByWs])
  const wsId = workspaceOfPage(pageKey)
  const ws = workspaceById(wsId)
  const chainEntry = chainPageOf(pageKey)
  const activeNavId = NAV_ALIAS[page] || page
  const subItems = useMemo(
    () => (wsId && wsId !== 'utility' ? navByWs[wsId] || [] : []),
    [wsId, navByWs],
  )

  // --- Konum izi --------------------------------------------------------------
  const itemId = params.get('item')
  const openRecord = useMemo(() => {
    if (!itemId) return null
    const r = requirements.find((x) => x.id === itemId)
    if (r) return { code: r.text_id, kind: 'requirement', row: r }
    const tc = testCases.find((x) => x.id === itemId)
    if (tc) return { code: tc.text_id, kind: 'testcase', row: tc }
    const g = glossary.find((x) => x.id === itemId)
    if (g) return { code: g.text_id || g.term, kind: 'glossary', row: g }
    return null
  }, [itemId, requirements, testCases, glossary])

  const pageLabel = useMemo(() => {
    if (componentNode) return t('nav.componentRequirements', { name: componentNode.name })
    const own = subItems.find((i) => i.id === activeNavId)
    if (own) return own.label
    const util = UTILITY_PAGES.find((u) => u.key === page)
    if (util) return t(util.labelKey)
    if (chainEntry) return t(chainEntry.labelKey)
    return t(`page.${TITLE_KEY[pageKey] || 'dashboard'}.title`)
  }, [componentNode, subItems, activeNavId, page, pageKey, t, chainEntry])

  // Kayıt kodunun proje önekini kırp (konum izinde yer kazanmak için; tam kod title'dadır).
  const codePrefix = useMemo(
    () => sharedCodePrefix(requirements.map((r) => r.text_id)),
    [requirements],
  )
  const shortCodeOf = useCallback(
    (c) => (codePrefix && c?.startsWith(codePrefix) ? c.slice(codePrefix.length) : c),
    [codePrefix],
  )
  const [settingsPath, setSettingsPath] = useState(null)
  // Account and project settings have separate guarded routes. Only carry
  // the rail's focus/scroll across that boundary, never form data.
  const settingsRail = useRef({})
  useLayoutEffect(() => {
    settingsRail.current = {}
  }, [settingsPage, projectId])
  const crumbs = useMemo(() => {
    const list = []
    if (
      (pageKey === 'account' || pageKey === 'project-settings') &&
      settingsPath?.personal === (pageKey === 'account')
    ) {
      return [
        { label: lang === 'en' ? 'Settings' : 'Ayarlar' },
        ...settingsPath.labels.map((label) => ({ label })),
      ]
    }
    if (wsId === 'utility') {
      // Menüde yeri olmayan araç (arama sayfası) için "Araçlar" adımı yazılmaz.
      if (UTILITY_PAGES.find((u) => u.key === page)?.rail !== false)
        list.push({ label: t('shell.utilities') })
    } else if (ws) {
      // Menüde girdisi olmayan alan (uzman modülü kapalı sayfa) tıklanamaz: gidilecek yer yoktur.
      const target = navByWs[ws.id]?.[0]?.id || ws.home
      list.push({ label: t(ws.labelKey), onClick: target ? () => onNavigate(target) : undefined })
    }
    if (pageCrumbs?.length) return [...list, ...pageCrumbs]
    if (!ws || pageLabel !== t(ws.labelKey)) list.push({ label: pageLabel })
    if (openRecord)
      list.push({
        label: shortCodeOf(openRecord.code),
        title: openRecord.code,
        mono: true,
      })
    return list
  }, [
    ws,
    wsId,
    page,
    pageLabel,
    openRecord,
    navByWs,
    onNavigate,
    t,
    shortCodeOf,
    pageCrumbs,
    pageKey,
    settingsPath,
    lang,
  ])

  // Açık kayıt "son açılanlar"a yazılır (palette).
  useEffect(() => {
    if (!openRecord || !projectId) return
    pushRecent(currentUser?.id ?? null, projectId, {
      id: `${openRecord.kind}:${itemId}`,
      kind: openRecord.kind,
      recordId: itemId,
      code: openRecord.code,
      title: getDisplayLabel(openRecord.row).text,
      page: pageOfRecord(openRecord.kind, openRecord.row),
    })
    setRecentTick((n) => n + 1)
  }, [openRecord, itemId, projectId, currentUser?.id])
  // Açık doküman da yazılır; adı ve kodu saklanmaz, güncel listeden okunur. Doküman içinde açılan
  // maddeler onu listeden düşürmesin diye madde değişince de en üste alınır.
  const openDocKnown = Boolean(openDocId && specDocuments?.some((d) => d.id === openDocId))
  useEffect(() => {
    if (!openDocKnown || !projectId) return
    pushRecent(currentUser?.id ?? null, projectId, {
      id: `document:${openDocId}`,
      kind: 'document',
      recordId: openDocId,
    })
    setRecentTick((n) => n + 1)
  }, [openDocKnown, openDocId, openRecord, projectId, currentUser?.id])

  // --- Palet verisi -----------------------------------------------------------
  const queryQuestionTarget = useAvailableQueryQuestion(projectId)
  const canAskQuestion = Boolean(
    features.ai &&
    queryQuestionTarget &&
    accessStatus === 'ready' &&
    projectAccess?.projectId === projectId &&
    can('read'),
  )
  const paletteData = useMemo(() => {
    const seen = new Set()
    const pages = []
    const push = (p) => {
      if (seen.has(p.id)) return
      seen.add(p.id)
      pages.push(p)
    }
    for (const w of workspaces)
      for (const it of navByWs[w.id] || [])
        push({
          id: it.id,
          // Belge sekmesi: kod + başlıkla aranır, belgeyi açar (hedef: sayfa + sorgu).
          label: it.title || it.label,
          hint: t(w.labelKey),
          page: it.target?.page || it.id,
          search: it.target?.search,
          keywords: PAGE_WORDS[it.id] || (it.target ? [it.label] : undefined),
        })
    if (chainPageAllowed(chainPageOf('notifications'), can))
      push({
        id: 'notifications',
        label: t('review.nav.notifications'),
        hint: t('sn.ws.work'),
        page: 'notifications',
      })
    // Belgeler kodu ve başlığıyla aranır; seçilince belge açılır.
    for (const d of specDocuments || [])
      push({
        id: `spec-doc:${d.id}`,
        label: `${d.code} — ${d.title}`,
        hint: t('sn.ws.docs'),
        page: 'spec-document',
        search: `doc=${encodeURIComponent(d.id)}`,
        keywords: [d.code],
        doc: d,
        fav: { entityType: 'document', entityId: d.id, code: d.code, title: d.title },
      })
    const matrixEntry = chainPageOf(OUTPUT_MATRIX_PAGE)
    const matrixOn = Boolean(matrixEntry && chainPageAllowed(matrixEntry, can))
    for (const it of navByWs.overview || [])
      push({
        id: it.id,
        label: it.label,
        hint: t('shell.utilities'),
        page: it.id,
        keywords: PAGE_WORDS[it.id],
      })
    for (const u of UTILITY_PAGES)
      if (!u.needsSettings || showSettings)
        push({
          id: u.key,
          label: t(u.labelKey),
          hint: t('shell.utilities'),
          page: u.key,
          keywords: PAGE_WORDS[u.key],
        })
    // Proje ayarlarının kişiye açık sekmeleri adıyla ve yapılan işin sözcükleriyle bulunur.
    if (showSettings)
      for (const tab of settingsTabs({ isProjectLead, can, modules: features }))
        push({
          id: `settings:${tab.key}`,
          label: t(tab.labelKey || `nav2.set.tab.${tab.key}`),
          hint: t('settings.nav'),
          page: 'project-settings',
          search: `tab=${tab.key}`,
          keywords: SETTINGS_WORDS[tab.key],
        })
    for (const [key, label, terms] of personalSections(t)) {
      push({
        id: key === 'profile' ? 'account' : 'account:' + key,
        label,
        hint: t('shell.rail.settings'),
        page: 'account',
        search: 'section=' + key,
        keywords: [...(key === 'profile' ? PAGE_WORDS.account || [] : []), ...terms.split(' ')],
      })
    }
    const flat = (entries) => entries.flatMap((e) => [e, ...flat(e.children || [])])
    for (const c of flat(navByWs.componentEntries || []))
      push({
        id: c.key,
        label: t('nav.componentRequirements', { name: c.name }),
        hint: t('sn.ws.expert'),
        page: c.key,
      })
    const actions = [
      ...(pageActions || []),
      ...buildCreateActions({ can, t, features, isProjectLead }).map((a) => ({
        id: a.id,
        label: a.label,
        hint: t('shell.palette.create'),
        keywords: ['yeni', 'new', 'olustur', 'create', 'ekle', 'add'],
        run: { page: a.page, search: a.search },
      })),
      ...(matrixOn
        ? DELIVERABLE_PRESETS.map((key) => ({
            id: `act:matrix:${key}`,
            label: t('lmp.palette.preset', { name: t(`matrix.preset.${key}`) }),
            hint: t('sn.ws.docs'),
            keywords: ['matris', 'matrix', t(`matrix.preset.${key}`)],
            run: { page: OUTPUT_MATRIX_PAGE, search: `preset=${key}` },
          }))
        : []),
      {
        id: 'act:overdue',
        label: t('spec.palette.overdue'),
        keywords: ['geciken', 'gecikme', 'son tarih', 'süre', 'overdue', 'deadline', 'due'],
        run: { page: 'dashboard' },
      },
      {
        id: 'act:guide',
        label: t('help.resources'),
        shortcut: 'F1',
        keywords: ['Kılavuz', 'Yardım', 'Help', 'Guide'],
        run: { special: 'guide' },
      },
      { id: 'act:shortcuts', label: t('shell.sc.title'), shortcut: '?', run: { special: 'help' } },
      { id: 'act:projects', label: t('shell.allProjects'), run: { special: 'projects' } },
      // Kapalı uzman modüller yalnız adı aranınca, sonuçların sonunda çıkar; ayara götürür (açmaz).
      ...EXPERT_MODULE_KEYS.filter((key) => features[key] !== true).map((key) => ({
        id: `act:module:${key}`,
        label: t('sn.mod.paletteOff', { name: t(`sn.mod.${key}.name`) }),
        hint: t('sn.set.tab.modules'),
        nameOnly: t(`sn.mod.${key}.name`),
        run: { page: 'project-settings', search: 'tab=modules' },
      })),
    ]
    if (canAskQuestion)
      actions.push({
        id: 'act:ask-query-question',
        label: t('localAi.ask'),
        keywords: ['soru', 'sorgu', 'ask', 'question', 'query'],
        run: { special: 'ask-query-question' },
      })
    const records = [
      ...requirements.map((r) => ({
        id: r.id,
        kind: 'requirement',
        code: r.text_id,
        title: getDisplayLabel(r).text,
        page: pageOfRecord('requirement', r),
        fav: { entityType: 'requirement', entityId: r.id, code: r.text_id },
      })),
      ...testCases.map((r) => ({
        id: r.id,
        kind: 'testcase',
        code: r.text_id,
        title: getDisplayLabel(r).text,
        page: pageOfRecord('testcase', r),
        fav: { entityType: 'testcase', entityId: r.id, code: r.text_id },
      })),
      ...glossary.map((g) => ({
        id: g.id,
        kind: 'glossary',
        code: g.text_id || '',
        title: g.term || g.title || getDisplayLabel(g).text,
        page: 'glossary',
      })),
    ]
    return { pages, actions, records }
  }, [
    workspaces,
    navByWs,
    can,
    isProjectLead,
    t,
    requirements,
    testCases,
    glossary,
    showSettings,
    canAskQuestion,
    specDocuments,
    features,
    pageActions,
  ])

  const recent = useMemo(
    () =>
      readRecent(currentUser?.id ?? null, projectId).map((e) => ({
        ...e,
        hint: t(`shell.recent.${e.kind}`),
      })),
    // recentTick: yeni kayıt yazıldığında yeniden oku
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentUser?.id, projectId, recentTick, paletteOpen, t],
  )

  // Menüdeki "Son açılan" satırı: yalnız hâlâ okunabilen ve şu an açık olmayan doküman.
  const lastDocument = useMemo(() => {
    for (const entry of recent) {
      const doc =
        entry.kind === 'document' && specDocuments?.find((row) => row.id === entry.recordId)
      if (doc) return doc.id === openDocId ? null : doc
    }
    return null
  }, [recent, specDocuments, openDocId])

  // Sık kullanılanlar (madde 23): yalnız etkin projedekiler; sunucu okunamayanları zaten atar.
  const favoriteItems = useMemo(
    () =>
      favorites.list
        .filter((f) => f.projectId === projectId)
        .map((f) => {
          const row =
            f.entityType === 'requirement'
              ? requirements.find((x) => x.id === f.entityId)
              : f.entityType === 'testcase'
                ? testCases.find((x) => x.id === f.entityId)
                : null
          const place =
            f.entityType === 'document'
              ? { page: 'spec-document', search: `doc=${encodeURIComponent(f.entityId)}` }
              : row
                ? {
                    page: pageOfRecord(f.entityType, row),
                    search: `item=${encodeURIComponent(f.entityId)}`,
                  }
                : { page: 'search', search: `q=${encodeURIComponent(f.code || '')}` }
          return {
            id: `fav:${f.entityType}:${f.entityId}`,
            code: f.code,
            title: row ? getDisplayLabel(row).text : f.title || f.code,
            hint: t(`fav.type.${f.entityType}`),
            place,
            fav: { entityType: f.entityType, entityId: f.entityId, code: f.code, title: f.title },
          }
        }),
    [favorites.list, projectId, requirements, testCases, t],
  )
  const favoriteKeys = useMemo(
    () => new Set(favorites.list.map((f) => favoriteKey(f.entityType, f.entityId))),
    [favorites.list],
  )
  const toggleFavorite = useCallback(
    (fav) => {
      return favorites.toggle({ projectId, ...fav }).catch(() => {
        emitNotice('fav.failed')
      })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [favorites.toggle, projectId],
  )

  const loadDocuments = useCallback(async () => {
    const rows = await listDocuments(projectId)
    return rows.map((d) => ({
      id: d.id,
      label: libraryFile(d, t).fileName,
      hint: t('shell.palette.group.documents'),
    }))
  }, [projectId, t])

  // 2b-3 (Y-3): palet "metinde ara" — yalnız okuma yetkisi olana; sunucu gizlilik/izin süzgecini uygular.
  const canRead = can('read')
  const hasCommandScope = Boolean(
    currentUser?.id &&
    projectId &&
    canRead &&
    accessStatus === 'ready' &&
    projectAccess?.projectId === projectId,
  )
  const canLink = hasCommandScope && LINK_PERMISSION_KEYS.some((key) => can(key))
  const defects = hasCommandScope ? defectAccess(can, features.testPlans === true) : 'denied'
  const commandCapabilities = useMemo(
    () => ({ open: hasCommandScope, link: canLink, defects }),
    [canLink, hasCommandScope, defects],
  )
  const commandScope = JSON.stringify([
    currentUser?.id,
    projectId,
    page,
    pageKey,
    openDocId,
    accessStatus,
    projectAccess?.projectId,
    projectAccess?.roleKey,
    projectAccess?.permissions ?? currentUser?.permissions,
    hasCommandScope,
    canLink,
    defects,
    currentUser?.clearanceLevel,
    projectAccess?.clearanceLevel,
  ])
  const currentCommand = commandAction?.scope === commandScope ? commandAction : null
  useEffect(() => {
    setCommandAction(null)
    setPaletteOpen(false)
  }, [commandScope])
  const actorId = currentUser?.id
  const searchText = useMemo(
    () =>
      hasCommandScope
        ? (q, opts) => searchPalette(projectId, actorId, defects, q, opts)
        : undefined,
    [hasCommandScope, projectId, actorId, defects],
  )

  const runPalette = (group, item) => {
    if (group === 'command') {
      const intent = item.intent
      if (!commandCapabilities[intent.kind]) return
      setCommandAction({ scope: commandScope, intent, id: ++commandId.current })
      return
    }
    if (item.impactRun) return onNavigate(item.link.page, item.link.search)
    if (group === 'srv-all')
      return onNavigate('search', `q=${encodeURIComponent(item.query || '')}`)
    if (group.startsWith('srv:'))
      return onNavigate(item.link?.page || 'search', item.link?.search || '')
    if (group === 'actions' || group === 'modules') {
      const r = item.run || {}
      if (r.special === 'guide') return setHelpSheetOpen(true)
      if (r.special === 'help') return setHelpOpen(true)
      if (r.special === 'projects') return closeProject()
      if (r.special === 'page') return r.open()
      if (r.special === 'ask-query-question') {
        if (canAskQuestion) openQueryQuestion(queryQuestionTarget)
        return
      }
      return onNavigate(r.page, r.search)
    }
    if (group === 'favorites') return onNavigate(item.place.page, item.place.search)
    if (group === 'pages') return onNavigate(item.page, item.search)
    if (group === 'documents')
      return onNavigate('document-library', `file=${encodeURIComponent(item.id)}`)
    if (item.page === 'spec-document') return onNavigate(item.page, item.search)
    // requirements | tests | glossary | recent
    const recordId = item.recordId || item.id
    onNavigate(item.page, `item=${encodeURIComponent(recordId)}`)
  }

  const temporaryRail = glass && compact && !railIsDrawer
  const shellRef = useRef(null)
  const mainRef = useRef(null)
  const railToggle = useRef(null)
  const rail = useRef(null)
  const presenting = displayMode === 'present'
  const edge = useEdgeRail(
    displayMode && !helpSheetOpen && !paletteOpen && !helpOpen && !currentCommand
      ? displayMode
      : '',
    location.key,
    rail,
  )
  const returnTo = useRef(null)
  const sections = useMemo(() => presentationPages(workspaces, navByWs), [workspaces, navByWs])
  const sectionId = TAB_ALIAS[page] || activeNavId
  const inSections = sections.some((item) => item.id === sectionId)
  const exitPresent = useCallback(() => {
    setDisplayMode(returnTo.current?.mode === 'focus' ? 'focus' : '')
  }, [])
  // --- Kısayollar --------------------------------------------------------------
  useShellShortcuts(true, {
    onPalette: () => {
      if (!currentCommand) setPaletteOpen((o) => !o)
    },
    onHelp: () => setHelpOpen(true),
    onGuide: () => {
      if (helpSheetOpen) {
        shellRef.current?.querySelector('.gx-guide input')?.focus({ preventScroll: true })
      } else {
        guideFocus.current = document.activeElement
        setHelpSheetOpen(true)
      }
    },
    onToggleRail: () => {
      if (presenting) {
        if (edge.open) edge.close()
        else shellRef.current?.querySelector('.gx-present-title')?.click()
        return
      }
      if (displayMode === 'focus') {
        setDisplayMode('')
        if (railIsDrawer) setDrawer(true)
        return
      }
      if (railIsDrawer) setDrawer((value) => !value)
      else railToggle.current?.click()
    },
    onWorkspace: (w) => {
      const target = workspaces.find((x) => x.id === w.id)
      if (target) onNavigate(target.home)
    },
  })

  // Modern görünümde dar pencere, masaüstündeki kalıcı seçimi değiştirmez.
  const modeActions = useRef({})
  const railCollapsed = temporaryRail || (railPref ?? compact)
  const compactBrand = glass && !railIsDrawer && railCollapsed
  const peek = useRailPeek(compactBrand && !displayMode, temporaryRail, rail, pageKey)
  const { close: closePeek } = peek
  const { open: edgeOpen, close: closeEdge } = edge
  useLayoutEffect(() => {
    if (displayMode || helpSheetOpen) setDrawer(false)
    if (helpSheetOpen) closePeek()
  }, [displayMode, helpSheetOpen, closePeek])
  useLayoutEffect(() => {
    setDisplayMode('')
  }, [projectId, glass])
  const previousPage = useRef(page)
  useLayoutEffect(() => {
    if (previousPage.current === page) return
    previousPage.current = page
    // Close only after navigation succeeds. Cancelling a dirty edit leaves
    // the current page and presentation exactly where they were.
    if (returnTo.current) returnTo.current.moved = true
    if (!presenting || !inSections) setDisplayMode('')
  }, [page, presenting, inSections])
  useLayoutEffect(() => {
    const saved = returnTo.current
    if (presenting || !saved) return
    returnTo.current = null
    if (!saved.moved && saved.route === location.key && mainRef.current) {
      mainRef.current.scrollTop = saved.top
      mainRef.current.scrollLeft = saved.left
    }
    if (!hasOpenLayer())
      shellRef.current
        ?.querySelector('[data-display-tool="present"]')
        ?.focus({ preventScroll: true })
  }, [presenting, location.key])
  const toggleDisplay = useCallback(
    (mode) => {
      if (mode === 'present') {
        if (presenting) return exitPresent()
        returnTo.current = {
          mode: displayMode,
          route: location.key,
          top: mainRef.current?.scrollTop || 0,
          left: mainRef.current?.scrollLeft || 0,
        }
        closePeek()
        setDisplayMode('present')
        return
      }
      if (displayMode === mode) return setDisplayMode('')
      const action = modeActions.current[mode]
      setDisplayMode(action ? '' : mode)
      action?.()
    },
    [displayMode, presenting, exitPresent, location.key, closePeek],
  )
  useEffect(() => {
    if (!glass && !displayMode && !helpSheetOpen) return
    const escape = (event) => {
      if (event.isComposing || event.defaultPrevented || (event.key === 'Escape' && event.repeat))
        return
      if (event.key === 'Escape' && edgeOpen && !hasOpenLayer()) {
        event.preventDefault()
        closeEdge()
        return
      }
      if (
        event.key === 'F8' &&
        !presenting &&
        !event.defaultPrevented &&
        !event.repeat &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey &&
        !hasOpenLayer() &&
        !event.target?.closest?.('input,textarea,select,[contenteditable="true"]')
      ) {
        event.preventDefault()
        toggleDisplay('focus')
      }
      if (event.key === 'Escape' && !event.defaultPrevented && !hasOpenLayer()) {
        if (helpSheetOpen) {
          event.preventDefault()
          dismissGuide()
          return
        }
        if (
          !event.target?.closest?.(
            'input,textarea,select,[contenteditable="true"],[role="textbox"]',
          )
        ) {
          if (presenting) {
            event.preventDefault()
            exitPresent()
          } else setDisplayMode('')
        }
      }
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [
    toggleDisplay,
    glass,
    displayMode,
    helpSheetOpen,
    dismissGuide,
    edgeOpen,
    closeEdge,
    presenting,
    exitPresent,
  ])
  // Görev kutusuyla aynı hesabı kullan. Yükleme sırasında proje genelinden tahmin yapma.
  const { counts: workCounts, total: workTotal } = useWorkCounts(projectId)
  const { unread, announce } = useNotifications()
  const openWork = workCounts ? workTotal : null
  const badges = workBadges(t, openWork, unread)
  const shellValue = useMemo(
    () => ({
      v2: true,
      modeActions,
      setSettingsPath,
      settingsRail,
      setHelpSheetOpen,
      setHelpOpen,
      setPanelOpen,
      setPageCrumbs,
      setPageActions,
      openWork,
      lastDocument,
      notificationSeq: announce.seq,
      pendingApprovals: workCounts?.documentApprovals,
      pendingCorrections: workCounts?.documentChangesRequested,
    }),
    [
      openWork,
      lastDocument,
      announce.seq,
      workCounts?.documentApprovals,
      workCounts?.documentChangesRequested,
    ],
  )
  const TitleKey = TITLE_KEY[pageKey] || 'dashboard'
  // Kaydırma alanı sayfalar arasında ortaktır; yeni sayfa en baştan açılır.
  useLayoutEffect(() => {
    mainRef.current?.scrollTo?.(0, 0)
    arrive(mainRef.current)
  }, [pageKey, projectId])
  // Açık menü İşlerim'in alt sayfalarını ve sayısını zaten gösterir; şerit menü daraltılınca gelir.
  // Sayı da tek yerdedir: menü ekrandaysa menüde, çekmeceye dönüştüyse şeritte.
  const showSubNav =
    !['docs', 'outputs'].includes(wsId) &&
    (wsId !== 'work' || railIsDrawer || (!glass && railCollapsed))
  useFloatingBars(shellRef, `${pageKey}:${showSubNav}:${displayMode}:${helpSheetOpen}`)

  return (
    <ShellContext.Provider value={shellValue}>
      <div
        ref={shellRef}
        className="gx-shell flex h-screen flex-col overflow-hidden bg-ui-bg text-ui-text"
        data-testid="shell-v2"
        data-workspace-frame={helpSheetOpen ? 'help' : settingsPage ? 'settings' : undefined}
        data-rail-compact={compactBrand || undefined}
        data-rail-peek={peek.peeking || undefined}
        data-display-mode={displayMode || undefined}
        data-edge-rail={edge.open || undefined}
        data-rail-docked={(glass && !railIsDrawer) || undefined}
      >
        <a
          href="#main-content"
          className="skip-link"
          onClick={(e) => {
            e.preventDefault()
            document.getElementById('main-content')?.focus()
          }}
        >
          {t('a11y.skipToContent')}
        </a>
        <span role="status" aria-live="polite" className="sr-only" data-testid="bell-live">
          {announce.seq > 0 && (
            <span key={announce.seq}>{t('review.notif.announce', { n: announce.n })}</span>
          )}
        </span>
        <TopProgress active={Boolean(app.loading)} />
        <ConnectionBanner onStatus={setConnection} />
        {presenting ? (
          <PresentationBar
            pages={inSections ? sections : [{ id: sectionId, label: pageLabel }, ...sections]}
            activeId={sectionId}
            pageLabel={pageLabel}
            onNavigate={onNavigate}
            onExit={exitPresent}
          />
        ) : (
          <ShellTopbar
            notificationSeq={announce.seq}
            unread={unread}
            notifications={chainPageAllowed(chainPageOf('notifications'), can)}
            brandHandlers={peek.handlers}
            displayMode={displayMode}
            toggleDisplay={toggleDisplay}
            connection={connection}
            crumbs={settingsPage || helpSheetOpen ? [] : crumbs}
            routeKey={[page, openDocId, itemId].join('/')}
            pageLabel={pageLabel}
            onNavigate={onNavigate}
            onMenu={() => {
              if (displayMode === 'focus') setDisplayMode('')
              setDrawer((o) => !o)
            }}
            menuOpen={drawer}
            onPalette={() => {
              if (!currentCommand) setPaletteOpen(true)
            }}
            onHelp={openMenuHelp}
            onShortcuts={() => openMenuHelp('shortcuts')}
          />
        )}
        <div className="flex min-h-0 min-w-0 flex-1">
          <ShellRail
            railRef={rail}
            edgeMode={Boolean(displayMode)}
            preview={
              displayMode
                ? {
                    peeking: edge.open,
                    handlers: {},
                    close: edge.close,
                    touchOpen: edge.open,
                    togglePreview: edge.close,
                  }
                : peek
            }
            projectId={projectId}
            workspaces={workspaces}
            workspacePages={navByWs}
            badges={badges}
            settings={settingsTabs({ isProjectLead, can, modules: features || {} })}
            onPalette={
              currentCommand
                ? undefined
                : () => {
                    setDrawer(false)
                    setPaletteOpen(true)
                  }
            }
            onShortcuts={() => {
              setDrawer(false)
              setHelpOpen(true)
            }}
            documentPages={navByWs.docs}
            lastDocument={lastDocument}
            activeWorkspace={wsId}
            activePage={wsId === 'overview' ? 'dashboard' : page}
            collapsed={displayMode ? false : railCollapsed}
            temporary={Boolean(displayMode) || temporaryRail}
            toggleRef={railToggle}
            onToggle={() => setRailPref(!railCollapsed)}
            onGoWorkspace={(w) => {
              edge.close()
              setDrawer(false)
              onNavigate(w.home)
            }}
            onNavigate={(k, search) => {
              edge.close()
              setDrawer(false)
              onNavigate(k, search)
            }}
            open={drawer}
            onClose={() => setDrawer(false)}
            showSettings={showSettings}
          />
          <div className="gx-content flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            {showSubNav && !presenting && !helpSheetOpen && (
              <SubNav
                workTabs={wsId === 'work'}
                badges={
                  wsId === 'work' && railIsDrawer
                    ? {
                        ...badges,
                        review: groupBadge([{ id: 'review' }], badges, ['notifications']),
                      }
                    : undefined
                }
                items={subItems}
                active={TAB_ALIAS[page] || activeNavId}
                onNavigate={onNavigate}
                componentEntries={navByWs.componentEntries}
                showComponents={wsId === 'expert'}
              />
            )}
            {loadError && (
              <div
                role="alert"
                data-testid="load-error-banner"
                className="flex flex-wrap items-center justify-between gap-2 border-b border-ui-err/40 bg-ui-err-bg px-4 py-2 text-sm text-ui-err"
              >
                <span>
                  {t('app.loadFailed')} {loadError.message ? `(${loadError.message})` : ''}
                </span>
                <button
                  type="button"
                  className="btn-secondary !py-1"
                  data-testid="load-error-retry"
                  onClick={() => refresh()}
                >
                  {t('app.retry')}
                </button>
              </div>
            )}
            <ListTruncatedBanner />
            {/* Konumlu içerik (sr-only metinler dahil) bu kaydırma alanında kalır. */}
            <HelpSheet
              embedded
              open={helpSheetOpen}
              returnFocus={guideFocus}
              guideRequest={guideRequest}
              initialSection={menuHelp || 'guide'}
              fromSettings={settingsPage}
              signedIn={Boolean(currentUser)}
              projectTerms={can('read') ? glossary : EMPTY}
              onDismiss={dismissGuide}
              onGlossary={can('read') ? () => onNavigate('glossary') : null}
              onProfile={() => onNavigate('account', 'section=profile')}
              onClose={() => setHelpSheetOpen(false)}
              onGo={(to, search) =>
                to === PROJECTS_TARGET ? closeProject() : onNavigate(to, search)
              }
              canGo={(card) =>
                card === 'addMember'
                  ? Boolean(isProjectLead)
                  : card !== 'vModel' || features?.engineering === true
              }
              onShortcuts={() => setHelpOpen(true)}
            />
            <main
              hidden={helpSheetOpen}
              ref={mainRef}
              id="main-content"
              tabIndex={-1}
              data-fill={fill ? 'true' : 'false'}
              className={
                fill
                  ? 'relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden outline-none'
                  : [
                        'spec-documents',
                        'product-tree',
                        'pbs-tree',
                        'interface-management',
                        'review',
                        'my-work',
                      ].includes(pageKey)
                    ? 'relative min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-y-contain px-3 py-2 outline-none'
                    : 'relative min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-y-contain px-3 pt-2 pb-24 outline-none'
              }
            >
              {!fill && !OWN_H1.has(pageKey) && !OWN_H2.has(pageKey) && !chainEntry?.ownTitle && (
                <div className="sx-page-head gx-page-bar mb-3">
                  <HeadingHelp
                    key={pageKey}
                    title={pageLabel}
                    help={
                      !chainEntry || chainEntry.subKey
                        ? t(chainEntry ? chainEntry.subKey : `page.${TitleKey}.sub`)
                        : null
                    }
                  >
                    <h1 className="text-base font-bold tracking-tight text-ui-text">{pageLabel}</h1>
                  </HeadingHelp>
                </div>
              )}
              {OWN_H2.has(pageKey) && <h1 className="sr-only">{pageLabel}</h1>}
              {children}
            </main>
          </div>
        </div>
        <CommandPalette
          key={commandScope}
          open={paletteOpen}
          onClose={() => setPaletteOpen(false)}
          pages={paletteData.pages}
          actions={paletteData.actions}
          records={paletteData.records}
          recent={recent}
          loadDocuments={loadDocuments}
          searchText={searchText}
          commandCapabilities={commandCapabilities}
          impactEnabled={features.impact === true}
          favorites={favoriteItems}
          favoriteKeys={favoriteKeys}
          onToggleFavorite={toggleFavorite}
          onRun={runPalette}
        />
        {currentCommand && (
          <CommandActionDialog
            key={currentCommand.id}
            projectId={projectId}
            intent={currentCommand.intent}
            allowDefects={defects === 'enabled'}
            onClose={() => setCommandAction(null)}
            onOpenRecord={(record) => {
              const location = commandRecordLocation(record)
              setCommandAction(null)
              if (location) onNavigate(location.page, location.search)
            }}
            onChanged={() => app.refresh?.()}
          />
        )}
        <ShortcutsHelp open={helpOpen} onClose={() => setHelpOpen(false)} />
      </div>
    </ShellContext.Provider>
  )
}
