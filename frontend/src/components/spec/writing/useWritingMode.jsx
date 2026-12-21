// ============================================================================
//  useWritingMode.jsx — Belge içindeki TEK yerinde düzenleyici: pencere açmadan, bloktan bloğa yazma.
//  Her öğe AYRI kilitlenir ve AYRI kaydedilir (sahip kararı: öğeyi aynı anda TEK kişi düzenler).
//  Bu kanca SpecDocument'in içinden çağrılır; yalnız açık blok düzenleyici taşır. Atlanma rozetleri ve
//  toplu düzenlenebilirlik yalnız düzenleyici açıkken vardır. Ayrı bir durum şeridi YOKTUR: bilgi ve
//  uyarılar (otomatik kayıt yapılamadı, çevrimdışı, "önce kaydedin") genel bildirimle (toast) söylenir;
//  kısayollar genel "?" listesindedir (shell/shortcuts.js WRITING_GROUP).
//
//    open(nodeId | node)     bloğu yerinde aç (kilit otomatik; 423 -> kim yazıyor söylenir)
//    advance (editör)        Ctrl+Enter / Ctrl+Shift+Enter / Alt+Enter / Ctrl+S: kaydet -> kilidi bırak -> ilerle
//    blok değişmediyse       sunucuya YAZMA isteği atılmaz; yalnız kilit bırakılır ve ilerlenir
//    atlanan bloklar         onay kilidi, başkasının kilidi, yaşam döngüsü kilidi / yazma rolü, izin, belge kilidi:
//                            toplu `POST /editability` (blok başına istek YOK) + kayıtta öğrenilen nedenler
//    kayıt hataları          blokta YERİNDE: 409 sürüm çakışması, 423 kilit kaybı, 400 değişiklik notu,
//                            409 değişiklik talebi (oturum boyunca hatırlanır), yaşam döngüsü kodları
// ============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useDocumentWindow } from '../../../context/DocumentWindow.jsx'
import { emitNotice } from '../../../utils/notify.js'
import { withCrBody } from '../../changes/ChangeLinkField.jsx'
import { createNode, patchNode, specErrorText } from '../../../services/specDocumentsService.js'
import { getEditability, saveRequirement, saveTestCase } from '../../../services/writingService.js'
import WritingBlockEditor from './WritingBlockEditor.jsx'
import {
  applyFieldsToNode,
  canQuickInsert,
  candidatesFrom,
  diffOfValues,
  entityOfNode,
  WRITING_KINDS,
  fieldValuesOf,
  labelOfNode,
  lockTargetOfNode,
  newItemAfter,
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

const EMPTY_MAP = new Map()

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

const isBlankNode = (node) => {
  const v = fieldValuesOf(node)
  return Object.values(v).every((x) =>
    Array.isArray(x) ? x.length === 0 : !String(x || '').trim(),
  )
}

/**
 * env: {
 *   ready, projectId, docId, doc, nodes, visible, byId,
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
  const session = Boolean(env.ready && (cur || moving))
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
  // Az önce kaydedilen blokların { version, node } anlık görüntüsü; belge yeniden yüklenince (sürüm yetişince) silinir.
  const overlay = useRef(new Map())
  const handle = useRef(null)
  const busy = useRef(false)
  const timers = useRef({})
  // Otomatik kayıt: { phase: idle | saving | saved | offline, at, nodeId, refused }.
  const [auto, setAuto] = useState({ phase: 'idle', at: null, nodeId: null, refused: null })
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
    setEditability((m) => (m.size ? EMPTY_MAP : m))
  }, [session])

  useEffect(() => {
    // Başka belgeye geçildi: çalışma-zamanı nedenleri ve oturum değişiklik talebi belgeye özgüdür.
    runtimeRef.current = EMPTY_MAP
    setRuntimeState(EMPTY_MAP)
    setCur(null)
    setMoving(false)
    setSaved(null)
    sessionCr.current = null
    overlay.current = new Map()
    setEditability(EMPTY_MAP)
    setAuto({ phase: 'idle', at: null, nodeId: null, refused: null })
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

  // --- Bloğu aç -----------------------------------------------------------------------------------
  /** @returns {Promise<'ok'|'skipped'|'locked'|'error'>} */
  const openNode = useCallback(
    async (
      node0,
      { announce = true, direct = false, startDiagram = false, stationary = false } = {},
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
      setCur({
        nodeId: node.id,
        snapshot: node,
        startDiagram,
        stationary,
        status: 'editing',
        error: '',
        conflict: null,
        noteRequired: false,
        needsCr: false,
        cr: null,
        versionOverride: null,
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

  const closeEditor = useCallback(
    ({ release = true, focus = true } = {}) => {
      const c = curRef.current
      const released = release
        ? Promise.resolve(envRef.current.lockApi.release()).then(() =>
            envRef.current.refreshLocks?.(),
          )
        : Promise.resolve()
      setCur(null)
      if (c && focus) focusBlock(c.nodeId)
      return released
    },
    [setCur, focusBlock],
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
    if (c.stationary || visible) e.select(c.nodeId, { stationary: true })
    else {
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
      if (code === 'VERSION_CONFLICT') {
        patch({
          status: 'editing',
          error: e.t('form.versionConflict'),
          conflict: { latest: null, latestVersion: err?.data?.currentVersion ?? null },
        })
      } else if (code === 'ITEM_LOCKED' || err?.status === 423) {
        e.lockApi.markReleased()
        setRuntimeReason(node.id, { code: 'ITEM_LOCKED', holder: err?.data?.holder || null })
        patch({
          status: 'lostLock',
          error: lockLostText(e.t, err?.data?.holder),
        })
        setEditTick((n) => n + 1)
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
        patch({ status: 'editing', error: specErrorText(err, e.t, 'form.saveError') })
        // K2-F4: belge bu arada onaylanmış; okunan kilit bayat. Belge sessizce yeniden okunur
        // (düzenleyici ve yazılan metin açık kalır).
        if (code === 'DOCUMENT_APPROVED')
          void Promise.resolve(e.load?.({ silent: true })).catch(() => {})
      }
    },
    [patch, setRuntimeReason],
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
      if (values.changeNote) body.changeNote = values.changeNote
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
      {
        const sent = versionOfNode(node)
        const base = c.versionOverride ?? sent
        const v = Number.isFinite(resp?.version)
          ? resp.version
          : Number.isFinite(base)
            ? base + 1
            : undefined
        if (Object.keys(fields).length && v !== undefined)
          overlay.current.set(node.id, { version: v, node: applyFieldsToNode(node, fields, v) })
      }
      setSaved({ nodeId: node.id })
      clearTimeout(timers.current.saved)
      timers.current.saved = setTimeout(() => alive.current && setSaved(null), SAVED_FLASH_MS)
      setCur(null)
      if (!syncSavedItem(node, resp)) {
        void Promise.resolve(envRef.current.load?.({ silent: true })).catch(() => {})
        void Promise.resolve(envRef.current.refreshApp?.()).catch(() => {})
      }
      return true
    },
    [patch, send, failSave, setCur, syncSavedItem],
  )

  // --- Otomatik kayıt ---------------------------------------------------------------------------------
  /** Açık blok için otomatik kayıt engeli (null = kaydedilebilir). Kurallar autosave.js'te. */
  const autoReasonOf = useCallback((values = {}) => {
    const e = envRef.current
    const c = curRef.current
    return autosaveBlockReason({
      enabled: Boolean(e.autosaveEnabled),
      cur: c,
      values,
      node: c?.snapshot || null,
      ctx: { ...(e.autosaveCtx || {}), editability: editabilityRef.current },
    })
  }, [])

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
      if (!Object.keys(fields).length) return false
      const body = {
        expectedVersion: c.versionOverride ?? versionOfNode(node),
        releaseLock: false,
        ...fields,
      }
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
          if (
            isOfflineError(err) ||
            (typeof navigator !== 'undefined' && navigator.onLine === false)
          ) {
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
        if (!alive.current || overlay.current !== scope) return false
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
          setCur((cc) => (cc ? { ...cc, snapshot: next, versionOverride: null } : cc))
        const at = Date.now()
        if (told.current.offline === node.id) told.current.offline = null
        setAuto({ phase: 'saved', at, nodeId: node.id, refused: null })
        if (!syncSavedItem(node, resp) && !pausedRef.current)
          void Promise.resolve(envRef.current.load?.({ silent: true })).catch(() => {})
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
      if (queued && ok && alive.current && curRef.current?.nodeId === node.id)
        return (await autosaveRef.current(queued)) || ok
      return ok
    },
    [autoReasonOf, send, failSave, setCur, say, syncSavedItem],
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

  const createAfter = useCallback(
    async (node, newBody) => {
      const e = envRef.current
      const sameDocument = () =>
        alive.current &&
        envRef.current.docId === e.docId &&
        envRef.current.projectId === e.projectId
      let cancelMotion
      try {
        const created = await createNode(e.projectId, e.docId, newBody)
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
        const r = await openNode(fn, { announce: true, stationary: true })
        if (r === 'ok')
          say(e.t('wr.new.opened', { what: labelOfNode(fn, e.t(`spec.kind.${fn.kind}`)) }), 'info')
      } catch (err) {
        cancelMotion?.()
        if (!sameDocument() || !envRef.current.ready) return
        say(specErrorText(err, e.t, 'form.saveError'), 'warn')
        // Süreklilik: yazılmakta olan bloğa dön.
        const back = envRef.current.byId.get(node.id)
        if (back) await openNode(back, { announce: false })
      }
    },
    [openNode, say],
  )

  /** Editör eylemi: dir = next | prev | new | stay. */
  const onAdvance = useCallback(
    async (values, dirty0, dir) => {
      const inserting = dir === 'new'
      if (autoInFlight.current) {
        const start = curRef.current
        await settleAutosave()
        // Otomatik kayıt beklenirken değişen taslağı eski değerlerle kapatma.
        if (
          inserting &&
          (curRef.current?.nodeId !== start?.nodeId ||
            JSON.stringify(handle.current?.getValues()) !== JSON.stringify(values))
        )
          return
      }
      const c = curRef.current
      if (!c || c.status === 'saving' || busy.current) return
      if (
        inserting &&
        (pausedRef.current || c.status !== 'editing' || (c.conflict && c.versionOverride == null))
      )
        return
      const e = envRef.current
      const node = c.snapshot
      // Otomatik kayıt az önce yazdıysa kirlilik güncel anlık görüntüye göre yeniden hesaplanır.
      const fields = diffOfValues(node, values).fields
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
            const ok = await saveCurrent(values)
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
        const ok = await saveCurrent(values)
        if (!ok) return
        if (dir === 'next' || dir === 'prev') await goFrom(node.id, dir === 'next' ? 1 : -1)
        else focusBlock(node.id)
      } finally {
        busy.current = false
        setMoving(false)
      }
    },
    [patch, saveCurrent, closeEditor, createAfter, goFrom, focusBlock, settleAutosave, say],
  )

  // --- Hata içi eylemler -------------------------------------------------------------------------------
  const reload = useCallback(async () => {
    const c = curRef.current
    if (!c) return
    const e = envRef.current
    const fresh = await e.load?.({ silent: true })
    void Promise.resolve(e.refreshApp?.()).catch(() => {})
    const n = fresh?.nodes?.find((x) => x.id === c.nodeId)
    if (!n) {
      closeEditor()
      say(e.t('wr.err.gone'), 'warn')
      return
    }
    patch({
      snapshot: n,
      error: '',
      conflict: null,
      versionOverride: null,
      editorKey: c.editorKey + 1,
    })
  }, [patch, closeEditor, say])

  const showDiff = useCallback(
    async (values) => {
      const c = curRef.current
      if (!c) return
      const e = envRef.current
      const fresh = await e.load?.({ silent: true })
      const n = fresh?.nodes?.find((x) => x.id === c.nodeId)
      if (!n) return
      patch({
        conflict: {
          latest: fieldValuesOf(n),
          latestVersion: versionOfNode(n),
          mineFields: diffOfValues(c.snapshot, values).fields,
        },
      })
    },
    [patch],
  )

  const keepMine = useCallback(
    (values, dir) => {
      const c = curRef.current
      if (!c?.conflict?.latest) return
      patch({ versionOverride: c.conflict.latestVersion })
      return onAdvance(values, true, dir || 'stay')
    },
    [patch, onAdvance],
  )

  const reacquire = useCallback(async () => {
    const c = curRef.current
    if (!c) return
    const e = envRef.current
    const res = await e.lockApi.acquire(lockTargetOfNode(c.snapshot))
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

  const cancel = useCallback(() => closeEditor(), [closeEditor])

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
    async (target, { startDiagram = false, stationary = false } = {}) => {
      const e = envRef.current
      const node =
        typeof target === 'string' ? e.byId.get(target) : e.byId.get(target?.id) || target
      if (pausedRef.current || !node || busy.current || !e.ready) return false
      const c = curRef.current
      if (c?.nodeId === node.id) return true
      if (e.busy) {
        say(e.t('wr.note.otherBusy'), 'warn')
        return false
      }
      busy.current = true
      try {
        if (c) {
          if (handle.current?.isDirty?.()) {
            say(e.t('wr.note.saveFirst'), 'warn')
            return false
          }
          // Açılamayacak bir blok için açık düzenleyici kapatılmaz.
          if (!e.canEditNode(node) || skipOf(node, { direct: true })) {
            await openNode(node, { direct: true })
            return false
          }
          setMoving(true)
          void e.lockApi.release()
          setCur(null)
        }
        const r = await openNode(node, { direct: true, startDiagram, stationary })
        return r === 'ok'
      } finally {
        busy.current = false
        setMoving(false)
      }
    },
    [openNode, skipOf, say, setCur],
  )

  /**
   * Başka bir iş (tam alan formu, bölümü daraltma) öncesi: temiz bloğu kapatır, kirliyse reddeder.
   * @returns {false | Promise<void>} kapatıldıysa kilit bırakılınca çözülür (aynı kilit hemen istenirse
   * bırakma isteği yeni kilidi silmesin).
   */
  const releaseForOther = useCallback(() => {
    if (busy.current) return false
    if (!curRef.current) return Promise.resolve()
    if (handle.current?.isDirty?.()) {
      say(envRef.current.t('wr.note.saveFirst'), 'warn')
      return false
    }
    return closeEditor({ focus: false })
  }, [closeEditor, say])

  // Görünüm kullanılamaz olunca (Tablo / Geçmiş, belge okunamıyor) açık editör ve kilit bırakılır.
  useEffect(() => {
    if (!env.ready && curRef.current) closeEditor({ focus: false })
  }, [env.ready, closeEditor])

  // "?" düzenleyici açıkken de kabuğun genel kısayol listesini açar (düzenleme grubu orada).

  // --- Çizim parçaları -----------------------------------------------------------------------------------
  const renderEditor = (node) => {
    if (!env.ready || !cur || cur.nodeId !== node.id) return null
    return (
      <WritingBlockEditor
        key={`${cur.nodeId}:${cur.editorKey}`}
        node={cur.snapshot}
        startDiagram={cur.startDiagram && cur.editorKey === 0}
        canContinue={newItemAfter(node, env).ok}
        methods={env.methods}
        projectId={env.projectId}
        status={cur.status}
        error={cur.error}
        conflict={cur.conflict}
        noteRequired={cur.noteRequired}
        noteByPolicy={noteRequiredBy(env.autosaveCtx?.policy, env.autosaveCtx?.doc || env.doc)}
        needsCr={cur.needsCr}
        crValue={cur.cr}
        onCrChange={onCrChange}
        onAdvance={onAdvance}
        onCancel={cancel}
        onReload={reload}
        onShowDiff={showDiff}
        onKeepMine={keepMine}
        onReacquire={reacquire}
        autosave={Boolean(env.autosaveEnabled)}
        onAutosave={autosave}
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
    const placements = offerInsert ? quickPlacements(node, env.byId) : []
    if (!skip && !savedHere && !placements.length) return null
    return {
      ...(skip ? { skip } : null),
      ...(savedHere ? { saved: true } : null),
      ...(placements.length ? { placements, quickInsert } : null),
    }
  }

  // Açık bloğun otomatik kayıt durumu (çizilmez; ayrı durum şeridi yoktur). Hata / "elle kaydedin"
  // bildirimle söylenir; bu nesne sınama ve ileride düzenleyici içi gösterim içindir.
  const autoReason = cur
    ? autoReasonOf({}) || (auto.nodeId === cur.nodeId ? auto.refused : null)
    : null
  const autosaveStatus = cur
    ? {
        mode: autoReason ? 'manual' : 'auto',
        reason: autoReason,
        phase: auto.nodeId === cur.nodeId ? auto.phase : 'idle',
        at: auto.nodeId === cur.nodeId ? auto.at : null,
      }
    : null

  return {
    session,
    editingId: cur?.nodeId || null,
    open,
    releaseForOther,
    lockLost,
    renderEditor,
    blockState,
    autosave,
    autosaveStatus,
  }
}
