// ============================================================================
//  AppContext.jsx  —  Aktif proje icin merkezi durum (state) yonetimi.
//  UI bilesenleri yalnizca bu context'in actigi action'lari cagirir; bu context
//  de veri servisini (dataService) cagirir:
//      UI  ->  AppContext  ->  services/dataService  ->  apiClient  ->  /api  ->  Prisma  ->  Postgres
//
//  ONEMLI: Cascade durum hesabini BACKEND yapar. Bu nedenle her mutasyon
//  sonrasi yalnizca ilgili koleksiyonlari yeniden cekmek (refresh) yeterlidir;
//  istemci tarafinda durum yeniden hesabi YAPILMAZ.
//
//  Tum veri AKTIF PROJE (ProjectContext) kapsaminda cekilir. Aktif proje yoksa
//  koleksiyonlar bostur ve veri cekilmez.
// ============================================================================
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useCallback,
  useRef,
} from 'react'
import { emitNotice } from '../utils/notify.js'
import { runVerificationChange } from '../utils/runVerification.js'
import { useProject } from './ProjectContext.jsx'
import { RichTextContext } from './RichTextContext.js'
import { useLangOptional } from './LanguageContext.jsx'
import { localizeBuiltinAttributes } from '../utils/attributeLabels.js'
import * as data from '../services/dataService.js'
import { runSignedVote, voteMeaning } from '../utils/signedVote.js'
import { invalidateStates } from '../utils/workflowStore.js'
import { setActiveProject as setActiveModelProject, syncModel } from '../utils/dataModelStore.js'
import { markCollectionsLoading, notifyCollectionsStatus } from '../utils/collectionsStatus.js'
import { whenRequestsIdle } from '../utils/requestActivity.js'
import { setListTruncated as publishListTruncated } from '../utils/listTruncation.js'

const AppContext = createContext(null)

const EMPTY = []
const NOT_TRUNCATED = { requirements: false, testCases: false, links: false }

// Ilk acilista once gelen kucuk "kabuk" koleksiyonlari: menu, bilesenler, alanlar, oznitelikler,
// atanabilir uyeler. Gerisi sayfa cizildikten sonra arka planda gelir.
const SHELL_KEYS = new Set(['nav', 'comps', 'flds', 'attrDefs', 'people'])
// Arka plan yuklemesinin ayni anda actigi istek sayisi (tarayicinin 6 baglantisindan sayfaya pay).
export const BACKGROUND_CONCURRENCY = 3
// Sayfa kendi verisiyle ciziliyorsa koleksiyonlar en fazla bu kadar ertelenir.
export const DEFER_MAX_MS = 2500

/** `fns` sirasiyla, en fazla `limit` tanesi ayni anda; Promise.allSettled bicimi dondurur. */
export async function settleLimited(fns, limit) {
  const out = new Array(fns.length)
  let next = 0
  const worker = async () => {
    while (next < fns.length) {
      const i = next++
      try {
        out[i] = { status: 'fulfilled', value: await fns[i]() }
      } catch (reason) {
        out[i] = { status: 'rejected', reason }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, fns.length)) }, worker))
  return out
}

// FE-03: sunucu snapshot listesini sayfalar (varsayilan 20, en fazla 100);
// tek cagri 21. ve eski baseline'lari sessizce dusururdu. Tum sayfalari ceker.
export async function fetchAllSnapshots(listPage, pid, { take = 100, maxPages = 50 } = {}) {
  const out = []
  let skip = 0
  for (let i = 0; i < maxPages; i += 1) {
    const res = await listPage(pid, { take, skip })
    const rows = Array.isArray(res) ? res : res?.data || []
    out.push(...rows)
    const total = Array.isArray(res) ? rows.length : Number(res?.total) || 0
    skip += rows.length
    if (rows.length === 0 || skip >= total) break
  }
  return out
}

export function AppProvider({ children, projectReady = true, pending = false }) {
  const project = useProject()
  const activeProjectId = projectReady ? project.activeProjectId : null

  const [requirements, setRequirements] = useState(EMPTY)
  const [testCases, setTestCases] = useState(EMPTY)
  const [links, setLinks] = useState(EMPTY)
  const [glossary, setGlossary] = useState(EMPTY)
  const [fields, setFields] = useState(EMPTY)
  const [attributeDefsRaw, setAttributeDefs] = useState(EMPTY)
  const tr = useLangOptional()?.t
  // Yerlesik oznitelikler (Priority) sunucuda Ingilizce etiketle tohumlanir; arayuz
  // dilinde gosterilir (anahtar/deger degismez, yalniz gorunen etiket).
  const attributeDefs = useMemo(
    () => (tr ? localizeBuiltinAttributes(attributeDefsRaw, tr) : attributeDefsRaw),
    [attributeDefsRaw, tr],
  )
  const [auditLog, setAuditLog] = useState(EMPTY)
  const [approvals, setApprovals] = useState(EMPTY)
  // Atanabilir kisiler (proje uyeleri) — Issue #97/A: Personnel yerine User.
  const [assignees, setAssignees] = useState(EMPTY)
  const [snapshots, setSnapshots] = useState(EMPTY)
  // Issue #138: ELLE tanimlanan bilesenler (urun kirilimi). Gereksinimden
  // bagimsiz bir koleksiyondur: bos projede de dolu olabilir.
  const [components, setComponents] = useState(EMPTY)
  // Sol menu duzeni (gruplar + sayfa yerlesimi) — Issue #9 / Adim 6
  const [nav, setNav] = useState(null)
  // A provider that will fetch starts in the loading state, so pages never mount for one frame
  // against empty collections and then remount (and refetch) under the loading screen.
  // `pending`: the scope is authorized but its project model has not settled yet (no fetch yet).
  // Iki asama: KABUK (menu, bilesenler, alanlar, oznitelikler, uyeler — kucuk) once gelir ve
  // kendi verisini okuyan sayfalar hemen cizilir; buyuk koleksiyonlar (gereksinim, test, bag,
  // sozluk, onay, baseline, denetim) arka planda sinirli eszamanlilikla gelir.
  //   `shellLoading`: kabuk bu proje icin hazir degil (tam ekran yukleniyor).
  //   `loading`: koleksiyonlar hazir degil (eski anlam; koleksiyon okuyan sayfalar bunu bekler).
  const [loadingState, setLoading] = useState(() => Boolean(activeProjectId))
  const loading = loadingState || pending
  // Bağlamı okumayan (bellekli / bağlamı taklit edilen) okuyucular için aynı bilgi
  // (utils/collectionsStatus.js): çocuklardan önce yazılır, çizimden sonra duyurulur.
  markCollectionsLoading(loading)
  useLayoutEffect(() => {
    notifyCollectionsStatus()
  })
  const [shellLoadingState, setShellLoading] = useState(() => Boolean(activeProjectId))
  const shellLoading = shellLoadingState || pending
  // Kabugu (menu + bilesenler) en son hangi proje icin yukledik?
  const [shellProjectId, setShellProjectId] = useState(null)
  // Koleksiyonlari (nav dahil) en son hangi proje icin yuklendik? URL'deki sayfa
  // dogrulamasi eski projenin menusune gore yapilmasin diye.
  const [loadedProjectId, setLoadedProjectId] = useState(null)
  // Kabuktan sonra baslayacak arka plan koleksiyon yuklemesi (bkz. asagidaki etki).
  const backgroundJob = useRef(null)
  // Gorunen sayfa koleksiyonlari beklemiyorsa arka plan yuklemesi ertelenir (bkz. asagidaki etki).
  const deferRef = useRef(false)
  const kickRef = useRef(null)
  // Gercek yukleme hatasi (ag/5xx) — 403'ler hata sayilmaz (bos koleksiyon).
  const [loadError, setLoadError] = useState(null)
  const [listTruncated, setListTruncated] = useState(NOT_TRUNCATED)
  // Kabuk bandı bağlamdan ayrı depodan okur (utils/listTruncation.js).
  useEffect(() => {
    publishListTruncated(listTruncated)
  }, [listTruncated])
  const refreshEpoch = useRef(0)
  const projectSession = useRef(null)
  const loadedPidRef = useRef(null)

  // --- Tema (dark/light) ----------------------------------------------------
  const [theme, setTheme] = useState(() => {
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem('gitsis_theme') || 'dark'
    }
    return 'dark'
  })

  useEffect(() => {
    const root = document.documentElement
    if (theme === 'dark') root.classList.add('dark')
    else root.classList.remove('dark')
    localStorage.setItem('gitsis_theme', theme)
  }, [theme])

  const toggleTheme = useCallback(() => {
    setTheme((t) => (t === 'dark' ? 'light' : 'dark'))
  }, [])

  // --- Aktif projenin tum koleksiyonlarini tazele ---------------------------
  // FE-15: allSettled — tek bir koleksiyonun hatasi tum calisma alanini
  // dusurmesin. 403 = o koleksiyonda okuma izni yok -> bos kabul edilir;
  // gercek hata (ag/5xx) basarisiz koleksiyonun ESKI verisini korur ve
  // `loadError` seridinde gosterilir. refresh ASLA firlatmaz: mutasyon
  // basarili olduktan sonra yenileme hatasi "kaydedilemedi" gibi
  // gorunup cift kayda yol acmasin.
  // Sira = arka plan onceligi (once en cok okunan, en buyuk koleksiyonlar).
  // F2-6: sunucu sayfasız listeyi 20.000 satırda keserse (X-List-Truncated, apiClient.get diziye
  // `truncated` işaretini koyar) koleksiyon başına bayrak tutulur; kabuk ve sayım sayfaları uyarır.
  const tracked = useCallback(
    (key, setter) => (v) => {
      setter(v)
      const cut = Boolean(v?.truncated)
      setListTruncated((cur) => (cur[key] === cut ? cur : { ...cur, [key]: cut }))
    },
    [],
  )
  const callsFor = useCallback(
    (pid) => [
      ['nav', () => data.getNav(pid), setNav],
      ['comps', () => data.listComponents(pid), (v) => setComponents(v || EMPTY)],
      ['flds', () => data.listFields(pid), setFields],
      ['attrDefs', () => data.listAttributes(pid), setAttributeDefs],
      ['people', () => data.listAssignees(pid), setAssignees],
      ['reqs', () => data.listRequirements(pid), tracked('requirements', setRequirements)],
      ['lnks', () => data.listLinks(pid), tracked('links', setLinks)],
      ['tcs', () => data.listTestCases(pid), tracked('testCases', setTestCases)],
      ['glo', () => data.listGlossary(pid), setGlossary],
      ['apps', () => data.listApprovals(pid), setApprovals],
      // Snapshots endpoint paginated: { data, total, take, skip }
      ['snaps', () => fetchAllSnapshots(data.listSnapshots, pid), (v) => setSnapshots(v || EMPTY)],
      ['audit', () => data.listAudit(pid, { limit: 20 }), setAuditLog],
    ],
    [tracked],
  )

  // Sonuclari uygular; ilk gercek hatayi (403 disi) dondurur.
  const applyResults = (calls, results, pid) => {
    let failure = null
    results.forEach((r, i) => {
      const setter = calls[i][2]
      if (r.status === 'fulfilled') {
        setter(r.value ?? (calls[i][0] === 'nav' ? null : EMPTY))
      } else if (r.reason?.status === 403) {
        setter(calls[i][0] === 'nav' ? null : EMPTY)
      } else {
        if (!failure) failure = r.reason
        // Baska bir projenin verisi yeni projede gorunmesin.
        if (loadedPidRef.current !== pid) setter(calls[i][0] === 'nav' ? null : EMPTY)
      }
    })
    return failure
  }

  const finishLoad = (pid, failure) => {
    setLoadError(
      failure
        ? { message: failure?.message || 'Veri yüklenemedi.', status: failure?.status }
        : null,
    )
    loadedPidRef.current = pid
    setShellProjectId(pid)
    setLoadedProjectId(pid)
    setShellLoading(false)
    setLoading(false)
  }

  // Tam yenileme (mutasyon sonrasi, "Yeniden dene"): her sey paralel, birlikte uygulanir.
  const refreshAll = useCallback(
    async (run) => {
      const epoch = ++refreshEpoch.current
      if (!activeProjectId) {
        setRequirements(EMPTY)
        setTestCases(EMPTY)
        setLinks(EMPTY)
        setGlossary(EMPTY)
        setFields(EMPTY)
        setAttributeDefs(EMPTY)
        setAuditLog(EMPTY)
        setApprovals(EMPTY)
        setAssignees(EMPTY)
        setSnapshots(EMPTY)
        setComponents(EMPTY)
        setNav(null)
        setLoadError(null)
        setListTruncated(NOT_TRUNCATED)
        loadedPidRef.current = null
        backgroundJob.current = null
        setShellProjectId(null)
        setLoadedProjectId(null)
        return
      }
      const pid = activeProjectId
      const calls = callsFor(pid)
      const results = await Promise.allSettled(calls.map(([, fn]) => fn()))
      if (epoch !== refreshEpoch.current) return
      // Bekleyen arka plan yuklemesi varsa bu tam yenileme onun yerini alir.
      backgroundJob.current = null
      const failure = applyResults(calls, results, pid)
      finishLoad(pid, failure)
      if (run && !failure && run.session === projectSession.current) {
        const collection = (key) => results[calls.findIndex(([name]) => name === key)]?.value
        const change = runVerificationChange(run.id, run.before, {
          requirements: collection('reqs'),
          links: collection('lnks'),
          testCases: collection('tcs'),
        })
        if (change)
          emitNotice('runMotion.linked', change.to > change.from ? 'success' : 'info', change)
      }
    },
    [activeProjectId, callsFor],
  )
  const refresh = useCallback(() => refreshAll(), [refreshAll])

  // Yalnız madde, bağ ve test listelerini yeniden okur (başkasının kurduğu bağ). Bu arada tam yenileme
  // ya da daha yeni bir okuma başladıysa veya proje değiştiyse sonuç yazılmaz. Yeni bağ listesini
  // döndürür, yazılmadıysa ya da okunamadıysa null.
  const rowStamp = useRef(0) // applyRow her çağrıda artırır
  const traceSeq = useRef(0)
  const refreshTrace = useCallback(async () => {
    const pid = activeProjectId
    if (!pid || loadedPidRef.current !== pid) return null
    const seq = ++traceSeq.current
    const calls = callsFor(pid).filter(([key]) => ['reqs', 'lnks', 'tcs'].includes(key))
    for (let i = 0; i < 3; i += 1) {
      const epoch = refreshEpoch.current
      const stamp = rowStamp.current
      const results = await Promise.allSettled(calls.map(([, fn]) => fn()))
      if (epoch !== refreshEpoch.current || seq !== traceSeq.current) return null
      // Bu arada bir satır kaydedildiyse eski hali geri konmaz, yeniden okunur.
      if (stamp !== rowStamp.current) continue
      applyResults(calls, results, pid)
      const links = results[calls.findIndex(([key]) => key === 'lnks')]
      return links.status === 'fulfilled' ? links.value : null
    }
    return null
  }, [activeProjectId, callsFor])

  // Veri modeli (1b): aktif proje degisince onbellekteki modele gec, surum farkliysa tazele; odak
  // donusunde tek kucuk surum sorgusu (sozlesme 10 §8). Hata sessizdir: yerlesik taksonomi gecerlidir.
  useEffect(() => {
    setActiveModelProject(activeProjectId)
    if (!activeProjectId) return undefined
    syncModel(activeProjectId)
    const onFocus = () => syncModel(activeProjectId)
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [activeProjectId])

  // Aktif proje degistiginde veriyi yeniden yukle: once kabuk, sonra (sayfa kendi isteklerini
  // actiktan sonra) koleksiyonlar arka planda.
  useEffect(() => {
    let cancelled = false
    projectSession.current = {}
    ;(async () => {
      if (!activeProjectId) {
        await refresh()
        setShellLoading(false)
        setLoading(false)
        return
      }
      const epoch = ++refreshEpoch.current
      const pid = activeProjectId
      setLoading(true)
      setShellLoading(true)
      setShellProjectId(null)
      setLoadError(null)
      const calls = callsFor(pid)
      const shellCalls = calls.filter(([key]) => SHELL_KEYS.has(key))
      const restCalls = calls.filter(([key]) => !SHELL_KEYS.has(key))
      const shellResults = await Promise.allSettled(shellCalls.map(([, fn]) => fn()))
      if (cancelled || epoch !== refreshEpoch.current) return
      const shellFailure = applyResults(shellCalls, shellResults, pid)
      if (shellFailure)
        setLoadError({
          message: shellFailure?.message || 'Veri yüklenemedi.',
          status: shellFailure?.status,
        })
      // Koleksiyonlar, kabuk cizildikten (ve sayfanin etkileri kendi isteklerini actiktan) SONRA
      // baslar: asagidaki etki bu islemi `shellProjectId` degisince calistirir.
      backgroundJob.current = { pid, epoch, calls: restCalls, shellFailure }
      setShellProjectId(pid)
      setShellLoading(false)
    })()
    return () => {
      cancelled = true
      projectSession.current = null
      backgroundJob.current = null
      refreshEpoch.current += 1
    }
  }, [activeProjectId, refresh, callsFor])

  // Arka plan koleksiyon yuklemesi. Ust bilesenin etkisi cocuklarinkinden SONRA calisir; bu yuzden
  // kabukla ayni cizimde baglanan sayfanin kendi istekleri tarayici kuyruguna once girer.
  //  - Gorunen sayfa koleksiyonlari BEKLIYORSA (uzman tablolar, cop kutusu ...): hepsi hemen, paralel
  //    (eski davranis; sayfa bunlarla cizilir).
  //  - Sayfa kendi verisiyle ciziliyorsa (`setCollectionsDeferred(true)`, App.jsx): sayfanin kendi
  //    istekleri bitene dek (en fazla DEFER_MAX_MS) beklenir, sonra sinirli eszamanlilikla gelir;
  //    buyuk listeler (4 MB+) sayfanin ilk satirini geciktirmez. Bekleyen sayfaya gecilirse beklemek
  //    hemen biter. Kapsam/proje degisirse (epoch) sonuc yazilmaz.
  useEffect(() => {
    const job = backgroundJob.current
    if (!job || job.pid !== shellProjectId) return
    backgroundJob.current = null
    ;(async () => {
      if (deferRef.current) {
        await Promise.race([
          whenRequestsIdle({ maxMs: DEFER_MAX_MS }),
          new Promise((resolve) => {
            kickRef.current = resolve
          }),
        ])
        kickRef.current = null
        if (job.epoch !== refreshEpoch.current) return
      }
      const fns = job.calls.map(([, fn]) => fn)
      const results = deferRef.current
        ? await settleLimited(fns, BACKGROUND_CONCURRENCY)
        : await Promise.allSettled(fns.map((fn) => fn()))
      if (job.epoch !== refreshEpoch.current) return
      const failure = applyResults(job.calls, results, job.pid)
      finishLoad(job.pid, job.shellFailure || failure)
    })()
  }, [shellProjectId])

  // App.jsx her cizimde bildirir: gorunen sayfa koleksiyonlari beklemiyor mu? (ref; durum degil)
  const setCollectionsDeferred = useCallback((deferred) => {
    deferRef.current = Boolean(deferred)
    if (!deferred) kickRef.current?.()
  }, [])

  // --- Action'lar (UI bunlari cagirir) --------------------------------------
  //  Backend cascade hesabini kendisi yapar; her mutasyon sonrasi yalnizca
  //  refresh cagrilir. Tum action'lar aktif proje kapsaminda calisir.
  const pid = activeProjectId

  const actions = {
    // Adım 12 (A1): hücre düzenlemesinden dönen TEK satırı yerinde değiştirir (koleksiyonun tamamı yeniden çekilmez).
    applyRow(entityType, row) {
      if (!row?.id) return
      rowStamp.current += 1
      const swap = (list) => list.map((x) => (x.id === row.id ? row : x))
      if (entityType === 'testcase') setTestCases(swap)
      else setRequirements(swap)
    },
    // Gereksinimler ---------------------------------------------------------
    async addRequirement(payload) {
      const r = await data.createRequirement(pid, payload)
      await refresh()
      emitNotice('toast.created', 'success')
      return r
    },
    async editRequirement(id, updates) {
      const r = await data.updateRequirement(
        pid,
        id,
        updates,
        requirements.find((x) => x.id === id),
      )
      await refresh()
      emitNotice('toast.saved', 'success')
      return r
    },
    //  `opts` ({ childPolicy, newParentId }) yalniz verilirse iletilir; alt
    //  gereksinimi olan kayit icin sunucu varsayilan olarak 409 HAS_CHILDREN doner.
    async removeRequirement(id, reason, opts) {
      const r = opts
        ? await data.deleteRequirement(pid, id, reason, opts)
        : await data.deleteRequirement(pid, id, reason)
      await refresh()
      return r
    },
    async bulkRemoveRequirements(ids, reason, opts) {
      if (!ids || ids.length === 0) return
      const r = opts
        ? await data.bulkDeleteRequirements(pid, ids, reason, opts)
        : await data.bulkDeleteRequirements(pid, ids, reason)
      await refresh()
      return r
    },
    // Issue #120: TEK istekte toplu atama. Yanit "kac kayit guncellendi /
    // kilitli oldugu icin atlandi" ozetini tasir; cagiran bunu kullaniciya
    // gosterir (sessizce yutulmaz).
    async bulkAssignRequirements(ids, assigneeIds, mode) {
      if (!ids || ids.length === 0) return null
      const r = await data.bulkAssignRequirements(pid, ids, assigneeIds, mode)
      await refresh()
      return r
    },

    // Cop Kutusu: sunucuda soft-delete edilen kayitlari geri yukle ("Geri Al").
    //  `opts.withChildren`: cascade ile silinen alt agac da geri gelir.
    async restoreDeleted(entityType, ids, opts) {
      if (!ids || ids.length === 0) return
      for (const id of ids) {
        if (opts?.withChildren) await data.restoreTrashItem(pid, entityType, id, opts)
        else await data.restoreTrashItem(pid, entityType, id)
      }
      await refresh()
    },

    // Bilesenler (Issue #138) ----------------------------------------------
    //  Bilesen KENDI BASINA bir kayittir: gereksinim olmadan olusturulur,
    //  duzenlenir, silinir ve sirasi kullanicinin verdigi gibi kalir.
    async addComponent(payload) {
      const c = await data.createComponent(pid, payload)
      await refresh()
      return c
    },
    async editComponent(id, updates) {
      const c = await data.updateComponent(pid, id, updates)
      await refresh()
      return c
    },
    //  Alt bilesen / bagli gereksinim varsa sunucu 409 doner; cagiran
    //  kullaniciya uyariyi gosterip `force` ile tekrar dener.
    async removeComponent(id, reason, force = false) {
      const r = await data.deleteComponent(pid, id, reason, force)
      await refresh()
      return r
    },
    async reorderComponents(parentId, ids) {
      const r = await data.reorderComponents(pid, parentId, ids)
      await refresh()
      return r
    },
    async linkRequirementsToComponent(componentId, requirementIds) {
      const r = await data.linkRequirementsToComponent(pid, componentId, requirementIds)
      await refresh()
      return r
    },
    async importComponentsFromPbs() {
      const r = await data.importComponentsFromPbs(pid)
      await refresh()
      return r
    },

    // Test senaryolari ------------------------------------------------------
    async addTestCase(payload) {
      const t = await data.createTestCase(pid, payload)
      await refresh()
      emitNotice('toast.created', 'success')
      return t
    },
    async editTestCase(id, updates) {
      const t = await data.updateTestCase(
        pid,
        id,
        updates,
        testCases.find((x) => x.id === id),
      )
      await refresh()
      emitNotice('toast.saved', 'success')
      return t
    },
    // Kosum kaydi: sonuc sunucuda turetilir; yalniz yeniden cekilir.
    async recordTestRun(id, body) {
      const session = projectSession.current
      const complete =
        !loading &&
        !loadError &&
        loadedProjectId === pid &&
        !Object.values(listTruncated).some(Boolean)
      const r = await data.recordTestRun(pid, id, body)
      if (session && session === projectSession.current) {
        await refreshAll(
          complete ? { id, session, before: { requirements, links, testCases } } : null,
        )
      }
      return r
    },
    async removeTestCase(id, reason) {
      await data.deleteTestCase(pid, id, reason)
      await refresh()
    },
    async bulkRemoveTestCases(ids, reason) {
      if (!ids || ids.length === 0) return
      const r = await data.bulkDeleteTestCases(pid, ids, reason)
      await refresh()
      return r
    },
    async bulkAssignTestCases(ids, assigneeIds, mode) {
      if (!ids || ids.length === 0) return null
      const r = await data.bulkAssignTestCases(pid, ids, assigneeIds, mode)
      await refresh()
      return r
    },

    // Sozluk ----------------------------------------------------------------
    async addGlossary(payload) {
      const g = await data.createGlossary(pid, payload)
      await refresh()
      return g
    },
    async editGlossary(id, updates) {
      const g = await data.updateGlossary(pid, id, updates)
      await refresh()
      return g
    },
    async removeGlossary(id, reason) {
      await data.deleteGlossary(pid, id, reason)
      await refresh()
    },
    async bulkRemoveGlossary(ids, reason) {
      if (!ids || ids.length === 0) return
      const r = await data.bulkDeleteGlossary(pid, ids, reason)
      await refresh()
      return r
    },

    // Dinamik alanlar (Field / disiplin) -----------------------------------
    async addField(name) {
      const f = await data.addField(pid, name)
      await refresh()
      return f
    },
    async removeField(id, reason) {
      await data.deleteField(pid, id, reason)
      await refresh()
    },

    // Sol menu duzeni (Issue #9 / Adim 6) — yalnizca GRUPLAMA; sayfa
    // anahtarlari sabittir, kullanici yeni sayfa/tip yaratamaz.
    // PM "Menuyu duzenle"yi actiginda: varsayilan duzeni DB'ye yazar ki
    // varsayilan gruplar da id kazanip hedef olarak secilebilsin (idempotent).
    async materializeNav() {
      const layout = await data.materializeNav(pid)
      await refresh()
      return layout
    },
    async addNavGroup(name) {
      const g = await data.createNavGroup(pid, name)
      await refresh()
      return g
    },
    async renameNavGroup(id, name) {
      await data.updateNavGroup(pid, id, { name })
      await refresh()
    },
    // Grup SIRASINI degistirir (yukari/asagi tasima). `updates`: [{ id, order }, ...]
    // — genelde iki grubun order degerlerini takas eder, tek refresh ile biter.
    async reorderNavGroups(updates) {
      await Promise.all(updates.map((u) => data.updateNavGroup(pid, u.id, { order: u.order })))
      await refresh()
    },
    async removeNavGroup(id) {
      const res = await data.deleteNavGroup(pid, id)
      await refresh()
      return res
    },
    // Sayfa ekleme/guncelleme/kaldirma (menu ogeleri, id bazli).
    async addNavItem(body) {
      const it = await data.addNavItem(pid, body)
      await refresh()
      return it
    },
    async updateNavItem(id, body) {
      await data.updateNavItem(pid, id, body)
      await refresh()
    },
    async removeNavItem(id) {
      await data.deleteNavItem(pid, id)
      await refresh()
    },
    // Bir grup icindeki sayfalarin SIRASINI degistirir (yukari/asagi tasima).
    // `updates`: [{ id, order }, ...] — genelde iki sayfanin order degerlerini
    // takas eder, tek refresh ile biter.
    async reorderNavItems(updates) {
      await Promise.all(updates.map((u) => data.updateNavItem(pid, u.id, { order: u.order })))
      await refresh()
    },

    // Modular Oznitelikler (Priority / DAL Level / ozel alanlar) -----------
    async addAttribute(payload) {
      const a = await data.createAttribute(pid, payload)
      await refresh()
      return a
    },
    async editAttribute(id, updates) {
      const a = await data.updateAttribute(pid, id, updates)
      await refresh()
      return a
    },
    async removeAttribute(id, reason) {
      await data.deleteAttribute(pid, id, reason)
      await refresh()
    },

    // Izlenebilirlik baglari ------------------------------------------------
    //  body: { fromId, toId, type, testStatus? }
    async link(body) {
      const l = await data.createLink(pid, body)
      await refresh()
      return l
    },
    //  Yanit `treeParentMovedTo: {id,text_id}` tasiyabilir (agac ustu otomatik
    //  baska bir Satisfies bagina tasindi); cagiran bilgi gosterir.
    async unlink(linkId, reason) {
      const r = await data.deleteLink(pid, linkId, reason)
      await refresh()
      return r
    },
    // Toplu bag: { type, targetId, sourceIds, testStatus? }
    async bulkLink(body) {
      const r = await data.bulkCreateLinks(pid, body)
      await refresh()
      return r
    },

    // Onay (consensus) ------------------------------------------------------
    //  Issue #97: body: { entityType, entityId } — kimlik JWT'den alinir.
    async voteApproval(body) {
      // Dort-goz (403 FOUR_EYES) ve e-imza (401 SIGNATURE_*) protokolu.
      const r = await runSignedVote((b) => data.voteApproval(pid, b), body, {
        entityType: body?.entityType,
        entityId: body?.entityId,
        meaning: voteMeaning(body),
      })
      invalidateStates(pid)
      await refresh()
      return r
    },
    async unlockApproval(body) {
      const r = await runSignedVote((b) => data.unlockApproval(pid, b), body, {
        entityType: body?.entityType,
        entityId: body?.entityId,
        meaning: 'unlock',
      })
      invalidateStates(pid)
      await refresh()
      return r
    },
    async getApprovalMatrix(entityType, entityId) {
      return data.approvalMatrix(pid, entityType, entityId)
    },
    //  Belge onayı (07-belge-onayi): components/approval/DocumentApproval.jsx doğrudan
    //  services/documentApprovalService.js kullanır.
    //  A6: bekleyen daveti geri cek — body: { entityType, entityId, userId }.
    async withdrawInvite(body) {
      const r = await data.withdrawApprovalInvite(pid, body)
      invalidateStates(pid)
      await refresh()
      return r
    },

    // Manuel cascade tetigi (nadiren gerekir) -------------------------------
    async recompute() {
      await data.recompute(pid)
      await refresh()
    },

    // Issue #57: Versiyon gecmisi + supheli baglar -------------------------
    //  Gecmis on-demand cekilir (global koleksiyonlari sismez); mutasyon
    //  gerektirmez, bu yuzden refresh yok.
    async getRequirementHistory(requirementId) {
      if (!pid) throw new Error('Aktif proje yok')
      return data.getRequirementHistory(pid, requirementId)
    },
    //  Temizleme mutasyonudur; backend isSuspect kolonunu gunceller,
    //  sonrasinda link koleksiyonu yeniden cekilir.
    async clearSuspect(requirementId, reason) {
      if (!pid) throw new Error('Aktif proje yok')
      const r = await data.clearSuspectLinks(pid, requirementId, reason)
      await refresh()
      return r
    },
    async clearLinkSuspect(linkId, reason) {
      if (!pid) throw new Error('Aktif proje yok')
      const r = await data.clearLinkSuspect(pid, linkId, reason)
      await refresh()
      return r
    },

    // Snapshots (Issue #8) ----------------------------------------------------
    // payload: string (eski kullanim) ya da
    // { name, label, description, isBaseline, reason, modules } (Issue #128).
    // `modules` KAPSAMDIR: verilmezse tum proje, tek modul -> modul
    // baseline'i, birden cok modul -> baseline seti.
    async createSnapshot(payload) {
      if (!pid) throw new Error('Aktif proje yok')
      const s = await data.createSnapshot(pid, payload)
      await refresh()
      return s
    },
    async deleteSnapshot(snapshotId, reason, force = false) {
      if (!pid) throw new Error('Aktif proje yok')
      await data.deleteSnapshot(pid, snapshotId, reason, force)
      await refresh()
    },
    // Issue #128: yalnizca UST VERI (etiket/aciklama/baseline isareti).
    async updateSnapshot(snapshotId, payload) {
      if (!pid) throw new Error('Aktif proje yok')
      const s = await data.updateSnapshot(pid, snapshotId, payload)
      await refresh()
      return s
    },
    // Issue #128: geri yukleme TUM proje verisini degistirir — bu yuzden
    // sonrasinda tam refresh sart (gereksinim/test/bag/sozluk/menu hepsi).
    // `selection` verilirse KISMI restore: yalnizca secili kayitlar geri
    // yuklenir, hicbir sey silinmez.
    async restoreSnapshot(snapshotId, reason, selection = null) {
      if (!pid) throw new Error('Aktif proje yok')
      const result = await data.restoreSnapshot(pid, snapshotId, reason, selection)
      await refresh()
      return result
    },

    refresh,
    refreshTrace,
  }

  const richCtx = useMemo(() => ({ projectId: activeProjectId }), [activeProjectId])

  const value = {
    // aktif proje kimligi (kolaylik icin)
    projectId: activeProjectId,
    loadedProjectId,
    // koleksiyonlar
    requirements,
    testCases,
    links,
    glossary,
    fields,
    attributeDefs,
    auditLog,
    approvals,
    // Issue #97/A: atanabilir kisiler = proje UYELERI (User). Personnel kalkti;
    // picker/gorunum/etiketler bu listeden beslenir. `personnel` adi eski
    // bilesenlerle uyumluluk icin ayni listeye baglanmistir (alias).
    assignees,
    personnel: assignees,
    snapshots,
    // Issue #138: elle tanimlanan bilesenler (urun kirilimi).
    components,
    nav,
    // durum
    // `loading`: koleksiyonlar (gereksinim, test, bag ...) bu proje icin henuz yok.
    // `shellLoading`: menu / bilesenler / alanlar / uyeler henuz yok (tam ekran yukleme).
    loading,
    shellLoading,
    shellProjectId,
    setCollectionsDeferred,
    loadError,
    error: loadError?.message || null,
    // F2-6: { requirements, testCases, links } — sunucu tam listeyi kestiyse true.
    listTruncated,
    // tema
    theme,
    toggleTheme,
    // aksiyonlar
    ...actions,
  }

  return (
    <AppContext.Provider value={value}>
      <RichTextContext.Provider value={richCtx}>{children}</RichTextContext.Provider>
    </AppContext.Provider>
  )
}

/** Provider disinda null doner (admin konsolu / ortak bilesenler icin). */
export function useAppOptional() {
  return useContext(AppContext)
}

export function useApp() {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp yalnizca <AppProvider> icinde kullanilabilir.')
  return ctx
}
