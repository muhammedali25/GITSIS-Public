// ============================================================================
//  RequirementImportModal.jsx  —  Excel/CSV'den gereksinim ice alma.
//  Akis: dosya sec -> sunucu baslik satirini bulur, her kolon icin eslestirme +
//  guven duzeyi onerir -> kullanici duzeltir (degisiklikte on izleme kendiliginden
//  yenilenir) -> satir on izlemesi -> tek islemde ice alma.
//  Cekirdek alana eslesmeyen HER kolon varsayilan olarak oznitelik olarak ice
//  alinir (mevcut tanimla eslesir ya da yeni tanim onerilir); atlanan kolonlar
//  acikca listelenir — hicbir veri sessizce dusurulmez.
//  Hedef GERCEK gereksinim belgesidir: yeni maddeler secilen belgenin sonuna
//  eklenir (belgesiz birakmak acik bir secimdir; bkz. utils/importPlacement.js).
// ============================================================================
import { useEffect, useMemo, useRef, useState } from 'react'
import { requirementTableLabels, tableError, tableRowError } from './requirementTableLabels.js'
import FileField from '../common/FileField.jsx'
import Modal from '../common/Modal.jsx'
import { ImportUndoAction } from '../importHub/ImportUndoPanel.jsx'
import { flowAllowed } from '../importHub/importFlows.js'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useSafeNavigate } from '../../hooks/useSafeNavigate.js'
import { handOffFile } from '../../utils/importHandoff.js'
import { pageNavLabel } from '../../utils/pageLabels.js'
import { getModel } from '../../utils/dataModelStore.js'
import { typeLabel } from '../../utils/valueLabels.js'
import { projectPath } from '../../utils/routes.js'
import {
  listImportTargets,
  sendRequirementImport,
} from '../../services/requirementImportService.js'
import { listSpecDocuments } from '../../services/specDocumentsService.js'
import { describeColumn, defaultSelection, summarizeColumns } from '../../utils/importReport.js'
import {
  importDocuments,
  initialImportChoice,
  targetIdForType,
  targetsForType,
  typesForDocument,
} from '../../utils/importPlacement.js'

// Tablo olmayan belge (Word, PDF, tarama, düz metin) bu sihirbazda işlenmez: mevcut müşteri belgesi
// içe alma akışına (madde ayıklama + OCR) devredilir. Sunucu yolu değişmez.
const SHEET_RE = /\.(xlsx?|csv)$/i
const DOC_RE = /\.(pdf|docx|txt|md|png|jpe?g|tiff?)$/i
const ACCEPT = '.xls,.xlsx,.csv,.pdf,.docx,.txt,.md,.png,.jpg,.jpeg,.tif,.tiff'

const CORE = ['ignore', 'code', 'title', 'description', 'field', 'parent', 'method']
const PAGE = 50
const BADGE = {
  high: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300',
  medium: 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
  low: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
}

export default function RequirementImportModal({
  open,
  onClose,
  initialTargetId,
  // 2b-2: "Excel'den güncelle" önizlemesinde "yeni madde" çıkan satırlar bu SİHİRBAZLA (tek içe aktarma
  // yolu) alınır: dosya hazır gelir, yalnız verilen satır numaraları işaretli başlar.
  initialFile = null,
  initialRows = null,
}) {
  const { projectId, attributeDefs, refresh } = useApp()
  const { can, currentUser } = useAuth()
  const { t, lang } = useLang()
  const labels = requirementTableLabels[lang] || requirementTableLabels.tr
  const go = useSafeNavigate()
  const canPlace = can('manage_documents')
  const [docFile, setDocFile] = useState(null)
  const [targets, setTargets] = useState([])
  const [documents, setDocuments] = useState([])
  const [documentId, setDocumentId] = useState('')
  const [targetId, setTargetId] = useState('')
  const [type, setType] = useState('')
  const [file, setFile] = useState(null)
  const [sheetName, setSheetName] = useState('')
  const [encoding, setEncoding] = useState('auto')
  const [delimiter, setDelimiter] = useState('auto')
  const [profileNotice, setProfileNotice] = useState('')
  const [headerRow, setHeaderRow] = useState('')
  const [sectionAttr, setSectionAttr] = useState(true)
  const [mapping, setMapping] = useState(null)
  const [report, setReport] = useState(null)
  const [selected, setSelected] = useState(new Set())
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const [page, setPage] = useState(0)
  const [filter, setFilter] = useState('all')
  const [rawCells, setRawCells] = useState(false)
  const [showMap, setShowMap] = useState(true)
  // Proje politikası değişiklik notu isterse (satırlar CHANGE_NOTE_REQUIRED ile engellenir) not alanı açılır.
  const [changeNote, setChangeNote] = useState('')
  const timer = useRef(null)
  const lastClicked = useRef(null)
  const seq = useRef(0)

  useEffect(() => {
    if (!open) return
    let active = true
    setBusy(false)
    setEncoding('auto')
    setDelimiter('auto')
    setProfileNotice('')
    setDocFile(null)
    setFile(null)
    setSheetName('')
    setHeaderRow('')
    setMapping(null)
    setReport(null)
    setResult(null)
    setError('')
    setDirty(false)
    setFilter('all')
    setChangeNote('')
    Promise.all([
      listImportTargets(projectId),
      canPlace ? listSpecDocuments(projectId).then((res) => res?.data || []) : [],
    ]).then(
      ([available, docs]) => {
        if (!active) return
        // Güncelleme yetkisi de geçerli bir aktarım hedefi sağlar. Sunucu her satırın iznini ayrıca denetler.
        const generic = flowAllowed('requirementSheet', can)
          ? getModel().authoringType('requirement')
          : null
        const values = (available || [])
          .filter((page) => generic && page.types?.includes(generic))
          .map((page) => ({ ...page, types: [generic] }))
        setTargets(values)
        setDocuments(docs)
        const choice = initialImportChoice(values, docs, initialTargetId)
        setDocumentId(choice.documentId)
        setTargetId(choice.targetId)
        setType(choice.type)
        if (initialFile && choice.targetId) {
          setFile(initialFile)
          runPreview({
            file: initialFile,
            documentId: choice.documentId,
            targetId: choice.targetId,
            type: choice.type,
            sheetName: '',
            headerRow: '',
            mapping: null,
            encoding: 'auto',
            delimiter: 'auto',
            changeNote: '',
            onlyRows: initialRows,
          })
        }
      },
      (err) => {
        if (active) setError(err.message)
      },
    )
    return () => {
      active = false
      seq.current += 1
      clearTimeout(timer.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, projectId, initialTargetId])

  // Sunucuya on izleme istegi: state yerine `over` ile gelen taze degerler kullanilir.
  const runPreview = async (over = {}) => {
    const args = {
      file,
      documentId,
      encoding,
      delimiter,
      targetId,
      type,
      sheetName,
      headerRow,
      sectionAttribute: sectionAttr,
      mapping,
      changeNote,
      ...over,
    }
    if (!args.file || !args.targetId || !args.type) return
    const mine = ++seq.current
    setBusy(true)
    setError('')
    setResult(null)
    try {
      const next = await sendRequirementImport(projectId, 'preview', args)
      if (mine !== seq.current) return
      // Son başarılı önizlemeyi esas al. Hata sonrası yeniden denemede 'over' boş olabilir.
      const sameFile = report && args.file === file && !Object.hasOwn(over, 'file')
      const parsedAgain =
        sameFile &&
        (report.inputEncoding !== args.encoding ||
          report.inputDelimiter !== args.delimiter ||
          report.sheetName !== next.sheetName ||
          report.headerRow !== next.headerRow)
      setReport({
        ...next,
        inputEncoding: args.encoding,
        inputDelimiter: args.delimiter,
        parsedAgain,
      })
      setMapping(
        next.mappings.map((item) => ({
          column: item.column,
          target: item.definition ? 'new' : item.target,
          ...(item.definition ? { definition: item.definition } : {}),
        })),
      )
      setSheetName(next.sheetName)
      if (next.headerRow) setHeaderRow(String(next.headerRow))
      const keepSelection = sameFile && report.fingerprint && !Object.hasOwn(over, 'targetId')
      const wanted = args.onlyRows ? new Set(args.onlyRows) : keepSelection ? selected : null
      if (parsedAgain) setSelected(new Set())
      else if (wanted) {
        const validRows = next.rows.filter((r) => r.status !== 'error' && wanted.has(r.number))
        setSelected(new Set(validRows.map((r) => r.number)))
      } else setSelected(defaultSelection(next.rows))
      setDirty(false)
      setPage(0)
      lastClicked.current = null
    } catch (err) {
      if (mine !== seq.current) return
      setError(tableError(err, lang))
      setDirty(true)
    } finally {
      if (mine === seq.current) setBusy(false)
    }
  }
  const commit = async () => {
    setBusy(true)
    setError('')
    try {
      const outcome = await sendRequirementImport(projectId, 'commit', {
        file,
        encoding,
        delimiter,
        targetId,
        type,
        sheetName,
        headerRow,
        sectionAttribute: sectionAttr,
        mapping,
        selectedRows: [...selected],
        fingerprint: report.fingerprint,
        documentId,
        changeNote,
      })
      setResult(outcome)
      await refresh()
    } catch (err) {
      // İstemci zaman aşımı: sunucu işlemi hâlâ sürüyor olabilir; körlemesine yeniden deneme
      // kodsuz satırları iki kez oluşturur.
      setError(
        err?.code === 'ECONNABORTED' || err?.code === 'ETIMEDOUT'
          ? t('tur2.imp.commitTimeout')
          : tableError(err, lang),
      )
      setDirty(true)
    } finally {
      setBusy(false)
    }
  }
  const invalidate = () => {
    seq.current += 1
    clearTimeout(timer.current)
    setBusy(false)
    setProfileNotice('')
    setDirty(true)
    setResult(null)
    setError('')
  }
  // Kolon eslestirmesi degisince kisa gecikmeyle on izleme kendiliginden yenilenir.
  const editMapping = (column, patch) => {
    const next = mapping.map((item) => (item.column === column ? { ...item, ...patch } : item))
    setMapping(next)
    invalidate()
    clearTimeout(timer.current)
    timer.current = setTimeout(() => runPreview({ mapping: next }), 700)
  }
  // Not değişince önizleme kısa gecikmeyle yenilenir (engellenen satırlar seçilebilir hale gelir).
  const editNote = (value) => {
    setChangeNote(value)
    invalidate()
    clearTimeout(timer.current)
    timer.current = setTimeout(() => runPreview({ changeNote: value }), 700)
  }
  const resetAuto = (over) => {
    clearTimeout(timer.current)
    setMapping(null)
    invalidate()
    runPreview({ mapping: null, ...over })
  }

  const defs = (attributeDefs || []).filter((def) =>
    ['requirement', 'both'].includes(def.entityType),
  )
  // Önizleme, seçili tipte gereksinim ekleme yetkisini de hesaba katar.
  const canCreate = report?.canCreateAttributes ?? can('manage_fields')
  const profileKey = currentUser?.id && `gitsis.requirementMapping.${projectId}.${currentUser.id}`
  const mappingProfile = (restore) => {
    try {
      if (!restore) {
        localStorage.setItem(profileKey, JSON.stringify({ headers: report.headers, mapping }))
        setProfileNotice(labels.saved)
        return
      }
      const saved = JSON.parse(localStorage.getItem(profileKey))
      if (
        !saved ||
        JSON.stringify(saved.headers) !== JSON.stringify(report.headers) ||
        !Array.isArray(saved.mapping) ||
        saved.mapping.length !== report.headers.length
      ) {
        setProfileNotice(labels.unavailable)
        return
      }
      const next = saved.mapping.map((m) =>
        m.target === 'new' && defs.some((d) => d.key === m.definition?.key)
          ? { column: m.column, target: 'attribute:' + m.definition.key }
          : m,
      )
      if (!canCreate && next.some((m) => m.target === 'new' || m.definition)) {
        setProfileNotice(labels.creationDenied)
        return
      }
      setMapping(next)
      invalidate()
      runPreview({ mapping: next })
    } catch {
      setProfileNotice(restore ? labels.unavailable : labels.storage)
    }
  }
  const choosableDocs = importDocuments(documents, targets)
  const currentDoc = choosableDocs.find((item) => item.id === documentId)
  const types = typesForDocument(targets, currentDoc)
  // Aynı tipi birden fazla sayfa taşıyorsa (özel sayfalar) sayfa da seçilir.
  const pages = targetsForType(targets, type)
  const rows = useMemo(() => report?.rows || [], [report])
  // Seçili YENİ satırlardan tipi seçilen belgeye uymayanlar belgesiz kalır.
  const mismatched = currentDoc
    ? rows.filter((r) => r.status === 'new' && selected.has(r.number) && !types.includes(r.type))
        .length
    : 0
  // Tip ya da belge değişince hedef sayfa tipten bulunur ve ön izleme yenilenir.
  const chooseType = (nextType, pageId = targetId, nextDoc = documentId) => {
    const nextTarget = targetIdForType(targets, nextType, pageId)
    setType(nextType)
    setTargetId(nextTarget)
    if (!file) return
    if (nextType !== type || nextTarget !== targetId) {
      resetAuto({ type: nextType, targetId: nextTarget, documentId: nextDoc })
    } else if (nextDoc !== documentId) {
      // Yalnız belge değişti. Eşleştirmeleri ve satır seçimini koruyup önizlemeyi yenile.
      invalidate()
      runPreview({ documentId: nextDoc })
    }
  }
  const chooseDocument = (id) => {
    setDocumentId(id)
    setResult(null)
    const next = typesForDocument(
      targets,
      choosableDocs.find((item) => item.id === id),
    )
    chooseType(next.includes(type) ? type : next[0] || '', targetId, id)
  }
  const filtered = useMemo(() => {
    switch (filter) {
      case 'new':
      case 'update':
      case 'error':
      case 'heading':
        return rows.filter((r) => r.status === filter)
      case 'warning':
        return rows.filter((r) => r.warnings?.length)
      default:
        return rows
    }
  }, [rows, filter])
  const visible = filtered.slice(page * PAGE, page * PAGE + PAGE)
  const valid = rows.filter((row) => row.status !== 'error')
  const noteBlocked = rows.filter((r) => r.blockedCodes?.includes('CHANGE_NOTE_REQUIRED')).length
  const fates = useMemo(() => (report ? summarizeColumns(report.mappings || []) : null), [report])
  const locked = busy || dirty

  const toggleRow = (row, index, event) => {
    // Degerler guncelleyiciden ONCE okunur (guncelleyici sonra calisir; lastClicked o zamana kadar degisir).
    const on = event.target.checked
    const from = lastClicked.current
    const range = Boolean(event.nativeEvent?.shiftKey) && from !== null && from !== index
    const rangeRows = range
      ? filtered.slice(Math.min(from, index), Math.max(from, index) + 1)
      : [row]
    setSelected((prev) => {
      const next = new Set(prev)
      for (const r of rangeRows) {
        if (r.status === 'error') continue
        if (on) next.add(r.number)
        else next.delete(r.number)
      }
      return next
    })
    lastClicked.current = index
  }
  const filterLabel = (key) => t(`imp.filter.${key}`)

  return (
    <Modal
      persistent
      open={open}
      onClose={busy ? undefined : onClose}
      title={t('imp.title')}
      subtitle={t('imp.subtitle')}
      fullScreen
    >
      <div className="space-y-4">
        {error && (
          <p
            role="alert"
            className="rounded bg-rose-50 p-3 text-rose-700 dark:bg-ui-err-bg dark:text-ui-err"
          >
            {error}
          </p>
        )}
        {result?.undoneAt ? (
          <div className="space-y-3">
            <p role="status">{t('importUndo.done')}</p>
            <button type="button" className="btn-primary" onClick={onClose}>
              {t('common.close')}
            </button>
          </div>
        ) : result ? (
          <div
            role="status"
            className="space-y-3 rounded bg-emerald-50 p-4 text-emerald-800 dark:bg-ui-ok-bg dark:text-ui-ok"
          >
            <p className="font-semibold">{t('imp.completed', result)}</p>
            {result.document?.placed > 0 && (
              <p className="text-sm" data-testid="imp-placed">
                {t('imp.placed', { n: result.document.placed, code: result.document.code })}
              </p>
            )}
            {result.document?.skipped > 0 && (
              <p className="text-sm font-semibold text-amber-800 dark:text-ui-warn">
                {t('imp.placeSkipped', { n: result.document.skipped, code: result.document.code })}
              </p>
            )}
            {!result.document && result.created > 0 && (
              <p
                className="text-sm font-semibold text-amber-800 dark:text-ui-warn"
                data-testid="imp-unplaced"
              >
                {t('imp.unplaced', { n: result.created })}
              </p>
            )}
            {result.parentsLinked > 0 && (
              <p className="text-sm">{t('imp.parentsLinked', { n: result.parentsLinked })}</p>
            )}
            <div className="max-h-60 overflow-auto text-xs">
              {result.rows.map((row) => (
                <p key={row.number}>
                  {row.number}: {row.code} — {t(`imp.${row.status}`)}
                  {row.parent ? ` · ↑ ${row.parent}` : ''}
                </p>
              ))}
            </div>
            {result.batchId && (
              <p className="text-xs text-emerald-700 dark:text-ui-ok">
                {t('imp.batch', { id: result.batchId })}
              </p>
            )}
            {result.undoId && (
              <ImportUndoAction
                projectId={projectId}
                undoId={result.undoId}
                onBusy={setBusy}
                onUndone={() => setResult({ undoneAt: true })}
              />
            )}
            <button type="button" className="btn-primary" disabled={busy} onClick={onClose}>
              {t('common.close')}
            </button>
          </div>
        ) : (
          <>
            <fieldset disabled={busy} className="grid gap-3 md:grid-cols-4">
              {canPlace && (
                <label className="label">
                  {t('imp.document')}
                  <select
                    aria-label={t('imp.document')}
                    className="input"
                    value={documentId}
                    onChange={(event) => chooseDocument(event.target.value)}
                  >
                    {choosableDocs.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.code} — {item.title}
                      </option>
                    ))}
                    <option value="">{t('imp.noDocument')}</option>
                  </select>
                </label>
              )}
              {pages.length > 1 && (
                <label className="label">
                  {t('imp.page')}
                  <select
                    aria-label={t('imp.page')}
                    className="input"
                    value={targetId}
                    onChange={(event) => chooseType(type, event.target.value)}
                  >
                    {pages.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label || pageNavLabel(t, item.pageKey)}
                        {item.fieldFilter ? ` (${item.fieldFilter})` : ''}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="md:col-span-2">
                <span className="label">{t('imp.file')}</span>
                <FileField
                  ariaLabel={t('imp.file')}
                  accept={ACCEPT}
                  onChange={(event) => {
                    let next = event.target.files[0] || null
                    const isDoc =
                      Boolean(next) && !SHEET_RE.test(next.name) && DOC_RE.test(next.name)
                    setDocFile(isDoc ? next : null)
                    if (isDoc) next = null
                    // Uçuştaki eski önizleme yanıtı yok sayılır (dosyasız içe aktarma açılmasın).
                    seq.current += 1
                    clearTimeout(timer.current)
                    setBusy(false)
                    setEncoding('auto')
                    setDelimiter('auto')
                    setFile(next)
                    setSheetName('')
                    setHeaderRow('')
                    setReport(null)
                    setMapping(null)
                    invalidate()
                    if (next)
                      runPreview({
                        file: next,
                        sheetName: '',
                        headerRow: '',
                        mapping: null,
                        encoding: 'auto',
                        delimiter: 'auto',
                      })
                  }}
                />
                <p className="mt-1 text-xs text-slate-500">{t('imp.docHint')}</p>
              </div>
            </fieldset>
            {file && /\.csv$/i.test(file.name) && (
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <label>
                  {labels.encoding}
                  <select
                    className="input"
                    value={encoding}
                    disabled={busy}
                    onChange={(e) => {
                      setEncoding(e.target.value)
                      resetAuto({ encoding: e.target.value })
                    }}
                  >
                    {['auto', 'utf-8', 'windows-1254', 'utf-16le', 'utf-16be'].map((v) => (
                      <option key={v} value={v}>
                        {v === 'auto' ? labels.auto : v.toUpperCase()}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {labels.delimiter}
                  <select
                    className="input"
                    value={delimiter}
                    disabled={busy}
                    onChange={(e) => {
                      setDelimiter(e.target.value)
                      resetAuto({ delimiter: e.target.value })
                    }}
                  >
                    {[
                      ['auto', labels.auto],
                      [',', labels.comma],
                      [';', labels.semicolon],
                      ['\t', labels.tab],
                    ].map(([v, name]) => (
                      <option key={v} value={v}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
                {report?.encoding && (
                  <span>
                    {labels.decoded} · {report.encoding}
                    {report.delimiter &&
                      ` · ${{ ',': labels.comma, ';': labels.semicolon, '\t': labels.tab }[report.delimiter]}`}
                  </span>
                )}
              </div>
            )}
            {file && /\.xlsx?$/i.test(file.name) && (
              <div className="space-y-2 text-sm">
                <p>{labels.workbook}</p>
                {!report && error && (
                  <label>
                    {labels.sheet}
                    <input
                      className="input"
                      value={sheetName}
                      placeholder={labels.optional}
                      onChange={(e) => setSheetName(e.target.value)}
                    />
                  </label>
                )}
              </div>
            )}
            {docFile && (
              <div
                role="status"
                data-testid="import-doc-handoff"
                className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-100"
              >
                <p>{t('imp.docFound').replace('{name}', docFile.name)}</p>
                {can('ingest_document') ? (
                  <button
                    type="button"
                    className="btn-primary mt-2"
                    onClick={() => {
                      handOffFile('ingestion', docFile)
                      onClose?.()
                      go?.(projectPath(projectId, 'ingestion'))
                    }}
                  >
                    {t('imp.docOpen')}
                  </button>
                ) : (
                  <p className="mt-1 font-semibold">{t('imp.docDenied')}</p>
                )}
              </div>
            )}
            {!targets.length && <p className="text-sm text-slate-500">{t('imp.noTargets')}</p>}
            {!canPlace && (
              <p className="text-sm text-amber-700 dark:text-amber-300">
                {t('imp.noPlacePermission')}
              </p>
            )}
            {!report && <p className="text-xs text-slate-500">{t('imp.rules')}</p>}
            <div className="flex flex-wrap items-center gap-3">
              <button
                className="btn-secondary"
                disabled={busy || !file || !targetId || !type}
                onClick={() => runPreview()}
              >
                {t(busy ? 'imp.working' : 'imp.preview')}
              </button>
              {report && (
                <>
                  {report.sheets.length > 1 && (
                    <label className="flex items-center gap-2 text-sm">
                      {t('imp.sheet')}
                      <select
                        className="input !py-1"
                        aria-label={t('imp.sheet')}
                        disabled={busy}
                        value={sheetName}
                        onChange={(event) => {
                          setSheetName(event.target.value)
                          setHeaderRow('')
                          resetAuto({ sheetName: event.target.value, headerRow: '' })
                        }}
                      >
                        {report.sheets.map((name) => {
                          const info = report.sheetInfo?.find((s) => s.name === name)
                          return (
                            <option key={name} value={name}>
                              {name}
                              {info ? ` (${info.rows}${info.sampled ? '+' : ''})` : ''}
                            </option>
                          )
                        })}
                      </select>
                    </label>
                  )}
                  <label className="flex items-center gap-2 text-sm">
                    {t('imp.headerRow')}
                    <input
                      type="number"
                      min={1}
                      className="input !w-20 !py-1"
                      aria-label={t('imp.headerRow')}
                      disabled={busy}
                      value={headerRow}
                      onChange={(event) => {
                        setHeaderRow(event.target.value)
                        invalidate()
                      }}
                      onBlur={() => {
                        if (dirty || String(report.headerRow) !== String(headerRow))
                          resetAuto({ headerRow })
                      }}
                    />
                    {report.detectedHeaderRow && (
                      <span className="text-xs text-slate-500">
                        {String(report.headerRow) === String(report.detectedHeaderRow)
                          ? t('imp.headerAuto')
                          : t('imp.headerManual', { n: report.detectedHeaderRow })}
                      </span>
                    )}
                  </label>
                  {report.counts?.heading > 0 && (
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={sectionAttr}
                        disabled={busy}
                        onChange={(event) => {
                          setSectionAttr(event.target.checked)
                          resetAuto({ sectionAttribute: event.target.checked, mapping })
                        }}
                      />
                      {t('imp.sectionAttr')}
                    </label>
                  )}
                </>
              )}
            </div>
            {report && mapping && (
              <>
                {fates && (
                  <div
                    data-testid="imp-column-summary"
                    className="rounded border border-slate-200 bg-slate-50 p-3 text-sm dark:border-slate-700 dark:bg-slate-800/40"
                  >
                    <p>{t('imp.columnsSummary', fates)}</p>
                    {profileKey && (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          className="btn-ghost"
                          disabled={locked}
                          onClick={() => mappingProfile(false)}
                        >
                          {labels.save}
                        </button>
                        <button
                          type="button"
                          className="btn-ghost"
                          disabled={locked}
                          onClick={() => mappingProfile(true)}
                        >
                          {labels.restore}
                        </button>
                        {profileNotice && <span role="status">{profileNotice}</span>}
                      </div>
                    )}
                    {fates.ignoredNames.length > 0 && (
                      <p role="status" className="mt-1 text-amber-700 dark:text-amber-300">
                        {canCreate ? (
                          t('imp.ignoredList', { list: fates.ignoredNames.join(', ') })
                        ) : (
                          <>
                            {labels.restrictedSkipped}
                            <span className="block">{fates.ignoredNames.join(', ')}</span>
                          </>
                        )}
                      </p>
                    )}
                    {!canCreate && fates.noPermission > 0 && (
                      <p className="mt-1 text-amber-700 dark:text-amber-300">
                        {t('imp.noPermissionNote')}
                      </p>
                    )}
                    {report.hasDescription === false && (
                      <p className="mt-1 font-semibold text-rose-600">{t('imp.noDescription')}</p>
                    )}
                  </div>
                )}
                <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded border border-slate-200 bg-white/95 p-2 backdrop-blur dark:border-slate-700 dark:bg-slate-900/95">
                  <div className="text-sm">
                    <p>
                      {t('imp.summary', {
                        ...report.summary,
                        ...(report.counts || { heading: 0, warning: 0 }),
                        selected: selected.size,
                      })}
                    </p>
                    {report.parsedAgain && !selected.size && (
                      <p role="status" className="text-sm text-amber-700 dark:text-ui-warn">
                        {t('imp.reselectRows')}
                      </p>
                    )}
                    <p data-testid="imp-placement" className="text-xs text-slate-500">
                      {currentDoc
                        ? t('imp.willPlace', { code: currentDoc.code })
                        : t('imp.willNotPlace')}
                    </p>
                    {mismatched > 0 && (
                      <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                        {t('imp.typeMismatch', { n: mismatched, code: currentDoc.code })}
                      </p>
                    )}
                  </div>
                  <button
                    className="btn-primary"
                    disabled={busy || dirty || !file || !selected.size}
                    onClick={commit}
                  >
                    {t('imp.commit')}
                  </button>
                </div>
                {dirty && (
                  <p role="status" className="text-sm text-amber-700 dark:text-ui-warn">
                    {t('imp.stale')}
                  </p>
                )}
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold">{t('imp.mapping')}</h3>
                  <button className="btn-ghost text-sm" onClick={() => setShowMap((v) => !v)}>
                    {showMap ? t('imp.hideMap') : t('imp.showMap')}
                  </button>
                </div>
                {showMap && (
                  <fieldset disabled={busy} className="space-y-2">
                    {mapping.map((item) => {
                      const info = report.mappings.find((m) => m.column === item.column) || {}
                      const header = report.headers[item.column] || `#${item.column + 1}`
                      const fate = describeColumn(item, info, defs, t)
                      const include = item.target !== 'ignore'
                      const extra = report.mappings.filter(
                        (m) =>
                          m.target.startsWith('attribute:') &&
                          !defs.some((d) => `attribute:${d.key}` === m.target),
                      )
                      return (
                        <div
                          key={item.column}
                          className="grid items-center gap-2 rounded border border-slate-200 px-2 py-1.5 md:grid-cols-[1fr_1.3fr_1.5fr_1.4fr] dark:border-slate-700"
                        >
                          <div>
                            <span className="text-sm font-medium">{header}</span>
                            {info.samples?.length > 0 && (
                              <div className="mt-0.5 text-[11px] text-slate-500">
                                {info.samples.join(' · ')}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <select
                              className="input !py-1"
                              aria-label={t('imp.mapColumn', { column: header })}
                              value={item.target}
                              onChange={(event) =>
                                editMapping(item.column, {
                                  target: event.target.value,
                                  definition:
                                    event.target.value === 'new'
                                      ? { label: header, dataType: 'text' }
                                      : undefined,
                                })
                              }
                            >
                              {CORE.map((target) => (
                                <option key={target} value={target}>
                                  {t(`imp.target.${target}`)}
                                </option>
                              ))}
                              {defs.map((def) => (
                                <option key={def.id} value={`attribute:${def.key}`}>
                                  {def.label}
                                </option>
                              ))}
                              {extra.map((m) => (
                                <option key={m.target} value={m.target} hidden>
                                  {m.label}
                                </option>
                              ))}
                              {(canCreate || item.target === 'new') && (
                                <option value="new">{t('imp.target.new')}</option>
                              )}
                            </select>
                            <label className="flex shrink-0 items-center gap-1 text-xs">
                              <input
                                type="checkbox"
                                aria-label={t('imp.include', { column: header })}
                                checked={include}
                                disabled={!canCreate && !include}
                                onChange={(event) =>
                                  editMapping(item.column, {
                                    target: event.target.checked
                                      ? canCreate
                                        ? 'new'
                                        : 'ignore'
                                      : 'ignore',
                                    definition: event.target.checked
                                      ? { label: header, dataType: 'text' }
                                      : undefined,
                                  })
                                }
                              />
                              {t('imp.includeLabel')}
                            </label>
                          </div>
                          <div className="space-y-1 text-xs">
                            <span
                              className={`inline-block rounded px-1.5 py-0.5 font-semibold ${BADGE[info.confidence] || BADGE.low}`}
                            >
                              {t(`imp.conf.${info.confidence || 'low'}`)}
                            </span>{' '}
                            <span className="text-slate-500">
                              {t(`imp.why.${info.reason || 'manual'}`)}
                            </span>
                            <div className={fate.warn ? 'text-amber-700 dark:text-amber-300' : ''}>
                              {fate.text}
                            </div>
                          </div>
                          {item.target === 'new' ? (
                            <div className="flex flex-wrap gap-2">
                              <input
                                className="input !w-40 !py-1"
                                aria-label={t('imp.newLabel', { column: header })}
                                value={item.definition?.label || ''}
                                onChange={(event) =>
                                  editMapping(item.column, {
                                    definition: { ...item.definition, label: event.target.value },
                                  })
                                }
                              />
                              <select
                                className="input !w-28 !py-1"
                                aria-label={t('imp.newType', { column: header })}
                                value={item.definition?.dataType || 'text'}
                                onChange={(event) =>
                                  editMapping(item.column, {
                                    definition: {
                                      ...item.definition,
                                      dataType: event.target.value,
                                      multiple: false,
                                      options:
                                        event.target.value === 'select'
                                          ? item.definition?.options?.length
                                            ? item.definition.options
                                            : (info.samples || []).slice(0, 3)
                                          : undefined,
                                    },
                                  })
                                }
                              >
                                {['text', 'number', 'date', 'boolean', 'select'].map((value) => (
                                  <option key={value} value={value}>
                                    {t(`attr.dataType.${value}`)}
                                  </option>
                                ))}
                              </select>
                              {item.definition?.dataType === 'select' && (
                                <>
                                  <input
                                    className="input"
                                    aria-label={t('attr.options')}
                                    placeholder={t('attr.optionsPh')}
                                    value={(item.definition.options || [])
                                      .map((o) => (typeof o === 'string' ? o : o.value))
                                      .join(', ')}
                                    onChange={(event) =>
                                      editMapping(item.column, {
                                        definition: {
                                          ...item.definition,
                                          options: event.target.value
                                            .split(',')
                                            .map((v) => v.trim())
                                            .filter(Boolean),
                                        },
                                      })
                                    }
                                  />
                                  <label className="flex gap-2 text-sm">
                                    <input
                                      type="checkbox"
                                      checked={Boolean(item.definition.multiple)}
                                      onChange={(event) =>
                                        editMapping(item.column, {
                                          definition: {
                                            ...item.definition,
                                            multiple: event.target.checked,
                                          },
                                        })
                                      }
                                    />
                                    {t('attr.multiple')}
                                  </label>
                                </>
                              )}
                            </div>
                          ) : (
                            <div />
                          )}
                        </div>
                      )
                    })}
                  </fieldset>
                )}
                {rows.some((r) => r.blockedCodes?.length) && (
                  <p
                    role="note"
                    data-testid="import-blocked-note"
                    className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
                  >
                    {t('p7.blocked.note', {
                      n: rows.filter((r) => r.blockedCodes?.length).length,
                    })}
                  </p>
                )}
                {(noteBlocked > 0 || changeNote !== '') && (
                  <div
                    data-testid="imp-change-note"
                    className="space-y-1 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 dark:border-amber-900/50 dark:bg-amber-950/30"
                  >
                    {noteBlocked > 0 && (
                      <p
                        role="note"
                        data-testid="imp-change-note-blocked"
                        className="text-xs text-amber-900 dark:text-amber-200"
                      >
                        {t('tur2.imp.noteBlocked', { n: noteBlocked })}
                      </p>
                    )}
                    <label className="label">
                      {t('tur2.imp.note')}
                      <input
                        className="input"
                        maxLength={500}
                        value={changeNote}
                        disabled={busy}
                        onChange={(event) => editNote(event.target.value)}
                      />
                    </label>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {['all', 'new', 'update', 'error', 'warning', 'heading'].map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setFilter(key)
                        setPage(0)
                        lastClicked.current = null
                      }}
                      className={
                        'rounded-full border px-2.5 py-1 ' +
                        (filter === key
                          ? 'border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-900/30 dark:text-brand-300'
                          : 'border-slate-300 text-slate-600 dark:border-slate-700')
                      }
                    >
                      {filterLabel(key)}
                    </button>
                  ))}
                  <span className="mx-2 h-4 border-l border-slate-300" />
                  {['new', 'update'].map((action) => (
                    <button
                      key={action}
                      type="button"
                      className="btn-ghost !py-1 text-xs"
                      disabled={locked}
                      onClick={() =>
                        setSelected(defaultSelection(rows.filter((row) => row.status === action)))
                      }
                    >
                      {action === 'new' ? labels.selectNew : labels.selectUpdates}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="btn-ghost !py-1 text-xs"
                    disabled={locked}
                    onClick={() => setSelected(new Set())}
                  >
                    {t('imp.clearSel')}
                  </button>
                  <button
                    type="button"
                    className="btn-ghost !py-1 text-xs"
                    disabled={locked}
                    onClick={() => setSelected(defaultSelection(rows))}
                  >
                    {t('imp.defaultSel')}
                  </button>
                  <label className="ml-auto flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={rawCells}
                      onChange={(event) => setRawCells(event.target.checked)}
                    />
                    {t('imp.rawCells')}
                  </label>
                </div>
                <div className="overflow-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr>
                        <th className="p-2">
                          <label className="ui-check-hit">
                            <input
                              type="checkbox"
                              aria-label={t('imp.selectAll')}
                              disabled={locked}
                              checked={valid.length > 0 && selected.size === valid.length}
                              onChange={(event) =>
                                setSelected(
                                  new Set(
                                    event.target.checked ? valid.map((row) => row.number) : [],
                                  ),
                                )
                              }
                            />
                          </label>
                        </th>
                        <th className="p-2">{t('imp.row')}</th>
                        <th className="p-2">{t('imp.status')}</th>
                        {rawCells ? (
                          report.headers.map((header, i) => (
                            <th key={i} className="min-w-40 p-2">
                              {header}
                              <div className="font-normal text-slate-400">
                                {report.mappings[i]?.target.startsWith('attribute:')
                                  ? report.mappings[i]?.label
                                  : t(`imp.target.${report.mappings[i]?.target}`)}
                              </div>
                            </th>
                          ))
                        ) : (
                          <>
                            <th className="p-2">{t('imp.col.type')}</th>
                            <th className="min-w-72 p-2">{t('imp.col.content')}</th>
                            <th className="p-2">{t('imp.col.parent')}</th>
                          </>
                        )}
                        <th className="min-w-60 p-2">{t('imp.errors')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visible.map((row, vi) => (
                        <tr
                          key={row.number}
                          className={
                            row.status === 'error'
                              ? 'bg-rose-50/50 dark:bg-rose-950/20'
                              : row.status === 'heading'
                                ? 'border-t border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-700 dark:bg-slate-800/30'
                                : 'border-t border-slate-200 dark:border-slate-700'
                          }
                        >
                          <td className="p-2">
                            <label className="ui-check-hit">
                              <input
                                type="checkbox"
                                aria-label={t('imp.selectRow', { row: row.number })}
                                disabled={busy || dirty || row.status === 'error'}
                                checked={selected.has(row.number)}
                                onChange={(event) => toggleRow(row, page * PAGE + vi, event)}
                              />
                            </label>
                          </td>
                          <td className="p-2">{row.number}</td>
                          <td className="p-2 font-semibold">{t(`imp.${row.status}`)}</td>
                          {rawCells ? (
                            row.cells.map((cell, i) => (
                              <td
                                key={i}
                                className="max-w-xs whitespace-pre-wrap break-words p-2 align-top"
                              >
                                {cell}
                              </td>
                            ))
                          ) : (
                            <>
                              <td className="p-2 align-top">
                                {row.type ? typeLabel(row.type, t) : ''}
                              </td>
                              <td className="max-w-xl p-2 align-top">
                                {row.data?.title && (
                                  <div className="font-semibold">{row.data.title}</div>
                                )}
                                <div className="whitespace-pre-wrap break-words">
                                  {(row.data?.description || row.cells.join(' · ')).replace(
                                    /<[^>]*>/g,
                                    '',
                                  )}
                                </div>
                                {row.section && (
                                  <div className="text-[11px] text-slate-400">§ {row.section}</div>
                                )}
                              </td>
                              <td className="whitespace-nowrap p-2 align-top">
                                {row.parent?.code || ''}
                              </td>
                            </>
                          )}
                          <td className="p-2 align-top">
                            <span className="text-rose-600">
                              {row.errors.map((message) => tableRowError(message, lang)).join(' ')}
                            </span>
                            {/* 13 §14.1: eski içe alma da kilit ve değişiklik talebi politikasına uyar. */}
                            {row.blockedCodes?.length > 0 && (
                              <span
                                className="mt-0.5 flex flex-wrap gap-1"
                                data-testid="import-blocked-codes"
                              >
                                {row.blockedCodes.map((c) => (
                                  <span
                                    key={c}
                                    data-code={c}
                                    title={t(`p7.blocked.${c}.hint`)}
                                    className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                                  >
                                    {t(`p7.blocked.${c}`)}
                                  </span>
                                ))}
                              </span>
                            )}
                            {row.warnings?.length > 0 && (
                              <span className="block text-amber-700 dark:text-amber-300">
                                {row.warnings.join(' ')}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex items-center justify-end gap-3 text-sm">
                  <button
                    className="btn-secondary"
                    disabled={!page}
                    onClick={() => setPage(page - 1)}
                  >
                    ←
                  </button>
                  <span>
                    {page + 1} / {Math.max(1, Math.ceil(filtered.length / PAGE))}
                  </span>
                  <button
                    className="btn-secondary"
                    disabled={(page + 1) * PAGE >= filtered.length}
                    onClick={() => setPage(page + 1)}
                  >
                    →
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}
