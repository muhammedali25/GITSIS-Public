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
//  `gitsis:permissions-changed` olayinda yeniden cekilir. Tek projesi olan
//  kullanici, girisinden sonra o projeye dogrudan alinir (proje secimine geri
//  donus Topbar'daki "Projeler" dugmesiyle her zaman acik).
// ============================================================================
import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react'
import { useLocation, useMatch, useNavigate } from 'react-router-dom'
import { useAuth } from './AuthContext.jsx'
import {
  listProjects,
  createProject as apiCreateProject,
  updateProject as apiUpdateProject,
  deleteProject as apiDeleteProject,
  getProjectAccess,
} from '../services/dataService.js'

import { ACTIVE_PROJECT_KEY as ACTIVE_KEY, KEEP_PICKER_KEY } from '../utils/workspaceStorage.js'
import { projectsPath } from '../utils/routes.js'
import { landingPath } from '../utils/landingPage.js'
import { ClassificationProject } from './documentClassification.js'
import { resolveProject } from '../utils/readableAddress.js'
import ProjectAddress from './ProjectAddress.jsx'

const ProjectContext = createContext(null)

export function ProjectProvider({ children }) {
  const { currentUser, setProjectAccess } = useAuth()
  const { pathname } = useLocation()
  const userId = currentUser?.id ?? null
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

  // --- Proje listesini backend'den tazele -----------------------------------
  //  Oturum yokken istek ATILMAZ (401 -> "Kimlik dogrulama gerekli" olmasin).
  const refreshProjects = useCallback(async () => {
    const epoch = ++fetchEpoch.current
    if (!userId) {
      setProjects([])
      setError(null)
      setLoading(false)
      return []
    }
    setLoading(true)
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
        for (const row of rows) deniedProjects.current.delete(row.id)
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
  }, [userId])
  const revokeProject = useCallback(
    (pid) => {
      if (!pid || !userId || actorRef.current !== userId || deniedProjects.current.has(pid)) return
      deniedProjects.current.add(pid)
      // Cancel the old listing before clearing cards/counts; a late response must not restore them.
      fetchEpoch.current += 1
      setProjects([])
      setLoadedUserId(null)
      setError(null)
      try {
        sessionStorage.setItem(KEEP_PICKER_KEY, userId)
      } catch {
        /* picker still opens */
      }
      if (activeProjectRef.current === pid) {
        accessEpoch.current += 1
        setProjectAccess?.('failed')
        navigateRef.current(projectsPath(), { replace: true })
      }
      refreshProjects()
    },
    [userId, setProjectAccess, refreshProjects],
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
    if (!projects.some((p) => p.id === activeProjectId)) navigate(projectsPath(), { replace: true })
  }, [activeProjectId, loadedUserId, userId, loading, projects, navigate])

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
    loadAccess(activeProjectId)
  }, [activeProjectId, userId, loadAccess])
  useEffect(() => {
    const onChanged = () => {
      if (!userId) return
      // Picker metadata includes roles and counts; discard it before rechecking permissions.
      fetchEpoch.current += 1
      setProjects([])
      setLoadedUserId(null)
      if (!activeProjectId) {
        try {
          sessionStorage.setItem(KEEP_PICKER_KEY, userId)
        } catch {
          /* preserve the picker when storage is unavailable */
        }
      }
      refreshProjects()
      loadAccess(activeProjectId, { quiet: true })
    }
    window.addEventListener('gitsis:permissions-changed', onChanged)
    return () => window.removeEventListener('gitsis:permissions-changed', onChanged)
  }, [activeProjectId, loadAccess, userId, refreshProjects])

  // Tek projesi olan kullanici: giristen sonra dogrudan o projeye (yalniz bir
  // kez; kullanici bilincli olarak proje secimine donerse tekrar atilmaz).
  const autoOpenedFor = useRef(null)
  useEffect(() => {
    if (!userId || activeProjectId || loadedUserId !== userId || loading) return
    if (autoOpenedFor.current === userId) return
    try {
      // Kullanici proje secimine bilincli olarak dondu (yenilemede de kalir).
      if (sessionStorage.getItem(KEEP_PICKER_KEY) === userId) return
    } catch {
      /* yoksay */
    }
    if (pathname !== projectsPath()) return
    if (projects.length === 1) {
      autoOpenedFor.current = userId
      navigate(landingPath(projects[0].id, userId), { replace: true })
    }
  }, [userId, activeProjectId, loadedUserId, loading, projects, pathname, navigate])
  useEffect(() => {
    if (!userId) autoOpenedFor.current = null
  }, [userId])

  // --- Aksiyonlar -----------------------------------------------------------
  // Açılış sayfası kullanıcı tercihidir (V diyagramı | Genel Bakış); derin bağlar buradan geçmez.
  const openProject = useCallback((pid) => navigate(landingPath(pid, userId)), [navigate, userId])
  const closeProject = useCallback(() => {
    try {
      if (userId) sessionStorage.setItem(KEEP_PICKER_KEY, userId)
    } catch {
      /* yoksay */
    }
    navigate(projectsPath())
  }, [navigate, userId])

  const createProject = useCallback(
    async (name, description, codePrefix, profile, templateId, typePrefixes, documentTypeNames) => {
      const p = await apiCreateProject(
        name,
        description,
        codePrefix,
        profile,
        templateId,
        typePrefixes,
        documentTypeNames,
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
          external={Boolean(external)}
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
