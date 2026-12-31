// ============================================================================
//  AuthContext.jsx  —  Kimlik doğrulama + RBAC (rol bazlı erişim).
//  Issue #97: TEK oturum türü — User (kullanıcı adı + şifre). Passcode girişi
//  ve Personnel dünyası KALDIRILDI. PM (roleKey='pm') tüm projelere erişir;
//  normal kullanıcı yalnızca uye oldugu projelere (Issue #103: ProjectMember).
//  T2-D: tarayıcı deposunda yalnız belirteç İÇERMEYEN kullanıcı özeti durur;
//  yenileme belirteci HttpOnly çerezde, erişim belirteci yalnız bellektedir
//  (services/sessionStore.js). Açılışta oturum çerezden sessizce yenilenir.
//  Issue #101: `roleKey` oturuma kaydedilir (PM tespiti ve rol/izin eslemesi
//  icin kanonik kaynak).
//  Faz 0: roller PROJE bazlidir. `can()` ve `isProjectLead` AKTIF PROJENIN
//  (GET /projects/:pid/access) izin kumesinden gelir; ProjectContext proje
//  acilinca/degisince `setProjectAccess` ile besler. Sistem capacity'leri
//  (`capabilities.createProject`, `.admin`) kullaniciya aittir, projeye degil.
// ============================================================================
import {
  createContext,
  useContext,
  useState,
  useEffect,
  useLayoutEffect,
  useCallback,
  useRef,
} from 'react'
import {
  ROLES,
  PM_ROLE,
  authenticate,
  changePassword as changePasswordRequest,
  getMe,
  logoutRefresh,
  toInitials,
} from '../services/authService.js'
import { hasPermission } from '../utils/permissions.js'
import { clearWorkspaceStorage } from '../utils/workspaceStorage.js'
import { isSystemAdmin, canCreateProjects } from '../utils/capabilities.js'
import { bootstrapSession } from '../services/apiClient.js'
import {
  SESSION_KEY,
  hasAccessToken,
  hasLegacyRefreshToken,
  readProfile,
  writeSession,
} from '../services/sessionStore.js'
import BootScreen from '../components/common/BootScreen.jsx'
import { translate } from '../i18n/translate.js'
import { hasUnsavedChanges } from '../utils/unsavedChanges.js'
import {
  clearSessionHold,
  getSessionNotice,
  onSessionAcknowledge,
  setSessionNotice,
} from '../utils/sessionClock.js'
import {
  clearIdleActivity,
  readIdleActivity,
  watchIdleSession,
  writeIdleActivity,
} from '../utils/sessionIdle.js'

const AuthContext = createContext(null)

/** Giriş yanıtından oturum kaydı (login ve yerinde yeniden giriş ortak). */
function sessionFromLogin(res) {
  const { accessToken, user } = res || {}
  if (user?.id == null || !accessToken) throw new Error('Kullanıcı adı veya parola yanlış.')
  // Issue #101: PM tespiti tek kanonik kuralla (roleKey==='pm' OR serbest-metin fallback).
  const isPM = user.roleKey === 'pm' || user.role === PM_ROLE
  return {
    accessToken,
    id: user.id,
    username: user.username,
    language: user.language,
    name: user.name,
    initials: user.initials || toInitials(user.name),
    authProvider: user.authProvider,
    role: user.role,
    // Issue #101: sistem rol anahtari — rol/izin eslemesi icin kanonik kaynak.
    roleKey: user.roleKey || (isPM ? 'pm' : null),
    // Kisinin butun rolleri. Eski sunucu yanitinda yalniz `roleKey` vardir.
    roleKeys: user.roleKeys ?? (user.roleKey ? [user.roleKey] : []),
    // Issue #101: izin matrisi SystemRole'den cozulur (login payload'dan gelir).
    permissions: user.permissions || null,
    // Sistem yetenekleri (proje bagimsiz): { createProject, admin }.
    capabilities: res.capabilities || user.capabilities || null,
    // Issue #103: projectId token'da tasinmaz — uyelikler DB'den dogrulanir.
    // Zorunlu parola degisimi: tam ekran forma yonlendirir (yenilemede de kalir).
    mustChangePassword: res.mustChangePassword === true || user.mustChangePassword === true,
    // Adım 10 (16 §2): parola süresi tanımlıysa yanıt süre alanlarını taşır (yoksa hiç eklenmez).
    ...(res.passwordExpiresAt
      ? {
          passwordExpired: res.passwordExpired === true,
          passwordExpiresAt: res.passwordExpiresAt,
          passwordExpiresSoon: res.passwordExpiresSoon === true,
        }
      : {}),
  }
}

// Geriye donuk uyumluluk: ROLES bazi bilesenlerce buradan import ediliyor.
export { ROLES }

export function AuthProvider({ children }) {
  const [currentUser, setCurrentUser] = useState(() => readProfile())
  // Açılış: özet var ama bu sekmede erişim belirteci yoksa (sayfa yenilendi / yeni
  // sekme) çerezle sessiz yenileme beklenir; bitene dek alt ağaç çizilmez (istekler
  // belirteçsiz gidip 401 almasın). Eski sürümden kalan belirteç varsa aynı çağrı onu
  // arka planda çereze geçirir (erişim belirteci hazır olduğundan ekran bekletilmez).
  const [restoring, setRestoring] = useState(() => Boolean(readProfile()) && !hasAccessToken())
  useEffect(() => {
    if (getSessionNotice()?.kind === 'locked') {
      setRestoring(false)
      return undefined
    }
    if (!restoring && !hasLegacyRefreshToken()) return undefined
    let alive = true
    bootstrapSession()
      .catch(() => {})
      .finally(() => {
        if (alive) setRestoring(false)
      })
    return () => {
      alive = false
    }
    // Yalnız açılışta bir kez.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const [loginEpoch, setLoginEpoch] = useState(0)
  const userRef = useRef(currentUser)
  userRef.current = currentUser
  // Aktif projedeki erisim: { status: 'none'|'loading'|'ready'|'failed', access }.
  //  'loading' iken hicbir izin verilmez (yanlis yetki titremesi olmasin);
  //  'failed' (eski sunucu / ag) iken kullanicinin genel izinlerine dusulur —
  //  asil yetki sunucudadir, bu yalnizca UI'dir.
  const [projectAccessState, setProjectAccessState] = useState({ status: 'none', access: null })
  const setProjectAccess = useCallback((status, access = null) => {
    setProjectAccessState({ status, access })
  }, [])
  // Oturum suresi doldu mu? Login ekraninda mesaj gostermek icin.
  const [sessionExpired, setSessionExpired] = useState(false)
  // Oturumun neden bittigi: 'expired' | 'revoked' (parola/rol degisti) | 'idle'.
  const [sessionEndReason, setSessionEndReason] = useState(null)

  // Özet depoya, erişim belirteci belleğe; `currentUser` belirteç taşımaz.
  const persist = useCallback((session) => {
    const profile = writeSession(session)
    userRef.current = profile
    setCurrentUser(profile)
    return profile
  }, [])

  const startSession = useCallback(
    (session) => {
      writeIdleActivity(session.id)
      clearSessionHold()
      setSessionExpired(false)
      setSessionEndReason(null)
      setLoginEpoch((epoch) => epoch + 1)
      return persist(session)
    },
    [persist],
  )

  const login = useCallback(
    async (username, password) => {
      const session = sessionFromLogin(await authenticate(username, password))
      clearWorkspaceStorage()
      return startSession(session)
    },
    [startSession],
  )

  // Geciken yanıt veya parola ekranına geçiş başka bir oturumu değiştiremez.
  const reauthenticate = useCallback(
    async (password) => {
      const cur = userRef.current
      const notice = getSessionNotice()
      const accountChanged = () =>
        Object.assign(new Error(translate('session.locked.accountChanged')), {
          code: 'ACCOUNT_CHANGED',
        })
      const ensureOwner = () => {
        const stored = readProfile()
        if (
          !cur?.username ||
          cur.id == null ||
          userRef.current?.id !== cur.id ||
          notice?.kind !== 'locked' ||
          getSessionNotice() !== notice ||
          (stored && stored.id !== cur.id)
        ) {
          throw accountChanged()
        }
      }
      ensureOwner()
      const session = sessionFromLogin(await authenticate(cur.username, password))
      ensureOwner()
      if (session.id !== cur.id) {
        if (!readProfile()) logoutRefresh().catch(() => {})
        throw accountChanged()
      }
      const finish = () => {
        ensureOwner()
        return startSession(session)
      }
      // Parola ekranı taslağı kaldırır. Önce doğrulanmış kullanıcıya kopyalama seçeneği ver.
      if (session.mustChangePassword) return { mustChangePassword: true, proceed: finish }
      return finish()
    },
    [startSession],
  )

  // --- Zorunlu parola degisimi ------------------------------------------------
  //  Basarida bayrak temizlenir; sunucu yeni token cifti dondurduyse kullanilir.
  const changePassword = useCallback(
    async (currentPassword, newPassword) => {
      const id = userRef.current?.id
      const res = await changePasswordRequest(currentPassword, newPassword)
      const base = readProfile()
      if (!base || base.id !== id || getSessionNotice()) return null
      const next = { ...base, mustChangePassword: false, passwordExpiresSoon: false }
      return persist(res?.accessToken ? { ...next, accessToken: res.accessToken } : next)
    },
    [persist],
  )

  // --- Çıkış ----------------------------------------------------------------
  const logout = useCallback(({ allSessions = false } = {}) => {
    // Sunucuda refresh token'i revoke et (best-effort); oturum her halde temizlenir.
    // allSessions: kullanicinin TUM cihazlardaki oturumlari sonlandirilir.
    // T2-D: belirteç çerezde; istek gövdesiz gider ve sunucu çerezi siler.
    const id = userRef.current?.id
    if (id != null && readProfile()?.id === id) {
      clearIdleActivity(id)
      logoutRefresh({ allSessions }).catch(() => {})
      writeSession(null)
      clearWorkspaceStorage()
    }
    clearSessionHold()
    setSessionExpired(false)
    setSessionEndReason(null)
    userRef.current = null
    setCurrentUser(null)
  }, [])

  // Kimlik değişmeden gelen profil ve belirteç yenilemeleri süreyi uzatmaz.
  // İlk çizimde süre zaten dolmuşsa çerezle sessiz girişten önce kilitle.
  const actorId = currentUser?.id
  useLayoutEffect(() => {
    return watchIdleSession(actorId, (id) => {
      if (userRef.current?.id !== id || getSessionNotice()) return
      const stored = readProfile()
      setSessionNotice({ kind: 'locked', otherAccount: Boolean(stored && stored.id !== id) })
      if (stored?.id !== id || readIdleActivity(id)?.locked) return
      // Diğer sekmeler profilin silinmesini olağan çıkıştan ayırabilsin.
      writeIdleActivity(id, Date.now(), true)
      logoutRefresh().catch(() => {})
      writeSession(null)
    })
  }, [actorId, loginEpoch])

  // Oturum süresi dolunca (apiClient'in sessiz yenilemesi başarısız olunca)
  // uygulamayı Login ekranına düşür — sayfa yenilemek gerekmez.
  useEffect(() => {
    const endSession = (reason) => {
      if (!readProfile()) clearWorkspaceStorage()
      clearSessionHold()
      setSessionEndReason(reason)
      setSessionExpired(true)
      userRef.current = null
      setCurrentUser(null)
    }
    const onExpired = (event) => {
      const cur = userRef.current
      if (!cur || getSessionNotice()) return
      const stored = readProfile()
      if (stored && stored.id !== cur.id) return
      clearIdleActivity(cur.id)
      if (stored) writeSession(null)
      const reason = event?.detail?.reason === 'revoked' ? 'revoked' : 'expired'
      if (hasUnsavedChanges()) setSessionNotice({ kind: 'ended', reason })
      else endSession(reason)
    }
    const offAck = onSessionAcknowledge((notice) => {
      endSession(notice.kind === 'locked' ? 'idle' : notice.reason)
    })
    const onRefreshed = (event) => {
      const cur = userRef.current
      if (!cur || getSessionNotice() || cur.id !== event.detail?.id) return
      if (readProfile()?.id === cur.id) setCurrentUser(event.detail)
    }
    const onStorage = (event) => {
      if (event.key !== null && event.key !== SESSION_KEY) return
      const stored = readProfile()
      const cur = userRef.current
      const notice = getSessionNotice()
      // Ortak depoya profil yazılması bu sekmedeki kilidi kaldırmaz.
      if (notice?.kind === 'locked') {
        const otherAccount = Boolean(stored && stored.id !== cur?.id)
        if (otherAccount !== Boolean(notice.otherAccount)) {
          setSessionNotice({ kind: 'locked', otherAccount })
        }
        return
      }
      if (!stored) {
        if (!cur || notice) return
        if (readIdleActivity(cur.id)?.locked) {
          setSessionNotice({ kind: 'locked' })
        } else {
          window.dispatchEvent(new CustomEvent('gitsis:auth-expired'))
        }
        return
      }
      if (cur && stored.id !== cur.id && (notice || hasUnsavedChanges())) {
        setSessionNotice({ kind: 'locked', otherAccount: true })
        return
      }
      if (notice) {
        clearSessionHold()
        setLoginEpoch((epoch) => epoch + 1)
      }
      setSessionExpired(false)
      setSessionEndReason(null)
      setCurrentUser((prev) => (JSON.stringify(prev) === JSON.stringify(stored) ? prev : stored))
    }
    const onPasswordRequired = () => {
      const stored = readProfile()
      if (!stored || stored.mustChangePassword || getSessionNotice()) return
      if (stored.id === userRef.current?.id) persist({ ...stored, mustChangePassword: true })
    }
    window.addEventListener('gitsis:password-change-required', onPasswordRequired)
    window.addEventListener('gitsis:auth-refreshed', onRefreshed)
    window.addEventListener('gitsis:auth-expired', onExpired)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('gitsis:auth-expired', onExpired)
      offAck()
      window.removeEventListener('gitsis:auth-refreshed', onRefreshed)
      window.removeEventListener('gitsis:password-change-required', onPasswordRequired)
    }
  }, [persist])

  // Eski sunucuda dil ve yetenekler için tek yanıt kullan. Açıkça istenen
  // yetki yenilemesi ise her zaman güncel profili okumaya devam eder.
  const readSessionDetails = useCallback(async () => {
    try {
      const id = userRef.current?.id
      const res = await getMe()
      const caps = res?.capabilities || res?.user?.capabilities || null
      const cur = userRef.current
      if (!cur || cur.id !== id || readProfile()?.id !== id || getSessionNotice()) return null
      if (res?.user?.id != null && res.user.id !== id) return null
      if (caps) persist({ ...cur, capabilities: caps })
      return { user: res?.user, capabilities: caps }
    } catch {
      return null
    }
  }, [persist])
  const refreshCapabilities = useCallback(async () => {
    const details = await readSessionDetails()
    return details?.capabilities ?? null
  }, [readSessionDetails])

  // --- Yetki kontrolü -------------------------------------------------------
  //  can(permKey, componentKey?) — AKTIF PROJEDEKI rolun izin matrisinden
  //  degerlendirilir (GET /projects/:pid/access). Proje acik degilse (proje
  //  secimi ekrani) kullanicinin genel izinleri kullanilir.
  const { status: accessStatus, access: projectAccess } = projectAccessState
  const can = useCallback(
    (permKey, componentKey = null) => {
      if (!currentUser) return false
      if (accessStatus === 'loading') return false
      if (accessStatus === 'ready' && projectAccess) {
        return hasPermission(projectAccess.permissions, permKey, componentKey)
      }
      return hasPermission(currentUser.permissions, permKey, componentKey)
    },
    [currentUser, accessStatus, projectAccess],
  )

  // Aktif projede proje yoneticisi (lead) mi? Proje acik degilken eski
  // kural (genel rol) gecerlidir.
  const legacyLead = Boolean(currentUser?.roleKey === 'pm' || currentUser?.role === PM_ROLE)
  const isProjectLead =
    accessStatus === 'ready' && projectAccess
      ? Boolean(projectAccess.isProjectLead)
      : accessStatus === 'loading'
        ? false
        : legacyLead
  const isAdmin = isSystemAdmin(currentUser)
  const canCreateProject = canCreateProjects(currentUser)

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        loginEpoch,
        isProjectLead,
        isAdmin,
        canCreateProject,
        projectAccess,
        accessStatus,
        setProjectAccess,
        refreshCapabilities,
        readSessionDetails,
        sessionExpired,
        sessionEndReason,
        login,
        reauthenticate,
        logout,
        changePassword,
        can,
        ROLES,
      }}
    >
      {restoring ? <BootScreen>{translate('auth.session.restoring')}</BootScreen> : children}
    </AuthContext.Provider>
  )
}

/** Oturum bağlamı yoksa null döner (yalıtılmış kullanılan bileşenler için). */
export function useAuthOptional() {
  return useContext(AuthContext)
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth yalnızca <AuthProvider> içinde kullanılabilir.')
  return ctx
}
