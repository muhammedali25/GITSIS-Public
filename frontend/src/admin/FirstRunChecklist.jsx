// ============================================================================
//  FirstRunChecklist.jsx — Yönetim konsolunun "İlk kurulum" listesi. Liste canlı veriden
//  (kullanıcılar, projeler) türetilir ve hepsi tamamlanınca kendiliğinden kaybolur. Zorunlu
//  adımlar bitince elle de gizlenebilir; yürütücüsüz proje varken yine görünür.
//  Veri alınamazsa (ör. yetki) sessizce gizlenir.
// ============================================================================
import { useEffect, useState } from 'react'
import { IconAlert, IconCheck } from '../components/common/Icons.jsx'
import { Button } from '../components/ui/index.js'
import { useAuth } from '../context/AuthContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import { listAdminProjects, listSystemRoles, listUsers } from '../services/adminService.js'
import { useUiPref } from '../utils/uiPrefs.js'
import { getSystemStatus } from './adminPlusService.js'
import AdminSlot from './AdminSlot.jsx'
import { setupChecklist } from './leadEligibility.js'

const STEP = {
  password: { labelKey: 'admin.setup.password', go: null },
  leadUser: { labelKey: 'admin.setup.leadUser', go: 'createLead' },
  firstProject: { labelKey: 'admin.setup.firstProject', go: null },
  assignLead: { labelKey: 'admin.setup.assignLead', go: 'projects' },
  team: { labelKey: 'admin.setup.team', go: 'users' },
}
// Bunlar bitmeden liste gizlenemez.
const REQUIRED = ['password', 'leadUser', 'firstProject']

// Uyarının asıl sayfası; öbürleri Sistem Durumu'nda açıklanır.
const CAUSE_PAGE = { backup: 'backup', smtp: 'smtp', ldap: 'ldap' }

/** Sistem uyarısı, başlık satırında sayının yanında. Sorun yoksa hiç çizilmez. */
function SystemWarning({ onGo }) {
  const { t } = useLang()
  const [problem, setProblem] = useState(null)
  useEffect(() => {
    let current = true
    // Read the existing snapshot only. Never run the external connection probe.
    getSystemStatus(false)
      .then(({ overall, lines }) => {
        if (current && ['warn', 'error'].includes(overall))
          setProblem({ overall, cause: lines?.find((l) => l.level === overall)?.key })
      })
      .catch(() => {})
    return () => {
      current = false
    }
  }, [])
  if (!problem) return null
  const text = [
    t(`adp.status.${problem.overall}`),
    ...(problem.cause ? [t(`adp.status.k.${problem.cause}`)] : []),
  ].join(': ')
  return (
    <AdminSlot name="count">
      <button
        type="button"
        data-testid="admin-system-warning"
        onClick={() => onGo(CAUSE_PAGE[problem.cause] || 'status')}
        className="gx-admin-warning gx-page-count ui-focus"
      >
        <span className={problem.overall === 'error' ? 'text-ui-err' : 'text-ui-warn'}>
          <IconAlert size={16} aria-hidden="true" />
        </span>
        <span className="truncate max-sm:sr-only">{text}</span>
      </button>
    </AdminSlot>
  )
}

export default function FirstRunChecklist({ onGo, refreshKey = 0, users, roles, pending }) {
  const { currentUser } = useAuth()
  // Kullanıcı Yönetimi kendi listesini verir; sistem uyarısı yalnız orada görünür.
  const onUsersPage = Array.isArray(users)
  const [hidden, setHidden] = useUiPref('adminSetupHidden', false)
  const [data, setData] = useState(null)
  useEffect(() => {
    let current = true
    Promise.all([
      listAdminProjects(),
      onUsersPage ? null : listUsers(),
      onUsersPage ? null : listSystemRoles().catch(() => []),
    ])
      .then(([projects, people, systemRoles]) => {
        if (current) setData({ projects, people, systemRoles })
      })
      .catch(() => {
        if (current) setData(null)
      })
    return () => {
      current = false
    }
  }, [currentUser, refreshKey, onUsersPage])

  const state =
    !pending &&
    Array.isArray(data?.projects) &&
    setupChecklist({
      currentUser,
      users: users ?? data.people,
      roles: roles ?? data.systemRoles,
      projects: data.projects,
    })
  const canHide =
    state &&
    !state.orphaned.length &&
    REQUIRED.every((key) => state.items.find((i) => i.key === key)?.done)
  return (
    <>
      {onUsersPage && <SystemWarning onGo={onGo} />}
      {state && !state.done && !(canHide && hidden) && (
        <Checklist state={state} onGo={onGo} onHide={canHide ? () => setHidden(true) : null} />
      )}
    </>
  )
}

function Checklist({ state, onGo, onHide }) {
  const { t } = useLang()
  const doneCount = state.items.filter((i) => i.done).length
  return (
    <section
      aria-labelledby="first-run-title"
      data-testid="first-run-checklist"
      className="card shrink-0 p-4"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="first-run-title" className="text-sm font-bold text-ui-text">
          {t('admin.setup.title')}{' '}
          <span className="font-normal text-ui-text-2">
            ({doneCount}/{state.items.length})
          </span>
        </h2>
        {onHide && (
          <Button size="sm" variant="ghost" onClick={onHide} data-testid="setup-hide">
            {t('admin.setup.hide')}
          </Button>
        )}
      </div>
      <p className="mt-1 text-[13px] text-ui-text-2">{t('admin.setup.sub')}</p>
      <ol className="mt-3">
        {state.items.map((item) => {
          const step = STEP[item.key]
          return (
            <li
              key={item.key}
              data-testid={`setup-${item.key}`}
              data-done={item.done ? 'true' : 'false'}
              className="flex min-h-8 items-center gap-2 text-[13px]"
            >
              <span
                aria-hidden="true"
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                  item.done ? 'text-ui-ok' : 'border border-ui-field'
                }`}
              >
                {item.done && <IconCheck size={16} />}
              </span>
              <span className={item.done ? 'text-ui-text-3' : 'text-ui-text'}>
                {t(step.labelKey)}
                {item.key === 'assignLead' && item.count > 0 && !item.done && ` (${item.count})`}
                <span className="sr-only">
                  {item.done ? t('admin.setup.doneSr') : t('admin.setup.todoSr')}
                </span>
              </span>
              {!item.done && step.go && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => onGo(step.go)}
                  data-testid={`setup-go-${item.key}`}
                  className="ml-auto"
                >
                  {t('admin.setup.go')}
                </Button>
              )}
            </li>
          )
        })}
      </ol>
    </section>
  )
}
