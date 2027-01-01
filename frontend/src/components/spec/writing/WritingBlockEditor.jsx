// ============================================================================
//  WritingBlockEditor.jsx — Bloğun YERİNDE, okuma görünümüne yakın sade düzenleyicisi (kilit alındıktan
//  SONRA açılır). Başlık + zengin metin; planlanan yöntem, diğer alanlar ve isteğe bağlı değişiklik talebi
//  katlanmış "Ayrıntılar" altında. Değişiklik notu YALNIZ zorunluyken görünür: proje politikası notu
//  istiyorsa (noteByPolicy) kaydedilecek bir değişiklik olunca, ya da sunucu 400 CHANGE_NOTE_REQUIRED
//  dediğinde (noteRequired); politika kapalıyken formda not arayüzü yoktur (tartışma yorumlarda).
//  Kısayollar görünür metin değil, ilgili düğmenin ipucudur (title + aria-keyshortcuts).
//  Klavye (blok içinde, odak nerede olursa olsun):
//    Ctrl+Enter          kaydet, kilidi bırak, SIRADAKİ düzenlenebilir bloğu aç
//    Ctrl+Shift+Enter    kaydet, ÖNCEKİ bloğa git
//    Alt+Enter           kaydet, aynı seviyede yeni gereksinim aç
//    Ctrl+S              kaydet, kapat (ilerleme yok)
//    Esc                 bırak (kirliyse onay sorar)
//  Otomatik kayıt (`autosave` açıksa): son tuştan ~2 sn sonra ve odak bloktan çıkınca `onAutosave`
//  çağrılır; kayda izin verilip verilmeyeceğine üst bileşen (useWritingMode + autosave.js) karar verir.
//  Değişmeyen blokta onSave yine çağrılır ama `dirty=false`: üst bileşen İSTEK ATMAZ, yalnız ilerler.
//  Sunucu hataları blokta YERİNDE gösterilir (sürüm çakışması, kilit kaybı, değişiklik notu, talep).
// ============================================================================
import Mark from '../../common/Mark.jsx'
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { useInRouterContext } from 'react-router-dom'
import { useLang } from '../../../context/LanguageContext.jsx'
import ContextActions, { actionTarget } from '../../ui/ContextActions.jsx'
import { useDocumentWindow } from '../../../context/DocumentWindow.jsx'
import { Button, Input, Select } from '../../ui/index.js'
import RichTextEditor from '../../common/RichTextEditor.jsx'
import ImpactPreviewPanel from '../../impact/ImpactPreviewPanel.jsx'
import { useConfirm } from '../../../hooks/useDialogs.jsx'
import { useSafeAuth } from '../../../hooks/useSafeAuth.js'
import TextIdField from '../../common/TextIdField.jsx'
import ChangeLinkField, { NO_CR } from '../../changes/ChangeLinkField.jsx'
import { RaiseButton } from '../../changes/useChangeRequired.jsx'
import StepsEditor from '../../tests/StepsEditor.jsx'
import { attachStepFields, stepAttributes } from '../tadSteps.js'
import { placeCaretAt } from '../../review/anchor.js'
import TadSections from '../TadSections.jsx'
import { hasRichDefinition, tadPlain } from '../tadText.js'
import { missingTadReason } from '../tadRequirements.js'
import useUnsavedGuard from '../../../hooks/useUnsavedGuard.jsx'
import { draftsHeld, watchHold } from '../../../utils/unsavedChanges.js'
import { wordDiff } from '../../review/wordDiff.js'
import { plainOfHtml } from '../../../utils/richDom.js'
import {
  VERIFICATION_METHODS,
  verificationMethodLabel,
  stepsFromForm,
  stepsToForm,
} from '../../../utils/testVerification.js'
import {
  changesTadLinks,
  diffOfValues,
  entityOfNode,
  initialValues,
  openedValues,
  scrollWithin,
  versionOfNode,
} from './writingModel.js'
import PlannedMethodsField from '../PlannedMethodsField.jsx'
import { plannedMethodsLabel } from '../../../utils/plannedMethods.js'
import { AUTOSAVE_DELAY_MS, OFFLINE_RETRY_MS } from './autosave.js'
import WritingSaveStatus from './WritingSaveStatus.jsx'
import { useWritingAbbreviations } from './WritingAbbreviations.jsx'
import { insertionLabels } from './insertionLabels.js'

const FIELD_LABEL_KEYS = {
  title: 'spec.edit.title',
  heading: 'spec.edit.heading',
  description: 'spec.edit.description',
  body: 'spec.edit.body',
  plannedVerificationMethod: 'spec.method.label',
  verificationMethod: 'tbl2.f.verificationMethod',
  steps: 'tbl2.test.steps',
  preconditions: 'tv.preconditions',
  clauseNo: 'spec.edit.clauseNo',
}

// Yalnız istenen alanı, yalnız dokümanın kendi kaydırma alanında göster.
function revealField(el, focus = false) {
  if (!el) return
  if (focus) el.focus({ preventScroll: true })
  const sc = el.closest('[data-testid="spec-scroll"]')
  if (sc) scrollWithin(sc, el, 'nearest')
}

/** İçeriğin düz metin karşılığı (HTML alanları için); fark gösterimi içindir. */
const plainValue = (k, v) =>
  k === 'description' || k === 'body'
    ? plainOfHtml(v || '')
    : k === 'attributes'
      ? Object.entries(v ?? {})
          .map(([key, value]) => key + ' · ' + tadPlain(value))
          .join('\n')
      : k === 'steps'
        ? (v || []).map((s) => `${tadPlain(s.action)} → ${tadPlain(s.expected)}`).join(' | ')
        : String((k === 'preconditions' ? tadPlain(v) : v) ?? '')

/** Sürüm çakışmasında "farkı gör": sunucudaki güncel değer ↔ sizin değeriniz (kelime farkı). */
function ConflictDiff({ mine, latest, t }) {
  const { lang } = useLang()
  // Planlanan yöntem dile göre kodlarla yazılır ("T, G"); diğer alanlar düz metin.
  const plain = (k, v) =>
    k === 'plannedVerificationMethod'
      ? plannedMethodsLabel(v, lang, { short: true })
      : plainValue(k, v)
  const keys = Object.keys(mine)
  if (!keys.length) return <p className="text-xs text-ui-text-3">{t('wr.conflict.noDiff')}</p>
  return (
    <div className="space-y-2" data-testid="wr-conflict-diff">
      {keys.map((k) => {
        const d = wordDiff(plain(k, latest?.[k]), plain(k, mine[k]))
        return (
          <div key={k} className="rounded border border-ui-line bg-ui-surface px-2 py-1.5">
            <p className="text-xs font-semibold text-ui-text-2">
              {t(FIELD_LABEL_KEYS[k] || 'wr.field.other')}
            </p>
            <p className="mt-0.5 whitespace-pre-wrap text-[13px] leading-snug text-ui-text">
              {d.ops.map((o, i) =>
                o.op === 'eq' ? (
                  <span key={i}>{o.text}</span>
                ) : o.op === 'ins' ? (
                  <ins key={i} className="bg-ui-ok-bg text-ui-ok underline">
                    {o.text}
                  </ins>
                ) : (
                  <del key={i} className="bg-ui-err-bg text-ui-err">
                    {o.text}
                  </del>
                ),
              )}
            </p>
          </div>
        )
      })}
      <p className="text-xs text-ui-text-3">{t('wr.conflict.legend')}</p>
    </div>
  )
}

export default function WritingBlockEditor({
  node,
  opened = null, // düzenleyicinin açıldığı andaki düğüm ("Değişikliği geri al")
  created = false, // az önce eklenen blok: hazır başlık metni seçili gelir
  draft = null, // "İkisini de tut" ile birleşen değerler
  mergePending = false,
  caret = null, // çift tıklanan sözcüğün çapası (review/anchor.js)
  startDiagram = false,
  tadSection = null,
  methods = [],
  projectId = null,
  documentId,
  purposeLanguage,
  tadRefresh,
  status = 'editing', // editing | saving | lostLock
  error = '',
  conflict = null, // { latest, latestVersion, loading, gone }
  noteRequired = false,
  // Proje politikası bu belgede notu zorunlu kılıyor (useNotePolicy + noteRequiredBy).
  noteByPolicy = false,
  needsCr = false,
  crValue = null,
  onCrChange,
  canContinue = true,
  onAdvance, // (values, dirty, dir) dir: next | prev | new | stay
  onCancel,
  onUndo,
  onReload,
  onShowDiff,
  onKeepMine,
  onKeepBoth,
  onReacquire,
  onDirtyChange,
  registerHandle,
  autosave = false,
  autosaveStatus,
  onAutosave,
  sessionReason = '', // oturumun her kayda yazılan gerekçesi
  onEditReason,
  impactNote = '', // kayıttan sonra etkilenen bağlı maddeler
}) {
  const { t, lang } = useLang()
  const copy = insertionLabels(lang)
  const { can } = useSafeAuth()
  const { paused, hostRef } = useDocumentWindow()
  const inRouter = useInRouterContext()
  const k = node.kind
  const base = useMemo(() => initialValues(node), [node])
  const [v, setV] = useState(() => ({ ...base, ...draft }))
  const [originalRows] = useState(() =>
    attachStepFields(
      stepsToForm(node.testCase?.steps),
      node.tadNumber && node.testCase?.attributes,
    ),
  )
  const [stepRows, setStepRows] = useState(() =>
    draft?.steps
      ? attachStepFields(stepsToForm(draft.steps), node.tadNumber && draft.tad)
      : originalRows,
  )
  const [tadUploads, setTadUploads] = useState(0)
  const richTest = Boolean(node.tadNumber || hasRichDefinition(node.testCase))
  const tadBlocked =
    tadUploads > 0 ||
    (tadSection && tadSection !== 'preconditions'
      ? v.tad?.[tadSection]?.length > 20000
      : richTest && v.preconditions?.length > 10000)
  const [note, setNote] = useState('')
  const [cosmetic, setCosmetic] = useState(false)
  const canCosmetic =
    (k === 'requirement' || k === 'testItem') && Boolean(can('manage_change_requests'))
  const [detailsOpen, setDetailsOpen] = useState(Boolean(node.tadNumber))
  const wrapRef = useRef(null)
  const noteRef = useRef(null)
  const lastDir = useRef('next')
  const detailsId = useId()

  // A different section must never normalize, validate or replace an untouched step list.
  const editSteps = k === 'testItem' && (!node.tadNumber || tadSection === 'tad_procedure')
  const stepsOut = editSteps ? stepsFromForm(stepRows) : { steps: v.steps, error: null }
  const values = useMemo(
    () => ({
      ...v,
      tad: editSteps ? stepAttributes(v.tad, stepRows, originalRows) : v.tad,
      steps: stepsOut.steps,
      cosmetic: canCosmetic && cosmetic,
    }),
    [v, stepRows, originalRows, stepsOut.steps, editSteps, canCosmetic, cosmetic],
  )
  const { fields } = diffOfValues(node, values)
  const { tadLinks, ...contentFields } = fields
  const dirty = Object.keys(fields).length > 0
  useWritingAbbreviations(node, v, dirty)
  // Birleşen metin, kullanıcı bir şey değiştirene ya da kaydedene kadar kendiliğinden yazılmaz.
  const mergedKey = mergePending ? JSON.stringify(values) : ''
  const firstMerged = useRef(mergedKey)
  const holdMerged = mergePending && mergedKey === firstMerged.current
  // Etki sorusu açılıştan bu yana yapılan her şeyi sayar: otomatik kaydedilen kısım da değişikliktir.
  const sinceOpen = useMemo(() => {
    const { tadLinks: _links, ...rest } = diffOfValues(opened || node, values).fields
    return rest
  }, [opened, node, values])
  const openedDiffers =
    Object.keys(diffOfValues(node, openedValues(opened, node)).fields).length > 0
  const needsReason = missingTadReason(tadLinks)
  const explicitSave = changesTadLinks(fields) || fields.text_id !== undefined
  const valuesRef = useRef(values)
  valuesRef.current = values
  const dirtyRef = useRef(dirty)
  dirtyRef.current = dirty
  // Yarım kalan test adımı kaydedilecek bir alan değildir ama yazılmış metindir: sorulmadan atılmaz.
  const partial =
    tadUploads > 0 ||
    (Boolean(stepsOut.error) && stepRows.some((row) => row.action?.trim() || row.expected?.trim()))
  const unsaved = dirty || partial
  const nodeRef = useRef(node)
  nodeRef.current = node
  const partialRef = useRef(partial)
  partialRef.current = partial
  const noteValRef = useRef('')
  noteValRef.current = note.trim()
  // Not alanı yalnız zorunluyken görünür: sunucu istediğinde hemen; politika istiyorsa kaydetme anında
  // (değişiklik varken kaydet denenince açılır ve odak alır).
  const [askNote, setAskNote] = useState(false)
  const noteShort = dirty && note.trim().length < 3
  const showNote = noteRequired || (noteByPolicy && dirty && askNote)
  const noteMissingRef = useRef(false)
  noteMissingRef.current = (noteRequired || noteByPolicy) && noteShort

  const { ask: askLeave, dialog: leaveDialog } = useConfirm()
  const autoSaving = autosaveStatus?.phase === 'saving'
  const saved = !unsaved && !error && autosaveStatus?.phase === 'saved' && autosaveStatus.at != null
  const beforeFullNavigate = useCallback(() => {
    if (status === 'saving' || autoSaving) return false
    if (!unsaved) return true
    return askLeave({
      title: t('unsaved.title'),
      message: t('unsaved.leaveMessage'),
      confirmLabel: t('unsaved.discard'),
      cancelLabel: t('unsaved.keep'),
    })
  }, [status, autoSaving, unsaved, askLeave, t])

  const { requestClose: guardedClose, dialog } = useUnsavedGuard({
    open: true,
    dirty: unsaved,
    onClose: onCancel,
  })
  const requestClose = useCallback(() => {
    if (!autoSaving && status !== 'saving') guardedClose()
  }, [autoSaving, status, guardedClose])

  useEffect(() => {
    onDirtyChange?.(unsaved)
  }, [unsaved, onDirtyChange])

  const currentValues = useCallback(
    () => ({ ...valuesRef.current, changeNote: noteValRef.current }),
    [],
  )

  // Üst bileşen için eylemler (mod kapatma, ?, vb.).
  const submit = useCallback(
    (dir) => {
      if (paused || status !== 'editing' || conflict) return
      if (stepsOut.error || needsReason || tadBlocked) return
      // Boş başlık kaydedilmez.
      if (dirtyRef.current && k === 'heading' && !valuesRef.current.heading.trim()) return
      lastDir.current = dir
      // Zorunlu not yazılmadan kaydedilmez: alan açılır, odak not alanına.
      if (noteMissingRef.current) {
        setAskNote(true)
        revealField(noteRef.current, true)
        return
      }
      onAdvance?.(currentValues(), dirtyRef.current, dir)
    },
    [
      paused,
      onAdvance,
      status,
      conflict,
      stepsOut.error,
      needsReason,
      tadBlocked,
      currentValues,
      k,
    ],
  )
  useEffect(() => {
    registerHandle?.({
      isDirty: (savedNode) =>
        partialRef.current ||
        Object.keys(diffOfValues(savedNode || nodeRef.current, valuesRef.current).fields).length >
          0,
      getValues: currentValues,
      requestClose,
      lastDir: () => lastDir.current,
    })
    return () => registerHandle?.(null)
  }, [registerHandle, requestClose, currentValues])

  // --- Otomatik kayıt: son değişiklikten AUTOSAVE_DELAY_MS sonra (değer değiştikçe yeniden kurulur) ---
  const dirtyKey = dirty && !explicitSave ? JSON.stringify(fields) : ''
  const held = useSyncExternalStore(watchHold, draftsHeld)
  const autoRef = useRef(onAutosave)
  const autoTimer = useRef(null)
  const autoReady =
    !paused &&
    !held &&
    // Do not write a pending draft while the user is deciding whether to discard it.
    !dialog.props.open &&
    !leaveDialog.props.open &&
    !explicitSave &&
    !tadBlocked &&
    !holdMerged &&
    autosave &&
    !error &&
    !conflict &&
    autosaveStatus?.reason !== 'pending' &&
    !(Boolean(stepsOut.error) || (k === 'heading' && !v.heading.trim())) &&
    status === 'editing'
  autoRef.current = autoReady ? onAutosave : null
  const flushAuto = useCallback(() => {
    clearTimeout(autoTimer.current)
    if (!dirtyRef.current || draftsHeld()) return
    autoRef.current?.(currentValues())
  }, [currentValues])
  useEffect(() => {
    if (!autoReady || !dirtyKey) return undefined
    autoTimer.current = setTimeout(flushAuto, AUTOSAVE_DELAY_MS)
    return () => clearTimeout(autoTimer.current)
  }, [autoReady, dirtyKey, flushAuto])
  // Bağlantı koptuysa yazılan metin tuşa basılmasını beklemeden yeniden denenir.
  const offline = autosaveStatus?.phase === 'offline'
  useEffect(() => {
    if (!autoReady || !offline) return undefined
    const id = setTimeout(flushAuto, OFFLINE_RETRY_MS)
    return () => clearTimeout(id)
  }, [autoReady, offline, flushAuto])
  // Sekme gizlenirken / sayfa kapanırken bekleyen değişiklik hemen denenir (en iyi çaba).
  useEffect(() => {
    if (!autoReady) return undefined
    const onHide = () => {
      if (document.visibilityState === 'hidden') flushAuto()
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', flushAuto)
    window.addEventListener('online', flushAuto)
    return () => {
      window.removeEventListener('online', flushAuto)
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', flushAuto)
    }
  }, [autoReady, flushAuto])
  // Başlıktaki odak almayan düğmelerde blur.relatedTarget boş olabilir.
  const windowAction = useRef(false)
  useEffect(() => {
    if (!autoReady || !dirty) return
    const host = hostRef?.current || document
    const down = (e) => {
      windowAction.current = Boolean(
        e.target.closest?.(
          '[data-window-action],[data-testid="wr-cancel"],[data-testid="wr-undo"]',
        ),
      )
    }
    const reset = () => {
      windowAction.current = false
    }
    host.addEventListener('pointerdown', down, true)
    document.addEventListener('pointerup', reset, true)
    document.addEventListener('pointercancel', reset, true)
    return () => {
      reset()
      host.removeEventListener('pointerdown', down, true)
      document.removeEventListener('pointerup', reset, true)
      document.removeEventListener('pointercancel', reset, true)
    }
  }, [autoReady, dirty, hostRef])
  const onBlurCapture = (e) => {
    if (!autoReady || windowAction.current) return
    const to = e.relatedTarget
    // Blok içinde dolaşma ya da bloğun açtığı menü / pencere kayıt tetiklemez.
    if (
      to?.closest?.('[data-window-action],[role="menu"],[role="dialog"]') ||
      (to?.nodeType && wrapRef.current?.contains(to))
    )
      return
    flushAuto()
  }

  // Açılışta odak: başlıklı türlerde başlık, metin türlerinde gövde.
  const focusBody = () => {
    const el = wrapRef.current?.querySelector('[contenteditable="true"]')
    if (!el) return
    el.focus({ preventScroll: true })
    try {
      const sel = window.getSelection?.()
      if (sel) {
        const r = document.createRange()
        r.selectNodeContents(el)
        r.collapse(false)
        sel.removeAllRanges()
        sel.addRange(r)
      }
    } catch {
      /* seçim API'si yok */
    }
  }
  const focusedOnce = useRef(false)
  useEffect(() => {
    if (paused || focusedOnce.current) return
    focusedOnce.current = true
    if (['description', 'body'].includes(caret?.field)) {
      const body = wrapRef.current?.querySelector('[contenteditable="true"]')
      body?.focus({ preventScroll: true })
      if (!body || !placeCaretAt(body, caret)) focusBody()
      return
    }
    const first = wrapRef.current?.querySelector('input[data-wr-first],textarea[data-wr-first]')
    if (first) {
      first.focus({ preventScroll: true })
      if (created && k === 'heading' && first.value === t('spec.heading.new')) first.select()
    } else focusBody()
    // yalnız ilk açılışta
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paused])

  // Open once after the locked editor has mounted, using its normal upload and undo path.
  const diagramOpened = useRef(false)
  useEffect(() => {
    if (!startDiagram || paused || k !== 'text' || status !== 'editing' || diagramOpened.current)
      return
    const frame = requestAnimationFrame(() => {
      diagramOpened.current = true
      wrapRef.current?.querySelector('[data-testid="rte-diagram"]')?.click()
    })
    return () => cancelAnimationFrame(frame)
  }, [paused, startDiagram, k, status])

  // Seçenekler sonradan yüklenince okurun yerini tekrar değiştirme.
  useEffect(() => {
    if (paused) return
    if (error) revealField(wrapRef.current?.querySelector('[data-testid="wr-error"]'))
    else if (showNote && (noteMissingRef.current || (noteRequired && !needsCr)))
      revealField(noteRef.current, true)
    else if (needsCr) revealField(wrapRef.current?.querySelector('[data-testid="wr-cr-row"]'))
  }, [paused, error, needsCr, showNote, noteRequired])

  const onKeyDown = (e) => {
    if (paused || status === 'saving') return
    if (!e.currentTarget.contains(e.target)) return // portal (iletişim kutusu) olayları
    if (e.nativeEvent?.isComposing) return
    const mod = e.ctrlKey || e.metaKey
    if (e.key === 'Enter' && mod) {
      e.preventDefault()
      e.stopPropagation()
      submit(tadSection ? 'stay' : e.shiftKey ? 'prev' : 'next')
    } else if (e.key === 'Enter' && e.altKey && !mod) {
      e.preventDefault()
      e.stopPropagation()
      if (!e.repeat && !tadSection) submit('new')
    } else if (mod && (e.key === 's' || e.key === 'S')) {
      e.preventDefault()
      e.stopPropagation()
      submit('stay')
    } else if (e.key === 'Escape') {
      // Zengin metin açılır pencereleri (tablo ekle vb.) kendi Esc'ini yönetir.
      if (e.target.closest?.('[role="dialog"]')) return
      e.preventDefault()
      e.stopPropagation()
      requestClose()
    }
  }
  const onTitleKey = (e) => {
    // Başlıktan metne: araç çubuğu arada durmaz. Gövdeden Shift+Tab araç çubuğuna gider.
    if (
      e.key === 'Tab' &&
      k !== 'heading' &&
      !e.shiftKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      !e.nativeEvent?.isComposing
    ) {
      if (!wrapRef.current?.querySelector('[contenteditable="true"]')) return
      e.preventDefault()
      focusBody()
      return
    }
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.nativeEvent?.isComposing) {
      e.preventDefault()
      focusBody()
    }
  }
  const set = (key) => (e) => setV((s) => ({ ...s, [key]: e.target.value }))
  const setHtml = (key) => (html) => setV((s) => ({ ...s, [key]: html }))

  const ent = entityOfNode(node)
  const r = node.requirement
  const tc = node.testCase
  const hasDetails = k === 'requirement' || k === 'testItem' || k === 'clause'
  const busy = status === 'saving'
  const selectionTools = status === 'editing' && !conflict
  const emptyHeading = dirty && k === 'heading' && !v.heading.trim()
  const blocked = tadBlocked || needsReason || Boolean(stepsOut.error) || emptyHeading
  const saveBlocked = status !== 'editing' || Boolean(conflict) || blocked
  // Otomatik kayıt yazarken "İptal / Kaydet" yerine "Bitti" ve geri alma durur.
  const live =
    autosave &&
    autosaveStatus?.mode === 'auto' &&
    !explicitSave &&
    status === 'editing' &&
    !conflict &&
    !error
  const requestUndo = async () => {
    const ok = await askLeave({
      title: t('wr.undo'),
      message: t(created ? 'wr.undo.askNew' : 'wr.undo.ask'),
      confirmLabel: t('wr.undo'),
      cancelLabel: t('unsaved.keep'),
    })
    if (ok) onUndo?.()
  }
  // Yarım adım kaydı engellerken ilgili alan katlı kalmaz.
  const showDetails = Boolean(tadSection) || detailsOpen || Boolean(stepsOut.error) || needsReason
  // Altta açılan düzenleyicinin "Bitti" satırı görünür kalır. Ekrana sığmayanda baş taraf kalır.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const box = wrapRef.current
      if (box && box.offsetHeight < window.innerHeight * 0.75)
        box.scrollIntoView?.({ block: 'nearest' })
    })
    return () => cancelAnimationFrame(frame)
  }, [])
  const definitionFrame = useRef(null)
  useEffect(
    () => () => {
      if (definitionFrame.current !== null) cancelAnimationFrame(definitionFrame.current)
      definitionFrame.current = null
    },
    [paused],
  )
  function focusDefinition(part) {
    if (paused || busy) return
    setDetailsOpen(true)
    if (definitionFrame.current !== null) cancelAnimationFrame(definitionFrame.current)
    definitionFrame.current = requestAnimationFrame(() => {
      definitionFrame.current = null
      const field = wrapRef.current?.querySelector('[data-definition="' + part + '"]')
      if (!field || field.closest('[inert],[hidden]')) return
      const input = field.querySelector(
        'input:not(:disabled),select:not(:disabled),textarea:not(:disabled)',
      )
      revealField(input || field.querySelector('button:not(:disabled)'), true)
    })
  }

  return (
    <div
      ref={wrapRef}
      onKeyDown={onKeyDown}
      onBlur={onBlurCapture}
      className="writing-block-editor scroll-mb-3 space-y-2"
      data-testid="writing-editor"
      inert={busy ? '' : undefined}
      data-unsaved-draft={unsaved ? 'true' : undefined}
      data-kind={k}
      data-status={status}
    >
      {!tadSection && (
        <>
          {k === 'heading' && (
            <Input
              data-wr-first
              value={v.heading}
              onChange={set('heading')}
              onKeyDown={onTitleKey}
              maxLength={500}
              aria-label={t('spec.edit.heading')}
              aria-invalid={emptyHeading || undefined}
              data-testid="wr-heading"
            />
          )}
          {emptyHeading && (
            <p role="alert" className="text-xs text-ui-err" data-testid="wr-heading-empty">
              {t('spec.err.headingEmpty')}
            </p>
          )}
          <TextIdField
            original={node.requirement?.text_id || tc?.text_id}
            value={v.text_id}
            onChange={set('text_id')}
          />
          {node.tadNumber && tc?.text_id && /(?:^|-)T\d+$/i.test(tc.text_id) && (
            <p role="status" className="text-xs text-ui-warn">
              {tc.text_id} · {t('spec.s.legacyIdOutsideTheTadSeries')}
            </p>
          )}
          {node.attributes?.tadSourceId && node.tadNumber && (
            <p className="text-xs text-ui-text-2">
              {t('spec.s.sourceId')} · {node.attributes.tadSourceId}
            </p>
          )}
          {(k === 'requirement' || k === 'testItem') && (
            <div className={node.tadNumber ? 'flex items-center gap-3' : 'contents'}>
              {node.tadNumber && (
                <span className="font-bold tabular-nums text-ui-text-2">{node.tadNumber}</span>
              )}
              <Input
                data-wr-first
                value={v.title}
                onChange={set('title')}
                onKeyDown={onTitleKey}
                maxLength={500}
                placeholder={t('form.titleLabel')}
                aria-label={t('form.titleLabel')}
                data-testid="wr-title"
              />
            </div>
          )}
          {(k === 'text' || k === 'clause') && (
            <RichTextEditor
              selectionTools={selectionTools}
              value={v.body}
              onChange={setHtml('body')}
              minHeight={60}
              ariaLabel={t('spec.edit.body')}
            />
          )}
          {k === 'requirement' && (
            <RichTextEditor
              selectionTools={selectionTools}
              value={v.description}
              onChange={setHtml('description')}
              minHeight={70}
              ariaLabel={t('spec.edit.description')}
              quality={{ itemType: r?.type, entityType: 'requirement', entityId: r?.id }}
              itemClearance={r?.clearanceLevel}
            />
          )}
          {k === 'testItem' && (
            <RichTextEditor
              selectionTools={selectionTools}
              value={v.description}
              onChange={setHtml('description')}
              minHeight={node.tadNumber ? 120 : 60}
              onUploadDelta={richTest ? setTadUploads : undefined}
              ariaLabel={t('spec.edit.description')}
              quality={{ itemType: tc?.type, entityType: 'testcase', entityId: tc?.id }}
              itemClearance={tc?.clearanceLevel}
            />
          )}
        </>
      )}
      {hasDetails && (
        <div>
          {!node.tadNumber && (
            <div {...actionTarget} className="flex items-center gap-1">
              <button
                type="button"
                data-context-delegate=""
                className="ui-focus inline-flex items-center gap-1 rounded text-xs font-semibold text-ui-accent-soft-fg hover:underline"
                aria-expanded={showDetails}
                aria-controls={detailsId}
                onClick={() => setDetailsOpen((o) => !o)}
                data-testid="wr-details-toggle"
              >
                <span aria-hidden="true">
                  <Mark>{showDetails ? '▾' : '▸'}</Mark>
                </span>
                {t('wr.details')}
              </button>
              {!busy && !paused && k !== 'clause' && (
                <ContextActions
                  label={[node.requirement?.text_id || tc?.text_id, t('wr.details')]
                    .filter(Boolean)
                    .join(' · ')}
                  className="h-6 w-6"
                  items={[
                    (k === 'testItem' || methods?.length > 0) && {
                      key: 'method',
                      label: t('spec.s.editVerificationMethod'),
                      onSelect: () => focusDefinition('method'),
                    },
                    k === 'testItem' && {
                      key: 'steps',
                      label: t('spec.s.goToSteps'),
                      onSelect: () => focusDefinition('steps'),
                    },
                    {
                      key: 'title',
                      label: t('spec.s.goToTitleLabel'),
                      onSelect: () =>
                        revealField(wrapRef.current?.querySelector('[data-wr-first]'), true),
                    },
                  ]}
                />
              )}
            </div>
          )}
          <div
            id={detailsId}
            hidden={!showDetails}
            className="mt-1.5 space-y-2"
            data-testid="wr-details"
          >
            {k === 'requirement' && (
              <div
                data-definition="method"
                className="flex flex-wrap items-center gap-2 text-xs font-semibold text-ui-text-2"
              >
                <span>{t('spec.method.label')}</span>
                <PlannedMethodsField
                  value={v.method}
                  onChange={(next) => setV((s) => ({ ...s, method: next }))}
                  methods={methods}
                  testId="wr-method"
                />
              </div>
            )}
            {k === 'testItem' && (tadSection || !node.tadNumber) && (
              <>
                {editSteps && (
                  <label
                    data-definition="method"
                    className="flex items-center gap-2 text-xs font-semibold text-ui-text-2"
                  >
                    {t('tbl2.f.verificationMethod')}
                    <Select
                      value={v.testMethod}
                      onChange={set('testMethod')}
                      className="!w-auto min-w-[160px]"
                      data-testid="wr-test-method"
                    >
                      {VERIFICATION_METHODS.map((m) => (
                        <option key={m} value={m}>
                          {verificationMethodLabel(m, t)}
                        </option>
                      ))}
                    </Select>
                  </label>
                )}
                <TadSections
                  number={node.tadNumber}
                  rich={richTest}
                  onlyKey={tadSection}
                  language={purposeLanguage}
                  attributes={values.tad}
                  stepRows={stepRows}
                  savedAttributes={tc?.attributes}
                  preconditions={v.preconditions}
                  itemClearance={tc?.clearanceLevel}
                  onUploadDelta={setTadUploads}
                  projectId={projectId}
                  documentId={documentId || node.documentId}
                  testCaseId={node.testCaseId || tc?.id}
                  testType={tc?.type}
                  testVersion={tc?.version}
                  tadLinks={tadLinks}
                  tadRefresh={tadRefresh}
                  onTadLinksChange={(next) => setV((s) => ({ ...s, tadLinks: next }))}
                  onChange={(key, value) =>
                    setV((s) =>
                      key === 'preconditions'
                        ? { ...s, preconditions: value }
                        : { ...s, tad: { ...s.tad, [key]: value } },
                    )
                  }
                >
                  <div data-definition="steps">
                    <span className="mb-1 block text-xs font-semibold text-ui-text-2">
                      {t('tbl2.test.steps')}
                    </span>
                    <StepsEditor
                      rich={richTest}
                      itemClearance={tc?.clearanceLevel}
                      onUploadDelta={setTadUploads}
                      projectId={projectId}
                      entityId={tc?.id}
                      rows={stepRows}
                      onChange={setStepRows}
                    />
                    {stepsOut.error && (
                      <p role="alert" className="mt-1 text-xs text-ui-err">
                        {t(stepsOut.error.key, { n: stepsOut.error.n })}
                      </p>
                    )}
                  </div>
                </TadSections>
              </>
            )}
            {k === 'clause' && (
              <label className="flex items-center gap-2 text-xs font-semibold text-ui-text-2">
                {t('spec.edit.clauseNo')}
                <Input
                  value={v.clauseNo}
                  onChange={set('clauseNo')}
                  maxLength={60}
                  className="max-w-[200px] font-mono"
                  data-testid="wr-clause-no"
                />
              </label>
            )}
            {showDetails &&
              !needsCr &&
              (k === 'requirement' || k === 'testItem') &&
              projectId &&
              ent?.id && (
                <ChangeLinkField
                  projectId={projectId}
                  entityType={ent.entity}
                  entityId={ent.id}
                  value={crValue || NO_CR}
                  onChange={onCrChange}
                />
              )}
          </div>
        </div>
      )}

      {showNote && (
        <label
          className="flex flex-wrap items-center gap-2"
          data-testid="wr-note-row"
          data-wr-attn
          title={t('wr.note.hint')}
        >
          <span className="shrink-0 text-xs font-semibold text-ui-text-2">
            {t('p6.note.labelRequired')}
          </span>
          <Input
            ref={noteRef}
            className="min-w-[12rem] flex-1"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
                e.preventDefault()
                if (note.trim().length >= 3) submit(lastDir.current)
              }
            }}
            maxLength={500}
            placeholder={t('note.placeholder')}
            aria-required="true"
            data-testid="wr-note"
          />
        </label>
      )}

      {needsCr && projectId && ent?.id && (
        <div
          data-testid="wr-cr-row"
          data-wr-attn
          className="rounded-md border border-ui-warn/40 bg-ui-warn-bg/40 p-2"
        >
          <p className="mb-1.5 text-xs text-ui-text">{t('wr.cr.needed')}</p>
          <ChangeLinkField
            required
            projectId={projectId}
            entityType={ent.entity}
            entityId={ent.id}
            value={crValue || NO_CR}
            onChange={onCrChange}
          />
          {inRouter && (
            <div className="mt-2">
              <RaiseButton
                projectId={projectId}
                entityType={ent.entity}
                entityId={ent.id}
                onGo={beforeFullNavigate}
              />
            </div>
          )}
        </div>
      )}

      {error && (
        <div
          data-wr-attn
          role="alert"
          data-testid="wr-error"
          className="rounded-md border border-ui-err/40 bg-ui-err-bg px-3 py-2 text-xs text-ui-err"
        >
          <span aria-hidden="true">⚠ </span>
          {error}
          <div className="mt-1.5 flex flex-col items-start gap-1.5">
            {status === 'lostLock' && onReacquire && (
              <Button size="sm" onClick={onReacquire} data-testid="wr-reacquire">
                {t('wr.lock.reacquire')}
              </Button>
            )}
            {conflict && !conflict.latest && !conflict.gone && onShowDiff && (
              <Button
                size="sm"
                onClick={onShowDiff}
                loading={Boolean(conflict.loading)}
                disabled={Boolean(conflict.loading)}
                data-testid="wr-show-diff"
              >
                {t('wr.conflict.showDiff')}
              </Button>
            )}
            {conflict?.latest && onKeepBoth && (
              <Button
                size="sm"
                variant="primary"
                disabled={status !== 'editing' || blocked}
                onClick={() => onKeepBoth(currentValues())}
                data-testid="wr-keep-both"
              >
                {t('wr.conflict.keepBoth')}
              </Button>
            )}
            {conflict?.latest && onKeepMine && (
              <Button
                size="sm"
                disabled={status !== 'editing' || conflict.latestVersion == null || blocked}
                onClick={() => onKeepMine(currentValues(), 'stay')}
                data-testid="wr-keep-mine"
              >
                {t('wr.conflict.keepMine')}
              </Button>
            )}
            {conflict?.latest && onReload && (
              <Button size="sm" onClick={onReload} data-testid="wr-reload">
                {t('wr.conflict.reload')}
              </Button>
            )}
          </div>
          {conflict?.latest && (
            <div className="mt-2 text-ui-text">
              <ConflictDiff mine={contentFields} latest={conflict.latest} t={t} />
            </div>
          )}
        </div>
      )}

      {mergePending && !conflict && (
        <p role="status" className="text-xs text-ui-text-2" data-testid="wr-merged">
          {t('wr.conflict.merged')}
        </p>
      )}

      {impactNote && (
        <p role="status" className="text-xs text-ui-text-2" data-testid="wr-impact-note">
          {impactNote}
        </p>
      )}

      {sessionReason && (
        <div
          className="flex flex-wrap items-baseline gap-x-2 text-xs text-ui-text-2"
          data-testid="wr-reason"
        >
          <span className="min-w-0 break-words">
            <span className="font-semibold">{t('wr.reason.label')}:</span> {sessionReason}
          </span>
          {onEditReason && (
            <button
              type="button"
              className="ui-focus rounded font-semibold text-ui-accent-soft-fg hover:underline disabled:opacity-60"
              onClick={onEditReason}
              disabled={paused || status !== 'editing'}
              data-testid="wr-reason-edit"
            >
              {t('wr.reason.edit')}
            </button>
          )}
        </div>
      )}

      <div className="flex min-h-7 flex-wrap items-center gap-x-1 gap-y-1 text-xs text-ui-text-3">
        {projectId && ent?.id && (
          <ImpactPreviewPanel
            inline
            projectId={projectId}
            entityType={ent.entity}
            entityId={ent.id}
            getChanges={() => sinceOpen}
            sinceVersion={versionOfNode(opened || node)}
            cosmetic={canCosmetic && cosmetic}
            onCosmetic={setCosmetic}
            canCosmetic={canCosmetic}
            beforeNavigate={beforeFullNavigate}
          />
        )}
        {busy ? (
          <span
            role="status"
            data-testid="wr-saving"
            className="inline-flex items-center gap-1.5 font-semibold text-ui-text-2"
          >
            <span
              aria-hidden="true"
              className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none"
            />
            {t('wr.saving')}
          </span>
        ) : (
          <WritingSaveStatus
            state={autosaveStatus}
            unsaved={unsaved}
            error={error}
            manual={explicitSave && autosave}
            onRetry={autoReady ? flushAuto : null}
          />
        )}
        <span className="order-3 ml-auto inline-flex min-w-0 flex-wrap justify-end gap-2">
          {canContinue && (
            <Button
              size="sm"
              onClick={() => submit('new')}
              disabled={saveBlocked}
              title={k === 'requirement' ? copy.saveSibling : t('wr.newBelow.hint')}
              aria-keyshortcuts="Alt+Enter"
              data-testid="wr-new"
            >
              {k === 'requirement' ? copy.add : t('wr.newBelow')}
            </Button>
          )}
          {!live && (
            <Button
              size="sm"
              onClick={() => requestClose()}
              disabled={busy || autoSaving}
              title={saved ? `${t('common.close')} (Esc)` : t('wr.cancel.tip')}
              aria-keyshortcuts="Escape"
              data-testid="wr-cancel"
            >
              {saved ? t('common.close') : t('spec.edit.cancel')}
            </Button>
          )}
          {live && onUndo && (unsaved || openedDiffers) && (
            <Button
              size="sm"
              onClick={requestUndo}
              disabled={autoSaving}
              title={t('wr.undo.tip')}
              data-testid="wr-undo"
            >
              {t('wr.undo')}
            </Button>
          )}
          <Button
            size="sm"
            variant="soft"
            onClick={() => submit('stay')}
            loading={busy}
            disabled={saveBlocked || (showNote && noteShort)}
            title={t(live ? 'wr.done.tip' : 'wr.save.tip')}
            aria-keyshortcuts="Control+S Control+Enter"
            data-testid="wr-save"
          >
            {live
              ? t('wr.done')
              : error && unsaved && !saveBlocked
                ? t('cell.fail.retry')
                : t('spec.edit.save')}
          </Button>
        </span>
      </div>
      {dialog}
      {leaveDialog}
    </div>
  )
}
