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
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useInRouterContext } from 'react-router-dom'
import { useLang } from '../../../context/LanguageContext.jsx'
import ContextActions, { actionTarget } from '../../ui/ContextActions.jsx'
import { useDocumentWindow } from '../../../context/DocumentWindow.jsx'
import { Button, Input, Select } from '../../ui/index.js'
import RichTextEditor from '../../common/RichTextEditor.jsx'
import ImpactPreviewPanel from '../../impact/ImpactPreviewPanel.jsx'
import { useConfirm } from '../../../hooks/useDialogs.jsx'
import { useSafeAuth } from '../../../hooks/useSafeAuth.js'
import ChangeLinkField, { NO_CR } from '../../changes/ChangeLinkField.jsx'
import { RaiseButton } from '../../changes/useChangeRequired.jsx'
import StepsEditor from '../../tests/StepsEditor.jsx'
import useUnsavedGuard from '../../../hooks/useUnsavedGuard.jsx'
import { wordDiff } from '../../review/wordDiff.js'
import { plainOfHtml } from '../../../utils/richDom.js'
import {
  VERIFICATION_METHODS,
  verificationMethodLabel,
  stepsFromForm,
  stepsToForm,
} from '../../../utils/testVerification.js'
import { diffOfValues, entityOfNode, initialValues, scrollWithin } from './writingModel.js'
import PlannedMethodsField from '../PlannedMethodsField.jsx'
import { plannedMethodsLabel } from '../../../utils/plannedMethods.js'
import { AUTOSAVE_DELAY_MS } from './autosave.js'
import { insertionLabels } from './insertionLabels.js'

const FIELD_LABEL_KEYS = {
  title: 'spec.edit.title',
  heading: 'spec.edit.heading',
  description: 'spec.edit.description',
  body: 'spec.edit.body',
  plannedVerificationMethod: 'spec.method.label',
  verificationMethod: 'tbl2.f.verificationMethod',
  steps: 'tbl2.test.steps',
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
    : k === 'steps'
      ? (v || []).map((s) => `${s.action} → ${s.expected}`).join(' | ')
      : String(v ?? '')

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
  startDiagram = false,
  methods = [],
  projectId = null,
  status = 'editing', // editing | saving | lostLock
  error = '',
  conflict = null, // { latest, latestVersion, mineFields } | { pending: true }
  noteRequired = false,
  // Proje politikası bu belgede notu zorunlu kılıyor (useNotePolicy + noteRequiredBy).
  noteByPolicy = false,
  needsCr = false,
  crValue = null,
  onCrChange,
  canContinue = true,
  onAdvance, // (values, dirty, dir) dir: next | prev | new | stay
  onCancel,
  onReload,
  onShowDiff,
  onKeepMine,
  onReacquire,
  onDirtyChange,
  registerHandle,
  autosave = false,
  onAutosave,
}) {
  const { t, lang } = useLang()
  const copy = insertionLabels(lang)
  const { can } = useSafeAuth()
  const { paused, hostRef } = useDocumentWindow()
  const inRouter = useInRouterContext()
  const k = node.kind
  const base = useMemo(() => initialValues(node), [node])
  const [v, setV] = useState(base)
  const [stepRows, setStepRows] = useState(() => stepsToForm(node.testCase?.steps))
  const [note, setNote] = useState('')
  const [cosmetic, setCosmetic] = useState(false)
  const canCosmetic =
    (k === 'requirement' || k === 'testItem') && Boolean(can('manage_change_requests'))
  const [detailsOpen, setDetailsOpen] = useState(false)
  const wrapRef = useRef(null)
  const noteRef = useRef(null)
  const lastDir = useRef('next')
  const detailsId = useId()

  const stepsOut = k === 'testItem' ? stepsFromForm(stepRows) : { steps: [], error: null }
  const values = useMemo(
    () => ({ ...v, steps: stepsOut.steps, cosmetic: canCosmetic && cosmetic }),
    [v, stepsOut.steps, canCosmetic, cosmetic],
  )
  const dirty = Object.keys(diffOfValues(node, values).fields).length > 0
  const valuesRef = useRef(values)
  valuesRef.current = values
  const dirtyRef = useRef(dirty)
  dirtyRef.current = dirty
  // Yarım kalan test adımı kaydedilecek bir alan değildir ama yazılmış metindir: sorulmadan atılmaz.
  const unsaved =
    dirty ||
    (Boolean(stepsOut.error) && stepRows.some((row) => row.action?.trim() || row.expected?.trim()))
  const unsavedRef = useRef(unsaved)
  unsavedRef.current = unsaved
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
  const beforeFullNavigate = useCallback(() => {
    if (status === 'saving') return false
    if (!unsaved) return true
    return askLeave({
      title: t('unsaved.title'),
      message: t('unsaved.leaveMessage'),
      confirmLabel: t('unsaved.discard'),
      cancelLabel: t('unsaved.keep'),
    })
  }, [status, unsaved, askLeave, t])

  const { requestClose, dialog } = useUnsavedGuard({
    open: true,
    dirty: unsaved,
    onClose: onCancel,
  })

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
      if (paused || status === 'saving') return
      if (stepsOut.error) return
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
    [paused, onAdvance, status, stepsOut.error, currentValues, k],
  )
  useEffect(() => {
    registerHandle?.({
      isDirty: () => unsavedRef.current,
      getValues: currentValues,
      requestClose,
      lastDir: () => lastDir.current,
    })
    return () => registerHandle?.(null)
  }, [registerHandle, requestClose, currentValues])

  // --- Otomatik kayıt: son değişiklikten AUTOSAVE_DELAY_MS sonra (değer değiştikçe yeniden kurulur) ---
  const dirtyKey = dirty ? JSON.stringify(diffOfValues(node, values).fields) : ''
  const autoRef = useRef(onAutosave)
  autoRef.current = paused ? null : onAutosave
  const autoReady =
    !paused &&
    autosave &&
    !(Boolean(stepsOut.error) || (k === 'heading' && !v.heading.trim())) &&
    status === 'editing'
  const flushAuto = useCallback(() => {
    if (!dirtyRef.current) return
    autoRef.current?.(currentValues())
  }, [currentValues])
  useEffect(() => {
    if (!autoReady || !dirtyKey) return undefined
    const id = setTimeout(flushAuto, AUTOSAVE_DELAY_MS)
    return () => clearTimeout(id)
  }, [autoReady, dirtyKey, flushAuto])
  // Sekme gizlenirken / sayfa kapanırken bekleyen değişiklik hemen denenir (en iyi çaba).
  useEffect(() => {
    if (!autoReady) return undefined
    const onHide = () => {
      if (document.visibilityState === 'hidden') flushAuto()
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', flushAuto)
    return () => {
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
      windowAction.current = Boolean(e.target.closest?.('[data-window-action]'))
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
    const first = wrapRef.current?.querySelector('input[data-wr-first]')
    if (first) first.focus({ preventScroll: true })
    else focusBody()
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
      submit(e.shiftKey ? 'prev' : 'next')
    } else if (e.key === 'Enter' && e.altKey && !mod) {
      e.preventDefault()
      e.stopPropagation()
      if (!e.repeat) submit('new')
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
  const blocked = Boolean(stepsOut.error) || (dirty && k === 'heading' && !v.heading.trim())
  const insertBlocked = status !== 'editing' || Boolean(conflict) || blocked
  // Yarım adım kaydı engellerken ilgili alan katlı kalmaz.
  const showDetails = detailsOpen || Boolean(stepsOut.error)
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
      className="writing-block-editor space-y-2"
      data-testid="writing-editor"
      inert={busy ? '' : undefined}
      data-unsaved-draft={unsaved ? 'true' : undefined}
      data-kind={k}
      data-status={status}
    >
      {k === 'heading' && (
        <Input
          data-wr-first
          value={v.heading}
          onChange={set('heading')}
          onKeyDown={onTitleKey}
          maxLength={500}
          aria-label={t('spec.edit.heading')}
          data-testid="wr-heading"
        />
      )}
      {(k === 'requirement' || k === 'testItem') && (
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
      )}
      {(k === 'text' || k === 'clause') && (
        <RichTextEditor
          value={v.body}
          onChange={setHtml('body')}
          minHeight={60}
          ariaLabel={t('spec.edit.body')}
        />
      )}
      {k === 'requirement' && (
        <RichTextEditor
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
          value={v.description}
          onChange={setHtml('description')}
          minHeight={60}
          ariaLabel={t('spec.edit.description')}
          quality={{ itemType: tc?.type, entityType: 'testcase', entityId: tc?.id }}
          itemClearance={tc?.clearanceLevel}
        />
      )}

      {hasDetails && (
        <div>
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
              <span aria-hidden="true">{showDetails ? '▾' : '▸'}</span>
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
                    label:
                      lang === 'en' ? 'Edit Verification Method' : 'Doğrulama Yöntemini Düzenle',
                    onSelect: () => focusDefinition('method'),
                  },
                  k === 'testItem' && {
                    key: 'steps',
                    label: lang === 'en' ? 'Go to Steps' : 'Adımlara Git',
                    onSelect: () => focusDefinition('steps'),
                  },
                  {
                    key: 'title',
                    label: lang === 'en' ? 'Go to Title' : 'Başlığa Git',
                    onSelect: () =>
                      revealField(wrapRef.current?.querySelector('[data-wr-first]'), true),
                  },
                ]}
              />
            )}
          </div>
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
            {k === 'testItem' && (
              <>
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
                <div data-definition="steps">
                  <span className="mb-1 block text-xs font-semibold text-ui-text-2">
                    {t('tbl2.test.steps')}
                  </span>
                  <StepsEditor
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

      {projectId && ent?.id && (
        <ImpactPreviewPanel
          projectId={projectId}
          entityType={ent.entity}
          entityId={ent.id}
          getChanges={() => diffOfValues(node, values).fields}
          cosmetic={canCosmetic && cosmetic}
          onCosmetic={setCosmetic}
          canCosmetic={canCosmetic}
          beforeNavigate={beforeFullNavigate}
        />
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
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            {status === 'lostLock' && onReacquire && (
              <Button size="sm" onClick={onReacquire} data-testid="wr-reacquire">
                {t('wr.lock.reacquire')}
              </Button>
            )}
            {conflict && !conflict.latest && onShowDiff && (
              <Button
                size="sm"
                onClick={() => onShowDiff(valuesRef.current)}
                data-testid="wr-show-diff"
              >
                {t('wr.conflict.showDiff')}
              </Button>
            )}
            {conflict && onReload && (
              <Button size="sm" onClick={onReload} data-testid="wr-reload">
                {t('wr.conflict.reload')}
              </Button>
            )}
            {conflict?.latest && onKeepMine && (
              <Button
                size="sm"
                variant="primary"
                onClick={() => onKeepMine(currentValues(), lastDir.current)}
                data-testid="wr-keep-mine"
              >
                {t('wr.conflict.keepMine')}
              </Button>
            )}
          </div>
          {conflict?.latest && (
            <div className="mt-2 text-ui-text">
              <ConflictDiff mine={conflict.mineFields} latest={conflict.latest} t={t} />
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ui-text-3">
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
        ) : unsaved ? (
          <span data-testid="wr-dirty">{t('spec.edit.unsaved')}</span>
        ) : null}
        <span className="ml-auto inline-flex min-w-0 flex-wrap justify-end gap-1.5">
          {canContinue && (
            <Button
              size="sm"
              onClick={() => submit('new')}
              disabled={insertBlocked}
              title={k === 'requirement' ? copy.saveSibling : t('wr.newBelow.hint')}
              aria-keyshortcuts="Alt+Enter"
              data-testid="wr-new"
            >
              {k === 'requirement' ? copy.add : t('wr.newBelow')}
            </Button>
          )}
          <Button
            size="sm"
            onClick={() => requestClose()}
            disabled={busy}
            title={t('wr.cancel.tip')}
            aria-keyshortcuts="Escape"
            data-testid="wr-cancel"
          >
            {t('spec.edit.cancel')}
          </Button>
          <Button
            size="sm"
            variant="primary"
            onClick={() => submit('stay')}
            loading={busy}
            disabled={blocked || (showNote && noteShort)}
            title={t('wr.save.tip')}
            aria-keyshortcuts="Control+S Control+Enter"
            data-testid="wr-save"
          >
            {t('spec.edit.save')}
          </Button>
        </span>
      </div>
      {dialog}
      {leaveDialog}
    </div>
  )
}
