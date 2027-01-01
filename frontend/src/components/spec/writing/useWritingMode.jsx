// ============================================================================
//  useWritingMode.jsx — Belge içindeki TEK yerinde düzenleyici: pencere açmadan, bloktan bloğa yazma.
//  Her öğe AYRI kilitlenir ve AYRI kaydedilir (sahip kararı: öğeyi aynı anda TEK kişi düzenler).
//  Bu kanca SpecDocument'in içinden çağrılır; yalnız açık blok düzenleyici taşır. Atlanma rozetleri ve
//  toplu düzenlenebilirlik yalnız düzenleyici açıkken vardır. Kayıt durumu düzenleyicide görünür,
//  uyarılar ayrıca genel bildirimle (toast) söylenir;
//  kısayollar genel "?" listesindedir (shell/shortcuts.js WRITING_GROUP).
//
//    open(nodeId | node)     bloğu yerinde aç (kilit otomatik; 423 -> kim yazıyor söylenir)
//    advance (editör)        Ctrl+Enter / Ctrl+Shift+Enter / Alt+Enter / Ctrl+S: kaydet -> kilidi bırak -> ilerle
//    blok değişmediyse       sunucuya YAZMA isteği atılmaz; yalnız kilit bırakılır ve ilerlenir
//    atlanan bloklar         onay kilidi, başkasının kilidi, yaşam döngüsü kilidi / yazma rolü, izin, belge kilidi:
//                            toplu `POST /editability` (blok başına istek YOK) + kayıtta öğrenilen nedenler
//    kayıt hataları          blokta YERİNDE: 409 sürüm çakışması, 423 kilit kaybı, 400 değişiklik notu,
//                            409 değişiklik talebi (oturum boyunca hatırlanır), yaşam döngüsü kodları
//    gerekçe                 gözden geçirmeye gönderilmiş dokümanda düzenleyici AÇILMADAN sorulur ve
//                            oturum (cur / moving) bitene kadar her kayıtla gider. Otomatik kayıt sormaz.
//                            Düzenleyici açıkken gönderildiyse kullanıcının ilk açık kaydı sorar.
//    iptal                   hiç yazılmamış yeni blok dokümandan kalkar (env.dropUnused)
// ============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useDocumentWindow } from '../../../context/DocumentWindow.jsx'
import { emitNotice } from '../../../utils/notify.js'
import { draftsHeld, justDiscarded } from '../../../utils/unsavedChanges.js'
import { getUiLang } from '../../../utils/uiLang.js'
import { askChangeReason } from '../../../utils/changeReason.js'
import { formatDateTime } from '../../../utils/format.js'
import {
  missingTadReason,
  tadLinkConflict,
  tadLinkError,
  tadRefreshMessage,
} from '../tadRequirements.js'
import { withCrBody } from '../../changes/ChangeLinkField.jsx'
import { createNode, patchNode, specErrorText } from '../../../services/specDocumentsService.js'
import { getEditability, saveRequirement, saveTestCase } from '../../../services/writingService.js'
import { listItemVersions } from '../../../services/docBaselineService.js'
import WritingBlockEditor from './WritingBlockEditor.jsx'
import {
  applyFieldsToNode,
  canQuickInsert,
  candidatesFrom,
  changesTadLinks,
  diffOfValues,
  entityOfNode,
  WRITING_KINDS,
  fieldValuesOf,
  initialValues,
  labelOfNode,
  lockTargetOfNode,
  mergeValues,
  newItemAfter,
  offersQuickInsert,
  openedValues,
  quickPlacements,
  QUIET_SKIP_CODES,
  runtimeReasonFromError,
  skipReasonOf,
  versionOfNode,
} from './writingModel.js'
import { autosaveBlockReason, isOfflineError } from './autosave.js'
import { noteRequiredBy } from './useNotePolicy.js'

// Toplu düzenlenebilirlik anlık görüntüsü düzenleyici açıkken bu aralıkla yenilenir (yaşam döngüsü / rol değişimleri).
export const EDITABILITY_REFRESH_MS = 60 * 1000
const RUNTIME_LOCK_TTL_MS = 30 * 1000
const RUNTIME_REASON_TTL_MS = 2 * 60 * 1000
const SAVED_FLASH_MS = 2600
const IDLE_AUTO = { phase: 'idle', at: null, nodeId: null, refused: null }

const EMPTY_MAP = new Map()
// İptalde kalkabilen yeni bloklar. Boş test maddesi kalkmaz, ayrı bir proje kaydıdır.
const DROP_KINDS = ['heading', 'text', 'clause', 'requirement']

/** Kimlik listesinin ucuz parmak izi (yalnız "küme değişti mi" için). */
function idsKeyOf(nodes) {
  let h = 0
  let n = 0
  for (const x of nodes) {
    const id = WRITING_KINDS.includes(x.kind) ? entityOfNode(x)?.id : null
    if (!id) continue
    n += 1
    for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) | 0
  }
  return `${n}:${h}`
}

const lockLostText = (t, holder) =>
  holder?.name ? t('wr.lock.lostBy', { name: holder.name }) : t('wr.lock.lost')

/** "SYS-005 (X düzenliyor); SYS-017 (onaylı ve kilitli)" — en çok 3 blok. */
const skippedSummary = (skipped, skipText) =>
  skipped
    .slice(0, 3)
    .map(({ cand, reason }) => `${labelOfNode(cand)} (${skipText(reason)})`)
    .join('; ') + (skipped.length > 3 ? ' …' : '')

/** Doküman yazarken düzenlemeye kapandı: kayıt durur, yazılan metin düzenleyicide kalır. */
const closedDraft = (t) => ({
  status: 'lostLock',
  error: t('wr.err.docClosed'),
  conflict: null,
  versionOverride: null,
})

/** Bağlı maddeleri etkilemeyen alanlar (sunucunun içerik kuralıyla aynı). */
const TRACE_FREE = ['plannedVerificationMethod', 'tadLinks']
const IMPACT_CODES = 3

const isBlankNode = (node) => {
  const v = fieldValuesOf(node)
  return Object.values(v).every((x) =>
    Array.isArray(x) ? x.length === 0 : !String(x || '').trim(),
  )
}

/**
 * env: {
 *   ready, projectId, docId, doc, nodes, visible, byId,
 *   shown                                    — görünüm açık (ready ile farkı: doküman kilitli olabilir)
 *   load({silent}) -> { nodes } | null, refreshApp(), onItemSaved(kind, row),
 *   onInsert(nodeId, 'after' | 'lastChild', 'requirement-new') — formu açar
 *   select(id), jumpTo(id, block), lockApi, refreshLocks, lockOf(node),
 *   canEditNode(node), canManage, docLocked, reqOf(id), can(perm, comp), componentKeyOf(kind, type),
 *   methods, t, busy (tam alan formu açık mı),
 *   reviewActive, allows(node) (gözden geçirmede ilerlenebilecek maddeler),
 *   onLockNotice({ holder, nodeId } | null)  — "başkası düzenliyor" şeridi,
 *   onEditingChange(anlık görüntü | null)    — sayfa açık bloğu çizimden düşürmez
 *   autosaveEnabled: bool                    — kullanıcı tercihi (otomatik kayıt)
 *   autosaveCtx: { doc, policy, reqOf, votesOf, workflowOf } — madde düzeyi kurallar (autosave.js)
 *   (tercih anahtarı belge sayfasının "Diğer" panelindedir)
 *   currentUserId                            — çakışmada "başka pencerede siz" demek için
 *   reasonNeeded: bool                       — doküman bir kez gözden geçirmeye gönderilmiş
 *   dropUnused(node, { returnTo, reason, written })
 *                                            — vazgeçilen yeni bloğu kaldırır, odağı taşır
 *   onSaved({ node, kind, id, fromVersion, toVersion, note, quiet })
 *                                            — bloğun düzenlemesi kayıtla bitti (blok başına bir kez);
 *                                              sayfa "Geri al" için saklar, `quiet` ise bildirim vermez
 *   links, refreshTrace() -> bağlar | null, codeOf(id)
 *                                            — kayıttan sonra etkilenen bağlı maddeleri söylemek için
 * }
 */
export default function useWritingMode(env) {
  const { paused } = useDocumentWindow()
  const pausedRef = useRef(paused)
  pausedRef.current = paused
  const envRef = useRef(env)
  envRef.current = env
  const [cur, setCurState] = useState(null)
  const curRef = useRef(null)
  const setCur = useCallback((next) => {
    curRef.current = typeof next === 'function' ? next(curRef.current) : next
    setCurState(curRef.current)
    envRef.current.onEditingChange?.(curRef.current?.snapshot || null)
  }, [])
  // Bloktan bloğa geçiş (kaydet -> sıradakini aç) sürerken şerit ve kapılar açık kalır.
  const [moving, setMoving] = useState(false)
  const shown = env.shown ?? env.ready
  const session = Boolean(shown && (cur || moving))
  const patch = useCallback((p) => setCur((c) => (c ? { ...c, ...p } : c)), [setCur])

  const [, setRuntimeState] = useState(EMPTY_MAP) // yalnız yeniden çizim için; okuma runtimeRef'ten
  const runtimeRef = useRef(EMPTY_MAP)
  // Kayıtta / kilit alırken öğrenilen nedenler KISA ömürlüdür (kilit bırakılır, durum değişir): süre dolunca blok
  // yeniden denenebilir; kalıcı nedenler (onay, izin, yaşam döngüsü) zaten POST /editability ve canlı veriden gelir.
  const setRuntimeReason = useCallback((id, reason) => {
    const m = new Map(runtimeRef.current)
    if (reason) {
      const ttl = reason.code === 'ITEM_LOCKED' ? RUNTIME_LOCK_TTL_MS : RUNTIME_REASON_TTL_MS
      m.set(id, { ...reason, until: Date.now() + ttl })
    } else m.delete(id)
    runtimeRef.current = m
    setRuntimeState(m)
  }, [])

  const [editability, setEditability] = useState(EMPTY_MAP)
  const editabilityRef = useRef(EMPTY_MAP)
  editabilityRef.current = editability
  const [editTick, setEditTick] = useState(0)

  const [saved, setSaved] = useState(null) // { nodeId } — "kaydedildi" göstergesi (kısa)
  // Aynı blok için tekrar tekrar bildirim basılmasın: "otomatik kaydedilemez" / "çevrimdışı" blok başına bir kez.
  const told = useRef({ manual: null, offline: null })
  const sessionCr = useRef(null)
  // Oturumun gerekçesi. `last` sonraki oturumda kutuya hazır gelir, `asked` sunucunun istediğini hatırlar.
  // `demanded`: son kaydı sunucu gerekçe istediği için geri çevirdi.
  const reason = useRef({ text: '', last: '', asked: false, demanded: false })
  // Aynı metnin çizim için eşi: düzenleyici oturumun gerekçesini gösterir.
  const [reasonText, setReasonText] = useState('')
  const putReason = useCallback((text) => {
    reason.current.text = text
    setReasonText(text)
  }, [])
  // Açık bloğun etkisi: açılırken zaten şüpheli olan bağlar ve son söylenen cümle.
  const trace = useRef({ before: new Set(), refreshed: false, note: '' })
  // Az önce kaydedilen blokların { version, node } anlık görüntüsü; belge yeniden yüklenince (sürüm yetişince) silinir.
  const overlay = useRef(new Map())
  const handle = useRef(null)
  const undoing = useRef(false) // geri alma, düzenleyicideki değil açılıştaki değerleri kaydeder
  const busy = useRef(false)
  const timers = useRef({})
  // Otomatik kayıt: { phase: idle | saving | saved | offline, at, nodeId, refused }.
  const [auto, setAuto] = useState(IDLE_AUTO)
  const autoInFlight = useRef(null) // sürmekte olan otomatik kaydın sözü
  const autoQueue = useRef(null) // uçuştayken gelen son değerler

  // Düzenleyici açık kalır. Dönüşte son taslak kendi sayacıyla yeniden kaydedilir.
  useEffect(() => {
    if (paused) autoQueue.current = null
  }, [paused])

  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    const ts = timers.current
    return () => {
      alive.current = false
      Object.values(ts).forEach(clearTimeout)
    }
  }, [])

  // Bilgi ve uyarılar her zaman genel bildirimle (toast) söylenir; uyarı hata tonundadır, sessiz kalmaz.
  const say = useCallback((text, tone = 'info') => {
    if (!alive.current || !text) return
    emitNotice('toast.raw', tone === 'warn' ? 'error' : 'info', { text })
  }, [])

  // --- Toplu düzenlenebilirlik (blok başına istek YOK) --------------------------------------
  const nodesKey = useMemo(() => idsKeyOf(env.nodes || []), [env.nodes])
  useEffect(() => {
    if (paused || !session) return undefined
    let stop = false
    const e = envRef.current
    const reqIds = []
    const testIds = []
    const nodeIds = []
    for (const n of e.nodes || []) {
      if (n.requirementId) reqIds.push(n.requirementId)
      else if (n.testCaseId) testIds.push(n.testCaseId)
      else if (['heading', 'text', 'clause'].includes(n.kind)) nodeIds.push(n.id)
    }
    ;(async () => {
      const [a, b, c] = await Promise.all([
        reqIds.length ? getEditability(e.projectId, 'requirement', reqIds) : EMPTY_MAP,
        testIds.length ? getEditability(e.projectId, 'testcase', testIds) : EMPTY_MAP,
        nodeIds.length ? getEditability(e.projectId, 'documentNode', nodeIds) : EMPTY_MAP,
      ])
      if (!stop) setEditability(new Map([...a, ...b, ...c]))
    })()
    return () => {
      stop = true
    }
  }, [paused, session, env.projectId, env.docId, nodesKey, editTick])

  useEffect(() => {
    if (paused || !session) return undefined
    const id = setInterval(() => setEditTick((n) => n + 1), EDITABILITY_REFRESH_MS)
    return () => clearInterval(id)
  }, [paused, session, env.docId])

  // Düzenleyici kapanınca (bayatlayacak) toplu anlık görüntü bırakılır; bildirimler yeniden söylenebilir.
  useEffect(() => {
    if (session) return
    told.current = { manual: null, offline: null }
    putReason('')
    setEditability((m) => (m.size ? EMPTY_MAP : m))
  }, [session, putReason])

  useEffect(() => {
    // Başka belgeye geçildi: çalışma-zamanı nedenleri ve oturum değişiklik talebi belgeye özgüdür.
    runtimeRef.current = EMPTY_MAP
    setRuntimeState(EMPTY_MAP)
    setCur(null)
    setMoving(false)
    setSaved(null)
    sessionCr.current = null
    reason.current = { text: '', last: '', asked: false, demanded: false }
    setReasonText('')
    overlay.current = new Map()
    setEditability(EMPTY_MAP)
    setAuto(IDLE_AUTO)
  }, [env.projectId, env.docId, setCur])

  // --- Atlama nedeni ----------------------------------------------------------------------------
  // `direct`: kullanıcı bu bloğu kendisi açıyor. Geçici düzenleme kilidi bilgisiyle reddedilmez;
  // kilit istenir ve sunucunun yanıtı (kim, ne zamandan beri) gösterilir.
  const skipOf = useCallback((node, { direct = false } = {}) => {
    const e = envRef.current
    const now = Date.now()
    for (const [id, r] of runtimeRef.current)
      if (r.until && r.until < now) runtimeRef.current.delete(id)
    let runtime = runtimeRef.current
    if (direct && runtime.get(node?.id)?.code === 'ITEM_LOCKED') {
      runtime = new Map(runtime)
      runtime.delete(node.id)
    }
    return skipReasonOf(node, {
      canEdit: e.canEditNode,
      docLocked: e.docLocked,
      lockOf: direct ? null : e.lockOf,
      editability: editabilityRef.current,
      runtime,
      reqOf: e.reqOf,
    })
  }, [])

  const skipText = useCallback((reason) => {
    const t = envRef.current.t
    if (!reason) return ''
    return t(`wr.skip.${reason.code}`, {
      name: reason.holder?.name || '',
      state: reason.stateName || '',
      roles: (reason.roles || []).join(', '),
    })
  }, [])

  /** Belge henüz yeniden yüklenmediyse az önce kaydedilmiş sürümü ve alanları taşıyan anlık görüntü. */
  const freshNode = useCallback((node) => {
    const o = overlay.current.get(node.id)
    if (!o) return node
    const live = envRef.current.byId.get(node.id) || node
    if ((versionOfNode(live) ?? 0) >= o.version) {
      overlay.current.delete(node.id)
      return live
    }
    return o.node
  }, [])

  // --- Gerekçe ------------------------------------------------------------------------------------
  const reasonMissing = useCallback(
    () => (envRef.current.reasonNeeded || reason.current.asked) && !reason.current.text,
    [],
  )
  /** Oturumun gerekçesi: gerekmiyorsa '', kullanıcı vazgeçerse null. Aynı oturumda bir kez sorar. */
  const ensureReason = useCallback(async () => {
    if (!reasonMissing()) return reason.current.text
    const e = envRef.current
    // Düzenleyici açılırken henüz kaydedilecek bir şey yoktur: Word ile aynı açıklama ve "Devam et".
    const text = await askChangeReason({
      initialReason: reason.current.last,
      ...(curRef.current
        ? null
        : { hint: e.t('spec.office.reasonHint'), confirmLabel: e.t('spec.office.reasonConfirm') }),
    })
    const now = envRef.current
    if (!text || !alive.current || now.docId !== e.docId || now.projectId !== e.projectId)
      return null
    putReason(text)
    reason.current.last = text
    return text
  }, [reasonMissing, putReason])
  /** Kişi oturumun gerekçesini değiştirir. Yalnız sonraki kayıtlara yazılır. */
  const editReason = useCallback(async () => {
    const e = envRef.current
    const c = curRef.current
    if (!c || busy.current) return
    const text = await askChangeReason({
      initialReason: reason.current.text,
      hint: e.t('wr.reason.hint'),
      confirmLabel: e.t('wr.reason.confirm'),
    })
    // Pencere açıkken blok kapandıysa ya da değiştiyse eski oturumun gerekçesi taşınmaz.
    if (!text || !alive.current || curRef.current?.nodeId !== c.nodeId) return
    putReason(text)
    reason.current.last = text
  }, [putReason])
  /** Düzenleyici açılmadan biten iş: gerekçe sonraki oturuma sessizce taşınmaz. */
  const clearReason = useCallback(() => {
    if (!curRef.current) putReason('')
  }, [putReason])

  // --- Bloğu aç -----------------------------------------------------------------------------------
  /** @returns {Promise<'ok'|'skipped'|'locked'|'error'>} */
  const openNode = useCallback(
    async (
      node0,
      {
        announce = true,
        direct = false,
        startDiagram = false,
        stationary = false,
        tadSection = null,
        caret = null,
        created = false,
        returnTo = null,
      } = {},
    ) => {
      const e = envRef.current
      if (pausedRef.current || !node0) return 'error'
      const node = freshNode(node0)
      // Yazma yetkisi olmayana sessiz kalınır (düğmeler de görünmez).
      if (direct && !e.canEditNode(node)) return 'skipped'
      const reason = skipOf(node, { direct })
      if (reason) {
        if (announce) {
          if (direct && !curRef.current && reason.code === 'APPROVAL_LOCKED')
            emitNotice('toast.raw', 'error', { text: e.t('spec.err.approvedLocked') })
          else say(`${labelOfNode(node)}: ${skipText(reason)}`, 'warn')
        }
        return 'skipped'
      }
      if (direct) e.onLockNotice?.(null)
      const res = await e.lockApi.acquire(lockTargetOfNode(node))
      if (!alive.current) {
        // Kilit beklenirken sayfa kapandı: alınan kilit süresi dolana kadar kalmasın.
        if (res.ok) void e.lockApi.release()
        return 'error'
      }
      // Kilit beklenirken başka belgeye geçildiyse ya da görünüm değiştiyse düzenleyici açılmaz.
      if (envRef.current.docId !== e.docId || !envRef.current.ready) {
        if (res.ok) void e.lockApi.release()
        return 'error'
      }
      if (!res.ok) {
        if (res.locked) {
          setRuntimeReason(node.id, { code: 'ITEM_LOCKED', holder: res.holder || null })
          if (direct) e.onLockNotice?.({ holder: res.holder, nodeId: node.id })
          else if (announce)
            say(
              `${labelOfNode(node)}: ${skipText({ code: 'ITEM_LOCKED', holder: res.holder })}`,
              'warn',
            )
          e.refreshLocks?.()
          return 'locked'
        }
        say(specErrorText(res.error, e.t), 'warn')
        return 'error'
      }
      setAuto(IDLE_AUTO)
      trace.current = {
        before: new Set((envRef.current.links || []).filter((l) => l.isSuspect).map((l) => l.id)),
        refreshed: false,
        note: '',
      }
      setCur({
        nodeId: node.id,
        snapshot: node,
        // Düzenleyicinin açıldığı andaki hâl. `snapshot` her kayıtla ilerler, bu ilerlemez.
        opened: node,
        created, // bu oturumda eklendi ve kaydı belirsiz değil
        returnTo, // eklemenin başladığı blok (iptalde odak oraya döner)
        caret,
        draft: null, // "İkisini de tut" ile birleşen değerler
        mergePending: false,
        startDiagram,
        tadSection,
        stationary,
        status: 'editing',
        error: '',
        conflict: null,
        noteRequired: false,
        needsCr: false,
        cr: null,
        versionOverride: null,
        impactNote: '',
        editorKey: 0,
        reveal: true,
      })
      return 'ok'
    },
    [skipOf, skipText, say, setCur, setRuntimeReason, freshNode],
  )

  /** `fromId`den `dir` yönünde ilk düzenlenebilir bloğu açar; atlananlar tek satırla bildirilir. */
  const goFrom = useCallback(
    async (fromId, dir) => {
      const e = envRef.current
      // Gözden geçirmede yalnız düzenleyebileceği (sorumlusu olduğu) maddelere ilerlenir.
      const list = candidatesFrom(e.visible || [], fromId, dir).filter(
        (n) => !e.allows || e.allows(n),
      )
      const skipped = []
      for (const cand of list) {
        const reason = skipOf(cand)
        if (reason) {
          skipped.push({ cand, reason })
          continue
        }
        const r = await openNode(cand, { announce: false })
        if (r === 'ok') {
          if (skipped.length)
            say(
              e.t('wr.note.skipped', {
                n: skipped.length,
                what: skippedSummary(skipped, skipText),
              }),
              'warn',
            )
          return true
        }
        if (r === 'locked') {
          skipped.push({ cand, reason: runtimeRef.current.get(cand.id) || { code: 'ITEM_LOCKED' } })
          continue
        }
        return false
      }
      say(
        skipped.length
          ? e.t('wr.note.endSkipped', {
              n: skipped.length,
              what: skippedSummary(skipped, skipText),
            })
          : e.t(dir > 0 ? 'wr.note.end' : 'wr.note.start'),
        skipped.length ? 'warn' : 'info',
      )
      return false
    },
    [skipOf, skipText, openNode, say],
  )

  const focusBlock = useCallback((id) => {
    setTimeout(() => {
      if (alive.current && !pausedRef.current)
        document.getElementById(`spec-node-${id}`)?.focus?.({ preventScroll: true })
    }, 0)
  }, [])

  /**
   * Blokta bu oturumda sunucuya yazılan değişiklik: sayfa tek "Geri al" kaydı tutar.
   * Az önce eklenen blok bildirilmez, onun geri alınması bloğun kaldırılmasıdır.
   */
  const reportSaved = useCallback((c, saved, { quiet = false, from, note } = {}) => {
    if (!c || c.created || undoing.current) return
    const { entity: kind, id } = entityOfNode(c.opened)
    const fromVersion = from ?? versionOfNode(c.opened)
    const toVersion = versionOfNode(saved)
    if (!id || !Number.isFinite(fromVersion) || !(toVersion > fromVersion)) return
    // Yazılıp eski hâline getirilen metin için söylenecek bir şey yoktur.
    if (
      from === undefined &&
      !Object.keys(diffOfValues(c.opened, openedValues(saved, c.opened)).fields).length
    )
      return
    envRef.current.onSaved?.({
      node: saved,
      kind,
      id,
      fromVersion,
      toVersion,
      note: note || reason.current.text || '',
      quiet,
    })
  }, [])

  /**
   * Kayıttan sonra bağları yeniden okur ve bu değişikliğin şüpheli yaptığı bağlı maddeleri söyler.
   * Blok hâlâ açıksa düzenleyicide, kapandıysa bildirimle.
   */
  const traceAfter = useCallback(
    async (node, fields) => {
      const e = envRef.current
      const id = node.requirementId || node.testCaseId
      if (!e.refreshTrace || !id || !Object.keys(fields).some((k) => !TRACE_FREE.includes(k)))
        return
      const own = trace.current
      const scope = overlay.current
      const links = await Promise.resolve(e.refreshTrace()).catch(() => null)
      if (!links || !alive.current || overlay.current !== scope) return
      const now = envRef.current
      const codes = [
        ...new Set(
          links
            .filter(
              (l) => l.isSuspect && !own.before.has(l.id) && (l.fromId === id || l.toId === id),
            )
            .map((l) => now.codeOf?.(l.fromId === id ? l.toId : l.fromId))
            .filter(Boolean),
        ),
      ]
      if (!codes.length) return
      const shownCodes = codes.slice(0, IMPACT_CODES).join(', ')
      const text = now.t('wr.impact.linked', {
        n: codes.length,
        codes:
          codes.length > IMPACT_CODES
            ? now.t('wr.impact.more', { codes: shownCodes, n: codes.length - IMPACT_CODES })
            : shownCodes,
      })
      if (own.note === text) return
      own.note = text
      if (trace.current === own && curRef.current?.nodeId === node.id) patch({ impactNote: text })
      else say(text)
    },
    [patch, say],
  )

  /** Açık kayıt olmadan kapanan blok: otomatik kaydedilen değişiklik bir kez bildirilir. */
  const reportClosed = useCallback(
    (c, options) => {
      if (!c || c.snapshot === c.opened) return
      reportSaved(c, c.snapshot, options)
      const { fields } = diffOfValues(c.opened, openedValues(c.snapshot, c.opened))
      if (Object.keys(fields).length) void traceAfter(c.snapshot, fields)
    },
    [reportSaved, traceAfter],
  )

  const closeEditor = useCallback(
    ({ release = true, focus = true, report = true } = {}) => {
      const c = curRef.current
      if (report) reportClosed(c, { quiet: Boolean(handle.current?.isDirty?.(c?.snapshot)) })
      const released = release
        ? Promise.resolve(envRef.current.lockApi.release()).then(() =>
            envRef.current.refreshLocks?.(),
          )
        : Promise.resolve()
      setCur(null)
      if (c && focus) focusBlock(c.nodeId)
      return released
    },
    [setCur, focusBlock, reportClosed],
  )

  // Seçim + kaydırma: açılan blok (yeni oluşturulan dahil) çizildikten sonra.
  useEffect(() => {
    const c = cur
    if (paused || !c?.reveal) return
    const e = envRef.current
    if (!e.byId.has(c.nodeId)) return
    // Başlık veya metin zaten görünüyorsa uzun formun alt kenarını kovalama.
    const field = document.activeElement
    const row = field?.closest('[role="treeitem"][data-node-id]')
    const view =
      !c.stationary && row?.id === 'spec-node-' + c.nodeId
        ? row.closest('[data-testid="spec-scroll"]')?.getBoundingClientRect()
        : null
    const box = view && field.getBoundingClientRect()
    const visible = box?.height > 0 && box.top >= view.top && box.bottom <= view.bottom
    if (c.stationary || visible) {
      e.select(c.nodeId, { stationary: true })
      // Yeni eklenen blok ekranın dışında açılmaz: yazmaya hazır görünür (X32).
      if (c.created) {
        const own = document.getElementById('spec-node-' + c.nodeId)
        const pane = own?.closest('[data-testid="spec-scroll"]')?.getBoundingClientRect()
        const at = own?.getBoundingClientRect()
        if (
          pane?.height > 0 &&
          (at.top < pane.top || Math.min(at.bottom, at.top + 80) > pane.bottom)
        )
          e.jumpTo(c.nodeId, 'nearest')
      }
    } else {
      e.select(c.nodeId)
      e.jumpTo(c.nodeId, 'nearest')
    }
    patch({ reveal: false })
  }, [paused, cur, env.byId, patch])

  // --- Kaydet ---------------------------------------------------------------------------------------
  const send = useCallback(async (node, kind, body) => {
    const e = envRef.current
    if (kind === 'requirement') return saveRequirement(e.projectId, node.requirementId, body)
    if (kind === 'testcase') return saveTestCase(e.projectId, node.testCaseId, body)
    return patchNode(e.projectId, e.docId, node.id, body)
  }, [])

  // Geçmiş yalnız sunucunun doğruladığı madde sürümünü görür. Düzenleyicinin
  // sürüm tahmini ve henüz kaydedilmemiş alanları bu yola girmez.
  const syncSavedItem = useCallback((node, response) => {
    const { entity, id } = entityOfNode(node)
    if (entity === 'documentNode') return false
    if (id && Number.isFinite(response?.version) && (!response.id || response.id === id))
      envRef.current.onItemSaved?.(entity, { ...response, id })
    return true
  }, [])

  const failSave = useCallback(
    (err, node) => {
      const e = envRef.current
      const code = err?.code
      const rt = runtimeReasonFromError(err)
      if (node.tadNumber && tadLinkConflict(code)) {
        patch({ tadRefresh: (curRef.current?.tadRefresh ?? 0) + 1 })
      }
      if (node.tadNumber && code === 'TAD_LINKS_STALE') {
        patch({ status: 'editing', error: tadRefreshMessage(getUiLang()) })
      } else if (code === 'VERSION_CONFLICT') {
        patch({
          status: 'editing',
          error: e.t('wr.conflict.generic'),
          conflict: {
            latest: null,
            latestVersion: err?.data?.currentVersion ?? null,
            loading: true,
          },
          versionOverride: null,
        })
        void loadConflictRef.current()
      } else if (code === 'ITEM_LOCKED' || err?.status === 423) {
        e.lockApi.markReleased()
        setRuntimeReason(node.id, { code: 'ITEM_LOCKED', holder: err?.data?.holder || null })
        patch({
          status: 'lostLock',
          error: lockLostText(e.t, err?.data?.holder),
        })
        setEditTick((n) => n + 1)
      } else if (code === 'CHANGE_NOTE_REQUIRED' && err.data?.policy === 'review') {
        // Doküman bu arada gönderildi ya da gerekçe kabul edilmedi. Yazılan durur, açık kayıt sorar.
        reason.current.asked = true
        reason.current.demanded = true
        putReason('')
        patch({ status: 'editing', error: '' })
      } else if (code === 'CHANGE_NOTE_REQUIRED') {
        patch({ status: 'editing', noteRequired: true, error: '' })
      } else if (code === 'CHANGE_REQUEST_REQUIRED') {
        patch({ status: 'editing', needsCr: true, error: '' })
      } else if (code === 'CHANGE_REQUEST_SCOPE') {
        // Seçili talep korunur; bu öğeye genişletme yalnız kullanıcının açık seçimiyle yapılır.
        patch({ status: 'editing', needsCr: true, error: e.t('wr.cr.notCovering') })
      } else if (rt) {
        // Yaşam döngüsü / onay kilidi: veri kaybolmasın diye düzenleyici açık kalır; blok gezintide atlanır.
        setRuntimeReason(node.id, rt)
        patch({
          status: 'editing',
          error: `${specErrorText(err, e.t, 'form.saveError')} ${e.t('wr.err.escToLeave')}`,
        })
        setEditTick((n) => n + 1)
      } else {
        const linkError = node.tadNumber && tadLinkError(code, e.t)
        patch({ status: 'editing', error: linkError || specErrorText(err, e.t, 'form.saveError') })
        // K2-F4: belge bu arada onaylanmış; okunan kilit bayat. Belge sessizce yeniden okunur
        // (düzenleyici ve yazılan metin açık kalır).
        if (code === 'DOCUMENT_APPROVED')
          void Promise.resolve(e.load?.({ silent: true })).catch(() => {})
      }
      // Kayıt sürerken doküman düzenlemeye kapandıysa hata yerine o söylenir.
      if (!envRef.current.ready) patch(closedDraft(e.t))
    },
    [patch, setRuntimeReason, putReason],
  )

  /** Sunucuya yalnız DEĞİŞEN alanlar gider. @returns {Promise<boolean>} başarı */
  const saveCurrent = useCallback(
    async (values) => {
      const c = curRef.current
      if (!c) return false
      const scope = overlay.current
      const node = c.snapshot
      const { kind, fields } = diffOfValues(node, values)
      const body = {
        expectedVersion: c.versionOverride ?? versionOfNode(node),
        releaseLock: true,
        ...fields,
      }
      const changeNote = values.changeNote || reason.current.text
      if (changeNote) body.changeNote = changeNote
      if ((kind === 'requirement' || kind === 'testcase') && values.cosmetic === true)
        body.cosmetic = true
      patch({ status: 'saving', error: '', conflict: null })
      let cr = c.cr || null
      let triedSession = false
      let resp
      try {
        for (;;) {
          try {
            resp = await send(node, kind, withCrBody(body, cr))
            break
          } catch (err) {
            // Oturumda seçilmiş talep varsa ilk "talep gerekli" yanıtında sessizce onunla yeniden denenir.
            if (
              err?.code === 'CHANGE_REQUEST_REQUIRED' &&
              !triedSession &&
              !cr?.changeRequestId &&
              sessionCr.current?.changeRequestId
            ) {
              triedSession = true
              // Sessizce yalnız talep KİMLİĞİ uygulanır; kapsam genişletme (extendScope) bilinçli bir eylemdir ve
              // yalnız seçildiği blok için geçerlidir.
              cr = { changeRequestId: sessionCr.current.changeRequestId, extendScope: false }
              patch({ cr })
              continue
            }
            throw err
          }
        }
      } catch (err) {
        if (!alive.current || overlay.current !== scope) return false
        if (triedSession && err?.code === 'CHANGE_REQUEST_REQUIRED') {
          // Hatırlanan talep bu öğeyi kapsamıyor: sessizce genişletilmez, kullanıcı bu blok için kendisi seçer.
          patch({ cr: null })
          failSave(err, node)
          patch({ error: envRef.current.t('wr.cr.notCovering') })
          return false
        }
        failSave(err, node)
        return false
      }
      if (!alive.current || overlay.current !== scope) return false
      envRef.current.lockApi.markReleased()
      envRef.current.refreshLocks?.()
      let written = node
      {
        const sent = versionOfNode(node)
        const base = c.versionOverride ?? sent
        const v = Number.isFinite(resp?.version)
          ? resp.version
          : Number.isFinite(base)
            ? base + 1
            : undefined
        if (Object.keys(fields).length && v !== undefined) {
          written = applyFieldsToNode(node, fields, v)
          overlay.current.set(node.id, { version: v, node: written })
        }
      }
      // "Benimkini kaydet": geri alma, üzerine yazılan güncel hâle döner.
      reportSaved(c, written, { from: c.versionOverride ?? undefined, note: changeNote })
      setSaved({ nodeId: node.id })
      clearTimeout(timers.current.saved)
      timers.current.saved = setTimeout(() => alive.current && setSaved(null), SAVED_FLASH_MS)
      setCur(null)
      const synced = syncSavedItem(node, resp)
      if (!synced) void Promise.resolve(envRef.current.load?.({ silent: true })).catch(() => {})
      if (!synced || changesTadLinks(fields))
        void Promise.resolve(envRef.current.refreshApp?.()).catch(() => {})
      else void traceAfter(node, fields)
      return true
    },
    [patch, send, failSave, setCur, syncSavedItem, reportSaved, traceAfter],
  )

  // --- Otomatik kayıt ---------------------------------------------------------------------------------
  /** Açık blok için otomatik kayıt engeli (null = kaydedilebilir). Kurallar autosave.js'te. */
  const autoReasonOf = useCallback(
    (values = {}) => {
      const e = envRef.current
      const c = curRef.current
      if (e.autosaveEnabled && c && reasonMissing()) return 'note'
      return autosaveBlockReason({
        enabled: Boolean(e.autosaveEnabled),
        cur: c,
        values,
        node: c?.snapshot || null,
        ctx: {
          ...(e.autosaveCtx || {}),
          // Oturumun gerekçesi her kayıtla gider, proje politikasının notu da odur.
          ...(reason.current.text ? { policy: 'never' } : null),
          editability: editabilityRef.current,
        },
      })
    },
    [reasonMissing],
  )

  /**
   * Otomatik kayıt: açık kayıtla AYNI uç ve gövde (kilit, `expectedVersion`, sunucu doğrulaması), ama
   * kilit BIRAKILMAZ ve düzenleyici açık kalır; kaydedilen alanlar anlık görüntüye işlenir ki sonraki
   * kayıt yeni sürüme karşı gitsin. Hata açık kayıttaki gibi blokta gösterilir (sürüm çakışması,
   * kilit kaybı, not / talep gereği); ağ hatası genel bildirimle "Çevrimdışı — kaydedilemedi" der.
   * @returns {Promise<boolean>} yazıldı mı
   */
  const autosave = useCallback(
    async (values) => {
      if (pausedRef.current) return false
      if (autoInFlight.current) {
        autoQueue.current = values
        return false
      }
      const c = curRef.current
      if (!c || busy.current) return false
      const refused = autoReasonOf(values)
      setAuto((a) =>
        a.refused === refused && a.nodeId === c.nodeId
          ? a
          : {
              ...a,
              nodeId: c.nodeId,
              refused,
              ...(a.nodeId === c.nodeId ? null : { phase: 'idle', at: null }),
            },
      )
      if (refused) {
        // Değişiklik otomatik kaydedilemiyor: blok başına BİR kez "Kaydetmek için Ctrl+S — neden".
        // Tercih kapalıyken / düzenlenebilirlik bilinmiyorken söylenmez; 'state' blokta zaten yazar.
        if (
          !['off', 'pending', 'state'].includes(refused) &&
          told.current.manual !== c.nodeId &&
          Object.keys(diffOfValues(c.snapshot, values).fields).length
        ) {
          told.current.manual = c.nodeId
          const t = envRef.current.t
          say(`${t('ep.auto.manual')} — ${t(`ep.auto.why.${refused}`)}`)
        }
        return false
      }
      const node = c.snapshot
      const { kind, fields } = diffOfValues(node, values)
      if (!Object.keys(fields).length || changesTadLinks(fields) || fields.text_id !== undefined)
        return false
      const body = {
        expectedVersion: c.versionOverride ?? versionOfNode(node),
        releaseLock: false,
        ...fields,
      }
      if (reason.current.text) body.changeNote = reason.current.text
      if ((kind === 'requirement' || kind === 'testcase') && values.cosmetic === true)
        body.cosmetic = true
      setAuto((a) => ({ ...a, phase: 'saving', nodeId: c.nodeId, refused: null }))
      const scope = overlay.current
      const run = (async () => {
        let resp
        try {
          resp = await send(node, kind, body)
        } catch (err) {
          if (!alive.current || overlay.current !== scope) return false
          if (isOfflineError(err)) {
            // Yanıt gelmedi: kayıt sunucuya ulaşmış olabilir, blok artık "hiç yazılmamış" sayılmaz.
            if (curRef.current?.nodeId === node.id) patch({ created: false })
            setAuto((a) => ({ ...a, phase: 'offline', nodeId: node.id }))
            // Kayıt hatası sessiz kalmaz: blok başına bir kez hata bildirimi (başarılı kayıt sıfırlar).
            if (told.current.offline !== node.id) {
              told.current.offline = node.id
              say(envRef.current.t('ep.auto.offline'), 'warn')
            }
            return false
          }
          setAuto((a) => ({ ...a, phase: 'idle', nodeId: node.id }))
          // Aynı blok hâlâ açıksa hata açık kayıttaki gibi yerinde gösterilir.
          if (curRef.current?.nodeId === node.id) failSave(err, node)
          return false
        }
        if (!alive.current || overlay.current !== scope) {
          // Atma kararından önce yola çıkmış kayıt: sunucuda kalan kısım sessizce kalmaz.
          if (justDiscarded()) emitNotice('spec.office.window.savedPart', 'info')
          return false
        }
        const base = c.versionOverride ?? versionOfNode(node)
        const v = Number.isFinite(resp?.version)
          ? resp.version
          : Number.isFinite(base)
            ? base + 1
            : undefined
        const next = applyFieldsToNode(node, fields, v)
        if (v !== undefined) overlay.current.set(node.id, { version: v, node: next })
        // Kayıt sürerken blok kapandıysa / değiştiyse açık düzenleyiciye dokunulmaz.
        if (curRef.current?.nodeId === node.id)
          setCur((cc) =>
            cc ? { ...cc, snapshot: next, versionOverride: null, mergePending: false } : cc,
          )
        const at = Date.now()
        if (told.current.offline === node.id) told.current.offline = null
        setAuto({ phase: 'saved', at, nodeId: node.id, refused: null })
        if (!syncSavedItem(node, resp)) {
          if (!pausedRef.current)
            void Promise.resolve(envRef.current.load?.({ silent: true })).catch(() => {})
        } else if (!trace.current.refreshed && curRef.current?.nodeId === node.id) {
          // Bağlar blok başına bir kez, ilk yazıdan sonra okunur. Kapanışta bir kez daha okunur.
          trace.current.refreshed = true
          void traceAfter(node, fields)
        }
        return true
      })()
      autoInFlight.current = run
      let ok
      try {
        ok = await run
      } finally {
        autoInFlight.current = null
      }
      const queued = autoQueue.current
      autoQueue.current = null
      if (queued && ok && !draftsHeld() && alive.current && curRef.current?.nodeId === node.id)
        return (await autosaveRef.current(queued)) || ok
      return ok
    },
    [autoReasonOf, send, failSave, setCur, patch, say, syncSavedItem, traceAfter],
  )
  const autosaveRef = useRef(autosave)
  autosaveRef.current = autosave

  /** Açık kayıt öncesi: süren otomatik kayıt biter (sürüm ve anlık görüntü güncellenir). */
  const settleAutosave = useCallback(async () => {
    autoQueue.current = null
    while (autoInFlight.current) {
      try {
        await autoInFlight.current
      } catch {
        /* hata blokta gösterildi */
      }
    }
  }, [])

  /** Açık kayıt. Sunucu gerekçeyi ilk kez burada isterse sorar ve güncel metni bir kez daha gönderir. */
  const saveAsking = useCallback(
    async (values) => {
      reason.current.demanded = false
      if (await saveCurrent(values)) return true
      const c = curRef.current
      if (!reason.current.demanded || !c || (await ensureReason()) == null) return false
      if (curRef.current?.nodeId !== c.nodeId || pausedRef.current) return false
      return saveCurrent(handle.current && !undoing.current ? handle.current.getValues() : values)
    },
    [saveCurrent, ensureReason],
  )

  const createAfter = useCallback(
    async (node, newBody) => {
      const e = envRef.current
      const sameDocument = () =>
        alive.current &&
        envRef.current.docId === e.docId &&
        envRef.current.projectId === e.projectId
      let cancelMotion
      try {
        const create = () => {
          const changeNote = reason.current.text
          const body = changeNote ? { ...newBody, changeNote } : newBody
          return createNode(e.projectId, e.docId, body, { ownNote: true })
        }
        let created
        try {
          created = await create()
        } catch (err) {
          if (err?.code !== 'CHANGE_NOTE_REQUIRED' || err.data?.policy !== 'review') throw err
          // Doküman bu arada gönderildi: gerekçe bir kez sorulur, oturumun sonraki kayıtlarıyla da gider.
          reason.current.asked = true
          putReason('')
          if ((await ensureReason()) == null) throw Object.assign(err, { cancelled: true })
          created = await create()
        }
        if (!sameDocument()) return
        cancelMotion = e.markInsertion?.(created?.id)
        const [fresh] = await Promise.all([
          e.load?.({ silent: true }),
          Promise.resolve(e.refreshApp?.()).catch(() => {}),
        ])
        if (!sameDocument() || !envRef.current.ready) return cancelMotion?.()
        const fn = fresh?.nodes?.find((x) => x.id === created?.id)
        if (!fn) {
          cancelMotion?.()
          say(e.t('wr.new.created'), 'info')
          return
        }
        const r = await openNode(fn, {
          announce: true,
          stationary: true,
          created: true,
          returnTo: node.id,
        })
        if (r === 'ok')
          say(e.t('wr.new.opened', { what: labelOfNode(fn, e.t(`spec.kind.${fn.kind}`)) }), 'info')
      } catch (err) {
        cancelMotion?.()
        if (!sameDocument() || !envRef.current.ready) return
        if (!err?.cancelled) say(specErrorText(err, e.t, 'form.saveError'), 'warn')
        // Süreklilik: yazılmakta olan bloğa dön.
        const back = envRef.current.byId.get(node.id)
        if (back) await openNode(back, { announce: false })
      }
    },
    [openNode, say, ensureReason, putReason],
  )

  /** Editör eylemi: dir = next | prev | new | stay. */
  const onAdvance = useCallback(
    async (values0, wasDirty, dir) => {
      let values = values0
      let dirty0 = wasDirty
      const inserting = dir === 'new'
      if (autoInFlight.current) {
        const start = curRef.current
        await settleAutosave()
        // Otomatik kayıt beklenirken değişen taslağı eski değerlerle kapatma.
        if (
          curRef.current?.nodeId !== start?.nodeId ||
          (handle.current && JSON.stringify(handle.current.getValues()) !== JSON.stringify(values))
        )
          return
        // Kayıt sürerken eski hâline döndürülen metin, yeni kayda göre yine değişikliktir.
        dirty0 = true
      }
      const c = curRef.current
      if (!c || pausedRef.current || c.status !== 'editing' || busy.current) return
      if (c.conflict && c.versionOverride == null) return
      if (
        reasonMissing() &&
        (inserting || (dirty0 && Object.keys(diffOfValues(c.snapshot, values).fields).length))
      ) {
        busy.current = true
        try {
          if ((await ensureReason()) == null) {
            // "Benimkini kaydet" seçimi de geri alınır: sonraki kayıt yeniden sorar.
            if (curRef.current === c && c.conflict) patch({ versionOverride: null })
            return
          }
        } finally {
          busy.current = false
        }
        // Soru açıkken düzenleyici ya da yazılan metin değişmiş olabilir: güncel hâl kaydedilir.
        if (curRef.current !== c || pausedRef.current) return
        if (handle.current && !undoing.current) values = handle.current.getValues()
      }
      const e = envRef.current
      const node = c.snapshot
      // Otomatik kayıt az önce yazdıysa kirlilik güncel anlık görüntüye göre yeniden hesaplanır.
      const fields = diffOfValues(node, values).fields
      if (missingTadReason(fields.tadLinks)) return
      const dirty = (dirty0 || inserting) && Object.keys(fields).length > 0
      busy.current = true
      setMoving(true)
      try {
        if (inserting) {
          const plan = newItemAfter(e.byId.get(node.id), e, dir)
          if (!plan.ok) {
            patch({ error: e.t(plan.reason) })
            return
          }
          const next = dirty ? applyFieldsToNode(node, fields) : node
          if (isBlankNode(next)) {
            patch({ error: e.t('wr.new.fillFirst') })
            return
          }
          if (dirty) {
            const ok = await saveAsking(values)
            if (!ok) return
          } else await closeEditor({ focus: false })
          const latest = envRef.current
          if (!alive.current || latest.docId !== e.docId || latest.projectId !== e.projectId) return
          const current = newItemAfter(latest.byId.get(node.id), latest, dir)
          if (
            !current.ok ||
            current.body.parentNodeId !== plan.body.parentNodeId ||
            current.body.afterNodeId !== plan.body.afterNodeId
          ) {
            say(latest.t(current.ok ? 'wr.new.notAllowed' : current.reason), 'warn')
            return
          }
          await createAfter(node, current.body)
          return
        }
        if (!dirty) {
          // Değişmedi: YAZMA isteği yok; yalnız kilit bırakılır ve ilerlenir.
          closeEditor({ focus: dir === 'stay' })
          if (dir === 'next' || dir === 'prev') await goFrom(node.id, dir === 'next' ? 1 : -1)
          return
        }
        const ok = await saveAsking(values)
        if (!ok) return
        if (dir === 'next' || dir === 'prev') await goFrom(node.id, dir === 'next' ? 1 : -1)
        else focusBlock(node.id)
      } finally {
        busy.current = false
        setMoving(false)
      }
    },
    [
      patch,
      saveAsking,
      closeEditor,
      createAfter,
      goFrom,
      focusBlock,
      settleAutosave,
      say,
      reasonMissing,
      ensureReason,
    ],
  )

  // --- Hata içi eylemler -------------------------------------------------------------------------------
  const reload = useCallback(async () => {
    const c = curRef.current
    if (!c) return
    const e = envRef.current
    const fresh = await e.load?.({ silent: true })
    if (!alive.current || curRef.current !== c) return
    // Geçici okuma hatası, sunucuda blok silindiği anlamına gelmez.
    if (!fresh?.nodes) {
      patch({ error: e.t('spec.view.error') })
      return
    }
    void Promise.resolve(e.refreshApp?.()).catch(() => {})
    const n = fresh?.nodes?.find((x) => x.id === c.nodeId)
    if (!n) {
      closeEditor({ report: false })
      say(e.t('wr.err.gone'), 'warn')
      return
    }
    setAuto(IDLE_AUTO)
    patch({
      snapshot: n,
      opened: n,
      created: false,
      draft: null,
      mergePending: false,
      error: '',
      conflict: null,
      versionOverride: null,
      editorKey: c.editorKey + 1,
    })
  }, [patch, closeEditor, say])

  /** Çakışmada güncel hâli ve kimin, ne zaman değiştirdiğini okur. Yazılan metne dokunmaz. */
  const loadConflict = useCallback(async () => {
    const c = curRef.current
    if (!c?.conflict) return
    if (!c.conflict.loading) patch({ conflict: { ...c.conflict, loading: true } })
    const e = envRef.current
    const { entity, id } = entityOfNode(c.snapshot)
    const [fresh, list] = await Promise.allSettled([
      e.load?.({ silent: true }),
      listItemVersions(e.projectId, entity, id, e.docId),
    ])
    const now = curRef.current
    if (!alive.current || now?.nodeId !== c.nodeId || !now.conflict) return
    const nodes = fresh.status === 'fulfilled' ? fresh.value?.nodes : null
    // Geçici okuma hatası, bloğun silindiği anlamına gelmez.
    if (!nodes) return patch({ conflict: { ...now.conflict, loading: false } })
    const n = nodes.find((x) => x.id === c.nodeId)
    if (!n)
      return patch({
        error: e.t('wr.conflict.gone'),
        conflict: { latest: null, latestVersion: null, gone: true },
      })
    const top = list.status === 'fulfilled' ? list.value?.versions?.[0] : null
    const who = !top?.changedByName ? 'generic' : top.changedBy === e.currentUserId ? 'self' : 'by'
    patch({
      error: e.t(`wr.conflict.${who}`, {
        name: top?.changedByName || '',
        time: top?.changedAt ? formatDateTime(top.changedAt) : '',
      }),
      conflict: { latest: fieldValuesOf(n), latestNode: n, latestVersion: versionOfNode(n) },
    })
  }, [patch])
  const loadConflictRef = useRef(loadConflict)
  loadConflictRef.current = loadConflict

  /** İki metni birleştirir ve düzenleyiciyi güncel sürümle yeniden kurar. Kaydetmez. */
  const keepBoth = useCallback(
    (values) => {
      const c = curRef.current
      const n = c?.conflict?.latestNode
      if (c?.status !== 'editing' || !n) return
      setAuto(IDLE_AUTO)
      patch({
        snapshot: n,
        opened: n,
        created: false,
        draft: mergeValues(initialValues(c.snapshot), initialValues(n), values),
        mergePending: true,
        editorKey: c.editorKey + 1,
        error: '',
        conflict: null,
        versionOverride: null,
      })
    },
    [patch],
  )

  const keepMine = useCallback(
    (values, dir) => {
      const c = curRef.current
      if (c?.status !== 'editing' || !c.conflict?.latest || c.conflict.latestVersion == null) return
      patch({ versionOverride: c.conflict.latestVersion })
      return onAdvance(values, true, dir || 'stay')
    },
    [patch, onAdvance],
  )

  const reacquire = useCallback(async () => {
    const c = curRef.current
    if (c?.status !== 'lostLock') return
    const e = envRef.current
    const res = await e.lockApi.acquire(lockTargetOfNode(c.snapshot))
    if (!alive.current || curRef.current !== c) return
    if (res.ok) {
      setRuntimeReason(c.nodeId, null)
      patch({ status: 'editing', error: '' })
    } else if (res.locked) {
      patch({ error: lockLostText(e.t, res.holder) })
    } else patch({ error: specErrorText(res.error, e.t) })
  }, [patch, setRuntimeReason])

  const onCrChange = useCallback(
    (v) => {
      // Oturumda yalnız talep kimliği hatırlanır; extendScope blok başınadır (sessizce yayılmaz).
      if (v?.changeRequestId)
        sessionCr.current = { changeRequestId: v.changeRequestId, extendScope: false }
      patch({ cr: v })
    },
    [patch],
  )

  const cancel = useCallback(async () => {
    const start = curRef.current
    if (!start) return
    if (start.created) {
      await settleAutosave()
      if (curRef.current?.nodeId !== start.nodeId) return
    }
    const c = curRef.current
    // `snapshot === opened`: sunucuda yalnız oluşturulduğu andaki boş hâli var.
    const unused =
      c.created &&
      c.snapshot === c.opened &&
      !c.error &&
      !c.conflict &&
      DROP_KINDS.includes(c.opened.kind)
    if (!unused) return closeEditor()
    const changeNote = reason.current.text
    await closeEditor({ focus: false, report: false }).catch(() => {})
    if (alive.current)
      await envRef.current.dropUnused?.(c.opened, { returnTo: c.returnTo, reason: changeNote })
  }, [closeEditor, settleAutosave])

  /** Bloğu düzenleyicinin açıldığı andaki hâline döndürür. Normal kayıttır, geçmişte görünür. */
  const undo = useCallback(async () => {
    const start = curRef.current
    if (!start || busy.current) return
    await settleAutosave()
    const c = curRef.current
    if (!c || c.nodeId !== start.nodeId || c.status !== 'editing' || c.conflict) return
    // Yeni bloğun önceki hâli yoktur: otomatik kaydedilmiş olsa da blok bütünüyle geri alınır.
    if (c.created && c.snapshot !== c.opened && DROP_KINDS.includes(c.opened.kind)) {
      const changeNote = reason.current.text
      busy.current = true
      try {
        await closeEditor({ focus: false, report: false }).catch(() => {})
        if (alive.current)
          await envRef.current.dropUnused?.(c.snapshot, {
            returnTo: c.returnTo,
            reason: changeNote,
            written: true,
          })
      } finally {
        busy.current = false
      }
      return
    }
    const back = openedValues(c.opened, c.snapshot)
    if (!Object.keys(diffOfValues(c.snapshot, back).fields).length) return cancel()
    undoing.current = true
    try {
      await onAdvance({ ...back, changeNote: '' }, true, 'stay')
    } finally {
      undoing.current = false
    }
  }, [settleAutosave, onAdvance, cancel, closeEditor])

  /** Son kayda göre kaydedilmemiş yazı var mı (çizim henüz yetişmemiş olabilir). */
  const draftDirty = useCallback(
    () => Boolean(handle.current?.isDirty?.(curRef.current?.snapshot)),
    [],
  )

  const lockLost = useCallback(
    (holder) => {
      const c = curRef.current
      if (!c) return
      setRuntimeReason(c.nodeId, { code: 'ITEM_LOCKED', holder: holder || null })
      patch({
        status: 'lostLock',
        error: lockLostText(envRef.current.t, holder),
      })
    },
    [patch, setRuntimeReason],
  )

  // --- Dışarıdan çağrılanlar --------------------------------------------------------------------------
  /** Bloğu aç (çift tık, Enter, "Düzenle", yeni eklenen blok). Kirli açık blok varsa önce o biter. */
  const open = useCallback(
    async (
      target,
      {
        startDiagram = false,
        stationary = false,
        tadSection = null,
        caret = null,
        created = false,
        returnTo = null,
      } = {},
    ) => {
      const e = envRef.current
      const node =
        typeof target === 'string' ? e.byId.get(target) : e.byId.get(target?.id) || target
      if (pausedRef.current || !node || busy.current || !e.ready) return false
      if (curRef.current?.nodeId === node.id) return true
      // Tıklama açık bloğun otomatik kaydını başlattı: bitmesi beklenir, sonra yeni blok açılır.
      if (autoInFlight.current) {
        while (autoInFlight.current) await autoInFlight.current.catch(() => {})
        if (!alive.current || pausedRef.current || busy.current || !envRef.current.ready)
          return false
        if (envRef.current.docId !== e.docId || curRef.current?.nodeId === node.id)
          return curRef.current?.nodeId === node.id
      }
      const c = curRef.current
      if (e.busy) {
        say(e.t('wr.note.otherBusy'), 'warn')
        return false
      }
      busy.current = true
      try {
        if (c) {
          if (draftDirty()) {
            say(e.t('wr.note.saveFirst'), 'warn')
            return false
          }
        }
        // Açılamayacak bir blok için gerekçe sorulmaz ve açık düzenleyici kapatılmaz.
        const openable = e.canEditNode(node) && !skipOf(node, { direct: true })
        if (openable && reasonMissing()) {
          if ((await ensureReason()) == null) return false
          if (pausedRef.current || !envRef.current.ready || curRef.current !== c) return false
        }
        if (c) {
          if (!openable) {
            await openNode(node, { direct: true })
            return false
          }
          setMoving(true)
          reportClosed(curRef.current)
          void e.lockApi.release()
          setCur(null)
        }
        const r = await openNode(node, {
          direct: true,
          startDiagram,
          stationary,
          tadSection,
          caret,
          created,
          returnTo,
        })
        return r === 'ok'
      } finally {
        clearReason()
        busy.current = false
        setMoving(false)
      }
    },
    [
      openNode,
      skipOf,
      say,
      setCur,
      draftDirty,
      reasonMissing,
      ensureReason,
      clearReason,
      reportClosed,
    ],
  )

  /**
   * Başka bir iş (tam alan formu, bölümü daraltma) öncesi: temiz bloğu kapatır, kirliyse reddeder.
   * @returns {false | Promise<void>} kapatıldıysa kilit bırakılınca çözülür (aynı kilit hemen istenirse
   * bırakma isteği yeni kilidi silmesin).
   */
  const releaseForOther = useCallback(() => {
    if (busy.current) return false
    if (!curRef.current) return Promise.resolve()
    if (draftDirty()) {
      say(envRef.current.t('wr.note.saveFirst'), 'warn')
      return false
    }
    return closeEditor({ focus: false })
  }, [closeEditor, draftDirty, say])

  // Görünüm kullanılamaz olunca (Tablo / Geçmiş, belge okunamıyor) açık editör ve kilit bırakılır.
  // Görünüm dururken doküman düzenlemeye kapandıysa (gönderildi, onaylandı, sahibi değişti)
  // kaydedilmemiş metin atılmaz: kullanıcı kopyalayıp kendisi kapatır.
  useEffect(() => {
    if (env.ready || !curRef.current) return
    if (!shown || !draftDirty()) {
      closeEditor({ focus: false })
      return
    }
    const e = envRef.current
    autoQueue.current = null
    void Promise.resolve(e.lockApi.release()).then(() => envRef.current.refreshLocks?.())
    if (curRef.current.status !== 'saving') patch(closedDraft(e.t))
  }, [env.ready, shown, closeEditor, draftDirty, patch])

  // Açık madde başka yerden kaldırıldı: kaydetme denenmeden söylenir. Düzenleyici kendiliğinden
  // kapanmaz, yoksa yazmayı sürdüren kullanıcının tuşları sayfa kısayollarına düşer.
  const seen = useRef(null)
  useEffect(() => {
    const c = curRef.current
    if (!c) return
    const e = envRef.current
    if (env.byId.has(c.nodeId)) {
      seen.current = c.nodeId
      if (c.conflict?.gone) patch({ error: '', conflict: null })
    } else if (seen.current === c.nodeId && env.ready && !c.conflict?.gone)
      patch({
        error: e.t('wr.conflict.gone'),
        conflict: { latest: null, latestVersion: null, gone: true },
      })
  }, [cur?.nodeId, env.byId, env.ready, patch])

  // "?" düzenleyici açıkken de kabuğun genel kısayol listesini açar (düzenleme grubu orada).

  // Son yazılan sürümün zamanı açık blokla sınırlıdır. Güncel engeller yeniden değerlendirilir.
  const autoReason = cur
    ? autoReasonOf({}) || (auto.nodeId === cur.nodeId && auto.refused === 'note' ? 'note' : null)
    : null
  const autosaveStatus = cur
    ? {
        mode: autoReason ? 'manual' : 'auto',
        reason: autoReason,
        phase: auto.nodeId === cur.nodeId ? auto.phase : 'idle',
        at: auto.nodeId === cur.nodeId ? auto.at : null,
      }
    : null

  // --- Çizim parçaları -----------------------------------------------------------------------------------
  const renderEditor = (node) => {
    if (!shown || !cur || cur.nodeId !== node.id) return null
    return (
      <WritingBlockEditor
        key={`${cur.nodeId}:${cur.editorKey}`}
        node={cur.snapshot}
        tadSection={cur.tadSection}
        opened={cur.opened}
        created={cur.created}
        draft={cur.draft}
        mergePending={cur.mergePending}
        caret={cur.editorKey === 0 ? cur.caret : null}
        startDiagram={cur.startDiagram && cur.editorKey === 0}
        canContinue={!cur.tadSection && newItemAfter(node, env).ok}
        methods={env.methods}
        projectId={env.projectId}
        documentId={env.docId}
        purposeLanguage={env.doc?.purposeLanguage}
        tadRefresh={cur.tadRefresh}
        status={cur.status}
        error={cur.error}
        conflict={cur.conflict}
        noteRequired={cur.noteRequired}
        noteByPolicy={
          !env.reasonNeeded &&
          !reason.current.text &&
          noteRequiredBy(env.autosaveCtx?.policy, env.autosaveCtx?.doc || env.doc)
        }
        needsCr={cur.needsCr}
        crValue={cur.cr}
        onCrChange={onCrChange}
        onAdvance={onAdvance}
        onCancel={cancel}
        onUndo={undo}
        onReload={reload}
        onShowDiff={loadConflict}
        onKeepMine={keepMine}
        onKeepBoth={keepBoth}
        onReacquire={env.ready ? reacquire : null}
        autosave={Boolean(env.autosaveEnabled)}
        autosaveStatus={autosaveStatus}
        onAutosave={autosave}
        sessionReason={reasonText}
        onEditReason={editReason}
        impactNote={cur.impactNote}
        registerHandle={(h) => {
          handle.current = h
        }}
      />
    )
  }

  // Artı gösterildikten sonra belge, yetki veya düzenleme durumu değişmiş olabilir.
  const quickInsert = useCallback((nodeId, where) => {
    const e = envRef.current
    if (pausedRef.current || busy.current || curRef.current || !canQuickInsert(e)) return
    const node = e.byId.get(nodeId)
    if (!quickPlacements(node, e.byId).includes(where)) return
    e.onInsert(nodeId, where, 'requirement-new')
  }, [])
  const offerInsert = !paused && !session && canQuickInsert(env)

  /** SpecBlock'a giden küçük durum: atlama nedeni, kayıt ve ekleme seçenekleri. */
  const blockState = (node) => {
    const isCur = cur?.nodeId === node.id
    const reason = !session || isCur ? null : skipOf(node)
    const quiet = reason && QUIET_SKIP_CODES.includes(reason.code)
    const skip = reason && !quiet ? { code: reason.code, text: skipText(reason) } : null
    const savedHere = saved?.nodeId === node.id
    const placements = offersQuickInsert(env) ? quickPlacements(node, env.byId) : []
    if (!skip && !savedHere && !placements.length) return null
    return {
      ...(skip ? { skip } : null),
      ...(savedHere ? { saved: true } : null),
      ...(placements.length > 0 &&
        (offerInsert ? { placements, quickInsert } : { insertRoom: true })),
    }
  }

  return {
    session,
    editingId: cur?.nodeId || null,
    open,
    ensureReason,
    clearReason,
    releaseForOther,
    lockLost,
    renderEditor,
    blockState,
    autosave,
    autosaveStatus,
  }
}
