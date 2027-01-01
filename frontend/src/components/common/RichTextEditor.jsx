// ============================================================================
//  RichTextEditor.jsx  —  Bagimliliksiz zengin metin editoru (Asama 6, 14 §2).
//  contentEditable + document.execCommand. Ozellikler:
//    - Kalin / italik / alti cizili / ustu cizili / alt ve ust simge; madde ve numarali liste
//    - Simge secici, formul (rich/formula.js), "Bicimi temizle". Yazi tipi / boyut / renk / baslik / hiza
//      / alinti / kod / cizgi araci YOK (gereksinim metni sade); kayitli icerikteki bu bicimler aynen
//      cizilir ve ilgisiz duzenlemede degismez. Disaridan yapistirmada renk / yazi tipi / boyut atilir.
//    - Tablo: ekle, satir / sutun ekle-sil, hucre birlestir-bol, baslik satiri, hiza,
//      sutun genisligi, tablo basligi (tableOps.js)
//    - Ic atif: "#KOD" ile ogeye, belge / bolum atfi; dis baglanti; kutuphane gorseli
//    - Ekran goruntusu yapistirma ve PNG / JPEG surukle-birak: kutuphaneye yuklenir, <img data-file-id>
//      (yukleme ve gizlilik seviyesi kurali ImageDialog ile ortak: rich/richImageUpload.js)
//    - Canli kalite ipuclari (kaydi ENGELLEMEZ) + sozluk disinda yazim ipucu listesi
//  Deger HTML string; onChange(html) sozlesmedeki izin listesine indirgenmis HTML verir
//  (richDom.cleanEditorHtml) — sunucu temizleyicisi bunu degistirmez, tek guvenlik siniri yine sunucudur.
//  readOnly=true iken RichContent cizer (atiflar cozulur, gorseller yetkili rotadan gelir).
// ============================================================================
import Mark from './Mark.jsx'
import { changeList, listAtCaret, markListStyle } from '../../utils/listEditing.js'
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useRichProject, useImageDocument } from '../../context/RichTextContext.js'
import { createPortal } from 'react-dom'
import { useDocumentWindow } from '../../context/DocumentWindow.jsx'
import useViewportPopup from '../../hooks/useViewportPopup.js'
import usePopupDismiss from '../../hooks/usePopupDismiss.js'
import RichContent from '../rich/RichContent.jsx'
import { ImageProperties, MediaProperties, ordinaryImage } from '../rich/MediaProperties.jsx'
import { ImageDialog, LinkDialog, RefPicker } from '../rich/RichDialogs.jsx'
import {
  fileStamp,
  isRichImageFile,
  richImageAlt,
  richImageUploadFile,
  uploadRichImage,
} from '../rich/richImageUpload.js'
import { IconCheck, IconCheckCircle, IconImage, IconList, IconMatrix } from './Icons.jsx'
import DiagramDialog from './diagram/DiagramDialog.jsx'
import { useDiagramPreviews } from './diagram/useDiagramPreviews.js'
import DiagramInlineTools from './diagram/DiagramInlineTools.jsx'
import DiagramImageDialog from './diagram/DiagramImageDialog.jsx'
import Modal from './Modal.jsx'
import ContextActions, { actionTarget } from '../ui/ContextActions.jsx'
import { useLangOptional } from '../../context/LanguageContext.jsx'
import { currentLang } from '../../i18n/translate.js'
import MapContextMenu from '../docmap/MapContextMenu.jsx'
import { DIAGRAM_ATTR, decodeDiagram, emptyDiagram } from './diagram/diagramModel.js'
import { markDiagrams, saveDiagramImage } from './diagram/diagramImage.js'
import { useDiagramText } from './diagram/useDiagramText.js'
import { SYMBOLS, formulaHtml, formulaInnerHtml } from '../rich/formula.js'
import FindingList from '../quality/FindingList.jsx'
import QualityResolution from '../quality/QualityResolution.jsx'
import { useLiveQuality } from '../quality/useLiveQuality.js'
import { useQualityInk } from '../quality/useQualityInk.js'
import { sortFindings, countBySeverity, isUnderlinable } from '../quality/qualityUtils.js'
import {
  clearQualityRanges,
  setQualityRanges,
  supportsHighlights,
} from '../../utils/qualityHighlights.js'
import { useT } from '../rich/useT.js'
import { useFormatFlash, visibleTextBounds } from '../rich/textMotion.js'
import { richResolver } from '../../utils/richResolver.js'
import {
  cleanEditorHtml,
  cleanPastedHtml,
  flatTextOf,
  isBlankHtml,
  mapPlainRange,
  plainOfHtml,
  rangeFor,
} from '../../utils/richDom.js'
import {
  buildGrid,
  MAX_SPAN,
  MAX_ROW_SPAN,
  cellAlign,
  cellAtPos,
  cellOf,
  cellPos,
  columnWidth,
  deleteColumn,
  deleteRow,
  deleteTable,
  getCaption,
  hasHeaderRow,
  insertColumn,
  insertRow,
  mergeDown,
  mergeRight,
  newTableHtml,
  nextCell,
  setCaption,
  setColumnAlign,
  setColumnWidth,
  splitCell,
  toggleHeaderRow,
} from '../../utils/richTableOps.js'

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const escAttr = (s) => esc(s).replace(/"/g, '&quot;')

function Btn({
  buttonRef,
  onClick,
  title,
  label,
  children,
  active,
  expanded,
  disabled,
  testId,
  className = '',
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      title={title}
      aria-label={label || title}
      data-testid={testId}
      disabled={disabled}
      // Paneli açan düğme açık / kapalı durumunu aria-expanded ile söyler (aria-pressed değil).
      aria-pressed={active === undefined || expanded !== undefined ? undefined : Boolean(active)}
      aria-expanded={expanded}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`gx-rte-tool flex h-8 min-w-6 shrink-0 items-center justify-center rounded-md px-0.5 text-sm font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
        active
          ? 'bg-brand-100 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300'
          : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700'
      } ${className}`}
    >
      {children}
    </button>
  )
}

const Sep = () => <span className="mx-px h-5 w-px shrink-0 bg-slate-200 dark:bg-slate-700" />

/** Panodaki dosyalar (ekran görüntüsü çoğu tarayıcıda `files`, bazılarında yalnız `items` içindedir). */
function clipboardFiles(dt) {
  if (!dt) return []
  const files = Array.from(dt.files || [])
  if (files.length) return files
  return Array.from(dt.items || [])
    .filter((it) => it.kind === 'file')
    .map((it) => it.getAsFile?.())
    .filter(Boolean)
}
const dragsFiles = (e) => Array.from(e.dataTransfer?.types || []).includes('Files')

function textSelected(root) {
  const selection = window.getSelection()
  return (
    selection?.rangeCount &&
    !selection.isCollapsed &&
    selection.toString().length > 0 &&
    selection.getRangeAt(0).intersectsNode(root)
  )
}

const selectionCommands = [
  ['bold', 'rte.bold', <strong>B</strong>],
  ['italic', 'rte.italic', <em>I</em>],
  ['underline', 'rte.underline', <u>U</u>],
  ['strikeThrough', 'rte.strike', <s>S</s>],
]

function selectedTextRange(field) {
  const selection = window.getSelection?.()
  if (!field || selection?.rangeCount !== 1 || selection.isCollapsed) return null
  const range = selection.getRangeAt(0)
  if (!field.contains(range.commonAncestorContainer) || !range.toString().trim()) return null
  return range
}

// Keep the tools beside the editable field, never inside its saved HTML.
function SelectionTools({ editor, editorId, t, en, resume, execute }) {
  const tools = useRef(null)
  const [position, setPosition] = useState(null)
  useEffect(() => {
    const field = editor.current
    let frame
    const update = () => {
      frame = null
      if (tools.current?.contains(document.activeElement)) return
      const range = field === document.activeElement && selectedTextRange(field)
      const rect = range?.getBoundingClientRect?.()
      if (!rect?.width || !rect.height || field.closest('[inert], fieldset:disabled')) {
        setPosition(null)
        return
      }
      const host = field.parentElement.getBoundingClientRect()
      const visible = visibleTextBounds(field, host)
      if (rect.bottom <= visible.top || rect.top >= visible.bottom) return setPosition(null)
      const below = rect.top - visible.top < 50
      if (below && visible.bottom - rect.bottom < 50) return setPosition(null)
      setPosition({
        left: rect.left + rect.width / 2 - host.left,
        top: (below ? rect.bottom + 5 : rect.top - 5) - host.top,
        below,
      })
    }
    const schedule = () => {
      if (
        !tools.current &&
        (document.activeElement !== field || window.getSelection()?.isCollapsed)
      )
        return
      if (frame == null) frame = window.requestAnimationFrame(update)
    }
    const escape = (event) => {
      if (event.key !== 'Escape' || !tools.current || event.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      setPosition(null)
    }
    document.addEventListener('selectionchange', schedule)
    field.addEventListener('keydown', escape)
    field.addEventListener('blur', schedule)
    window.addEventListener('resize', schedule)
    return () => {
      document.removeEventListener('selectionchange', schedule)
      field.removeEventListener('keydown', escape)
      field.removeEventListener('blur', schedule)
      window.removeEventListener('resize', schedule)
      if (frame != null) window.cancelAnimationFrame(frame)
    }
  }, [editor])
  if (!position) return null
  return (
    <div
      ref={tools}
      data-testid="rte-selection-tools"
      role="toolbar"
      aria-label={en ? 'Format selection' : 'Seçimi biçimlendir'}
      aria-controls={editorId}
      className="ep-selection-tools absolute z-10 flex rounded-lg border border-ui-line bg-ui-surface p-1 text-ui-text shadow-e2"
      style={{
        top: position.top,
        left: `clamp(min(50%, 5rem), ${position.left}px, 100% - 5rem)`,
        transform: position.below ? 'translateX(-50%)' : 'translate(-50%, -100%)',
      }}
      onMouseDown={(e) => e.preventDefault()}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setPosition(null)
      }}
      onKeyDown={(e) => {
        const buttons = [...e.currentTarget.querySelectorAll('button')]
        const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
        if (!step && e.key !== 'Escape') return
        e.preventDefault()
        e.stopPropagation()
        if (step)
          buttons[(buttons.indexOf(e.target) + step + buttons.length) % buttons.length].focus()
        else {
          resume()
          setPosition(null)
        }
      }}
    >
      {selectionCommands.map(([command, label, icon]) => (
        <button
          key={command}
          type="button"
          className="ui-focus flex h-9 min-w-0 flex-1 items-center justify-center rounded-md hover:bg-ui-accent-soft"
          title={t(label)}
          aria-label={t(label)}
          data-testid={`rte-selection-${command}`}
          onClick={(e) => {
            e.stopPropagation()
            if (
              document.activeElement !== editor.current &&
              (!tools.current.contains(document.activeElement) || !resume())
            )
              return setPosition(null)
            if (selectedTextRange(editor.current)) execute(command)
            setPosition(null)
          }}
        >
          {icon}
        </button>
      ))}
    </div>
  )
}

function tableEdge(event, root) {
  const cell = event.target
  if (!cell.matches('td, th') || !root.contains(cell)) return null
  const rect = cell.getBoundingClientRect()
  const x = event.clientX,
    y = event.clientY
  if (
    Math.min(x - rect.left, rect.right - x, y - rect.top, rect.bottom - y) > 6 &&
    cell.textContent.trim()
  )
    return null
  return cellOf(cell, root)
}

function tableLimits({ table, cell }) {
  const { grid, rows, cols } = buildGrid(table)
  let pos
  for (const row of grid) {
    pos = row.find((entry) => entry?.cell === cell)
    if (pos) break
  }
  if (!pos) return null
  const { r, c, colspan, rowspan } = pos
  const right = grid[r]?.[c + colspan]
  const below = grid[r + rowspan]?.[c]
  return {
    rowDelete: rows <= 1,
    colDelete: cols <= colspan,
    split: (colspan === 1 && rowspan === 1) || r + rowspan > rows,
    mergeRight:
      !right || right.r !== r || right.rowspan !== rowspan || colspan + right.colspan > MAX_SPAN,
    mergeDown:
      !below ||
      below.c !== c ||
      below.colspan !== colspan ||
      rowspan + below.rowspan > MAX_ROW_SPAN,
  }
}

/** Düzenleyicideki özel öğeleri (kütüphane görseli Blob'u, atıf bağlantıları) hazırlar. */
function decorate(root, pid) {
  markListStyle(root)
  for (const a of root.querySelectorAll('a[data-item-id],a[data-doc-id]'))
    a.setAttribute('contenteditable', 'false')
  for (const image of root.querySelectorAll(ordinaryImage)) image.tabIndex = 0
  if (!pid) return
  for (const img of root.querySelectorAll('img[data-file-id]')) {
    if (img.getAttribute('src')) continue
    richResolver.imageUrl(pid, img.getAttribute('data-file-id')).then((u) => {
      if (u && img.isConnected) img.setAttribute('src', u)
    })
  }
}

export default function RichTextEditor({
  value = '',
  onChange,
  readOnly = false,
  selectionTools = false,
  onDiagramComments,
  minHeight = 200,
  ariaLabel,
  inputId,
  testId,
  onUploadDelta,
  // Salt okunur ve boşken yazılacak ileti (alan gereksinim/test metni değilse).
  emptyText,
  // plain: salt-okunur görünümde çerçevesiz/zeminsiz (belge içi okuma; aynı içerik yolu).
  plain = false,
  // Okuma çizimi: sözlük vurgusu için öğe kimliği { type, id, version }.
  entity = null,
  // Canlı kalite ipucu: { itemType, entityType, entityId? } — verilmezse ipucu yok.
  quality = null,
  // Görsel gizlilik üst sınırı için öğenin gizlilik seviyesi (isteğe bağlı).
  itemClearance: fallbackLevel = null,
}) {
  const t = useT()
  const en = (useLangOptional()?.lang ?? currentLang()) === 'en'
  const diagramText = useDiagramText()
  const editDiagramLabel = diagramText('edit')
  const pid = useRichProject()
  const { paused } = useDocumentWindow()
  const pausedRef = useRef(paused)
  pausedRef.current = paused
  const imageDoc = useImageDocument()
  const itemClearance = imageDoc?.clearanceLevel ?? fallbackLevel
  const generatedId = useId()
  const editorId = inputId || generatedId
  const ref = useRef(null)
  const format = useFormatFlash(ref, readOnly || paused)
  const lastClean = useRef(null)
  const savedRange = useRef(null)
  const bookmark = useRef(null)
  const [cellMenu, setCellMenu] = useState(null)
  const [tableDelete, setTableDelete] = useState(null)
  const widthInput = useRef(null)
  const captionInput = useRef(null)
  const [tbl, setTbl] = useState(null) // { table, cell }
  const [tick, setTick] = useState(0)
  const [dlg, setDlg] = useState(null) // 'item' | 'doc' | 'link' | 'image' | 'table'
  const [tableSize, setTableSize] = useState({ rows: 3, cols: 3, header: true })
  const tableButton = useRef(null)
  const symbolButton = useRef(null)
  const formulaButton = useRef(null)
  const listButton = useRef(null)
  const popup = useRef(null)
  const trigger =
    dlg === 'lists'
      ? listButton
      : dlg === 'formula'
        ? formulaButton
        : dlg === 'symbol'
          ? symbolButton
          : tableButton
  useViewportPopup(!paused && (dlg === 'table' || dlg === 'lists'), trigger, popup, {
    align: 'start',
    gap: 5,
  })
  usePopupDismiss(
    !paused && ['formula', 'symbol', 'table', 'lists'].includes(dlg),
    trigger,
    popup,
    (restore) => {
      setDlg(null)
      if (restore) trigger.current?.focus({ preventScroll: true })
    },
  )
  const [liveHtml, setLiveHtml] = useState(() => cleanEditorHtml(value))
  const [hints, setHints] = useState(true)
  const [hintsOpen, setHintsOpen] = useState(false)
  const [hintFilter, setHintFilter] = useState('all')
  const hintBox = useRef(null)
  const hintHeight = useRef(0)
  const [formula, setFormula] = useState('')
  const [refQuery, setRefQuery] = useState('')
  const hashTrig = useRef(false)
  const [uploading, setUploading] = useState(0)
  const uploadingNow = uploading > 0
  useEffect(() => {
    if (!uploadingNow || !onUploadDelta) return
    onUploadDelta((n) => n + 1)
    return () => onUploadDelta((n) => n - 1)
  }, [uploadingNow, onUploadDelta])
  const [uploadNote, setUploadNote] = useState('')
  const [dragging, setDragging] = useState(false)
  const [diagram, setDiagram] = useState(null)
  const [diagramMenu, setDiagramMenu] = useState(null)
  const [imageDetails, setImageDetails] = useState(null)
  const [propertyImage, setPropertyImage] = useState(null)
  const [sizingImage, setSizingImage] = useState(null)
  const [removedDiagram, setRemovedDiagram] = useState(null)
  const activeDiagram = useRef(null)
  const documentId = imageDoc?.id
  const diagramKind = quality?.entityType ?? entity?.type
  const diagramItemId = quality?.entityId ?? entity?.id
  useLayoutEffect(() => {
    bookmark.current = null
    savedRange.current = null
    setDlg(null)
    setTbl(null)
    setCellMenu(null)
    setTableDelete(null)
    setImageDetails(null)
    setPropertyImage(null)
    setDiagram(null)
    setDiagramMenu(null)
    setSizingImage(null)
    setRemovedDiagram(null)
    return () => {
      activeDiagram.current = null
    }
  }, [pid, documentId, itemClearance, fallbackLevel, readOnly, paused, diagramKind, diagramItemId])

  // Disaridan gelen degeri yalnizca (indirgenmis hali) farkliysa yaz: imleci ve secimi bozmamak icin.
  useEffect(() => {
    const el = ref.current
    if (!el || readOnly) {
      lastClean.current = null
      return
    }
    const c = cleanEditorHtml(value || '')
    if (lastClean.current === null || c !== lastClean.current) {
      savedRange.current = null
      setTbl(null)
      setCellMenu(null)
      setTableDelete(null)
      setDiagramMenu(null)
      setSizingImage(null)
      setImageDetails(null)
      setPropertyImage(null)
      el.innerHTML = /data-gitsis-diagram/i.test(value) ? c : value || ''
      lastClean.current = c
      setLiveHtml(c)
      decorate(el, pid)
    }
  }, [value, readOnly, pid])

  useEffect(() => {
    if (pid && !readOnly && ref.current && liveHtml.includes(DIAGRAM_ATTR))
      markDiagrams(ref.current, editDiagramLabel)
  }, [pid, readOnly, liveHtml, editDiagramLabel, value])

  useDiagramPreviews(ref, Boolean(pid && !readOnly && !paused && liveHtml.includes(DIAGRAM_ATTR)))
  const emit = useCallback(() => {
    const el = ref.current
    if (!el) return
    const c = cleanEditorHtml(el.innerHTML)
    setLiveHtml(c)
    if (c === lastClean.current) return
    lastClean.current = c
    onChange?.(c)
  }, [onChange])
  // Yükleme bitince güncel onChange çağrılsın (eski kapanıştaki form durumu yazılmasın).
  const emitRef = useRef(emit)
  emitRef.current = emit

  const exec = (cmd, arg = null) => {
    if (readOnly) return
    ref.current?.focus({ preventScroll: true })
    const applied = document.execCommand?.(cmd, false, arg)
    if (applied && !cmd.startsWith('insert')) format.flash()
    emit()
  }

  const insertHtml = (html) => {
    const el = ref.current
    if (!el) return
    // Görsel yüklenirken belge küçültülmüşse diğer pencerenin seçimine dokunma.
    if (pausedRef.current) {
      insertFragment(html)
      decorate(el, pid)
      return
    }
    el.focus()
    restoreSelection()
    document.execCommand?.('insertHTML', false, html)
    decorate(el, pid)
    emit()
  }

  /** Kayıtlı imleç (yoksa metnin sonu); seçili metin varsa yerine geçer. */
  const caretOrEnd = () => {
    const el = ref.current
    const sel = window.getSelection?.()
    let r = savedRange.current
    if (!r || !el.contains(r.startContainer)) {
      r = document.createRange()
      r.selectNodeContents(el)
      r.collapse(false)
    }
    return { r, sel }
  }
  /** Parçayı Range ile imlece koyar, imleci arkasına taşır (insertHTML stilleri yeniden yazmasın). */
  const insertFragment = (html) => {
    const el = ref.current
    if (!el) return
    if (!pausedRef.current) el.focus()
    const { r, sel } = caretOrEnd()
    if (!r.collapsed) r.deleteContents()
    const tpl = document.createElement('template')
    tpl.innerHTML = html
    const last = tpl.content.lastChild
    r.insertNode(tpl.content)
    if (last) {
      r.setStartAfter(last)
      r.collapse(true)
    }
    if (!pausedRef.current) {
      sel?.removeAllRanges()
      sel?.addRange(r)
    }
    savedRange.current = r.cloneRange()
    emit()
  }
  /** Düz metni imlece yazar (geri alma yığını için önce execCommand). */
  const insertTextAtCaret = (text) => {
    const el = ref.current
    if (!el) return
    el.focus()
    restoreSelection()
    let ok
    try {
      ok = Boolean(document.execCommand?.('insertText', false, text))
    } catch {
      ok = false
    }
    if (!ok) {
      insertFragment(esc(text))
      return
    }
    saveSelection()
    emit()
  }

  // --- Secim yonetimi -----------------------------------------------------------------------------
  const writable = () =>
    !pausedRef.current &&
    !readOnly &&
    !activeDiagram.current &&
    ref.current?.isConnected &&
    !ref.current.closest('[inert], fieldset:disabled')
  const ownsRange = (range) =>
    range && ref.current?.contains(range.startContainer) && ref.current.contains(range.endContainer)
  const saveSelection = () => {
    const sel = window.getSelection?.()
    if (sel?.rangeCount && ownsRange(sel.getRangeAt(0)))
      savedRange.current = sel.getRangeAt(0).cloneRange()
  }
  const restoreSelection = () => {
    const sel = window.getSelection?.()
    if (sel && ownsRange(savedRange.current)) {
      sel.removeAllRanges()
      sel.addRange(savedRange.current)
    }
  }

  // Menus and pickers move focus outside contentEditable. A live Range alone can
  // silently relocate when an external update replaces the original paragraph.
  function remember() {
    if (!writable()) {
      bookmark.current = null
      return
    }
    saveSelection()
    const root = ref.current
    const range = caretOrEnd().r.cloneRange()
    bookmark.current = {
      root,
      range,
      start: range.startContainer,
      end: range.endContainer,
      snapshot: cleanEditorHtml(root.innerHTML),
    }
  }
  function resume() {
    const mark = bookmark.current
    if (
      !writable() ||
      !mark ||
      mark.root !== ref.current ||
      !ownsRange(mark.range) ||
      mark.start !== mark.range.startContainer ||
      mark.end !== mark.range.endContainer ||
      cleanEditorHtml(mark.root.innerHTML) !== mark.snapshot
    )
      return false
    savedRange.current = mark.range.cloneRange()
    mark.root.focus({ preventScroll: true })
    restoreSelection()
    return true
  }

  // Tablo baglami: imlec bir hucrenin icindeyse tablo araclari acilir.
  useEffect(() => {
    if (paused || readOnly) return undefined
    const onSel = () => {
      const el = ref.current
      const sel = window.getSelection?.()
      if (
        propertyImage ||
        cellMenu ||
        tableDelete ||
        document.activeElement === widthInput.current ||
        document.activeElement === captionInput.current ||
        !el ||
        !sel?.anchorNode ||
        !el.contains(sel.anchorNode)
      )
        return
      const hit = cellOf(sel.anchorNode, el)
      setTbl((cur) => (cur?.cell === hit?.cell && cur?.table === hit?.table ? cur : hit))
    }
    document.addEventListener('selectionchange', onSel)
    return () => document.removeEventListener('selectionchange', onSel)
  }, [paused, readOnly, propertyImage, cellMenu, tableDelete])

  useLayoutEffect(() => {
    const cell = tbl?.cell
    if (!cell || !ref.current?.contains(cell)) return
    // Width and caption are uncontrolled. Refresh even for the same column in a different table.
    setTick((n) => n + 1)
    cell.setAttribute('data-rte-cell-active', '')
    return () => cell.removeAttribute('data-rte-cell-active')
  }, [tbl])

  /** İmleci hücrenin başına koyar ve tablo araçlarını o hücreye bağlar. */
  const enterCell = (table, cell) => {
    const r = document.createRange()
    r.selectNodeContents(cell)
    r.collapse(true)
    const sel = window.getSelection()
    sel.removeAllRanges()
    sel.addRange(r)
    savedRange.current = r.cloneRange()
    setTbl({ table, cell })
  }

  const tableOp = (fn, ...args) => {
    if (
      !writable() ||
      !tbl ||
      !ref.current.contains(tbl.table) ||
      tbl.cell.closest('table') !== tbl.table
    )
      return
    const pos = cellPos(tbl.table, tbl.cell)
    if (!pos || fn(tbl.table, tbl.cell, ...args) === false) return
    if (!tbl.table.isConnected) setTbl(null)
    else if (!tbl.cell.isConnected) {
      // Hücre değişti (başlık satırı, silme): aynı ızgara konumundaki hücreye geç ve imleci oraya koy.
      const next = pos ? cellAtPos(tbl.table, pos) : null
      if (next) enterCell(tbl.table, next)
      else setTbl(null)
    }
    setTick((n) => n + 1)
    decorate(ref.current, pid)
    emit()
  }

  function openImageProperties(e) {
    const image = e.target
    if (!writable() || !ref.current.contains(image) || !image.matches(ordinaryImage)) return
    e.preventDefault()
    e.stopPropagation()
    setTbl(null)
    setCellMenu(null)
    setSizingImage(null)
    setDiagramMenu(null)
    setDlg(null)
    setPropertyImage({
      image,
      keyboard: e.type === 'keydown',
      identity: image.getAttribute('data-file-id') || image.getAttribute('src'),
      alt: image.alt,
      width: image.getAttribute('width') || '',
    })
  }

  function closeImageProperties() {
    setPropertyImage(null)
    if (ref.current?.contains(propertyImage.image))
      propertyImage.image.focus({ preventScroll: true })
  }

  function applyImageProperties(alt, width) {
    const { image, identity } = propertyImage
    if (
      !writable() ||
      !ref.current.contains(image) ||
      !image.matches(ordinaryImage) ||
      (image.getAttribute('data-file-id') || image.getAttribute('src')) !== identity ||
      propertyImage.alt !== image.alt ||
      propertyImage.width !== (image.getAttribute('width') || '')
    ) {
      setPropertyImage(null)
      return
    }
    if (alt !== propertyImage.alt) image.alt = alt
    if (width !== propertyImage.width) {
      if (width) image.setAttribute('width', width)
      else image.removeAttribute('width')
      image.removeAttribute('height')
    }
    emit()
    closeImageProperties()
  }

  function showEditorMenu(e, keyboard = false) {
    const root = ref.current
    if (e.defaultPrevented || (!keyboard && e.shiftKey) || !writable() || textSelected(root)) return
    if (e.target.matches('img[data-gitsis-diagram]')) return showDiagramMenu(e, keyboard)
    if (e.target.matches(ordinaryImage)) return openImageProperties(e)
    if (e.target.closest('a, img, button, input, [contenteditable="false"]')) return
    const selection = window.getSelection()
    if (keyboard && selection?.anchorNode?.parentElement?.closest('a,[contenteditable="false"]'))
      return
    const hit = keyboard ? cellOf(selection?.anchorNode, root) : tableEdge(e, root)
    if (!hit) return
    e.preventDefault()
    e.stopPropagation()
    remember()
    setPropertyImage(null)
    setTbl(hit)
    setDlg(null)
    setSizingImage(null)
    setDiagramMenu(null)
    const rect = hit.cell.getBoundingClientRect()
    setCellMenu({
      cell: hit.cell,
      x: keyboard ? rect.left + 8 : e.clientX,
      y: keyboard ? rect.top + 8 : e.clientY,
    })
  }

  const onKeyDown = (e) => {
    if (e.target.matches(ordinaryImage) && (e.key === 'Enter' || e.key === ' ')) {
      openImageProperties(e)
      return
    }
    if (propertyImage && e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      closeImageProperties()
      return
    }
    if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      showEditorMenu(e, true)
      return
    }
    if (e.target.matches('img[data-gitsis-diagram]')) {
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (!writableDrawing(e.target) || textSelected(ref.current)) return
        e.preventDefault()
        e.stopPropagation()
        if (!e.repeat) removeDiagram(e.target)
        return
      }
    }
    if (e.target.matches('img[data-gitsis-diagram]') && (e.key === 'Enter' || e.key === ' ')) {
      activateDiagram(e)
      return
    }
    if (e.key === 'Tab' && tbl) {
      e.preventDefault()
      const target = nextCell(tbl.table, tbl.cell, e.shiftKey)
      if (target) {
        const r = document.createRange()
        r.selectNodeContents(target)
        r.collapse(true)
        const sel = window.getSelection()
        sel.removeAllRanges()
        sel.addRange(r)
        setTbl({ table: tbl.table, cell: target })
        emit()
      }
      return
    }
    if (
      e.key === 'Tab' &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      writable() &&
      !tbl &&
      changeList(ref.current, e.shiftKey ? 'outdent' : 'indent')
    ) {
      e.preventDefault()
      e.stopPropagation()
      emit()
      return
    }
    // "#" yeni bir sözcüğün başında: iç öğe atfı seçici
    if (e.key === '#' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const sel = window.getSelection()
      const node = sel?.anchorNode
      const before =
        node?.nodeType === 3 ? (node.nodeValue || '').slice(0, sel.anchorOffset).slice(-1) : ''
      if (!before || /\s/.test(before)) {
        e.preventDefault()
        remember()
        hashTrig.current = true
        setRefQuery('')
        setDlg('item')
      }
    }
  }

  // --- Yapıştırma / sürükle-bırak ile görsel ------------------------------------------------------------
  /** Seçim düzenleyicinin içindeyse kopyası (yapıştırma noktası). */
  const caretRange = () => {
    const el = ref.current
    const sel = window.getSelection?.()
    if (el && sel && sel.rangeCount && el.contains(sel.anchorNode))
      return sel.getRangeAt(0).cloneRange()
    return null
  }
  /** Bırakma noktası (tarayıcı destekliyorsa); yoksa imleç. */
  const dropRange = (e) => {
    const el = ref.current
    let r = null
    if (document.caretPositionFromPoint) {
      const pos = document.caretPositionFromPoint(e.clientX, e.clientY)
      if (pos?.offsetNode) {
        r = document.createRange()
        r.setStart(pos.offsetNode, pos.offset)
        r.collapse(true)
      }
    } else if (document.caretRangeFromPoint) {
      r = document.caretRangeFromPoint(e.clientX, e.clientY)
    }
    return r && el?.contains(r.startContainer) ? r : caretRange()
  }
  /** Görseli noktaya (yoksa metnin sonuna) koyar; imleç oradaysa görselin arkasına geçer. */
  const placeImage = (range, fileId, alt) => {
    const el = ref.current
    let r = range && el.contains(range.startContainer) ? range : null
    if (!r) {
      r = document.createRange()
      r.selectNodeContents(el)
      r.collapse(false)
    }
    if (!r.collapsed) r.deleteContents()
    // Düzenlenemez atıf bağlantısının içine değil, arkasına.
    const node = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement
    const locked = node?.closest?.('[contenteditable="false"]')
    if (locked && el.contains(locked)) {
      r.setStartAfter(locked)
      r.collapse(true)
    }
    const sel = window.getSelection?.()
    const cur = sel && sel.rangeCount ? sel.getRangeAt(0) : null
    const caretHere = Boolean(
      cur &&
      cur.collapsed &&
      el.contains(cur.startContainer) &&
      cur.compareBoundaryPoints(Range.START_TO_START, r) === 0,
    )
    const img = document.createElement('img')
    img.setAttribute('data-file-id', fileId)
    if (alt) img.setAttribute('alt', alt)
    r.insertNode(img)
    r.setStartAfter(img)
    r.collapse(true)
    if (caretHere && !pausedRef.current) {
      sel.removeAllRanges()
      sel.addRange(r.cloneRange())
    }
    return r
  }
  /** PNG / JPEG dosyalarını kütüphaneye yükleyip sırayla noktaya ekler; diğer dosyalar için not. */
  const addImageFiles = async (files, range, pasted) => {
    const images = files.filter(isRichImageFile)
    setUploadNote(images.length === files.length ? '' : t('rte.img.onlyImages'))
    if (!images.length) return
    if (!pid) {
      setUploadNote(t('rte.img.uploadError'))
      return
    }
    let at = range
    setUploading((n) => n + 1)
    try {
      for (const f of images) {
        const name = pasted ? t('rte.img.pastedName', { stamp: fileStamp() }) : null
        const file = richImageUploadFile(f, name)
        let fileId
        try {
          fileId = await uploadRichImage(pid, file, { itemClearance, documentId: imageDoc?.id })
        } catch (err) {
          if (err?.code !== 'ERR_CANCELED')
            setUploadNote(
              err?.message
                ? t('rte.img.uploadFailed', { reason: err.message })
                : t('rte.img.uploadError'),
            )
          return
        }
        if (!ref.current) return
        at = placeImage(at, fileId, richImageAlt(file))
        decorate(ref.current, pid)
        emitRef.current()
      }
    } finally {
      setUploading((n) => n - 1)
    }
  }

  const onPaste = (e) => {
    const dt = e.clipboardData
    const files = clipboardFiles(dt)
    if (files.some((file) => /\.vsd[xm]?$/i.test(file.name))) {
      e.preventDefault()
      importVisio(files, caretRange())
      return
    }
    const html = dt?.getData('text/html')
    const cleaned = html ? cleanEditorHtml(html) : ''
    // Yalnız görsel (ekran görüntüsü): anlamlı HTML yoksa dosya yüklenir. Word / Excel'den gelen
    // tablo ya da metin HTML taşır (yanında görüntüsü de olsa); o yol aynen sürer.
    if (files.length && isBlankHtml(cleaned)) {
      if (files.some(isRichImageFile) || !dt.getData('text/plain')) {
        e.preventDefault()
        addImageFiles(files, caretRange(), true)
        return
      }
    }
    if (!html) return
    e.preventDefault()
    // Word / web sayfasından gelen renk, yazı tipi ve boyut alınmaz (yalnız yapı ve vurgu).
    const pasted = cleanPastedHtml(html)
    if (pasted && !isBlankHtml(pasted)) document.execCommand?.('insertHTML', false, pasted)
    else document.execCommand?.('insertText', false, dt.getData('text/plain'))
    emit()
  }

  const onDragOver = (e) => {
    if (!dragsFiles(e)) return
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    if (!dragging) setDragging(true)
  }
  const onDragLeave = (e) => {
    if (!ref.current?.contains(e.relatedTarget)) setDragging(false)
  }
  const onDrop = (e) => {
    setDragging(false)
    const files = Array.from(e.dataTransfer?.files || [])
    if (!files.length) return // metin sürükleme: tarayıcının kendi davranışı
    e.preventDefault()
    if (files.some((file) => /\.vsd[xm]?$/i.test(file.name))) {
      importVisio(files, dropRange(e))
      return
    }
    addImageFiles(files, dropRange(e), false)
  }

  // --- Eklemeler --------------------------------------------------------------------------------------
  const openDialog = (name) => {
    remember()
    setDlg(name)
  }
  function openItemPicker() {
    hashTrig.current = false
    setRefQuery('')
    openDialog('item')
  }
  const closeDialog = () => {
    setDlg(null)
    resume()
  }
  const togglePanel = (name) => {
    if (dlg === name) {
      setDlg(null)
      return
    }
    remember()
    if (name === 'formula') setFormula('')
    setDlg(name)
  }
  const insertSymbol = (ch) => {
    setDlg(null)
    if (!resume()) return
    insertTextAtCaret(ch)
  }
  const selectListStyle = (action) => {
    setDlg(null)
    if (!resume()) return
    if (!listAtCaret(ref.current) && !['indent', 'outdent'].includes(action))
      document.execCommand?.(
        action === 'bullet' ? 'insertUnorderedList' : 'insertOrderedList',
        false,
        null,
      )
    changeList(ref.current, action)
    emit()
  }
  const insertFormula = () => {
    const html = formulaHtml(formula)
    if (!html) return
    setDlg(null)
    setFormula('')
    if (!resume()) return
    insertFragment(`${html}&nbsp;`)
  }
  /**
   * Biçimi temizle: seçili metinde tarayıcının "removeFormat" komutu; seçim yoksa bütün metindeki eski
   * yazı tipi, boyut ve renkler kaldırılır (yapı, kalın / italik, tablo, atıf, görsel kalır).
   */
  const clearFormat = () => {
    const el = ref.current
    if (!el) return
    const sel = window.getSelection?.()
    const hasSel = sel && sel.rangeCount && !sel.isCollapsed && el.contains(sel.anchorNode)
    if (hasSel) {
      exec('removeFormat')
      return
    }
    const next = cleanPastedHtml(el.innerHTML)
    if (next === cleanEditorHtml(el.innerHTML)) return
    el.innerHTML = next
    decorate(el, pid)
    emit()
  }
  const insertRef = (r) => {
    hashTrig.current = false
    setDlg(null)
    if (!resume()) return
    if (r.kind === 'item')
      insertHtml(
        `<a data-item-id="${escAttr(r.id)}" contenteditable="false">${esc(r.code)}</a>&nbsp;`,
      )
    else if (r.kind === 'doc')
      insertHtml(
        `<a data-doc-id="${escAttr(r.id)}" contenteditable="false">${esc(r.code)}</a>&nbsp;`,
      )
    else
      insertHtml(
        `<a data-doc-id="${escAttr(r.docId)}" data-node-id="${escAttr(r.id)}" contenteditable="false">${esc(r.label)}</a>&nbsp;`,
      )
  }
  const insertLink = ({ url, text }) => {
    setDlg(null)
    if (!resume()) return
    insertHtml(`<a href="${escAttr(url)}">${esc(text)}</a>&nbsp;`)
  }
  const insertImage = ({ fileId, alt, width }) => {
    setDlg(null)
    if (!resume()) return
    insertHtml(
      `<img data-file-id="${escAttr(fileId)}" alt="${escAttr(alt)}"${width ? ` width="${width}"` : ''}>`,
    )
  }
  function importVisio(files, range) {
    if (files.length !== 1 || !/\.vsdx$/i.test(files[0].name)) {
      setUploadNote(diagramText('visioFile'))
      return
    }
    if (!pid) {
      setUploadNote(t('rte.img.uploadError'))
      return
    }
    openDiagram(null, files[0], range)
  }
  const openDiagram = (original = null, initialFile = null, insertionPoint = null) => {
    setSizingImage(null)
    const root = ref.current
    if (
      !pid ||
      !root ||
      paused ||
      readOnly ||
      activeDiagram.current ||
      root.closest('[inert], fieldset:disabled')
    )
      return
    const initial = original ? decodeDiagram(original.getAttribute(DIAGRAM_ATTR)) : emptyDiagram()
    if (!initial) {
      setUploadNote(diagramText('invalid'))
      return
    }
    saveSelection()
    const range = (insertionPoint || caretOrEnd().r).cloneRange()
    // Keep selected text intact. Do not insert inside a protected reference.
    range.collapse(true)
    const start = range.startContainer
    const parent = start.nodeType === 1 ? start : start.parentElement
    const locked = parent?.closest('a, [contenteditable="false"]')
    if (locked && root.contains(locked)) {
      range.setStartAfter(locked)
      range.collapse(true)
    }
    // Narrative blocks have no item quality context. Their tree item carries
    // the node id. The server verifies the placement and chooses the label.
    const nodeId = documentId && root.closest('[data-node-id]')?.dataset.nodeId
    const target =
      diagramItemId && ['requirement', 'testcase', 'documentNode'].includes(diagramKind)
        ? { kind: diagramKind, id: diagramItemId }
        : nodeId
          ? { kind: 'documentNode', id: nodeId }
          : null
    const session = {
      root,
      range,
      original,
      initial,
      initialFile,
      projectId: pid,
      documentId,
      target,
      itemClearance,
      snapshot: cleanEditorHtml(root.innerHTML),
    }
    activeDiagram.current = session
    setUploadNote('')
    setDlg(null)
    setDiagram(session)
  }
  const activateDiagram = (e) => {
    if (!pid || !e.target.matches('img[data-gitsis-diagram]')) return
    if (!writable() || !ref.current.contains(e.target)) return
    e.preventDefault()
    e.stopPropagation()
    if (e.type !== 'click') return openDiagram(e.target)
    if (!decodeDiagram(e.target.getAttribute(DIAGRAM_ATTR))) {
      setSizingImage(null)
      setUploadNote(diagramText('invalid'))
      return
    }
    setUploadNote('')
    setSizingImage(e.target)
  }
  function resizeDiagram(image, width) {
    if (!writableDrawing(image)) return false
    image.setAttribute('width', String(width))
    image.removeAttribute('height')
    emit()
    return true
  }
  const writableDrawing = (image) => {
    return (
      pid &&
      writable() &&
      ref.current.contains(image) &&
      image.matches('img[data-gitsis-diagram]') &&
      Boolean(decodeDiagram(image.getAttribute(DIAGRAM_ATTR)))
    )
  }
  function showImageDetails(image, editing) {
    if (!writableDrawing(image)) return
    setSizingImage(null)
    image.focus({ preventScroll: true })
    setImageDetails({ image, editing, source: image.getAttribute(DIAGRAM_ATTR), alt: image.alt })
  }
  function saveAlt(alt) {
    const { image, source, alt: original } = imageDetails
    setImageDetails(null)
    if (
      !writableDrawing(image) ||
      image.getAttribute(DIAGRAM_ATTR) !== source ||
      original !== image.alt
    )
      return
    image.alt = alt
    markDiagrams(ref.current, editDiagramLabel)
    emit()
  }
  function showDiagramMenu(e, keyboard = false) {
    if ((!keyboard && e.shiftKey) || !writableDrawing(e.target)) return
    e.preventDefault()
    e.stopPropagation()
    const image = e.target
    const rect = image.getBoundingClientRect()
    setSizingImage(null)
    setCellMenu(null)
    image.focus({ preventScroll: true })
    setDlg(null)
    setDiagramMenu({
      image,
      source: image.getAttribute(DIAGRAM_ATTR),
      x: keyboard ? rect.left + 8 : e.clientX,
      y: keyboard ? rect.top + 8 : e.clientY,
    })
  }
  function removeDiagram(image) {
    if (!writableDrawing(image)) return
    setSizingImage(null)
    const root = ref.current
    const range = document.createRange()
    range.selectNode(image)
    range.deleteContents()
    savedRange.current = range.cloneRange()
    setRemovedDiagram({
      image,
      range,
      root,
      parent: range.startContainer,
      offset: range.startOffset,
      snapshot: cleanEditorHtml(root.innerHTML),
    })
    emit()
    root.focus({ preventScroll: true })
    restoreSelection()
  }
  function restoreDiagram() {
    const { image, range, root, parent, offset, snapshot } = removedDiagram
    setRemovedDiagram(null)
    if (
      paused ||
      readOnly ||
      activeDiagram.current ||
      root !== ref.current ||
      root.closest('[inert], fieldset:disabled') ||
      !root.contains(range.startContainer) ||
      range.startContainer !== parent ||
      range.startOffset !== offset ||
      root.contains(image) ||
      cleanEditorHtml(root.innerHTML) !== snapshot
    )
      return
    range.insertNode(image)
    range.setStartAfter(image)
    range.collapse(true)
    savedRange.current = range
    emit()
    image.focus({ preventScroll: true })
  }
  const closeDiagram = () => {
    activeDiagram.current = null
    setDiagram(null)
  }
  const saveDiagram = async (model, source, alt) => {
    const active = () =>
      activeDiagram.current === diagram && ref.current === diagram.root && !pausedRef.current
    const failure = await saveDiagramImage(diagram, model, source, alt, active)
    if (failure) return failure
    if (!active()) return 'stale'
    savedRange.current = diagram.range.cloneRange()
    decorate(diagram.root, pid)
    emitRef.current()
    closeDiagram()
    if (diagram.root.isConnected && !pausedRef.current) {
      diagram.root.focus({ preventScroll: true })
      restoreSelection()
    }
    return null
  }
  const insertTable = () => {
    setDlg(null)
    if (!resume()) return
    const before = new Set(ref.current.querySelectorAll('table'))
    insertHtml(`${newTableHtml(tableSize.rows, tableSize.cols, tableSize.header)}<p><br></p>`)
    // Yazmaya yeni tablonun ilk hücresinden başlanır.
    const added = [...ref.current.querySelectorAll('table')].find((table) => !before.has(table))
    const cell = added?.querySelector('th,td')
    if (cell) enterCell(added, cell)
  }

  // --- Kalite ipuclari --------------------------------------------------------------------------------
  const live = useLiveQuality({
    projectId: pid,
    html: liveHtml,
    enabled: !paused && Boolean(quality) && hints && !readOnly,
    itemType: quality?.itemType,
    entityType: quality?.entityType,
    entityId: quality?.entityId,
  })
  const findings = useMemo(
    () => sortFindings(live.findings.filter((f) => !f.waived)),
    [live.findings],
  )

  const mapFinding = useCallback(
    (f, flat, plainText) => {
      const el = ref.current
      if (!el) return null
      flat ??= flatTextOf(el)
      plainText ??= plainOfHtml(liveHtml)
      const m = mapPlainRange(flat, plainText, f.start, f.end, f.excerpt)
      return m ? rangeFor(flat, m.fs, m.fe) : null
    },
    [liveHtml],
  )

  // Her düzenleyici yalnız kendi aralıklarını yazar ve siler (adlar sayfa geneldir).
  const underline = !paused && Boolean(quality) && hints && !readOnly
  const { layer: inkLayer, draw } = useQualityInk(underline)
  useEffect(() => {
    const field = ref.current
    if (!underline || !field || !live.analyzed || !supportsHighlights()) return undefined
    const flat = findings.length ? flatTextOf(field) : null
    const plain = findings.length ? plainOfHtml(liveHtml) : null
    const targets = []
    for (const finding of findings) {
      if (!isUnderlinable(finding)) continue
      const source = mapFinding(finding, flat, plain)
      if (source) targets.push({ source, finding })
    }
    const clear = draw(field, live, targets, (delayed) => {
      const by = { blocking: [], major: [], minor: [], info: [] }
      for (const { source, finding } of targets) {
        if (!delayed?.has(source)) by[finding.severity]?.push(source)
      }
      setQualityRanges(editorId, by)
    })
    return () => {
      clear?.()
      clearQualityRanges(editorId)
    }
  }, [editorId, findings, underline, mapFinding, draw, liveHtml, live])

  const locate = (f) => {
    const r = mapFinding(f)
    if (!r) return
    ref.current?.focus()
    const sel = window.getSelection()
    sel.removeAllRanges()
    sel.addRange(r)
    r.startContainer.parentElement?.scrollIntoView?.({ block: 'nearest' })
  }

  // Liste açıkken yazılırsa yeni sonuç gelene kadar yüksekliği korunur, altındaki alan kaymaz.
  const hintsListed = hintsOpen && findings.length > 0
  const hintsWaiting = hintsOpen && !live.analyzed && !live.error && !isBlankHtml(liveHtml)
  useLayoutEffect(() => {
    const box = hintBox.current
    if (!box) return
    box.style.minHeight = hintsWaiting && hintHeight.current ? `${hintHeight.current}px` : ''
    if (hintsListed) hintHeight.current = box.offsetHeight
  })

  if (readOnly) {
    return (
      <RichContent
        html={value}
        onDiagramComments={onDiagramComments}
        plain={plain}
        minHeight={minHeight}
        entity={entity}
        emptyText={emptyText}
      />
    )
  }

  const counts = countBySeverity(findings)
  const activeFilter = counts[hintFilter] ? hintFilter : 'all'
  const filteredHints =
    activeFilter === 'all' ? findings : findings.filter((f) => f.severity === activeFilter)
  function drawingAction(key, run, options) {
    return {
      key,
      label: diagramText(key),
      ...options,
      onSelect: () => {
        const { image, source } = diagramMenu
        if (writableDrawing(image) && image.getAttribute(DIAGRAM_ATTR) === source) run(image)
      },
    }
  }

  function captureAction(event) {
    if (!event.currentTarget.contains(event.target)) return
    if (event.type === 'click' && event.detail > 0) return
    if (event.target.closest('[data-context-button]') || event.type === 'contextmenu') remember()
  }
  const menuTarget = {
    ...actionTarget,
    onPointerDownCapture: captureAction,
    onContextMenuCapture: captureAction,
    onKeyDownCapture: captureAction,
    onClickCapture: captureAction,
  }
  const textAction = (key, label, run, options) => ({
    key,
    label,
    ...options,
    onSelect: () => {
      if (resume()) run()
    },
  })
  const textActions = [
    pid && textAction('item', en ? 'Reference an item' : 'Maddeye atıf ekle', openItemPicker),
    pid &&
      textAction('doc', en ? 'Reference a document' : 'Dokümana atıf ekle', () =>
        openDialog('doc'),
      ),
    textAction('table', t('rte.table.insert'), () => togglePanel('table')),
    pid && textAction('diagram', diagramText('insert'), () => openDiagram()),
    pid && textAction('image', t('rte.image'), () => openDialog('image')),
    textAction('symbol', t('rte.symbol'), () => togglePanel('symbol')),
    textAction('formula', t('rte.formula'), () => togglePanel('formula')),
    textAction('clear', t('rte.clear.label'), clearFormat, { separatorBefore: true }),
  ]
  const limits = tbl && ref.current?.contains(tbl.cell) ? tableLimits(tbl) : null
  function requestDelete(key) {
    if (!writable() || !limits || limits[key] || !ref.current.contains(tbl.cell)) return
    setTableDelete({
      key,
      cell: tbl.cell,
      table: tbl.table,
      snapshot: cleanEditorHtml(tbl.table.outerHTML),
    })
  }
  function confirmDelete() {
    setTableDelete(null)
    const { key, cell, table, snapshot } = tableDelete
    if (
      !writable() ||
      tbl?.cell !== cell ||
      tbl.table !== table ||
      !ref.current.contains(table) ||
      cleanEditorHtml(table.outerHTML) !== snapshot
    )
      return
    const blocked = tableLimits(tbl)
    if (!blocked || blocked[key]) return
    tableOp({ rowDelete: deleteRow, colDelete: deleteColumn, delete: deleteTable }[key])
  }
  function field(input) {
    const cell = tbl.cell
    // Focus after the menu has returned focus to its opener.
    queueMicrotask(() => {
      if (!writable() || !ref.current.contains(cell)) return
      input.current?.focus()
      input.current?.select()
    })
  }
  function cellAction(key, run, options) {
    const disabled = Boolean(limits[key])
    return {
      key,
      label: t('rte.table.' + key),
      ...options,
      disabled,
      reason: disabled
        ? key.endsWith('Delete')
          ? en
            ? 'Use Delete Table to remove the entire table.'
            : 'Tablonun tamamını kaldırmak için Tabloyu sil işlemini kullanın.'
          : en
            ? 'The cell spans do not allow this action.'
            : 'Hücre yapısı bu işleme uygun değil.'
        : undefined,
      onSelect: () => {
        if (!disabled && writable() && ref.current.contains(tbl.cell) && resume()) run()
      },
    }
  }
  // Seçili ayar menüde işaretle, ekran okuyucuda sözle belli olur.
  const cellChoice = (key, label, on, run, options) =>
    cellAction(key, run, {
      ...options,
      label: (
        <>
          {label}
          {on && <span className="sr-only">, {t('rte.table.selected')}</span>}
        </>
      ),
      icon: on ? <IconCheck size={16} /> : <span className="block h-4 w-4 shrink-0" />,
    })
  const align = limits && cellAlign(tbl.cell)
  const cellActions = limits && [
    cellAction('rowAbove', () => tableOp(insertRow, 'above'), { primary: true }),
    cellAction('rowBelow', () => tableOp(insertRow, 'below'), { primary: true }),
    cellAction('colLeft', () => tableOp(insertColumn, 'left'), { primary: true }),
    cellAction('colRight', () => tableOp(insertColumn, 'right'), { primary: true }),
    cellAction('mergeRight', () => tableOp(mergeRight), { separatorBefore: true }),
    cellAction('mergeDown', () => tableOp(mergeDown)),
    cellAction('split', () => tableOp(splitCell)),
    cellChoice('header', t('rte.table.headerRow'), hasHeaderRow(tbl.table), () =>
      tableOp(toggleHeaderRow),
    ),
    ...['left', 'center', 'right'].map((a, i) =>
      cellChoice(
        'align-' + a,
        t(`rte.table.align.${a}`),
        align === a,
        () => tableOp(setColumnAlign, align === a ? '' : a),
        { separatorBefore: i === 0 },
      ),
    ),
    cellAction('width', () => field(widthInput)),
    cellAction('caption', () => field(captionInput)),
    cellAction('rowDelete', () => requestDelete('rowDelete'), {
      danger: true,
      separatorBefore: true,
    }),
    cellAction('colDelete', () => requestDelete('colDelete'), { danger: true }),
    cellAction('delete', () => requestDelete('delete'), { danger: true, separatorBefore: true }),
  ]
  const tableTools = limits && (
    <MediaProperties
      en={en}
      {...menuTarget}
      aria-label={t('rte.table.toolbar')}
      data-testid="table-toolbar"
      data-tick={tick}
    >
      {!paused && (
        <ContextActions
          label={en ? 'Table actions' : 'Tablo işlemleri'}
          items={cellActions}
          testId="rte-table-actions"
          className="!w-auto gap-1.5 border border-ui-line bg-ui-surface px-2.5 text-xs font-semibold"
          trigger={
            <>
              <IconList size={16} />
              {en ? 'Table actions' : 'Tablo işlemleri'}
            </>
          }
        />
      )}
      <label className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300">
        {t('rte.table.width')}
        <input
          ref={widthInput}
          key={`w-${tick}-${tbl.cell.cellIndex}`}
          defaultValue={columnWidth(tbl.table, tbl.cell)}
          placeholder="120px"
          aria-label={t('rte.table.width')}
          data-testid="tbl-width"
          onBlur={(e) => {
            const v = e.target.value.trim()
            if (v !== columnWidth(tbl.table, tbl.cell)) tableOp(setColumnWidth, v)
          }}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          className="h-7 w-20 rounded border border-slate-300 bg-white px-1.5 text-xs dark:border-slate-600 dark:bg-slate-800"
        />
      </label>
      <label className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300">
        {t('rte.table.caption')}
        <input
          ref={captionInput}
          key={`c-${tick}`}
          defaultValue={getCaption(tbl.table)}
          aria-label={t('rte.table.caption')}
          data-testid="tbl-caption"
          onBlur={(e) => {
            if (e.target.value !== getCaption(tbl.table))
              tableOp((tb) => setCaption(tb, e.target.value))
          }}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          className="h-7 w-36 rounded border border-slate-300 bg-white px-1.5 text-xs dark:border-slate-600 dark:bg-slate-800"
        />
      </label>
    </MediaProperties>
  )

  return (
    <div className="relative overflow-hidden rounded-lg border border-slate-300 dark:border-slate-600">
      {/* Arac cubugu */}
      <div
        {...menuTarget}
        role="toolbar"
        aria-label={t('rte.toolbar')}
        aria-controls={editorId}
        className="flex flex-wrap items-center gap-0 border-b border-slate-200 bg-slate-50 px-0.5 py-1 dark:border-slate-700 dark:bg-slate-800/60"
      >
        <Btn onClick={() => exec('bold')} title={t('rte.bold')}>
          <span className="font-black">B</span>
        </Btn>
        <Btn onClick={() => exec('italic')} title={t('rte.italic')}>
          <span className="italic">I</span>
        </Btn>
        <Btn onClick={() => exec('underline')} title={t('rte.underline')}>
          <span className="underline">U</span>
        </Btn>
        <Btn onClick={() => exec('strikeThrough')} title={t('rte.strike')} testId="rte-strike">
          <span className="line-through">S</span>
        </Btn>
        <Btn onClick={() => exec('subscript')} title={t('rte.sub')} testId="rte-sub">
          x<sub>2</sub>
        </Btn>
        <Btn onClick={() => exec('superscript')} title={t('rte.sup')} testId="rte-sup">
          x<sup>2</sup>
        </Btn>

        <Sep />

        <Btn onClick={() => exec('insertUnorderedList')} title={t('rte.ul')} testId="rte-ul">
          •
        </Btn>
        <Btn onClick={() => exec('insertOrderedList')} title={t('rte.ol')} testId="rte-ol">
          1.
        </Btn>
        <Btn
          buttonRef={listButton}
          title={en ? 'List style and indent' : 'Liste biçimi ve girinti'}
          expanded={dlg === 'lists'}
          testId="rte-list-options"
          onClick={() => togglePanel('lists')}
        >
          ⌄
        </Btn>
        {!paused &&
          dlg === 'lists' &&
          createPortal(
            <div
              ref={popup}
              role="group"
              aria-label={en ? 'List options' : 'Liste seçenekleri'}
              style={{ visibility: 'hidden' }}
              className="fixed z-[1500] grid w-60 grid-cols-2 gap-1 overflow-y-auto rounded-xl border border-ui-line bg-ui-surface p-2 text-[13px] text-ui-text shadow-e3"
              onPointerDown={(e) => e.stopPropagation()}
            >
              {[
                ['1', '1.  2.  3.', en ? 'Numbers' : 'Numaralar'],
                ['bullet', '•  •  •', en ? 'Bullets' : 'Madde işaretleri'],
                ['a', 'a.  b.  c.', en ? 'Lowercase' : 'Küçük harf'],
                ['A', 'A.  B.  C.', en ? 'Uppercase' : 'Büyük harf'],
                ['i', 'i.  ii.  iii.', en ? 'Lower roman' : 'Küçük romen'],
                ['I', 'I.  II.  III.', en ? 'Upper roman' : 'Büyük romen'],
                ['outdent', '←  ⇧ Tab', en ? 'Outdent' : 'Girintiyi azalt'],
                ['indent', '→  Tab', en ? 'Indent' : 'Girintiyi artır'],
              ].map(([action, example, label]) => (
                <button
                  key={action}
                  type="button"
                  aria-label={label}
                  onMouseDown={(e) => e.preventDefault()}
                  className="ui-focus rounded-md px-1 py-1.5 hover:bg-ui-accent-soft"
                  onClick={() => selectListStyle(action)}
                >
                  <span className="block font-semibold">{example}</span>
                  <span className="text-[11px] text-ui-text-2">{label}</span>
                </button>
              ))}
            </div>,
            document.body,
          )}

        <Sep />

        <span className="relative">
          <Btn
            buttonRef={tableButton}
            expanded={dlg === 'table'}
            onClick={() => togglePanel('table')}
            title={t('rte.table.insert')}
            testId="rte-table"
          >
            <IconMatrix size={16} />
          </Btn>
          {!paused &&
            dlg === 'table' &&
            createPortal(
              <div
                ref={popup}
                role="dialog"
                aria-label={t('rte.table.insert')}
                data-testid="table-insert-pop"
                style={{ visibility: 'hidden' }}
                className="fixed z-[1500] w-60 space-y-3 overflow-y-auto rounded-xl border border-ui-line bg-ui-surface p-3 text-[13px] font-normal text-ui-text shadow-e3"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && e.target.type === 'number') {
                    e.preventDefault()
                    e.stopPropagation()
                    insertTable()
                  }
                }}
              >
                <div className="flex items-center gap-2 font-semibold">
                  <IconMatrix size={15} />
                  {t('rte.table.insert')}
                </div>
                <label className="flex items-center justify-between gap-2">
                  {t('rte.table.rows')}
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={tableSize.rows}
                    data-testid="table-rows"
                    autoFocus
                    onChange={(e) =>
                      setTableSize((s) => ({ ...s, rows: Number(e.target.value) || 1 }))
                    }
                    className="h-7 w-16 rounded border border-slate-300 px-1.5 dark:border-slate-600 dark:bg-slate-900"
                  />
                </label>
                <label className="flex items-center justify-between gap-2">
                  {t('rte.table.cols')}
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={tableSize.cols}
                    data-testid="table-cols"
                    onChange={(e) =>
                      setTableSize((s) => ({ ...s, cols: Number(e.target.value) || 1 }))
                    }
                    className="h-7 w-16 rounded border border-slate-300 px-1.5 dark:border-slate-600 dark:bg-slate-900"
                  />
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={tableSize.header}
                    onChange={(e) => setTableSize((s) => ({ ...s, header: e.target.checked }))}
                    data-testid="table-header"
                  />
                  {t('rte.table.headerRow')}
                </label>
                <div className="ui-dialog-actions">
                  <button
                    type="button"
                    className="btn-primary !px-2 !py-1 text-xs"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={insertTable}
                    data-testid="table-insert"
                  >
                    {t('rte.table.add')}
                  </button>
                  <button
                    type="button"
                    className="btn-secondary !px-2 !py-1 text-xs"
                    onClick={closeDialog}
                  >
                    {t('rte.cancel')}
                  </button>
                </div>
              </div>,
              document.fullscreenElement || document.body,
            )}
        </span>
        <Btn onClick={() => openDialog('image')} title={t('rte.image')} testId="rte-image">
          <IconImage size={16} />
        </Btn>
        <Btn
          onClick={() => openDiagram()}
          title={diagramText('insert')}
          disabled={!pid || paused}
          testId="rte-diagram"
        >
          <svg
            aria-hidden="true"
            width="16"
            height="16"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          >
            <rect x="1" y="2" width="8" height="6" rx="1" />
            <path d="M5 8v7h5m-3-3 3 3-3 3" />
            <ellipse cx="15" cy="15" rx="4" ry="3" />
          </svg>
        </Btn>
        <Sep />
        <Btn onClick={openItemPicker} title={t('rte.ref.item')} testId="rte-ref-item">
          #
        </Btn>
        <Btn onClick={() => openDialog('doc')} title={t('rte.ref.doc')} testId="rte-ref-doc">
          §
        </Btn>
        <Btn onClick={() => openDialog('link')} title={t('rte.link')} testId="rte-link">
          <Mark>🔗</Mark>
        </Btn>

        <Sep />
        <Btn
          onClick={() => togglePanel('symbol')}
          title={t('rte.symbol')}
          active={dlg === 'symbol'}
          buttonRef={symbolButton}
          expanded={dlg === 'symbol'}
          testId="rte-symbol"
        >
          Ω
        </Btn>
        <Btn
          onClick={() => togglePanel('formula')}
          title={t('rte.formula')}
          active={dlg === 'formula'}
          buttonRef={formulaButton}
          expanded={dlg === 'formula'}
          testId="rte-formula"
        >
          <span className="font-serif font-normal italic">ƒx</span>
        </Btn>
        <Btn
          onClick={clearFormat}
          title={t('rte.clear')}
          label={t('rte.clear.label')}
          testId="rte-clear"
        >
          <span aria-hidden="true" className="line-through decoration-2">
            T
          </span>
          <span aria-hidden="true" className="text-xs font-normal">
            x
          </span>
        </Btn>

        {!paused && (
          <ContextActions
            label={en ? 'Text actions' : 'Metin işlemleri'}
            items={textActions}
            testId="rte-text-actions"
          />
        )}
        {quality && <span className="flex-1" />}
        {quality && (
          <Btn
            onClick={() => setHints((h) => !h)}
            title={`${t('rte.hints')} · ${t('rte.hints.nonBlocking')}`}
            label={t('rte.hints')}
            active={hints}
            testId="rte-hints-toggle"
          >
            <IconCheckCircle size={16} />
          </Btn>
        )}
      </div>
      {dlg === 'symbol' && (
        <div
          role="group"
          aria-label={t('rte.symbol')}
          data-testid="rte-symbol-panel"
          ref={popup}
          className="flex flex-wrap gap-0.5 border-b border-slate-200 bg-white p-1.5 dark:border-slate-700 dark:bg-slate-800"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation()
              closeDialog()
            }
          }}
        >
          {SYMBOLS.map((ch) => (
            <button
              key={ch}
              type="button"
              title={ch}
              aria-label={ch}
              data-testid="rte-symbol-item"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertSymbol(ch)}
              className="ui-focus h-7 w-7 rounded text-sm text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {ch}
            </button>
          ))}
        </div>
      )}
      {dlg === 'formula' && (
        <div
          role="group"
          aria-label={t('rte.formula')}
          data-testid="rte-formula-panel"
          ref={popup}
          className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white p-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation()
              closeDialog()
            }
          }}
        >
          <input
            autoFocus
            value={formula}
            onChange={(e) => setFormula(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
                e.preventDefault()
                e.stopPropagation()
                insertFormula()
              }
            }}
            aria-label={t('rte.formula.input')}
            title={t('rte.formula.help')}
            placeholder={t('rte.formula.ph')}
            data-testid="rte-formula-input"
            className="h-7 min-w-0 flex-1 rounded border border-slate-300 bg-white px-1.5 font-mono text-xs dark:border-slate-600 dark:bg-slate-900"
          />
          <span
            data-testid="rte-formula-preview"
            aria-label={t('rte.formula.preview')}
            className="min-w-[3rem] text-sm text-slate-800 dark:text-slate-100"
            style={{ fontFamily: "'Cambria Math', 'Times New Roman', serif", fontStyle: 'italic' }}
            dangerouslySetInnerHTML={{ __html: formulaInnerHtml(formula) }}
          />
          <button
            type="button"
            className="btn-primary px-2 py-1 text-xs"
            onMouseDown={(e) => e.preventDefault()}
            onClick={insertFormula}
            disabled={!formula.trim()}
            data-testid="rte-formula-insert"
          >
            {t('rte.formula.insert')}
          </button>
        </div>
      )}
      {propertyImage && !paused && ref.current?.contains(propertyImage.image) ? (
        <ImageProperties
          target={propertyImage}
          en={en}
          close={closeImageProperties}
          apply={applyImageProperties}
        />
      ) : (
        tableTools
      )}
      {cellMenu && cellActions && tbl.cell === cellMenu.cell && !paused && (
        <MapContextMenu
          label={en ? 'Table actions' : 'Tablo işlemleri'}
          anchor={cellMenu}
          portalTarget={
            ref.current?.closest('[role="dialog"]') || document.fullscreenElement || document.body
          }
          items={cellActions}
          testId="rte-cell-menu"
          onClose={() => setCellMenu(null)}
        />
      )}
      {tableDelete &&
        !paused &&
        createPortal(
          <Modal
            open
            persistent
            maxWidth="max-w-md"
            title={t('rte.table.' + tableDelete.key)}
            onClose={() => setTableDelete(null)}
            footer={
              <>
                <button type="button" className="btn-danger" onClick={confirmDelete}>
                  {t('rte.table.' + tableDelete.key)}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setTableDelete(null)}
                >
                  {t('rte.cancel')}
                </button>
              </>
            }
          >
            {en
              ? 'The contents will also be deleted. Continue?'
              : 'İçerik de silinecek. Devam etmek istiyor musunuz?'}
          </Modal>,
          document.fullscreenElement || document.body,
        )}

      {(uploading > 0 || uploadNote) && (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-3 py-1 text-xs dark:border-slate-700">
          {uploading > 0 && (
            <span
              role="status"
              data-testid="rte-upload-status"
              className="text-slate-500 dark:text-slate-400"
            >
              {t('rte.img.uploading')}
            </span>
          )}
          {uploadNote && (
            <span role="alert" data-testid="rte-upload-error" className="text-ui-err">
              {uploadNote}
            </span>
          )}
        </div>
      )}

      {/* Yazim alani */}
      <div
        ref={ref}
        id={editorId}
        data-testid={testId}
        role="textbox"
        aria-multiline="true"
        aria-label={ariaLabel || t('rte.editor')}
        contentEditable
        suppressContentEditableWarning
        onClick={(e) => {
          if (e.target.matches(ordinaryImage)) return openImageProperties(e)
          if (propertyImage) setTbl(cellOf(e.target, ref.current))
          setPropertyImage(null)
          activateDiagram(e)
        }}
        onMouseDown={(e) => {
          if (e.button !== 2 || e.shiftKey || !writable()) return
          if (tableEdge(e, ref.current) || writableDrawing(e.target)) {
            // Preserve the range before the browser moves the caret to the border.
            if (!textSelected(ref.current)) {
              saveSelection()
              e.preventDefault()
            }
          }
        }}
        onContextMenu={showEditorMenu}
        onInput={(e) => {
          const type = e.nativeEvent.inputType
          if (
            /^format(Bold|Italic|Underline|StrikeThrough|Subscript|Superscript|Remove)$/i.test(type)
          )
            format.flash()
          if (removedDiagram) setRemovedDiagram(null)
          if (propertyImage) setPropertyImage(null)
          if (uploadNote) setUploadNote('')
          emit()
        }}
        onBlur={(e) => {
          if (e.relatedTarget?.closest?.('.diagram-inline-tools')) e.stopPropagation()
          if (e.relatedTarget?.closest?.('.ep-selection-tools')) remember()
          saveSelection()
          emit()
        }}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onDragEnter={onDragOver}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        onKeyUp={saveSelection}
        onMouseUp={saveSelection}
        className={`rte-content rte-editable max-w-none overflow-x-auto px-3 py-2 text-sm text-slate-800 outline-none dark:text-slate-100 ${
          dragging ? 'bg-brand-50/60 ring-2 ring-inset ring-brand-300 dark:bg-brand-900/20' : ''
        }`}
        style={{ minHeight }}
      />
      {selectionTools &&
        !paused &&
        !dlg &&
        !cellMenu &&
        !tableDelete &&
        !diagram &&
        !propertyImage && (
          <SelectionTools
            editor={ref}
            editorId={editorId}
            t={t}
            en={en}
            resume={resume}
            execute={(command) => writable() && exec(command)}
          />
        )}
      <span ref={format.layer} className="rte-paint-layer" aria-hidden="true" />
      {underline && <span ref={inkLayer} className="rte-paint-layer" aria-hidden="true" />}
      {imageDetails &&
        !paused &&
        ref.current?.contains(imageDetails.image) &&
        createPortal(
          <DiagramImageDialog
            {...imageDetails}
            close={() => setImageDetails(null)}
            save={saveAlt}
          />,
          document.fullscreenElement || document.body,
        )}
      {sizingImage && !paused && ref.current?.contains(sizingImage) && (
        <DiagramInlineTools
          key={sizingImage.getAttribute('data-file-id')}
          image={sizingImage}
          onResize={resizeDiagram}
          onEdit={(image) => writableDrawing(image) && openDiagram(image)}
          onDetails={showImageDetails}
          onDelete={removeDiagram}
          close={() => setSizingImage(null)}
        />
      )}
      {diagramMenu && !paused && ref.current?.contains(diagramMenu.image) && (
        <MapContextMenu
          anchor={diagramMenu}
          label={editDiagramLabel}
          portalTarget={
            ref.current?.closest('[role="dialog"]') || document.fullscreenElement || document.body
          }
          onClose={() => setDiagramMenu(null)}
          items={[
            drawingAction('documentSize', setSizingImage),
            drawingAction('edit', openDiagram),
            drawingAction('largeView', (image) => showImageDetails(image, false)),
            drawingAction('editAlt', (image) => showImageDetails(image, true)),
            drawingAction('deleteDrawing', removeDiagram, { danger: true, separatorBefore: true }),
          ]}
        />
      )}
      {removedDiagram &&
        !paused &&
        liveHtml === removedDiagram.snapshot &&
        removedDiagram.root === ref.current &&
        removedDiagram.root.contains(removedDiagram.parent) &&
        removedDiagram.range.startContainer === removedDiagram.parent &&
        removedDiagram.range.startOffset === removedDiagram.offset && (
          <div
            role="status"
            className="flex items-center justify-between gap-3 border-t border-ui-line px-3 py-1.5 text-xs text-ui-text-2"
          >
            {diagramText('drawingRemoved')}
            <button
              type="button"
              className="ui-focus font-semibold text-ui-accent"
              onClick={restoreDiagram}
            >
              {diagramText('undo')}
            </button>
          </div>
        )}

      {/* Yazım önerileri: tek satırın yeri sabittir, içi boş kalabilir. Liste satıra basınca açılır. */}
      {quality && hints && (
        <div
          ref={hintBox}
          role="group"
          aria-label={t('rte.hints.title')}
          data-testid="rte-hints"
          className="border-t border-slate-200 dark:border-slate-700"
        >
          <div
            data-testid="rte-hints-row"
            className="flex min-h-[1.75rem] items-center gap-2 px-1 text-xs"
          >
            {!live.busy && live.error && (
              <p
                data-testid="rte-hints-error"
                className="px-2 py-1 text-slate-500 dark:text-slate-400"
              >
                {t('rte.hints.unavailable')}
              </p>
            )}
            <QualityResolution change={live.resolution} />
            {findings.length > 0 && (
              <button
                type="button"
                aria-expanded={hintsOpen}
                onClick={() => setHintsOpen((o) => !o)}
                title={`${t('rte.hints.detail', { b: counts.blocking, m: counts.major })} ${t('rte.hints.nonBlocking')}`}
                data-testid="rte-hints-summary"
                className="ui-focus flex shrink-0 items-center gap-2 rounded px-2 py-1 text-left text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/60"
              >
                <span aria-hidden="true">
                  <Mark>{hintsOpen ? '▾' : '▸'}</Mark>
                </span>
                <span data-testid="rte-hints-count" className="font-semibold">
                  {t(findings.length === 1 ? 'qa.warn.one' : 'rte.hints.count', {
                    n: findings.length,
                  })}
                </span>
                {live.score != null && (
                  <span
                    data-testid="rte-hints-score"
                    className="text-slate-500 dark:text-slate-400"
                  >
                    · {t('rte.hints.score', { n: Math.round(live.score) })}
                  </span>
                )}
              </button>
            )}
          </div>
          {hintsListed && (
            <div className="max-h-64 overflow-auto border-t border-ui-line">
              {findings.length > 1 && (
                <div
                  role="group"
                  aria-label={t('rte.hints.filter')}
                  className="sticky top-0 z-10 flex flex-wrap gap-1 border-b border-ui-line bg-ui-surface px-2 py-1.5"
                >
                  {['all', 'blocking', 'major', 'minor', 'info']
                    .filter((k) => k === 'all' || counts[k])
                    .map((k) => (
                      <button
                        key={k}
                        type="button"
                        aria-pressed={activeFilter === k}
                        className={
                          'ui-focus rounded-md px-2 py-1 text-xs font-medium ' +
                          (activeFilter === k
                            ? 'bg-ui-accent-soft text-ui-accent-soft-fg'
                            : 'text-ui-text-2 hover:bg-ui-surface-2')
                        }
                        onClick={() => setHintFilter(k)}
                      >
                        {k === 'all' ? t('rte.hints.all') : t('qa.sev.' + k)} ·{' '}
                        {k === 'all' ? findings.length : counts[k]}
                      </button>
                    ))}
                </div>
              )}
              <FindingList
                findings={filteredHints}
                onSelect={locate}
                dense
                testId="rte-hint-list"
              />
            </div>
          )}
        </div>
      )}

      <RefPicker
        open={dlg === 'item' || dlg === 'doc'}
        mode={dlg === 'doc' ? 'doc' : 'item'}
        projectId={pid}
        initialQuery={refQuery}
        onPick={insertRef}
        onClose={() => {
          setDlg(null)
          // "#" yazılıp vazgeçildiyse karakter olduğu gibi bırakılır.
          const hash = dlg === 'item' && hashTrig.current
          hashTrig.current = false
          if (resume() && hash && savedRange.current.collapsed) {
            document.execCommand?.('insertText', false, '#')
            emit()
          }
        }}
      />
      <LinkDialog
        open={dlg === 'link'}
        initialText={savedRange.current ? savedRange.current.toString() : ''}
        onSubmit={insertLink}
        onClose={closeDialog}
      />
      {diagram &&
        !paused &&
        createPortal(
          <DiagramDialog
            initial={diagram.initial}
            originalImage={diagram.original}
            initialFile={diagram.initialFile}
            editing={Boolean(diagram.original)}
            initialAlt={diagram.original?.alt || ''}
            onSave={saveDiagram}
            onClose={closeDiagram}
          />,
          document.fullscreenElement || document.body,
        )}
      <ImageDialog
        documentId={imageDoc?.id}
        open={dlg === 'image'}
        projectId={pid}
        itemClearance={itemClearance}
        onSubmit={insertImage}
        onClose={closeDialog}
      />
    </div>
  )
}
