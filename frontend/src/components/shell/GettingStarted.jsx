// ============================================================================
//  GettingStarted.jsx — Son kullanıcı için "İlk adımlar" kartı (madde 24; yönetici ilk kurulum
//  listesi admin/FirstRunChecklist.jsx'ten AYRIDIR). Proje açılış sayfasında (belge haritası)
//  gösterilir:  <GettingStarted projectId={pid} onNavigate={onNavigate} />
//  Beş adım gerçek proje durumundan çıkarılır: ilk belge, ilk madde, iki belgenin bağlanması,
//  onaya gönderilmiş belge, ilk dışa aktarım. Her adım işin yapıldığı yere bağlantıdır. İlerleme
//  kullanıcı + proje başına saklanır (utils/uiPrefs.js; yapılan adım geri alınsa da işaretli kalır);
//  tamamlanınca ya da kapatılınca kart kendini gizler.
//  `onStep(step)` (isteğe bağlı): kartı gösteren sayfa adımı yerinde yapabiliyorsa true döner (U3:
//  Belgeler sayfasında "belge" yeni belge diyaloğunu açar, "bağ" haritada bağ kurmayı anlatır); yoksa
//  adımın sayfasına gidilir. Kullanıcının izni olmayan adımlar gösterilmez ve sayılmaz (C31).
//  07-belge-onayi: "onaya gönder" adımı rol izniyle değil, en az bir belgenin yöneticisi olana
//  (belge `rights`) gösterilir; bir belge onaya gönderilince (durum Onayda / Onaylandı ya da tur)
//  tamamlanır — onaylayan seçmek yetmez.
//  Varsayılan görünüm TEK ince satırdır: "İlk adımlar · 4/5", ince ilerleme çubuğu, sıradaki yapılmamış
//  adım (tek bağlantı), tüm listeyi yerinde açan ok ve gizle. Açık/kapalı durumu kullanıcı başına saklanır.
// ============================================================================
import { useEffect, useId, useMemo } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { getDocumentMap } from '../../services/documentMapService.js'
import { listAuditPage } from '../../services/dataService.js'
import { readPref, useUiPref } from '../../utils/uiPrefs.js'
import { useSpecDocuments } from '../spec/useSpecResources.js'
import { isDocumentManager } from '../approval/approvalState.js'
import { IconButton } from '../ui/index.js'
import { IconChevron, IconClose } from '../common/Icons.jsx'

export const GETTING_STARTED_STEPS = ['document', 'item', 'link', 'approval', 'export']
/** Adımı yapmak için gereken izin (C31: salt okur kullanıcıya belge oluşturması söylenmez). */
export const STEP_PERMISSION = {
  document: 'manage_documents',
  item: 'write',
  link: 'manage_documents',
  export: 'read',
}
/**
 * Kullanıcının yapabileceği adımlar (sıra korunur). "approval" rol izniyle değil, belge
 * yöneticiliğiyle (`docManager`) açılır.
 */
export function allowedSteps(can, { docManager = false } = {}) {
  if (typeof can !== 'function') return GETTING_STARTED_STEPS
  return GETTING_STARTED_STEPS.filter((k) =>
    k === 'approval' ? docManager : Boolean(can(STEP_PERMISSION[k])),
  )
}

/** Belge onaya gönderilmiş mi (liste satırı: durum ya da `rights`)? */
export const documentSent = (d) =>
  d?.status === 'in_review' ||
  d?.status === 'approved' ||
  Boolean(d?.rights?.roundOpen || d?.rights?.completed)

/** Adım -> { page, search } (ilk belge varsa madde / onay adımları onu açar). */
export function stepTarget(step, firstDocId) {
  const doc = firstDocId ? `doc=${encodeURIComponent(firstDocId)}` : ''
  switch (step) {
    case 'item':
    case 'approval':
      return firstDocId ? { page: 'spec-document', search: doc } : { page: 'spec-documents' }
    case 'export':
      return { page: 'outputs' }
    default:
      return { page: 'spec-documents' }
  }
}

/**
 * Adım durumu: saklanan (done) ya da canlı (live) işaret yeter. Sıradaki = sıradaki yapılmamış adım.
 * @returns {{ isDone: Record<string, boolean>, count: number, total: number, next: string|null }}
 */
export function deriveSteps(done = {}, live = {}, steps = GETTING_STARTED_STEPS) {
  const isDone = Object.fromEntries(steps.map((k) => [k, Boolean(done?.[k] || live?.[k])]))
  const count = steps.filter((k) => isDone[k]).length
  const next = steps.find((k) => !isDone[k]) || null
  return { isDone, count, total: steps.length, next }
}

export default function GettingStarted({ projectId, onNavigate, onStep }) {
  const { t } = useLang()
  const { currentUser, can } = useAuth()
  const app = useApp()
  const [prefs, setPrefs] = useUiPref(`gs:${projectId}`, {})
  const [expanded, setExpanded] = useUiPref('gsExpanded', false)
  const uid = useId()
  const canRead = can('read')
  const { documents } = useSpecDocuments(projectId, Boolean(projectId) && canRead)
  const docs = useMemo(() => documents || [], [documents])
  const docManager = docs.some((d) => isDocumentManager(d.rights))
  const steps = allowedSteps(can, { docManager })
  const done = useMemo(() => prefs?.done || {}, [prefs])

  const live = {
    document: docs.length > 0,
    item: (app.requirements?.length || 0) + (app.testCases?.length || 0) > 0,
    approval: docs.some(documentSent),
  }

  const hidden = Boolean(prefs?.dismissed) || steps.length === 0 || steps.every((k) => done[k])
  // Eşzamanlı yanıtlar birbirini ezmesin: her yazım depodaki en güncel değerden başlar.
  const latest = () => readPref(currentUser?.id ?? null, `gs:${projectId}`, {}) || {}
  const mark = (patch) => {
    const cur = latest()
    setPrefs({ ...cur, done: { ...(cur.done || {}), ...patch } })
  }

  // Gerçek durumdan yakalanan adımlar kalıcı olur.
  const fresh = ['document', 'item', 'approval'].filter((k) => live[k] && !done[k])
  useEffect(() => {
    if (projectId && fresh.length && !prefs?.dismissed)
      mark(Object.fromEntries(fresh.map((k) => [k, true])))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fresh.join(',')])

  // Bağ: haritadan; yalnız iki belge varken ve adım henüz işaretli değilken sorulur.
  useEffect(() => {
    if (!projectId || hidden || done.link || docs.length < 2 || !canRead) return undefined
    let alive = true
    Promise.resolve()
      .then(() => getDocumentMap(projectId))
      .then((m) => alive && (m?.links || []).length > 0 && mark({ link: true }))
      .catch(() => {})
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hidden, done.link, docs.length, projectId, canRead])

  // Dışa aktarım: bu kullanıcının denetim kaydındaki EXPORT satırı.
  useEffect(() => {
    if (!projectId || hidden || done.export || !canRead || !currentUser?.id) return undefined
    let alive = true
    Promise.resolve()
      .then(() => listAuditPage(projectId, { action: 'EXPORT', actor: currentUser.id, limit: 1 }))
      .then((res) => {
        const rows = Array.isArray(res) ? res : res?.data || []
        if (alive && rows.length) mark({ export: true })
      })
      .catch(() => {})
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hidden, done.export, projectId, canRead, currentUser?.id])

  if (!projectId || hidden) return null
  const { isDone, count, total, next } = deriveSteps(done, live, steps)
  const firstDocId = docs[0]?.id
  const go = (k) => {
    if (onStep?.(k)) return
    const target = stepTarget(k, firstDocId)
    onNavigate?.(target.page, target.search)
  }
  const titleId = `gs-title-${uid}`
  const listId = `gs-list-${uid}`
  const open = Boolean(expanded)

  return (
    <section
      aria-labelledby={titleId}
      data-testid="getting-started"
      data-expanded={open ? 'true' : 'false'}
      className="rounded-lg border border-ui-line bg-ui-surface"
    >
      <div className="flex min-h-[36px] items-center gap-3 px-3 py-1">
        <h2 id={titleId} className="shrink-0 text-[13px] font-semibold text-ui-text">
          {t('gs.title')}
          <span className="font-normal text-ui-text-3" data-testid="gs-progress">
            {' · '}
            {count}/{total}
          </span>
        </h2>
        <div
          role="progressbar"
          aria-label={t('gs.title')}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={count}
          aria-valuetext={t('gs.progress', { done: count, total })}
          className="h-1 w-16 shrink-0 overflow-hidden rounded-full bg-ui-surface-3"
        >
          <div
            className="h-full rounded-full bg-ui-accent"
            style={{ width: `${Math.round((count / total) * 100)}%` }}
          />
        </div>
        <span className="min-w-0 flex-1 truncate">
          {next && !open && (
            <button
              type="button"
              data-testid="gs-next"
              onClick={() => go(next)}
              className="ui-focus max-w-full truncate rounded text-left text-[13px] text-ui-accent hover:underline"
            >
              {t('gs.next', { step: t(`gs.step.${next}`) })}
            </button>
          )}
        </span>
        <IconButton
          size="sm"
          label={t(open ? 'gs.collapse' : 'gs.expand')}
          aria-expanded={open}
          aria-controls={listId}
          data-testid="gs-toggle"
          onClick={() => setExpanded(!open)}
        >
          <IconChevron size={14} className={open ? '-rotate-90' : 'rotate-90'} />
        </IconButton>
        <IconButton
          size="sm"
          label={t('gs.dismiss')}
          data-testid="gs-dismiss"
          onClick={() => setPrefs({ ...latest(), dismissed: true })}
        >
          <IconClose size={14} />
        </IconButton>
      </div>
      {open && (
        <ol id={listId} className="space-y-0.5 border-t border-ui-line px-1 py-1">
          {steps.map((k) => {
            const ok = isDone[k]
            return (
              <li key={k} data-testid={`gs-step-${k}`} data-done={ok ? 'true' : 'false'}>
                <button
                  type="button"
                  onClick={() => go(k)}
                  className="ui-focus flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-[13px] hover:bg-ui-surface-2"
                >
                  <span
                    aria-hidden="true"
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-xs ${
                      ok
                        ? 'border-ui-ok bg-ui-ok-bg text-ui-ok'
                        : 'border-ui-field text-transparent'
                    }`}
                  >
                    ✓
                  </span>
                  <span className={ok ? 'text-ui-text-3 line-through' : 'text-ui-text'}>
                    {t(`gs.step.${k}`)}
                  </span>
                  <span className="sr-only">{t(ok ? 'gs.done' : 'gs.todo')}</span>
                </button>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
