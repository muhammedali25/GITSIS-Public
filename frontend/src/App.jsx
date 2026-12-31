// ============================================================================
//  App.jsx  —  Uygulama kabugu. Uc kapi:
//    1) Giris yoksa           -> <Login/>
//    2) Aktif proje secilmemis -> <ProjectSelect/>
//    3) Aksi halde             -> Sidebar + Topbar + sayfa yonlendirmesi.
//  Sayfa ve proje URL'den turetilir: /p/:projectId/:page (?item=<kayit id>).
//  Menu uc yerdir (Belgeler / Islerim / Ciktilar; bkz. components/shell/workspaces.js). Menuden
//  kalkan sayfalarin (gereksinim / test tablolari, urun agaci, eski izlenebilirlik ekranlari ...)
//  adresleri calismaya devam eder; uygulama ici kayit baglantilari ise kaydin BELGESINE cevrilir
//  (utils/recordPlace.js) — "tablolar" uzman modulu acik degilse.
// ============================================================================
import {
  Suspense,
  lazy,
  useState,
  useEffect,
  useLayoutEffect,
  useMemo,
  useCallback,
  useRef,
} from 'react'
import { Navigate, useLocation, useMatch, useNavigate } from 'react-router-dom'
import { useApp } from './context/AppContext.jsx'
import { useAuth } from './context/AuthContext.jsx'
import { useProject } from './context/ProjectContext.jsx'
import { useLang } from './context/LanguageContext.jsx'
import useReadAccessScope from './hooks/useReadAccessScope.js'
import Sidebar from './components/layout/Sidebar.jsx'
import Topbar from './components/layout/Topbar.jsx'
import ShellV2 from './components/shell/ShellV2.jsx'
import ReviewHome from './pages/ReviewHome.jsx'
import Outputs from './pages/Outputs.jsx'
import useExpertModules from './hooks/useExpertModules.js'
import { setExpertScope } from './utils/expertModules.js'
import ModuleOffNotice from './components/shell/ModuleOffNotice.jsx'
import { recordKindOfPage, resolveDocumentTarget } from './utils/recordPlace.js'
import { getRecordWithPlacement } from './services/recordPlaceService.js'
import SpecDocuments from './pages/spec/SpecDocuments.jsx'
import { landingPath } from './utils/landingPage.js'
import DocumentWindows from './components/spec/DocumentWindows.jsx'
import NoReadAccess from './components/common/NoReadAccess.jsx'
import { chainPageAllowed, chainPageOf } from './components/shell/chainRegistry.js'
import useGlassRuntime from './utils/glassRuntime.js'
import { useUiPref, readPref, writePref } from './utils/uiPrefs.js'
import { emitNotice } from './utils/notify.js'
import { loadTaxonomy } from './utils/taxonomy.js'
import Dashboard from './pages/Dashboard.jsx'
import Hierarchy from './pages/Hierarchy.jsx'
import PbsTree from './pages/PbsTree.jsx'
import TestCases from './pages/TestCases.jsx'
import SignatureHost from './components/common/SignatureHost.jsx'
import ListTruncatedBanner from './components/common/ListTruncatedBanner.jsx'
import PasswordExpiryNotice from './components/common/PasswordExpiryNotice.jsx'
import ArchivedProjectBanner from './admin/ArchivedProjectBanner.jsx'
import SinceLastVisitCard from './components/visits/SinceLastVisitCard.jsx'
import Glossary from './pages/Glossary.jsx'
import Traceability from './pages/Traceability.jsx'
import RequirementMap from './pages/RequirementMap.jsx'
import CoverageReport from './pages/CoverageReport.jsx'
import DocumentAnalysis from './pages/DocumentAnalysis.jsx'
import DocumentLibrary from './pages/DocumentLibrary.jsx'
import DocumentView from './pages/DocumentView.jsx'
import AuditLogPage from './pages/AuditLog.jsx'
import TrashPage from './pages/Trash.jsx'
import SnapshotsPage from './pages/Snapshots.jsx'
import SuspectPage from './pages/SuspectPage.jsx'
import ProjectSelect from './pages/ProjectSelect.jsx'
import Login from './pages/Login.jsx'
import ForcedPasswordChange from './pages/ForcedPasswordChange.jsx'
import AdminLayout from './admin/AdminLayout.jsx'
import AIAssistant from './components/common/AIAssistant.jsx'
import ToastHost from './components/common/ToastHost.jsx'
import ErrorIdHost from './components/common/ErrorIdHost.jsx'
import ChangeReasonHost from './components/common/ChangeReasonHost.jsx'
import UnsavedLeaveHost from './components/common/UnsavedLeaveHost.jsx'
import ShellPlusHost from './components/shell/ShellPlusHost.jsx'
import { TraceabilityPage } from './pages/TraceabilityPage'
import { TraceabilityImportPage } from './pages/TraceabilityImportPage'
import { confirmLeave, hasActiveUnsavedChanges } from './utils/unsavedChanges.js'
import { isSystemAdmin } from './utils/capabilities.js'
import TopProgress from './components/shell/TopProgress.jsx'
import BootScreen from './components/common/BootScreen.jsx'
import { COMPONENT_PAGE_KEY, componentIdFromNavKey } from './utils/componentNav.js'
import { MATRIX_PAGE_ALIASES, resolveLegacyPage } from './utils/matrixUrl.js'
import {
  DEFAULT_PAGE,
  FIXED_PAGES,
  assistantTargetPage,
  projectPath,
  projectsPath,
} from './utils/routes.js'

const REQ_KEYS = ['req-system']
const TEST_KEYS = ['test-system']
// Yeni kabukta ana alan + yan panel düzenini kendi yöneten sayfalar (kaydırma sayfada).
const VModelGuide = lazy(() => import('./pages/help/VModelGuide.jsx'))
const FILL_PAGES = [...REQ_KEYS, ...TEST_KEYS, 'req-component', 'spec-document']
// Kendi uçlarından okuyan sayfalar: proje koleksiyonlarını (tüm gereksinim / bağ / test listeleri)
// BEKLEMEDEN çizilir; koleksiyonlar arka planda gelir. Diğer sayfalar (uzman tablolar, çöp kutusu,
// baseline'lar, pano ...) koleksiyonlar gelene dek sayfa alanında "yükleniyor" gösterir.
export const OWN_DATA_PAGES = [
  'spec-documents',
  'document-compatibility',
  'v-model-guide',
  'spec-document',
  'product-tree',
  'interface-management',
  'link-matrix',
  'search',
  'my-work',
  'review',
  'outputs',
]

/** Kaldırılan gözden geçirme kampanyaları sayfasının eski adresi. */
const REVIEW_CAMPAIGNS_PAGE = 'review-campaigns'

/**
 * V6: eski matris sayfa adları (Uyum / Doğrulama / Gereksinim İzlenebilirlik Matrisi) ve `document-types`
 * yeni yerlerine çözülür (utils/matrixUrl.MATRIX_PAGE_ALIASES; uzman modül sayfaları S16'ya kadar YAŞAR,
 * bu yüzden burada yalnız matris takma adları kullanılır). Eşleşme yoksa null; `search` başında `?` yok.
 */
export function resolvePageAlias(page, search = '') {
  // Eski kampanya ve bulgu adresleri, seçili kaydı Çıktılar'da salt okunur açar.
  if (page === REVIEW_CAMPAIGNS_PAGE) return { page: 'outputs', search: search.replace(/^\?/, '') }
  const hit = resolveLegacyPage(page, search, MATRIX_PAGE_ALIASES)
  return hit ? { page: hit.page, search: hit.search.replace(/^\?/, '') } : null
}

/** Atlama baglantisi: ana icerige odak tasir (hash gezinmesi routeri bozmasin). */
export function focusMain(e) {
  e.preventDefault()
  document.getElementById('main-content')?.focus()
}

export default function App() {
  return (
    <>
      <AppShell />
      <ToastHost />
      <ErrorIdHost />
      <ChangeReasonHost />
      <UnsavedLeaveHost />
      <ShellPlusHost />
    </>
  )
}

// İlk açılışta bildirim yeri bu bileşenlerle birlikte kurulur, ileti ondan sonra gönderilir.
const sayUnavailable = () => queueMicrotask(() => emitNotice('address.unavailable'))

/** Hiçbir sayfaya karşılık gelmeyen adres: söylenir ve proje listesi açılır. */
function UnknownAddress() {
  useEffect(sayUnavailable, [])
  return <Navigate to={projectsPath()} replace />
}

function AppShell() {
  const app = useApp()
  const { loading, nav, components, loadedProjectId, loadError, refresh } = app
  // Kabuk (menü, bileşenler, alanlar, üyeler) hazır olunca çalışma alanı çizilir; büyük koleksiyonlar
  // arka planda gelir (AppContext). Eski bağlam (yalnız `loading`) aynı davranışı verir.
  const shellLoading = app.shellLoading ?? loading
  const shellProjectId = app.shellProjectId !== undefined ? app.shellProjectId : loadedProjectId
  const { currentUser, can, projectAccess, accessStatus } = useAuth()
  const { activeProjectId, activeProject, closeProject, retryProjectAccess } = useProject()
  const readScope = useReadAccessScope(activeProjectId)
  const documentSession = useRef(null)
  // Only a transient tree selection survives a visit to settings, within the same access scope.
  const treeReturn = useMemo(() => ({ scope: readScope.key, selection: null }), [readScope.key])
  const { t } = useLang()
  // Uzman modüller (varsayılan proje profiline bağlı): kapsam kullanıcı + etkin proje + profildir. Çocuklar aynı çizimde doğru
  // durumu okusun diye çizim sırasında (sessizce) ayarlanır; aboneler işlendikten sonra haberdar edilir.
  const expertUserId = currentUser?.id ?? null
  // Proje listesi boşken (ilk yükleme, izin değişikliği, liste hatası) profil bilinmez: son bilinen
  // profil (kullanıcı + proje başına) kullanılır; yoksa varsayılan açık modüller kapalı görünürdü.
  const listedProfile = activeProject ? (activeProject.profile ?? null) : undefined
  const profilePref = `projectProfile:${activeProjectId}`
  useEffect(() => {
    if (expertUserId && listedProfile !== undefined)
      writePref(expertUserId, profilePref, listedProfile)
  }, [expertUserId, profilePref, listedProfile])
  const expertProfile =
    listedProfile !== undefined ? listedProfile : readPref(expertUserId, profilePref, null)
  // L12: ekip (proje) varsayılanı proje satırındadır (Project.expertModules); liste boşken son bilinen.
  const listedModules = activeProject ? (activeProject.expertModules ?? null) : undefined
  const modulesPref = `projectExpertModules:${activeProjectId}`
  const listedModulesKey = listedModules === undefined ? undefined : JSON.stringify(listedModules)
  useEffect(() => {
    if (expertUserId && listedModulesKey !== undefined)
      writePref(expertUserId, modulesPref, JSON.parse(listedModulesKey))
  }, [expertUserId, modulesPref, listedModulesKey])
  const projectModules =
    listedModules !== undefined ? listedModules : readPref(expertUserId, modulesPref, null)
  const projectModulesKey = JSON.stringify(projectModules ?? null)
  setExpertScope(
    currentUser && activeProjectId
      ? { userId: expertUserId, projectId: activeProjectId, profile: expertProfile, projectModules }
      : null,
    { silent: true },
  )
  useEffect(() => {
    setExpertScope(
      expertUserId && activeProjectId
        ? {
            userId: expertUserId,
            projectId: activeProjectId,
            profile: expertProfile,
            projectModules: JSON.parse(projectModulesKey),
          }
        : null,
      { notify: true },
    )
  }, [expertUserId, activeProjectId, expertProfile, projectModulesKey])
  useEffect(() => () => setExpertScope(null), [])
  const modules = useExpertModules(activeProjectId)
  const navSeq = useRef(0)
  const navigateTo = useNavigate()
  const { pathname, search, state: locationState, key: locationKey } = useLocation()
  // A POP or Link can leave this location without going through navigate().
  useLayoutEffect(
    () => () => {
      navSeq.current += 1
    },
    [locationKey],
  )
  // Bağ türü adları sunucu taksonomisinden (bir kez; alınamazsa yerel i18n).
  const signedIn = Boolean(currentUser) && !currentUser.mustChangePassword
  useEffect(() => {
    if (signedIn) loadTaxonomy()
  }, [signedIn])
  // Klasik görünüm tercihi (kullanıcı başına): eski kabuk bir sürüm daha korunur.
  const [classic, setClassic] = useUiPref('classic')
  useGlassRuntime()
  // Dar ekranda (< 768 px) yan panel yerine modal kalır; kabuk yine yeni olur.
  // Sayfa URL'den turetilir; gecmise PUSH edilir (GERI/ILERI sayfalar arasinda gezer).
  const match = useMatch('/p/:projectId/:page/*')
  const page = match?.params.page || DEFAULT_PAGE
  // Belge sayfası `?derive=1` (V diyagramındaki "Türet" adımı) ile açılınca kaynakları bağ dizininden
  // seçer ("alt karşılığı olmayanlar"): bu açılış koleksiyonları bekler, yoksa hepsi seçilirdi.
  // `?item=` (aramadan / bir kayıt bağlantısından gelen açılış) kaydın yan panelini koleksiyondaki
  // satırla açar: bu açılış da bekler, yoksa panel eksik sekmelerle açılırdı.
  const waitsForCollections =
    loading &&
    (!OWN_DATA_PAGES.includes(page) ||
      (page === 'spec-document' &&
        (new URLSearchParams(search).has('derive') || new URLSearchParams(search).has('item'))))
  // Sayfa kendi verisiyle çiziliyorsa büyük koleksiyonlar sayfanın istekleri bitene dek ertelenir;
  // bekleyen bir sayfaya geçilince hemen gelir (AppContext; ref yazar, yeniden çizim tetiklemez).
  app.setCollectionsDeferred?.(loading && !waitsForCollections)
  const setPage = useCallback(
    (key, search = '', options) => {
      if (activeProjectId)
        navigateTo(projectPath(activeProjectId, key) + (search ? `?${search}` : ''), options)
    },
    [activeProjectId, navigateTo],
  )
  // Bilinmeyen sayfa ve silinmiş ya da görülemeyen kayıt aynı cümleyi alır, varlık bilgisi sızmaz.
  const goDashboard = useCallback(() => {
    if (!activeProjectId) return
    sayUnavailable()
    navigateTo(projectPath(activeProjectId, DEFAULT_PAGE), { replace: true })
  }, [activeProjectId, navigateTo])
  // Issue #57: suspect gostergesinden gelindiginde vurgulanacak kayit id'si.
  const [suspectFocusId, setSuspectFocusId] = useState(null)
  // Dar ekranda (lg alti) kenar cubugu cekmecesi.
  const [navOpen, setNavOpen] = useState(false)

  // Sol menu ogeleri artik ID ile gezinir (ayni tipten birden fazla sayfa
  // olabildigi icin). Aktif id'yi temel tipe (pageKey) + ozel ad + Alan
  // filtresine cozumle. Sabit sayfalar (dashboard, roles, coverage...) icin
  // eslesme bulunmaz ve `page` dogrudan kullanilir.
  const navItem = useMemo(() => {
    const all = [...(nav?.groups || []).flatMap((g) => g.items), ...(nav?.ungrouped || [])]
    return all.find((i) => (i.id || i.pageKey) === page) || null
  }, [nav, page])
  // Issue #140: bilesen gereksinim girdileri menude DB kaydi olmadan (bilesen
  // agacindan turetilerek) durur; anahtari `req-component:<componentId>`dir.
  // Tek bir sanal sayfaya (COMPONENT_PAGE_KEY) cozulur — yeni bir pageKey
  // uretilmez, izin matrisi degismez.
  const componentId = componentIdFromNavKey(page)
  const componentNode = useMemo(
    () => (componentId ? (components || []).find((c) => c.id === componentId) || null : null),
    [components, componentId],
  )
  const pageKey = componentId ? COMPONENT_PAGE_KEY : navItem?.pageKey || page
  // Belge zinciri sayfaları (src/shell/chainPages.js): kabuk bunları genel olarak tüketir.
  const chainEntry = chainPageOf(page)
  useEffect(() => {
    if (!['product-tree', 'account', 'project-settings'].includes(pageKey))
      treeReturn.selection = null
  }, [pageKey, treeReturn])

  // Keep a scoped route, never a draft. Returning still runs the normal navigation guards.
  const returnFromSettings = useMemo(
    () => ({ scope: readScope.key, page: DEFAULT_PAGE, search: '' }),
    [readScope.key],
  )
  useLayoutEffect(() => {
    if (pageKey !== 'account' && pageKey !== 'project-settings') {
      returnFromSettings.page = page
      returnFromSettings.search = search
    }
  }, [page, pageKey, search, returnFromSettings])

  // Issue #103: uyelik DB'den canli dogrulanir; guard PROJECT_ACCESS_DENIED
  // dondugunde (uyelikten cikarildi) calisma alanini kapatip ProjectSelect'e
  // dusururuz. ProjectSelect artik PM harici uyeler icin de gosterilir.
  // Acik olan bilesen listesi silinirse (menudeki girdi kaybolur) sayfada
  // kalmayiz: kullanici panoya duser.
  useEffect(() => {
    if (!shellLoading && shellProjectId === activeProjectId && componentId && !componentNode)
      goDashboard()
  }, [shellLoading, shellProjectId, activeProjectId, componentId, componentNode, goDashboard])

  // V6: eski sayfa adı (adres elle yazıldı / yer imi / eski bağlantı) -> yeni yeri, geçmişte YERİNE
  // geçerek (replace) ve panoya düşüşten ÖNCE. `doc`, `flag`, `status` ... sorgu anahtarları taşınır.
  const legacyTarget = match ? resolvePageAlias(page, search) : null
  const legacyHref =
    legacyTarget && match.params.projectId === activeProjectId
      ? projectPath(activeProjectId, legacyTarget.page) +
        (legacyTarget.search ? `?${legacyTarget.search}` : '')
      : null
  useEffect(() => {
    if (legacyHref) navigateTo(legacyHref, { replace: true, state: locationState })
    // yalnız hedef değiştiğinde
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [legacyHref])

  // FE-29: baska projenin nav id'si / bilinmeyen sayfa -> panoya dus (bos sayfa kalmasin).
  const pageKnown =
    Boolean(legacyTarget) ||
    FIXED_PAGES.includes(page) ||
    REQ_KEYS.includes(page) ||
    TEST_KEYS.includes(page) ||
    page === 'glossary' ||
    Boolean(componentId) ||
    Boolean(chainEntry) ||
    Boolean(navItem)
  useEffect(() => {
    if (
      activeProjectId &&
      match &&
      !shellLoading &&
      shellProjectId === activeProjectId &&
      !pageKnown
    )
      goDashboard()
  }, [activeProjectId, match, shellLoading, shellProjectId, pageKnown, goDashboard])

  // Kayıt belgesinde açılır — güvenlik ağı: `navigate` dışındaki uygulama içi bağlantılar (Link /
  // useNavigate ile kurulan kayıt bağları: arama sayfası, atıflar, tutarlılık kartları, başka projeye
  // giden bildirimler) bir tablo sayfasına `?item=` ile VARDIĞINDA kaydın belgesine çevrilir. Elle
  // yazılan / yenilenen adres (ilk konum) ve aynı tablo sayfası içindeki satır seçimi çevrilmez;
  // "tablolar" uzman modülü açıkken hiçbir şey çevrilmez.
  const tablesOn = modules.isOn('tables')
  const arrival = useRef({ pathname: null, first: true })
  useEffect(() => {
    const prev = arrival.current
    arrival.current = { pathname, first: false }
    if (prev.first || prev.pathname === pathname) return undefined
    if (!activeProjectId || tablesOn || locationState?.recordResolved) return undefined
    if (!recordKindOfPage(pageKey) || !new URLSearchParams(search).get('item')) return undefined
    let alive = true
    resolveDocumentTarget(pageKey, search, (kind, id) =>
      getRecordWithPlacement(activeProjectId, kind, id),
    ).then((loc) => {
      if (alive && loc) setPage(loc.page, loc.search, { replace: true })
    })
    return () => {
      alive = false
    }
    // Sorgu değişikliği önceki çözümlemeyi iptal eder. Aynı yolda yeni çözümleme başlatılmaz.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, search])

  // 1) Giris kapisi
  if (!currentUser) return <Login />

  // 1a) Zorunlu parola degisimi: tum ekranlardan (admin konsolu dahil) ONCE.
  if (currentUser.mustChangePassword) return <ForcedPasswordChange />

  // 1b) Admin ayrimi (Issue #90 + konsol ayrilmasi): ADMIN hesaplari proje
  //  ekranlarini HIC GORMEZ — yalnizca sistem yonetim konsoluna (kullanici
  //  yonetimi + denetim kayitlari) dusur. "User yonetimi" ile "proje
  //  yonetimi" ayri UI alanlaridir (least privilege / gorev ayrimi).
  if (isSystemAdmin(currentUser)) return <AdminLayout />

  // /projects yalnızca açılabilen projeleri döndürür. Erişim talebi
  // kartları ayrı katalogdan gelir ve proje rotalarını etkinleştirmez.
  if (!activeProjectId) {
    // `/` disindaki (gecersiz) adresler proje secimine duser.
    if (pathname !== projectsPath()) return <UnknownAddress />
    return <ProjectSelect />
  }
  // /p/:id (sayfasiz) -> panoya.
  // Sayfa adı olmayan proje adresi (/p/:id): kullanıcının açılış sayfası tercihi.
  if (!match) return <Navigate to={landingPath(activeProjectId, currentUser?.id)} replace />

  // Sayfa degisiminde suspect vurgusunu sifirla (sidebar tiklamasiyla).
  const navigate = (rawKey, rawSearch = '', resumeSession = null) => {
    // Arama metni `?` ile de gelebilir (örn. matrisin eksik satırı eylemleri); eski sayfa adı yeni
    // yerine çevrilir, böylece geçmişe eski adres hiç yazılmaz.
    const plainSearch = String(rawSearch || '').replace(/^\?/, '')
    const alias = resolvePageAlias(rawKey, plainSearch)
    const key = alias ? alias.page : rawKey
    const search = alias ? alias.search : plainSearch
    const session = documentSession.current
    const seq = ++navSeq.current
    const open = (k, s, options) => {
      const suspend = k !== 'spec-document' && k !== 'spec-documents'
      // Done can resume the very same mounted window, including its current row.
      // Any different session or target must pass normal replacement checks.
      const sameWindow = session?.paused && session === resumeSession && session.search === s
      const retain = suspend || (k === 'spec-document' && (sameWindow || session?.keepsDraftsAt(s)))
      const show = () => {
        if (seq !== navSeq.current || session !== documentSession.current) return
        if (suspend && session && !session.paused) session.rememberPosition()
        setSuspectFocusId(null)
        setPage(k, s, options)
        setNavOpen(false)
      }
      // A deep link can replace a hidden draft, including after resolving an
      // item to its document. The usual visible-form guard doesn't cover it.
      // The map keeps such a draft on its shelf.
      const replacingDraft = session?.paused && !retain && k !== 'spec-documents' && session.dirty()
      if (replacingDraft || hasActiveUnsavedChanges(retain ? session?.hostRef : null)) {
        return confirmLeave().then((ok) => ok && show())
      }
      show()
    }
    // Hedefin temel sayfa tipi (menü girdisi / bileşen listesi de tablo sayfasına çözülür).
    const item = [...(nav?.groups || []).flatMap((g) => g.items), ...(nav?.ungrouped || [])].find(
      (i) => (i.id || i.pageKey) === key,
    )
    const targetKey = componentIdFromNavKey(key) ? COMPONENT_PAGE_KEY : item?.pageKey || key
    // Kayıt belgesinde açılır: tablo sayfasına giden bağlantı belgeye çevrilir ("tablolar" modülü kapalıyken).
    if (modules.isOn('tables') || !recordKindOfPage(targetKey)) return open(key, search)
    resolveDocumentTarget(targetKey, search, (kind, id) =>
      getRecordWithPlacement(activeProjectId, kind, id),
    ).then((loc) => {
      if (seq !== navSeq.current || session !== documentSession.current) return
      if (loc) open(loc.page, loc.search)
      // Belgesi yok / okunamadı: özgün hedef (yeniden çözümlenmesin diye işaretli).
      else open(key, search, { state: { recordResolved: true } })
    })
  }
  // Suspect gostergesine tiklayinca: vurgu hedefini ayarla + sayfaya git.
  const openSuspect = (row) => {
    setSuspectFocusId(row?.id ?? null)
    setPage('suspect')
  }

  // 3) Calisma alani (kabuk gelene dek tam ekran; koleksiyonlar arka planda gelir)
  const awaitingAccess = app.projectId === null && !readScope.enabled
  if (awaitingAccess && (accessStatus === 'failed' || accessStatus === 'ready')) {
    return (
      <div
        className="flex h-screen flex-col items-center justify-center gap-3"
        role="alert"
        data-testid="project-access-error"
      >
        <p>{t('app.projectAccessFailed')}</p>
        <button className="btn-primary" onClick={retryProjectAccess}>
          {t('app.retry')}
        </button>
      </div>
    )
  }
  if (shellLoading || awaitingAccess) {
    return (
      <>
        <TopProgress active />
        <BootScreen>{t('app.loading')}</BootScreen>
      </>
    )
  }

  const pages = (
    <DocumentWindows
      key={readScope.key}
      shelfScope={
        readScope.enabled && can('read') && currentUser?.id && shellProjectId === activeProjectId
          ? JSON.stringify([currentUser.id, activeProjectId])
          : null
      }
      sessionRef={documentSession}
      suspend={
        readScope.enabled &&
        can('read') &&
        page !== 'spec-document' &&
        (page !== 'spec-documents' || waitsForCollections)
      }
      MapPage={SpecDocuments}
      hasCreateMenu={!classic}
      mapActive={page === 'spec-documents' && !waitsForCollections}
      active={page === 'spec-document' && !waitsForCollections && readScope.enabled && can('read')}
      search={search}
      pending={loading}
      onNavigate={navigate}
      setPage={setPage}
    >
      <PasswordExpiryNotice onAccount={() => navigate('account')} />
      <ArchivedProjectBanner project={activeProject} />
      {waitsForCollections && (
        <div
          role="status"
          data-testid="collections-loading"
          className="gx-wait flex items-center gap-3 p-6 text-sm text-ui-text-3"
        >
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-ui-line border-t-ui-accent" />
          {t('app.loading')}
        </div>
      )}
      {!waitsForCollections && (
        <>
          {readScope.enabled &&
            loadedProjectId === activeProjectId &&
            accessStatus === 'ready' &&
            projectAccess?.projectId === activeProjectId &&
            // Yalnız Genel Bakış'ta: her sayfanın tepesinde durunca asıl içeriği (ör. V diyagramını) aşağı itiyordu.
            page === 'dashboard' &&
            can('read') && (
              <SinceLastVisitCard
                projectId={activeProjectId}
                userId={currentUser.id}
                membershipKey={readScope.key}
                onNavigate={navigate}
              />
            )}
          {page === 'dashboard' && <Dashboard onNavigate={navigate} />}
          {page === 'pbs-tree' && <PbsTree />}
          {/* Issue #140: bilesene bagli gereksinimler — seviye farki
          gozetmeksizin, ayni tablo/sutun/filtrelerle. Bilesen silinmisse
          (girdi menuden dustuyse) Dashboard'a dusulur. */}
          {componentId && componentNode && (
            <Hierarchy
              key={page}
              pageKey={COMPONENT_PAGE_KEY}
              navKey={page}
              componentId={componentId}
              titleOverride={t('nav.componentRequirements', { name: componentNode.name })}
              onOpenSuspect={openSuspect}
            />
          )}
          {!componentId && REQ_KEYS.includes(pageKey) && (
            <Hierarchy
              key={page}
              pageKey={pageKey}
              navKey={page}
              titleOverride={navItem?.label || null}
              fieldFilter={navItem?.fieldFilter || null}
              onOpenSuspect={openSuspect}
            />
          )}
          {TEST_KEYS.includes(pageKey) && (
            <TestCases
              key={page}
              pageKey={pageKey}
              navKey={page}
              titleOverride={navItem?.label || null}
              fieldFilter={navItem?.fieldFilter || null}
              onOpenSuspect={openSuspect}
            />
          )}
          {pageKey === 'glossary' && <Glossary />}
          {page === 'traceability' && (
            <Traceability projectId={activeProjectId} onNavigate={navigate} />
          )}
          {page === 'requirement-map' && <RequirementMap />}
          {page === 'traceability-export' && <TraceabilityPage projectId={activeProjectId} />}
          {page === 'traceability-import' && <TraceabilityImportPage projectId={activeProjectId} />}
          {page === 'coverage' && <CoverageReport onNavigate={navigate} />}
          {page === 'documents' && <DocumentAnalysis />}
          {page === 'document-library' && <DocumentLibrary onNavigate={navigate} />}
          {page === 'document-view' && <DocumentView />}
          {page === 'v-model-guide' && (
            <Suspense
              fallback={
                <div role="status" className="p-4">
                  {t('page.vModelGuide.title')}
                </div>
              }
            >
              <VModelGuide onNavigate={navigate} />
            </Suspense>
          )}
          {page === 'spec-document' && (!readScope.enabled || !can('read')) && <NoReadAccess />}
          {chainEntry &&
            (chainPageAllowed(chainEntry, can) ? (
              <Suspense
                fallback={
                  <div role="status" className="gx-wait p-6 text-sm text-ui-text-3">
                    {t('app.loading')}
                  </div>
                }
              >
                {/* Kapalı uzman modülün sayfası adresle açılınca: ayara götüren tek satırlık öneri. */}
                {chainEntry.feature && (
                  <ModuleOffNotice
                    moduleKey={chainEntry.feature}
                    projectId={activeProjectId}
                    onNavigate={navigate}
                  />
                )}
                {(() => {
                  const Page = chainEntry.Component || chainEntry.component
                  return (
                    <Page
                      key={chainEntry.key}
                      projectId={activeProjectId}
                      onNavigate={navigate}
                      pageKey={chainEntry.key}
                      onSettingsDone={
                        ['account', 'project-settings'].includes(pageKey)
                          ? () =>
                              navigate(
                                returnFromSettings.page,
                                returnFromSettings.search,
                                documentSession.current,
                              )
                          : undefined
                      }
                      treeReturn={pageKey === 'product-tree' ? treeReturn : undefined}
                    />
                  )
                })()}
              </Suspense>
            ) : (
              <NoReadAccess />
            ))}
          {page === 'audit' && <AuditLogPage onNavigate={navigate} />}
          {page === 'trash' && <TrashPage initialTab={new URLSearchParams(search).get('tab')} />}
          {page === 'snapshots' && <SnapshotsPage />}
          {page === 'suspect' && (
            <SuspectPage focusId={new URLSearchParams(search).get('item') || suspectFocusId} />
          )}
          {/* İşlerim: "Benden bekleyenler" + "Bana atananlar" tek sayfadadır; iki adres de onu açar. */}
          {(page === 'review' || page === 'my-work') && <ReviewHome onNavigate={navigate} />}
          {page === 'outputs' && <Outputs onNavigate={navigate} />}
        </>
      )}
    </DocumentWindows>
  )

  if (!classic) {
    return (
      <>
        <ShellV2
          page={page}
          pageKey={pageKey}
          componentNode={componentNode}
          onNavigate={navigate}
          loadError={loadError}
          refresh={refresh}
          fill={FILL_PAGES.includes(pageKey) || Boolean(chainEntry?.fill)}
        >
          {pages}
        </ShellV2>
        {/* Yapay zekâ yardımcısı uzman modüldür (varsayılan kapalı). Asistanin 'requirements' hedefi
            gercek bir sayfa anahtari degildir. */}
        {modules.isOn('ai') && (
          <AIAssistant
            compact
            onNavigate={(key, search) => navigate(assistantTargetPage(key), search)}
          />
        )}
        <SignatureHost />
      </>
    )
  }

  return (
    <div className="flex h-screen overflow-hidden">
      <a href="#main-content" className="skip-link" onClick={focusMain}>
        {t('a11y.skipToContent')}
      </a>
      <Sidebar
        active={page}
        onNavigate={navigate}
        open={navOpen}
        onClose={() => setNavOpen(false)}
      />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <Topbar
          onMenu={() => setNavOpen((o) => !o)}
          menuOpen={navOpen}
          active={pageKey}
          onProjects={closeProject}
          projectName={activeProject?.name || null}
          onNewShell={() => setClassic(false)}
          titleOverride={
            componentId
              ? componentNode
                ? t('nav.componentRequirements', { name: componentNode.name })
                : null
              : navItem?.label || null
          }
        />
        {loadError && (
          <div
            role="alert"
            data-testid="load-error-banner"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-200 bg-rose-50 px-6 py-2 text-sm text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-200"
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
        <main
          id="main-content"
          tabIndex={-1}
          className="relative min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-y-contain p-3 pb-24 outline-none sm:p-6 sm:pb-24"
        >
          {pages}
        </main>
      </div>
      {/* Asistanin 'requirements' hedefi gercek bir sayfa anahtari degildir. */}
      {/* Yapay zekâ yardımcısı uzman modüldür: yeni kabuktaki gibi modül açıksa. */}
      {modules.isOn('ai') && (
        <AIAssistant onNavigate={(key, search) => navigate(assistantTargetPage(key), search)} />
      )}
      <SignatureHost />
    </div>
  )
}
