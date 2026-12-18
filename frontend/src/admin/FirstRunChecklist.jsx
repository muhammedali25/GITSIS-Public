// ============================================================================
//  FirstRunChecklist.jsx — Yönetim konsolunun "İlk kurulum" listesi. Temiz kurulumda
//  yalnız `admin` vardır ve demo projenin lideri yoktur; liste canlı veriden
//  (kullanıcılar, roller, lidersiz projeler) türetilir ve hepsi tamamlanınca
//  kendiliğinden kaybolur. Veri alınamazsa (ör. yetki) sessizce gizlenir.
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import { listAdminProjects, listSystemRoles, listUsers } from '../services/adminService.js'
import { setupChecklist } from './leadEligibility.js'

const STEP = {
  password: { labelKey: 'admin.setup.password', go: null },
  leadUser: { labelKey: 'admin.setup.leadUser', go: 'users' },
  assignLead: { labelKey: 'admin.setup.assignLead', go: 'projects' },
}

export default function FirstRunChecklist({ onGo, refreshKey = 0 }) {
  const { currentUser } = useAuth()
  const { t } = useLang()
  const [state, setState] = useState(null)

  const load = useCallback(async () => {
    try {
      const [projects, users, roles] = await Promise.all([
        listAdminProjects(),
        listUsers(),
        listSystemRoles().catch(() => []),
      ])
      setState(setupChecklist({ currentUser, users, roles, projects }))
    } catch {
      setState(null)
    }
  }, [currentUser])
  useEffect(() => {
    load()
  }, [load, refreshKey])

  if (!state || state.done) return null
  const doneCount = state.items.filter((i) => i.done).length
  return (
    <section
      aria-labelledby="first-run-title"
      data-testid="first-run-checklist"
      className="mb-5 rounded-xl border border-brand-200 bg-brand-50/70 p-4 dark:border-brand-900/60 dark:bg-brand-950/20"
    >
      <h2 id="first-run-title" className="text-sm font-bold text-slate-900 dark:text-white">
        {t('admin.setup.title')}{' '}
        <span className="font-normal text-slate-500 dark:text-slate-400">
          ({doneCount}/{state.items.length})
        </span>
      </h2>
      <p className="mt-0.5 text-[13px] text-slate-600 dark:text-slate-300">
        {t('admin.setup.sub')}
      </p>
      <ol className="mt-3 space-y-1.5">
        {state.items.map((item) => {
          const step = STEP[item.key]
          return (
            <li
              key={item.key}
              data-testid={`setup-${item.key}`}
              data-done={item.done ? 'true' : 'false'}
              className="flex items-center gap-2.5 text-[13px]"
            >
              <span
                aria-hidden="true"
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                  item.done
                    ? 'bg-emerald-600 text-white'
                    : 'border border-slate-400 text-slate-500 dark:border-slate-500'
                }`}
              >
                {item.done ? '✓' : ''}
              </span>
              <span
                className={
                  item.done
                    ? 'text-slate-500 line-through dark:text-slate-400'
                    : 'font-semibold text-slate-800 dark:text-slate-100'
                }
              >
                {t(step.labelKey)}
                {item.key === 'assignLead' && item.count > 0 && !item.done && ` (${item.count})`}
                <span className="sr-only">
                  {item.done ? t('admin.setup.doneSr') : t('admin.setup.todoSr')}
                </span>
              </span>
              {!item.done && step.go && (
                <button
                  type="button"
                  onClick={() => onGo(step.go)}
                  data-testid={`setup-go-${item.key}`}
                  className="ml-auto text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300"
                >
                  {t('admin.setup.go')}
                </button>
              )}
            </li>
          )
        })}
      </ol>
    </section>
  )
}
