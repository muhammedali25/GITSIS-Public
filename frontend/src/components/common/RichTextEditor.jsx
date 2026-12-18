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
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useRichProject, useImageDocument } from '../../context/RichTextContext.js'
import { createPortal } from 'react-dom'
import { useDocumentWindow } from '../../context/DocumentWindow.jsx'
import useViewportPopup from '../../hooks/useViewportPopup.js'
import usePopupDismiss from '../../hooks/usePopupDismiss.js'
import RichContent from '../rich/RichContent.jsx'
import { ImageDialog, LinkDialog, RefPicker } from '../rich/RichDialogs.jsx'
import {
  fileStamp,
  isRichImageFile,
  richImageAlt,
  richImageUploadFile,
  uploadRichImage,
} from '../rich/richImageUpload.js'
import { IconCheckCircle, IconImage, IconMatrix } from './Icons.jsx'
import { SYMBOLS, formulaHtml, formulaInnerHtml } from '../rich/formula.js'
import FindingList from '../quality/FindingList.jsx'
import { useLiveQuality } from '../quality/useLiveQuality.js'
import { sortFindings, countBySeverity, isUnderlinable } from '../quality/qualityUtils.js'
import {
  clearQualityRanges,
  setQualityRanges,
  supportsHighlights,
} from '../../utils/qualityHighlights.js'
import { useT } from '../rich/useT.js'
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
      className={`flex h-8 min-w-6 shrink-0 items-center justify-center rounded-md px-0.5 text-sm font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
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

/** Düzenleyicideki özel öğeleri (kütüphane görseli Blob'u, atıf bağlantıları) hazırlar. */
function decorate(root, pid) {
  for (const a of root.querySelectorAll('a[data-item-id],a[data-doc-id]'))
    a.setAttribute('contenteditable', 'false')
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
  minHeight = 200,
  ariaLabel,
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
  const pid = useRichProject()
  const { paused } = useDocumentWindow()
  const pausedRef = useRef(paused)
  pausedRef.current = paused
  const imageDoc = useImageDocument()
  const itemClearance = imageDoc?.clearanceLevel ?? fallbackLevel
  const editorId = useId()
  const ref = useRef(null)
  const lastClean = useRef(null)
  const savedRange = useRef(null)
  const [tbl, setTbl] = useState(null) // { table, cell }
  const [tick, setTick] = useState(0)
  const [dlg, setDlg] = useState(null) // 'item' | 'doc' | 'link' | 'image' | 'table'
  const [tableSize, setTableSize] = useState({ rows: 3, cols: 3, header: true })
  const tableButton = useRef(null)
  const symbolButton = useRef(null)
  const formulaButton = useRef(null)
  const popup = useRef(null)
  const trigger = dlg === 'formula' ? formulaButton : dlg === 'symbol' ? symbolButton : tableButton
  useViewportPopup(!paused && dlg === 'table', tableButton, popup, { align: 'start', gap: 5 })
  usePopupDismiss(!paused && ['formula', 'symbol', 'table'].includes(dlg), trigger, popup, (restore) => {
    setDlg(null)
    if (restore) trigger.current?.focus({ preventScroll: true })
  })
  const [liveHtml, setLiveHtml] = useState(() => cleanEditorHtml(value))
  const [hints, setHints] = useState(true)
  const [hintsOpen, setHintsOpen] = useState(false)
  const [hintFilter, setHintFilter] = useState('all')
  const [formula, setFormula] = useState('')
  const [refQuery, setRefQuery] = useState('')
  const hashTrig = useRef(false)
  const [uploading, setUploading] = useState(0)
  const [uploadNote, setUploadNote] = useState('')
  const [dragging, setDragging] = useState(false)

  // Disaridan gelen degeri yalnizca (indirgenmis hali) farkliysa yaz: imleci ve secimi bozmamak icin.
  useEffect(() => {
    const el = ref.current
    if (!el || readOnly) return
    const c = cleanEditorHtml(value || '')
    if (lastClean.current === null || c !== lastClean.current) {
      el.innerHTML = value || ''
      lastClean.current = c
      setLiveHtml(c)
      decorate(el, pid)
    }
  }, [value, readOnly, pid])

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
    ref.current?.focus()
    document.execCommand?.(cmd, false, arg)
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
  const saveSelection = () => {
    const sel = window.getSelection?.()
    if (sel && sel.rangeCount && ref.current?.contains(sel.anchorNode))
      savedRange.current = sel.getRangeAt(0).cloneRange()
  }
  const restoreSelection = () => {
    const sel = window.getSelection?.()
    if (sel && savedRange.current) {
      sel.removeAllRanges()
      sel.addRange(savedRange.current)
    }
  }

  // Tablo baglami: imlec bir hucrenin icindeyse tablo araclari acilir.
  useEffect(() => {
    if (paused || readOnly) return undefined
    const onSel = () => {
      const el = ref.current
      const sel = window.getSelection?.()
      if (!el || !sel || !sel.anchorNode || !el.contains(sel.anchorNode)) return
      const hit = cellOf(sel.anchorNode, el)
      setTbl((cur) => (cur?.cell === hit?.cell && cur?.table === hit?.table ? cur : hit))
    }
    document.addEventListener('selectionchange', onSel)
    return () => document.removeEventListener('selectionchange', onSel)
  }, [paused, readOnly])

  const tableOp = (fn, ...args) => {
    if (!tbl) return
    const pos = cellPos(tbl.table, tbl.cell)
    fn(tbl.table, tbl.cell, ...args)
    if (!tbl.table.isConnected) setTbl(null)
    else if (!tbl.cell.isConnected) {
      // Hücre değişti (başlık satırı, silme): aynı ızgara konumundaki hücreye geç ve imleci oraya koy.
      const next = pos ? cellAtPos(tbl.table, pos) : null
      if (next) {
        const r = document.createRange()
        r.selectNodeContents(next)
        r.collapse(true)
        const sel = window.getSelection()
        sel.removeAllRanges()
        sel.addRange(r)
        setTbl({ table: tbl.table, cell: next })
      } else setTbl(null)
    }
    setTick((n) => n + 1)
    decorate(ref.current, pid)
    emit()
  }

  const onKeyDown = (e) => {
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
    // "#" yeni bir sözcüğün başında: iç öğe atfı seçici
    if (e.key === '#' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const sel = window.getSelection()
      const node = sel?.anchorNode
      const before =
        node?.nodeType === 3 ? (node.nodeValue || '').slice(0, sel.anchorOffset).slice(-1) : ''
      if (!before || /\s/.test(before)) {
        e.preventDefault()
        saveSelection()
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
    const html = dt?.getData('text/html')
    const cleaned = html ? cleanEditorHtml(html) : ''
    // Yalnız görsel (ekran görüntüsü): anlamlı HTML yoksa dosya yüklenir. Word / Excel'den gelen
    // tablo ya da metin HTML taşır (yanında görüntüsü de olsa); o yol aynen sürer.
    const files = clipboardFiles(dt)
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
    addImageFiles(files, dropRange(e), false)
  }

  // --- Eklemeler --------------------------------------------------------------------------------------
  const openDialog = (name) => {
    saveSelection()
    setDlg(name)
  }
  const closeDialog = () => {
    setDlg(null)
    ref.current?.focus()
  }
  const togglePanel = (name) => {
    if (dlg === name) {
      setDlg(null)
      return
    }
    saveSelection()
    if (name === 'formula') setFormula('')
    setDlg(name)
  }
  const insertSymbol = (ch) => {
    setDlg(null)
    insertTextAtCaret(ch)
  }
  const insertFormula = () => {
    const html = formulaHtml(formula)
    if (!html) return
    setDlg(null)
    setFormula('')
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
    insertHtml(`<a href="${escAttr(url)}">${esc(text)}</a>&nbsp;`)
  }
  const insertImage = ({ fileId, alt, width }) => {
    setDlg(null)
    insertHtml(
      `<img data-file-id="${escAttr(fileId)}" alt="${escAttr(alt)}"${width ? ` width="${width}"` : ''}>`,
    )
  }
  const insertTable = () => {
    setDlg(null)
    insertHtml(`${newTableHtml(tableSize.rows, tableSize.cols, tableSize.header)}<p><br></p>`)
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
    (f) => {
      const el = ref.current
      if (!el) return null
      const flat = flatTextOf(el)
      const plainText = plainOfHtml(liveHtml)
      const m = mapPlainRange(flat, plainText, f.start, f.end, f.excerpt)
      return m ? rangeFor(flat, m.fs, m.fe) : null
    },
    [liveHtml],
  )

  // Her düzenleyici yalnız kendi aralıklarını yazar ve siler (adlar sayfa geneldir).
  const underline = !paused && Boolean(quality) && hints && !readOnly
  useEffect(() => {
    if (!underline || !supportsHighlights()) return undefined
    const by = { blocking: [], major: [], minor: [], info: [] }
    for (const f of findings.filter(isUnderlinable)) {
      const r = mapFinding(f)
      if (r && by[f.severity]) by[f.severity].push(r)
    }
    setQualityRanges(editorId, by)
    return () => clearQualityRanges(editorId)
  }, [editorId, findings, underline, mapFinding])

  const locate = (f) => {
    const r = mapFinding(f)
    if (!r) return
    ref.current?.focus()
    const sel = window.getSelection()
    sel.removeAllRanges()
    sel.addRange(r)
    r.startContainer.parentElement?.scrollIntoView?.({ block: 'nearest' })
  }

  if (readOnly) {
    return (
      <RichContent
        html={value}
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
  const tableTools = tbl && (
    <div
      role="toolbar"
      aria-label={t('rte.table.toolbar')}
      data-testid="table-toolbar"
      data-tick={tick}
      className="flex flex-wrap items-center gap-1 border-b border-slate-200 bg-brand-50/50 p-1.5 dark:border-slate-700 dark:bg-slate-800/40"
    >
      <span className="mr-1 text-xs font-bold uppercase tracking-wide text-slate-500">
        {t('rte.table.label')}
      </span>
      <Btn
        onClick={() => tableOp(insertRow, 'above')}
        title={t('rte.table.rowAbove')}
        testId="tbl-row-above"
      >
        ↑▭
      </Btn>
      <Btn
        onClick={() => tableOp(insertRow, 'below')}
        title={t('rte.table.rowBelow')}
        testId="tbl-row-below"
      >
        ↓▭
      </Btn>
      <Btn
        onClick={() => tableOp(deleteRow)}
        title={t('rte.table.rowDelete')}
        testId="tbl-row-delete"
      >
        ✕▭
      </Btn>
      <Sep />
      <Btn
        onClick={() => tableOp(insertColumn, 'left')}
        title={t('rte.table.colLeft')}
        testId="tbl-col-left"
      >
        ←▯
      </Btn>
      <Btn
        onClick={() => tableOp(insertColumn, 'right')}
        title={t('rte.table.colRight')}
        testId="tbl-col-right"
      >
        →▯
      </Btn>
      <Btn
        onClick={() => tableOp(deleteColumn)}
        title={t('rte.table.colDelete')}
        testId="tbl-col-delete"
      >
        ✕▯
      </Btn>
      <Sep />
      <Btn
        onClick={() => tableOp(mergeRight)}
        title={t('rte.table.mergeRight')}
        testId="tbl-merge-right"
      >
        ⊞→
      </Btn>
      <Btn
        onClick={() => tableOp(mergeDown)}
        title={t('rte.table.mergeDown')}
        testId="tbl-merge-down"
      >
        ⊞↓
      </Btn>
      <Btn onClick={() => tableOp(splitCell)} title={t('rte.table.split')} testId="tbl-split">
        ⊟
      </Btn>
      <Sep />
      <Btn
        onClick={() => tableOp((tb) => toggleHeaderRow(tb))}
        title={t('rte.table.header')}
        active={hasHeaderRow(tbl.table)}
        testId="tbl-header"
      >
        H
      </Btn>
      {['left', 'center', 'right'].map((a) => (
        <Btn
          key={a}
          onClick={() => tableOp(setColumnAlign, cellAlign(tbl.cell) === a ? '' : a)}
          title={t(`rte.table.align.${a}`)}
          active={cellAlign(tbl.cell) === a}
          testId={`tbl-align-${a}`}
        >
          {a === 'left' ? '⇤' : a === 'center' ? '⇔' : '⇥'}
        </Btn>
      ))}
      <Sep />
      <label className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300">
        {t('rte.table.width')}
        <input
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
      <Btn
        onClick={() => tableOp((tb) => deleteTable(tb))}
        title={t('rte.table.delete')}
        testId="tbl-delete"
      >
        🗑
      </Btn>
    </div>
  )

  return (
    <div className="overflow-hidden rounded-lg border border-slate-300 dark:border-slate-600">
      {/* Arac cubugu */}
      <div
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
          {!paused && dlg === 'table' &&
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
        <Sep />
        <Btn
          onClick={() => {
            hashTrig.current = false
            setRefQuery('')
            openDialog('item')
          }}
          title={t('rte.ref.item')}
          testId="rte-ref-item"
        >
          #
        </Btn>
        <Btn onClick={() => openDialog('doc')} title={t('rte.ref.doc')} testId="rte-ref-doc">
          §
        </Btn>
        <Btn onClick={() => openDialog('link')} title={t('rte.link')} testId="rte-link">
          🔗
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
      {tableTools}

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
        role="textbox"
        aria-multiline="true"
        aria-label={ariaLabel || t('rte.editor')}
        contentEditable
        suppressContentEditableWarning
        onInput={() => {
          if (uploadNote) setUploadNote('')
          emit()
        }}
        onBlur={emit}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onDragEnter={onDragOver}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        onKeyUp={saveSelection}
        onMouseUp={saveSelection}
        className={`rte-content rte-editable max-w-none px-3 py-2 text-sm text-slate-800 outline-none dark:text-slate-100 ${
          dragging ? 'bg-brand-50/60 ring-2 ring-inset ring-brand-300 dark:bg-brand-900/20' : ''
        }`}
        style={{ minHeight }}
      />

      {/* Yazım ipuçları: söylenecek bir şey yoksa hiçbir şey çizilmez; varsa tek satır özet, tıklayınca liste. */}
      {quality && hints && !live.busy && live.error && (
        <p
          data-testid="rte-hints-error"
          className="border-t border-slate-200 px-3 py-1 text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400"
        >
          {t('rte.hints.unavailable')}
        </p>
      )}
      {quality && hints && findings.length > 0 && (
        <section
          aria-label={t('rte.hints.title')}
          data-testid="rte-hints"
          className="border-t border-slate-200 dark:border-slate-700"
        >
          <button
            type="button"
            aria-expanded={hintsOpen}
            onClick={() => setHintsOpen((o) => !o)}
            title={t('rte.hints.nonBlocking')}
            data-testid="rte-hints-summary"
            className="ui-focus flex w-full items-center gap-2 px-3 py-1 text-left text-xs text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/60"
          >
            <span aria-hidden="true">{hintsOpen ? '▾' : '▸'}</span>
            <span data-testid="rte-hints-count" className="font-semibold">
              {t('rte.hints.count', { n: findings.length, b: counts.blocking, m: counts.major })}
            </span>
            {live.score != null && (
              <span data-testid="rte-hints-score" className="text-slate-500 dark:text-slate-400">
                · {t('rte.hints.score', { n: Math.round(live.score) })}
              </span>
            )}
          </button>
          {hintsOpen && (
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
        </section>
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
          if (dlg === 'item' && hashTrig.current) {
            hashTrig.current = false
            restoreSelection()
            document.execCommand?.('insertText', false, '#')
            emit()
          }
          ref.current?.focus()
        }}
      />
      <LinkDialog
        open={dlg === 'link'}
        initialText={savedRange.current ? savedRange.current.toString() : ''}
        onSubmit={insertLink}
        onClose={closeDialog}
      />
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
