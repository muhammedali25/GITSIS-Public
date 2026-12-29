// ============================================================================
//  GettingStarted.jsx — Son kullanıcı için "İlk adımlar" kartı (madde 24; yönetici ilk kurulum
//  listesi admin/FirstRunChecklist.jsx'ten AYRIDIR). Proje açılış sayfasında (belge haritası)
//  gösterilir:  <GettingStarted projectId={pid} onNavigate={onNavigate} />
//  Beş adım kişinin kendi yaptığı işten çıkarılır: ilk dokümanı, ilk maddesi, kurduğu bağ, onaya
//  gönderdiği doküman, ilk dışa aktarımı. Başkasının işi adımı işaretlemez (59-B). Her adım işin
//  yapıldığı yere bağlantıdır. İlerleme kullanıcı + proje başına `mine` içinde saklanır
//  (utils/uiPrefs.js; yapılan adım geri alınsa da işaretli kalır). Tamamlanınca ya da kapatılınca
//  kart kendini gizler.
//  `onStep(step)` (isteğe bağlı): kartı gösteren sayfa adımı yerinde yapabiliyorsa true döner (U3:
//  Belgeler sayfasında "belge" yeni belge diyaloğunu açar, "bağ" haritada bağ kurmayı anlatır); yoksa
//  adımın sayfasına gidilir. Kullanıcının izni olmayan adımlar gösterilmez ve sayılmaz (C31).
//  07-belge-onayi: "onaya gönder" adımı rol izniyle değil, en az bir belgenin yöneticisi olana
//  (belge `rights`) gösterilir; kişi bir dokümanı onaya gönderince tamamlanır.
//  Varsayılan görünüm TEK ince satırdır: "İlk adımlar · 4/5", ince ilerleme çubuğu, sıradaki yapılmamış
//  adım (tek bağlantı), tüm listeyi yerinde açan ok ve gizle. Açık/kapalı durumu kullanıcı başına saklanır.
// ============================================================================
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import usePopupDismiss from '../../hooks/usePopupDismiss.js'
import { useAuth } from '../../context/AuthContext.jsx'
import { canDownloadDocument } from '../../utils/documentOwnership.js'
import { useExportAccess } from '../templates/ExportChoices.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { getDocumentMap } from '../../services/documentMapService.js'
import { listAuditPage } from '../../services/dataService.js'
import { readPref, useUiPref } from '../../utils/uiPrefs.js'
import { prefersReducedMotion } from '../../utils/motion.js'
import { useSpecDocuments } from '../spec/useSpecResources.js'
import { isDocumentManager } from '../approval/approvalState.js'
import { IconButton } from '../ui/index.js'
import { IconChevron, IconClose } from '../common/Icons.jsx'
import './getting-started.css'

export const GETTING_STARTED_STEPS = ['document', 'item', 'link', 'approval', 'export']
/** Adımı yapmak için gereken izin (C31: salt okur kullanıcıya belge oluşturması söylenmez). */
export const STEP_PERMISSION = {
  document: 'manage_documents',
  item: 'write',
  link: 'manage_documents',
}
/**
 * Kullanıcının yapabileceği adımlar (sıra korunur). "approval" rol izniyle değil, belge
 * yöneticiliğiyle (`docManager`) açılır.
 */
export function allowedSteps(can, { docManager = false, canExport = false } = {}) {
  if (typeof can !== 'function') return GETTING_STARTED_STEPS
  return GETTING_STARTED_STEPS.filter((k) => {
    if (k === 'approval') return docManager
    if (k === 'export') return canExport
    return Boolean(can(STEP_PERMISSION[k]))
  })
}

// Kişinin kendi denetim satırları. Sunucu virgülle ayrılmış listeyi kabul eder.
const OWN_ITEM = { action: 'CREATE', entityType: 'requirement,testcase' }
const OWN_SUBMISSION = {
  action: 'DOCUMENT_REVIEW_SUBMIT,DOCUMENT_APPROVAL_RESUBMIT,DOCUMENT_APPROVAL_REQUEST',
}
const OWN_EXPORT = { action: 'EXPORT' }

// Eski `done` proje durumundan işaretleniyordu. Yalnız dışa aktarım kişinin kendi kaydından gelirdi.
const ownSteps = (prefs) => prefs?.mine || (prefs?.done?.export ? { export: true } : {})

/**
 * Kişinin bu türden bir kaydı varsa `onHit` çağrılır. Kaydı okuyamayan kişide adım açık kalır.
 * Yanıt gelene dek false döner.
 */
function useOwnAudit(enabled, projectId, actor, filter, onHit) {
  const hit = useRef(onHit)
  hit.current = onHit
  const scope = `${projectId}:${actor}`
  const [answered, setAnswered] = useState(null)
  useEffect(() => {
    if (!enabled || !projectId || !actor) return undefined
    let alive = true
    Promise.resolve()
      .then(() => listAuditPage(projectId, { ...filter, actor, limit: 1 }))
      .then((res) => {
        const rows = Array.isArray(res) ? res : res?.data || []
        if (alive && rows.length) hit.current()
      })
      .catch(() => {})
      .then(() => alive && setAnswered(scope))
    return () => {
      alive = false
    }
  }, [enabled, projectId, actor, filter, scope])
  return !enabled || !projectId || !actor || answered === scope
}

/** Adım -> { page, search } (kendi dokümanı varsa madde / onay adımları onu açar). */
export function stepTarget(step, ownDocId) {
  const doc = ownDocId ? `doc=${encodeURIComponent(ownDocId)}` : ''
  switch (step) {
    case 'item':
    case 'approval':
      return ownDocId ? { page: 'spec-document', search: doc } : { page: 'spec-documents' }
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

export default function GettingStarted({
  projectId,
  onNavigate,
  onStep,
  linked = false,
  onRestoreChange,
  compact = false,
}) {
  const { t } = useLang()
  const auth = useAuth()
  const { currentUser, can } = auth
  const me = currentUser?.id ?? null
  const app = useApp()
  const [prefs, setPrefs] = useUiPref(`gs:${projectId}`, {})
  const [expanded, setExpanded] = useUiPref('gsExpanded', false)
  // Telefonda satıra yalnız ad ve sayı sığar; gerisi açılan listededir. Liste orada içeriği örttüğü
  // için her ziyarette kapalı başlar.
  const slim = compact
  const [peek, setPeek] = useState(false)
  const toggleButton = useRef(null)
  const listBox = useRef(null)
  usePopupDismiss(slim ? peek : Boolean(expanded), toggleButton, listBox, (restore) => {
    if (slim) setPeek(false)
    else setExpanded(false)
    if (restore) toggleButton.current?.focus()
  })
  const uid = useId()
  const canRead = can('read')
  const { documents, documentsLoaded, error, truncated } = useSpecDocuments(
    projectId,
    Boolean(projectId) && canRead,
  )
  const docs = useMemo(() => documents || [], [documents])
  const docManager = docs.some((d) => isDocumentManager(d.rights))
  const { denied } = useExportAccess()
  const canExport = !denied && docs.some((d) => canDownloadDocument(d, projectId, auth))
  const steps = allowedSteps(can, { docManager, canExport })
  const done = useMemo(() => ownSteps(prefs), [prefs])
  const mineDocs = me ? docs.filter((d) => d.ownerId === me || d.createdBy === me) : []
  mineDocs.sort((a, b) => (b.ownerId === me) - (a.ownerId === me))

  const live = {
    document: mineDocs.length > 0,
    link: canRead && linked,
  }

  const dismissed = Boolean(prefs?.dismissed)
  const hasNext = steps.some((k) => !done[k])
  const hidden = dismissed || !hasNext
  // Eşzamanlı yanıtlar birbirini ezmesin: her yazım depodaki en güncel değerden başlar.
  const latest = useCallback(
    () => readPref(currentUser?.id ?? null, `gs:${projectId}`, prefs) || {},
    [currentUser?.id, projectId, prefs],
  )
  // Harita yalnız elle gizlenmiş ve izinli adımı kalan kartı geri açabilir.
  useEffect(() => {
    if (!projectId || !dismissed || !hasNext || !onRestoreChange) return
    onRestoreChange({ restore: () => setPrefs({ ...latest(), dismissed: false }) })
    return () => onRestoreChange(null)
  }, [projectId, dismissed, hasNext, onRestoreChange, latest, setPrefs])

  const mark = (patch) => {
    const cur = latest()
    setPrefs({ ...cur, mine: { ...ownSteps(cur), ...patch } })
  }

  // Gerçek durumdan yakalanan adımlar kalıcı olur.
  const fresh = ['document', 'link'].filter((k) => live[k] && !done[k])
  useEffect(() => {
    if (projectId && fresh.length && !dismissed)
      mark(Object.fromEntries(fresh.map((k) => [k, true])))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fresh.join(','), projectId, currentUser?.id, dismissed])

  // Bağ: haritada kişinin kurduğu bağ aranır; yalnız iki belge varken ve adım işaretli değilken sorulur.
  const scope = `${projectId}:${me}`
  const [linkAnswered, setLinkAnswered] = useState(null)
  const asksLink =
    Boolean(projectId && me && canRead) && !hidden && !linked && !done.link && docs.length > 1
  useEffect(() => {
    if (!asksLink) return undefined
    let alive = true
    Promise.resolve()
      .then(() => getDocumentMap(projectId))
      .then(
        (m) => alive && (m?.links || []).some((l) => l.createdBy === me) && mark({ link: true }),
      )
      .catch(() => {})
      .then(() => alive && setLinkAnswered(scope))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asksLink, docs.length, scope])

  const asks = (step) => Boolean(!hidden && steps.includes(step) && !done[step])
  const answers = [
    useOwnAudit(asks('item'), projectId, me, OWN_ITEM, () => mark({ item: true })),
    useOwnAudit(asks('approval'), projectId, me, OWN_SUBMISSION, () => mark({ approval: true })),
    useOwnAudit(asks('export'), projectId, me, OWN_EXPORT, () => mark({ export: true })),
    !asksLink || linkAnswered === scope,
  ]
  // Kart ilk kez, bütün sayıları belli olunca çizilir ("1/5" yazıp "4/5"e atlamaz); sonra yerinde kalır.
  const [drawnFor, setDrawnFor] = useState(null)
  const settled = documentsLoaded !== false && !error && answers.every(Boolean)
  if (settled && !hidden && drawnFor !== scope) setDrawnFor(scope)
  const drawn = settled || drawnFor === scope

  const { isDone, count, total, next } = deriveSteps(done, live, steps)
  const nextButton = useRef(null)
  const [cueFor, setCueFor] = useState(null)
  // An empty list during loading is not evidence that someone needs the first step.
  const cueKey =
    projectId &&
    currentUser?.id &&
    canRead &&
    documentsLoaded &&
    !error &&
    !truncated &&
    drawn &&
    !app.loading &&
    !hidden &&
    !expanded &&
    !docs.length &&
    !count &&
    next === 'document'
      ? JSON.stringify([currentUser.id, projectId])
      : null
  useEffect(() => {
    const button = nextButton.current
    if (!cueKey || !button) {
      setCueFor(null)
      return
    }
    if (prefs?.firstHintSeen || prefersReducedMotion()) return
    const show = () => {
      if (button !== nextButton.current) return
      const cur = latest()
      if (cur.firstHintSeen || cur.dismissed || ownSteps(cur).document || prefersReducedMotion())
        return
      setCueFor(cueKey)
      setPrefs({ ...cur, firstHintSeen: true })
    }
    if (!window.IntersectionObserver) return show()
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      show()
    })
    observer.observe(button)
    return () => observer.disconnect()
  }, [cueKey, prefs?.firstHintSeen, latest, setPrefs])

  if (!projectId || hidden || !drawn || !next) return null
  const targets = {
    item: mineDocs[0]?.id,
    approval: mineDocs.find((d) => isDocumentManager(d.rights))?.id,
  }
  const go = (k) => {
    // Başkasının dokümanı açılmaz. Kendi dokümanı yoksa önce doküman oluşturulur.
    const step = k in targets && !targets[k] ? 'document' : k
    if (onStep?.(step)) return
    const target = stepTarget(step, targets[step])
    onNavigate?.(target.page, target.search)
  }
  const titleId = `gs-title-${uid}`
  const listId = `gs-list-${uid}`
  const open = slim ? peek : Boolean(expanded)
  const setOpen = slim ? setPeek : setExpanded
  const dismiss = {
    'data-testid': 'gs-dismiss',
    onClick: () => setPrefs({ ...latest(), dismissed: true }),
  }

  const card = (
    <section
      aria-labelledby={titleId}
      data-testid="getting-started"
      data-expanded={open ? 'true' : 'false'}
      className={`rounded-lg border border-ui-line bg-ui-surface ${slim ? 'shrink-0' : 'min-w-0 flex-1'}`}
    >
      <div className={`flex min-h-[30px] items-center ${slim ? 'gap-1 pl-2' : 'gap-3 px-3'}`}>
        <h2 id={titleId} className="shrink-0 text-[13px] font-semibold text-ui-text">
          {t('gs.title')}
          <span className="font-normal text-ui-text-3" data-testid="gs-progress">
            {' · '}
            {count}/{total}
          </span>
        </h2>
        {!slim && (
          <>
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
                  ref={nextButton}
                  data-testid="gs-next"
                  data-first-step-hint={cueKey && cueFor === cueKey ? 'true' : undefined}
                  onFocus={() => setCueFor(null)}
                  onAnimationEnd={() => setCueFor(null)}
                  onClick={() => go(next)}
                  className="ui-focus max-w-full truncate rounded text-left text-[13px] text-ui-accent hover:underline"
                >
                  {t('gs.next', { step: t(`gs.step.${next}`) })}
                </button>
              )}
            </span>
          </>
        )}
        <span className="flex shrink-0 items-center">
          <IconButton
            size="sm"
            ref={toggleButton}
            label={t(open ? 'gs.collapse' : 'gs.expand')}
            aria-expanded={open}
            aria-controls={listId}
            data-testid="gs-toggle"
            onClick={() => setOpen(!open)}
          >
            <IconChevron size={14} className={open ? '-rotate-90' : 'rotate-90'} />
          </IconButton>
          {!slim && (
            <IconButton size="sm" label={t('gs.dismiss')} {...dismiss}>
              <IconClose size={14} />
            </IconButton>
          )}
        </span>
      </div>
    </section>
  )
  return (
    // Açılan liste sayfayı aşağı itmez, altındaki içeriğin üstünde durur.
    <div className="gx-page-notes relative flex min-w-0" style={open ? { zIndex: 30 } : undefined}>
      {card}
      {open && (
        <div
          ref={listBox}
          role="group"
          aria-labelledby={titleId}
          data-testid="gs-list"
          className={`gx-page-notes-list absolute right-0 top-full mt-1 rounded-xl border border-ui-line bg-ui-surface p-1 shadow-e2 ${slim ? 'left-0' : 'w-[min(100%,24rem)]'}`}
        >
          <ol id={listId} className="space-y-0.5">
            {steps.map((k) => {
              const ok = isDone[k]
              return (
                <li key={k} data-testid={`gs-step-${k}`} data-done={ok ? 'true' : 'false'}>
                  <button
                    type="button"
                    onClick={() => {
                      setPeek(false)
                      go(k)
                    }}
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
          {slim && (
            <button
              type="button"
              {...dismiss}
              className="ui-focus mt-1 flex min-h-[32px] w-full items-center gap-2 rounded-md px-2 text-left text-[13px] text-ui-text-2 hover:bg-ui-surface-2"
            >
              <IconClose size={14} /> {t('gs.dismiss')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
