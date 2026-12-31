// ============================================================================
//  ProjectContext.jsx  —  Aktif proje baglami ve proje listesi yonetimi.
//  Tum veri artik PROJE bazli izole edildiginden, hangi projede calisildigini
//  bu context tutar. Aktif proje ID'si URL'den turetilir (/p/:projectId/...);
//  F5 / geri-ileri / derin baglanti boylece calisir. localStorage'daki
//  `gitsis_active_project` yalnizca "son acilan proje" ipucudur; URL ile
//  celisirse URL kazanir. AppContext bu context'e bagli calisir (aktif proje
//  yoksa veri cekilmez).
//
//    Login  ->  ProjectSelect (bu context)  ->  Workspace (AppContext)
//
//  Roller PROJE bazlidir: bir proje acilinca GET /projects/:pid/access ile
//  kullanicinin O PROJEDEKI rolu/izinleri cekilir ve AuthContext'e yazilir
//  (can / isProjectLead buradan beslenir). Proje degisince ve
//  `gitsis:permissions-changed` olayinda yeniden cekilir. Katalog, tek üyelikte de gösterilir.
// ============================================================================
import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react'
import { useMatch, useNavigate } from 'react-router-dom'
import { useAuth } from './AuthContext.jsx'
import {
  listProjects,
  createProject as apiCreateProject,
  updateProject as apiUpdateProject,
  deleteProject as apiDeleteProject,
  getProjectAccess,
} from '../services/dataService.js'

import { ACTIVE_PROJECT_KEY as ACTIVE_KEY } from '../utils/workspaceStorage.js'
import { projectPath, projectsPath } from '../utils/routes.js'
import { emitNotice } from '../utils/notify.js'
import { confirmLeave, hasUnsavedChanges } from '../utils/unsavedChanges.js'
import { landingPath } from '../utils/landingPage.js'
import { ClassificationProject } from './documentClassification.js'
import { resolveProject } from '../utils/readableAddress.js'
import ProjectAddress from './ProjectAddress.jsx'

const ProjectContext = createContext(null)

export function ProjectProvider({ children }) {
  const { currentUser, setProjectAccess } = useAuth()
  const userId = currentUser?.id ?? null
  // Parola değişmeden sunucu her isteği reddeder: liste ve izinler o zamana kadar istenmez.
  const passwordPending = Boolean(currentUser?.mustChangePassword)
  const [projects, setProjects] = useState([])
  const navigate = useNavigate()
  // react-router'da `navigate` kimligi HER gezinmede degisir; efektlerin bagimliligina
  // koyulursa proje listesi her sayfa degisiminde yeniden cekilirdi.
  const navigateRef = useRef(navigate)
  navigateRef.current = navigate
  const match = useMatch({ path: '/p/:projectId', end: false })
  const external = useMatch({ path: '/proje/:address', end: false })
  // Oturum yokken proje yoktur (Login gosterilir; URL korunur, giristen sonra
  // istenen adrese donulur).
  const activeProjectId = userId
    ? match?.params.projectId ||
      (external && resolveProject(projects, external.params.address)?.id) ||
      null
    : null
  const activeProjectRef = useRef(activeProjectId)
  activeProjectRef.current = activeProjectId
  const actorRef = useRef(userId)
  actorRef.current = userId
  const deniedProjects = useRef(new Set())
  const accessEpoch = useRef(0)
  // Sure dolumunda URL korunur; bilincli cikista proje secimine donulur.
  const expiredRef = useRef(false)
  // Proje listesi hangi kullanici icin basariyla yuklendi (URL dogrulamasi icin).
  const [loadedUserId, setLoadedUserId] = useState(null)
  const [loading, setLoading] = useState(Boolean(userId))
  const [error, setError] = useState(null)
  const fetchEpoch = useRef(0)
  // Bu oturumda listede görülen projelerin adları. Listeden düşen projenin adı yalnız buradan
  // okunur. Hiç görülmemiş proje için ad ya da varlık bilgisi verilmez.
  const listedNames = useRef(new Map())
  const [accessRemoved, setAccessRemoved] = useState(null) // { id, name }
  const noteRemoved = useCallback((pid) => {
    const name = listedNames.current.get(pid)
    // Hiç görülmemiş proje: olmayan adresle aynı cümle.
    if (!name) {
      if (activeProjectRef.current === pid) emitNotice('address.unavailable')
      return
    }
    listedNames.current.delete(pid)
    setAccessRemoved({ id: pid, name })
  }, [])
  const dismissAccessRemoved = useCallback(() => setAccessRemoved(null), [])

  // --- Proje listesini backend'den tazele -----------------------------------
  //  Oturum yokken istek ATILMAZ (401 -> "Kimlik dogrulama gerekli" olmasin).
  //  options.quiet: eldeki kartlar yeni liste gelene kadar yerinde kalır (yükleniyor yazısı çıkmaz).
  const refreshProjects = useCallback(
    async (options) => {
      const epoch = ++fetchEpoch.current
      if (!userId) {
        setProjects([])
        setError(null)
        setLoading(false)
        return []
      }
      if (passwordPending) {
        // `loading` açık kalır: parola değişince "Henüz proje yok" bir an bile görünmez.
        setProjects([])
        setError(null)
        setLoadedUserId(null)
        setLoading(true)
        return []
      }
      if (!options?.quiet) setLoading(true)
      setError(null)
      try {
        // Bir servis yeniden başlatmasında yalnız liste okumasını bir kez tekrarla.
        const rows = await listProjects().catch(async (err) => {
          const temporary =
            [500, 502, 503, 504].includes(err?.status) ||
            ['ERR_NETWORK', 'ETIMEDOUT', 'ECONNABORTED'].includes(err?.code)
          if (!temporary || err?.retryAfter || epoch !== fetchEpoch.current) throw err
          await new Promise((resolve) => setTimeout(resolve, 1500))
          if (epoch !== fetchEpoch.current || userId !== actorRef.current) throw err
          return listProjects()
        })
        if (epoch === fetchEpoch.current) {
          // A fresh authoritative listing may restore membership without opening the project.
          for (const row of rows) {
            deniedProjects.current.delete(row.id)
            listedNames.current.set(row.id, row.name)
          }
          setAccessRemoved((gone) => (rows.some((row) => row.id === gone?.id) ? null : gone))
          setProjects(rows)
          setLoadedUserId(userId)
        }
        return rows
      } catch (e) {
        if (epoch === fetchEpoch.current) {
          setError(e?.message || 'Projeler yüklenemedi.')
          setLoadedUserId(null)
          setProjects([])
        }
        return []
      } finally {
        if (epoch === fetchEpoch.current) setLoading(false)
      }
    },
    [userId, passwordPending],
  )
  const revokeProject = useCallback(
    (pid) => {
      if (!pid || !userId || actorRef.current !== userId || deniedProjects.current.has(pid)) return
      deniedProjects.current.add(pid)
      noteRemoved(pid)
      // Cancel the old listing before clearing cards/counts; a late response must not restore them.
      fetchEpoch.current += 1
      setProjects([])
      setLoadedUserId(null)
      setError(null)
      if (activeProjectRef.current === pid) {
        accessEpoch.current += 1
        setProjectAccess?.('failed')
        navigateRef.current(projectsPath(), { replace: true })
      }
      refreshProjects()
    },
    [userId, setProjectAccess, refreshProjects, noteRemoved],
  )
  useEffect(() => {
    const onDenied = (event) => {
      if (event.detail?.actorId && event.detail.actorId !== actorRef.current) return
      revokeProject(event.detail?.projectId || activeProjectRef.current)
    }
    window.addEventListener('gitsis:project-access-denied', onDenied)
    return () => window.removeEventListener('gitsis:project-access-denied', onDenied)
  }, [revokeProject])

  // Kullanici kimligi degisince (giris / cikis / baska kullanici) onceki
  // kullanicinin proje durumunu sifirla ve yeni kullanici icin listeyi cek.
  const prevUserId = useRef(userId)
  useEffect(() => {
    const prev = prevUserId.current
    if (prev !== userId) {
      deniedProjects.current.clear()
      listedNames.current.clear()
      setAccessRemoved(null)
      prevUserId.current = userId
      setProjects([])
      setError(null)
      setLoadedUserId(null)
      // Baska kullaniciya gecis ya da bilincli cikis: onceki kullanicinin
      // proje adresi tasinmasin. Sure dolumunda ise adres korunur.
      if (prev && (userId || !expiredRef.current))
        navigateRef.current(projectsPath(), { replace: true })
      if (userId) expiredRef.current = false
    }
    refreshProjects()
    return () => {
      fetchEpoch.current += 1
    }
  }, [userId, refreshProjects])

  // Projeden listeye dönüş: içeride yapılan değişiklikler kart sayılarını eskitir, liste yeniden okunur.
  // Erişimi kaldırılan projede revokeProject listeyi zaten okur.
  const lastProject = useRef(activeProjectId)
  useEffect(() => {
    const left = lastProject.current
    lastProject.current = activeProjectId
    if (left && !activeProjectId && !deniedProjects.current.has(left))
      refreshProjects({ quiet: true })
  }, [activeProjectId, refreshProjects])

  useEffect(() => {
    const onExpired = () => {
      expiredRef.current = true
    }
    window.addEventListener('gitsis:auth-expired', onExpired)
    return () => window.removeEventListener('gitsis:auth-expired', onExpired)
  }, [])

  // "Son acilan proje" ipucu (URL kazanir; yalnizca yazilir).
  useEffect(() => {
    try {
      if (activeProjectId) localStorage.setItem(ACTIVE_KEY, activeProjectId)
      else localStorage.removeItem(ACTIVE_KEY)
    } catch {
      /* yoksay */
    }
  }, [activeProjectId])

  // URL'deki proje kullanicinin listesinde yoksa (olmayan / erisilemeyen)
  // proje secimine yonlendir.
  useEffect(() => {
    if (!activeProjectId || loadedUserId !== userId || loading) return
    if (projects.some((p) => p.id === activeProjectId)) return
    noteRemoved(activeProjectId)
    navigate(projectsPath(), { replace: true })
  }, [activeProjectId, loadedUserId, userId, loading, projects, navigate, noteRemoved])

  // --- Aktif projedeki rol / izinler -------------------------------------------
  const loadAccess = useCallback(
    async (pid, { quiet = false } = {}) => {
      const epoch = ++accessEpoch.current
      if (!pid) {
        setProjectAccess?.('none')
        return
      }
      if (!quiet) deniedProjects.current.delete(pid)
      if (!quiet) setProjectAccess?.('loading')
      try {
        const access = await getProjectAccess(pid)
        if (epoch === accessEpoch.current) {
          deniedProjects.current.delete(pid)
          setProjectAccess?.('ready', access || null)
        }
      } catch (error) {
        // Eski sunucu / gecici ag hatasi: UI genel izinlere duser; asil yetki
        // sunucuda uygulanir (PROJECT_ACCESS_DENIED ayrica projeyi kapatir).
        if (epoch === accessEpoch.current) {
          if (error?.code === 'PROJECT_ACCESS_DENIED') revokeProject(pid)
          else setProjectAccess?.('failed')
        }
      }
    },
    [setProjectAccess, revokeProject],
  )
  useEffect(() => {
    loadAccess(passwordPending ? null : activeProjectId)
  }, [activeProjectId, userId, passwordPending, loadAccess])
  useEffect(() => {
    const onChanged = () => {
      if (!userId || passwordPending) return
      // Picker metadata includes roles and counts; discard it before rechecking permissions.
      fetchEpoch.current += 1
      setProjects([])
      setLoadedUserId(null)
      refreshProjects()
      loadAccess(activeProjectId, { quiet: true })
    }
    window.addEventListener('gitsis:permissions-changed', onChanged)
    return () => window.removeEventListener('gitsis:permissions-changed', onChanged)
  }, [activeProjectId, loadAccess, userId, passwordPending, refreshProjects])

  // --- Aksiyonlar -----------------------------------------------------------
  // Açılış sayfası kullanıcı tercihidir (V diyagramı | Genel Bakış); derin bağlar buradan geçmez.
  // Every user-initiated project switch discards the entire window scope,
  // including editors hidden behind other pages. Revocation bypasses this.
  const switchProject = useCallback(
    (path) => {
      if (!activeProjectId || !hasUnsavedChanges()) return navigate(path)
      return confirmLeave().then((ok) => {
        if (ok && activeProjectRef.current === activeProjectId && actorRef.current === userId)
          navigate(path)
      })
    },
    [activeProjectId, navigate, userId],
  )
  const openProject = useCallback(
    // Sayfa verilmezse kişinin açılış sayfası.
    (pid, page) => {
      setAccessRemoved(null)
      return switchProject(page ? projectPath(pid, page) : landingPath(pid, userId))
    },
    [switchProject, userId],
  )
  const closeProject = useCallback(() => switchProject(projectsPath()), [switchProject])

  const createProject = useCallback(
    async (
      name,
      description,
      codePrefix,
      profile,
      templateId,
      typePrefixes,
      documentTypeNames,
      expertModules,
    ) => {
      const p = await apiCreateProject(
        name,
        description,
        codePrefix,
        profile,
        templateId,
        typePrefixes,
        documentTypeNames,
        expertModules,
      )
      await refreshProjects()
      return p
    },
    [refreshProjects],
  )

  const renameProject = useCallback(
    async (pid, data) => {
      const p = await apiUpdateProject(pid, data)
      await refreshProjects()
      return p
    },
    [refreshProjects],
  )

  const removeProject = useCallback(
    async (pid, reason) => {
      await apiDeleteProject(pid, reason)
      listedNames.current.delete(pid) // kendi sildiği proje için bildirim çıkmaz
      if (pid === activeProjectId) navigate(projectsPath(), { replace: true })
      await refreshProjects()
    },
    [activeProjectId, refreshProjects, navigate],
  )

  const activeProject = projects.find((p) => p.id === activeProjectId) || null

  const value = {
    projects,
    activeProjectId,
    activeProject,
    loading,
    error,
    accessRemoved,
    dismissAccessRemoved,
    refreshProjects,
    retryProjectAccess: () => loadAccess(activeProjectId),
    openProject,
    closeProject,
    createProject,
    renameProject,
    removeProject,
  }

  return (
    <ProjectContext.Provider value={value}>
      <ClassificationProject.Provider value={activeProject}>
        <ProjectAddress
          project={activeProject}
          actor={userId}
          external={Boolean(external) && !passwordPending}
          onRetryProjects={error ? refreshProjects : undefined}
          ready={!loading && (Boolean(error) || loadedUserId === userId)}
        >
          {children}
        </ProjectAddress>
      </ClassificationProject.Provider>
    </ProjectContext.Provider>
  )
}

export function useProject() {
  const ctx = useContext(ProjectContext)
  if (!ctx) throw new Error('useProject yalnizca <ProjectProvider> icinde kullanilabilir.')
  return ctx
}
