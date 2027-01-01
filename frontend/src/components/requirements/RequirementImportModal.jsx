import ImportSteps from '../importHub/ImportSteps.jsx'
// ============================================================================
//  RequirementImportModal.jsx  —  Excel/CSV'den gereksinim ice alma.
//  Akis: dosya sec -> sunucu baslik satirini bulur, her kolon icin eslestirme +
//  guven duzeyi onerir -> kullanici duzeltir (degisiklikte on izleme kendiliginden
//  yenilenir) -> satir on izlemesi -> tek islemde ice alma.
//  Cekirdek alana eslesmeyen HER kolon varsayilan olarak oznitelik olarak ice
//  alinir (mevcut tanimla eslesir ya da yeni tanim onerilir); atlanan kolonlar
//  acikca listelenir — hicbir veri sessizce dusurulmez.
//  Hedef dokümanı kullanıcı seçer: var olan bir doküman, dosyadan oluşacak yeni doküman ya da
//  dokümansız. Pencere hedef seçili gelmeden açılır (bkz. utils/importPlacement.js).
// ============================================================================
import Mark from '../common/Mark.jsx'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { requirementTableLabels, tableError, tableRowError } from './requirementTableLabels.js'
import FileField from '../common/FileField.jsx'
import { IconCheck, IconHistory, IconRefresh } from '../common/Icons.jsx'
import Modal from '../common/Modal.jsx'
import UploadClearanceSelect from '../common/UploadClearanceSelect.jsx'
import CmsDocumentNumber, { useCmsNumber } from '../spec/CmsDocumentNumber.jsx'
import { suggestShortCode } from '../spec/NewDocumentDialog.jsx'
import { Menu } from '../ui/index.js'
import { specLink, titleFromFileName } from '../chain/chainUtils.js'
import WorkbookLossNotice from '../importHub/WorkbookLossNotice.jsx'
import { legacyMapping, mappingSnapshot, resolveMapping } from '../importHub/requirementMapping.js'
import { ImportUndoAction } from '../importHub/ImportUndoPanel.jsx'
import { flowAllowed } from '../importHub/importFlows.js'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import {
  DEFAULT_DOCUMENT_CLASSES,
  useDocumentClasses,
} from '../../context/documentClassification.js'
import { useSafeNavigate } from '../../hooks/useSafeNavigate.js'
import { handOffFile } from '../../utils/importHandoff.js'
import { pageNavLabel } from '../../utils/pageLabels.js'
import { getModel } from '../../utils/dataModelStore.js'
import { priorityLabel, typeLabel } from '../../utils/valueLabels.js'
import { projectPath } from '../../utils/routes.js'
import {
  listImportTargets,
  sendRequirementImport,
} from '../../services/requirementImportService.js'
import { listSpecDocuments } from '../../services/specDocumentsService.js'
import {
  defaultSelection,
  describeColumn,
  duplicateRows,
  oldCodeField,
  pickRows,
  summarizeColumns,
} from '../../utils/importReport.js'
import {
  importDocuments,
  initialImportChoice,
  targetIdForType,
  targetsForType,
  typesForDocument,
} from '../../utils/importPlacement.js'
import SearchSelect from '../common/SearchSelect.jsx'

// Tablo olmayan belge (Word, PDF, tarama, düz metin) bu sihirbazda işlenmez: mevcut müşteri belgesi
// içe alma akışına (madde ayıklama + OCR) devredilir. Sunucu yolu değişmez.
const SHEET_RE = /\.(xlsx?|csv)$/i
const DOC_RE = /\.(pdf|docx|txt|md|png|jpe?g|tiff?)$/i
const ACCEPT = '.xls,.xlsx,.csv,.pdf,.docx,.txt,.md,.png,.jpg,.jpeg,.tif,.tiff'

const CORE = ['ignore', 'code', 'title', 'description', 'field', 'type', 'parent', 'method']
const PAGE = 50
const TITLE_MAX = 300
const SKIP_REASONS = ['error', 'heading', 'duplicate', 'unselected']
const MAPPING_ICONS = {
  save: <IconCheck size={14} />,
  restore: <IconRefresh size={14} />,
  confirmed: <IconHistory size={14} />,
}
/** İlk seçim: aynı metni taşıyanlar ve kimliğiyle zaten bulunan satırlar dışarıda kalır. */
const recommended = (rows) => defaultSelection(rows.filter((r) => !r.sourceId || !r.existingId))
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
  // Kullanıcı hedefi bir önceki adımda söylediyse seçili gelir: 'new' ya da doküman kimliği.
  initialDestination = null,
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
  // null: henüz seçilmedi · 'new': dosyadan yeni doküman · 'none': dokümansız · doküman kimliği
  const [destination, setDestination] = useState(null)
  const documentId = ['new', 'none', null].includes(destination) ? '' : destination
  const policy = useDocumentClasses(projectId) ?? DEFAULT_DOCUMENT_CLASSES
  const [newTitle, setNewTitle] = useState(null) // null: dosya adından gelen öneri
  const [newLevel, setNewLevel] = useState(null) // null: projenin varsayılanı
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
  const whyId = useId()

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
    setNewTitle(null)
    setNewLevel(null)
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
        const choice = initialImportChoice(values, initialTargetId)
        const known = (id) => id && importDocuments(docs, values).some((doc) => doc.id === id)
        const chosen = !canPlace
          ? 'none'
          : initialDestination === 'new'
            ? 'new'
            : [initialDestination, initialTargetId].find(known) || null
        setDestination(chosen)
        setTargetId(choice.targetId)
        setType(choice.type)
        if (initialFile && choice.targetId) {
          setFile(initialFile)
          runPreview({
            file: initialFile,
            destination: chosen,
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
  }, [open, projectId, currentUser?.id, initialTargetId, initialDestination])

  // Sunucuya on izleme istegi: state yerine `over` ile gelen taze degerler kullanilir.
  const runPreview = async (over = {}) => {
    const args = {
      file,
      destination,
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
      const { destination: to, ...body } = args
      const next = await sendRequirementImport(projectId, 'preview', {
        ...body,
        documentId: ['new', 'none', null].includes(to) ? '' : to,
        ...(to === 'new' ? { newDocument: {} } : {}),
      })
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
      } else setSelected(recommended(next.rows))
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
    if (blocked || busy || !file) return
    const mine = ++seq.current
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
        ...(destination === 'new' ? { newDocument } : {}),
        changeNote,
      })
      if (mine !== seq.current) return
      if (profileKey && outcome?.rows?.length) {
        // Only a completed import can replace the last confirmed mapping.
        // A browser storage error must never turn success into a retry.
        try {
          const snapshot = await mappingSnapshot(profileKey, report.headers, mapping)
          if (mine === seq.current) localStorage.setItem(confirmedKey, snapshot)
        } catch {
          // Storage and Web Crypto are optional.
        }
      }
      if (mine !== seq.current) return
      setResult(outcome)
      await refresh()
    } catch (err) {
      if (mine !== seq.current || err?.cancelled) return
      // İstemci zaman aşımı: sunucu işlemi hâlâ sürüyor olabilir; körlemesine yeniden deneme
      // kodsuz satırları iki kez oluşturur.
      setError(
        err?.code === 'ECONNABORTED' || err?.code === 'ETIMEDOUT'
          ? t('tur2.imp.commitTimeout')
          : tableError(err, lang),
      )
      setDirty(true)
    } finally {
      if (mine === seq.current) setBusy(false)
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

  const defs = [
    ...new Map(
      (attributeDefs || [])
        .filter((def) => ['requirement', 'both'].includes(def.entityType))
        .map((def) => [def.key, def]),
    ).values(),
  ]
  // Önizleme, seçili tipte gereksinim ekleme yetkisini de hesaba katar.
  const canCreate = report?.canCreateAttributes ?? can('manage_fields')
  const profileKey =
    projectId && currentUser?.id && `gitsis.requirementMapping.${projectId}.${currentUser.id}`
  const confirmedKey = `gitsis.confirmedRequirementMapping.${projectId}.${currentUser?.id}`
  const mappingProfile = async (action) => {
    if (!profileKey || busy || dirty) return
    const mine = ++seq.current
    setProfileNotice('')
    try {
      if (action === 'save') {
        const snapshot = await mappingSnapshot(profileKey, report.headers, mapping)
        if (mine !== seq.current) return
        localStorage.setItem(profileKey, snapshot)
        setProfileNotice(labels.saved)
        return
      }
      const confirmed = action === 'confirmed'
      const saved = JSON.parse(localStorage.getItem(confirmed ? confirmedKey : profileKey))
      if (!saved || (confirmed && saved.version !== 2)) {
        setProfileNotice(labels.unavailable)
        return
      }
      const { mapping: next, denied } =
        saved.version === 2
          ? await resolveMapping(profileKey, saved, report, defs, canCreate)
          : legacyMapping(saved, report, defs, canCreate)
      if (mine !== seq.current) return
      if (!next) {
        setProfileNotice(denied ? labels.creationDenied : labels.unavailable)
        return
      }
      setMapping(next)
      invalidate()
      runPreview({ mapping: next })
    } catch {
      if (mine === seq.current)
        setProfileNotice(action === 'save' ? labels.storage : labels.unavailable)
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
  const chooseType = (nextType, pageId = targetId, nextDoc = destination) => {
    const nextTarget = targetIdForType(targets, nextType, pageId)
    setType(nextType)
    setTargetId(nextTarget)
    if (!file) return
    if (nextType !== type || nextTarget !== targetId) {
      resetAuto({ type: nextType, targetId: nextTarget, destination: nextDoc })
    } else if (nextDoc !== destination) {
      // Yalnız belge değişti. Eşleştirmeleri ve satır seçimini koruyup önizlemeyi yenile.
      invalidate()
      runPreview({ destination: nextDoc })
    }
  }
  const chooseDocument = (id) => {
    setDestination(id)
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
  const noteBlocked = rows.filter((r) => r.blockedCodes?.includes('CHANGE_NOTE_REQUIRED')).length
  const fates = useMemo(() => (report ? summarizeColumns(report.mappings || []) : null), [report])
  const mappingId = useId()
  const byTarget = useMemo(() => {
    const groups = new Map()
    for (const { column, target } of mapping || []) {
      // Multiple new attributes and ignored columns are legitimate.
      if (target === 'ignore' || target === 'new') continue
      if (!groups.has(target)) groups.set(target, [])
      groups.get(target).push(column)
    }
    return groups
  }, [mapping])
  const uncertain = report?.mappings.filter(
    (m) =>
      m.filled > 0 &&
      m.target !== 'ignore' &&
      m.reason !== 'manual' &&
      (m.confidence === 'low' || m.confidence === 'medium'),
  )
  const locked = busy || dirty
  const title = newTitle ?? titleFromFileName(file?.name).slice(0, TITLE_MAX)
  const level = newLevel ?? policy.defaultLevel
  const numbering = useCmsNumber({
    open: Boolean(open && destination === 'new'),
    projectId,
    level,
    shortCode: suggestShortCode(title),
  })
  const newDocument = { title: title.trim(), clearanceLevel: Number(level), ...numbering.body }
  const newRows = rows.some((r) => r.status === 'new' && selected.has(r.number))
  // Yalnız var olan kayıtları güncelleyen seçim doküman istemez: maddeler yerlerinde kalır.
  const why =
    destination === null && (newRows || !selected.size)
      ? 'imp.why.target'
      : destination === 'new' && !title.trim()
        ? 'imp.why.name'
        : destination === 'new' && !numbering.canSave
          ? 'imp.why.number'
          : !selected.size
            ? 'imp.why.rows'
            : destination === 'new' && !newRows
              ? 'imp.dest.empty'
              : dirty
                ? 'imp.stale'
                : ''
  const blocked = Boolean(why) || dirty
  // Dosyadaki kodlar projenin biçimine uymuyorsa tek düğmeyle yeni kod verilir.
  const codeIssue = !locked && report?.codeFormat?.rejected > 0 ? report.codeFormat : null
  const oldCode =
    codeIssue &&
    oldCodeField(mapping, defs, {
      canCreate,
      column: codeIssue.column,
      oldLabel: t('imp.code.oldField'),
    })
  const goodCodes = codeIssue
    ? Math.max(0, rows.filter((r) => r.status !== 'heading' && r.code).length - codeIssue.rejected)
    : 0
  const leftOut = duplicateRows(rows).filter((r) => !selected.has(r.number))
  const pickable = pickRows(rows, 'all')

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
        <ImportSteps
          current={result ? 2 : report ? 1 : 0}
          label={t('tpl.reimp.steps')}
          labels={['file', 'preview', 'result'].map((step) => t('tpl.reimp.step.' + step))}
        />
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
                {result.document.placed === result.created
                  ? t('imp.placedAll', { code: result.document.code })
                  : t('imp.placed', { n: result.document.placed, code: result.document.code })}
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
            {fates?.ignored > 0 && (
              <p className="text-sm" data-testid="imp-columns-left">
                {t('imp.columnsLeft', { n: fates.ignored })}
              </p>
            )}
            <div className="max-h-60 overflow-auto text-xs">
              {result.rows.map((row) => (
                <p key={row.number}>
                  {row.number}: {row.code} — {t(`imp.${row.status}`)}
                  {row.parent ? ` · ↑ ${row.parent}` : ''}
                </p>
              ))}
            </div>
            {result.skipped?.counts.total > 0 && (
              <details className="text-sm text-ui-text" data-testid="imp-skipped">
                <summary className="ui-focus cursor-pointer font-semibold">
                  {t('imp.skipped.total', { n: result.skipped.counts.total })}
                </summary>
                <p className="mt-1">
                  {SKIP_REASONS.filter((key) => result.skipped.counts[key] > 0)
                    .map((key) => t(`imp.skipped.${key}.n`, { n: result.skipped.counts[key] }))
                    .join(' · ')}
                </p>
                <ul className="mt-1 max-h-60 space-y-0.5 overflow-auto text-xs">
                  {result.skipped.rows.map((row) => (
                    <li key={row.number} className="break-words">
                      {row.number}: {row.text || '—'} ·{' '}
                      {row.message
                        ? tableRowError(row.message, lang)
                        : row.duplicateOf
                          ? t('imp.skipped.same', { code: row.duplicateOf })
                          : t(`imp.skipped.${row.reason}.why`)}
                    </li>
                  ))}
                </ul>
                {result.skipped.rows.length < result.skipped.counts.total && (
                  <p className="mt-1 text-xs">
                    {t('imp.skipped.first', { n: result.skipped.rows.length })}
                  </p>
                )}
              </details>
            )}
            {result.document?.id && go && (
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={() => {
                  onClose?.()
                  go(specLink(projectId, result.document.id))
                }}
              >
                {t('importUndo.openDoc')}
              </button>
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
                  <SearchSelect
                    aria-label={t('imp.document')}
                    className="input"
                    data-testid="imp-destination"
                    value={destination ?? ''}
                    onChange={(event) => chooseDocument(event.target.value)}
                  >
                    <option value="" disabled>
                      {t('imp.dest.choose')}
                    </option>
                    <option value="new">
                      {title.trim()
                        ? t('imp.dest.new', { name: title.trim() })
                        : t('imp.dest.newPlain')}
                    </option>
                    {choosableDocs.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.code} — {item.title}
                      </option>
                    ))}
                    <option value="none">{t('imp.noDocument')}</option>
                  </SearchSelect>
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
                  selectedFiles={[docFile || file].filter(Boolean)}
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
            {canPlace && destination === 'new' && (
              <fieldset
                disabled={busy}
                data-testid="imp-new-document"
                className="grid items-start gap-3 md:grid-cols-4"
              >
                <label className="label md:col-span-2">
                  {t('imp.dest.name')}
                  <input
                    className="input"
                    maxLength={TITLE_MAX}
                    value={title}
                    onChange={(event) => setNewTitle(event.target.value)}
                  />
                </label>
                <label className="label">
                  {t('chain.ing.src.uploadLevel')}
                  <UploadClearanceSelect
                    className="input"
                    levels={policy.levels}
                    value={level}
                    onChange={setNewLevel}
                    testId="imp-new-level"
                  />
                </label>
                {(numbering.cms || numbering.failed) && (
                  <div className="md:col-span-4">
                    <CmsDocumentNumber model={numbering} disabled={busy} testId="imp-new-number" />
                  </div>
                )}
              </fieldset>
            )}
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
                {/\.xlsx$/i.test(file.name) && (
                  <WorkbookLossNotice
                    rowImport
                    structure={report ? (report.structure ?? {}) : undefined}
                    en={lang === 'en'}
                  />
                )}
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
                    {!locked && uncertain?.length > 0 && (
                      <p
                        role="status"
                        data-testid="imp-mapping-review"
                        className="mt-1 text-ui-warn"
                      >
                        {lang === 'en'
                          ? 'Review these suggested column mappings before importing'
                          : 'Aktarmadan önce şu sütunların eşleme önerilerini kontrol edin'}
                        {' · '}
                        {uncertain
                          .map(({ column }) => report.headers[column] || '#' + (column + 1))
                          .join(', ')}
                      </p>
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
                    {destination !== null && (
                      <p data-testid="imp-placement" className="text-xs text-ui-text-2">
                        {destination === 'new'
                          ? t('imp.dest.willCreate')
                          : currentDoc
                            ? t('imp.willPlace', { code: currentDoc.code })
                            : t('imp.willNotPlace')}
                      </p>
                    )}
                    {rows.some((row) => row.sourceId) && (
                      <p className="text-xs text-ui-text-2">{t('imp.sourceIdentity')}</p>
                    )}
                    {mismatched > 0 && (
                      <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                        {t('imp.typeMismatch', { n: mismatched, code: currentDoc.code })}
                      </p>
                    )}
                  </div>
                  <div className="ml-auto flex flex-wrap items-center justify-end gap-3">
                    <p
                      id={whyId}
                      role="status"
                      data-testid="imp-why"
                      className="text-sm text-ui-warn"
                    >
                      {why && t(why)}
                    </p>
                    <button
                      className="btn-primary"
                      disabled={busy || blocked || !file}
                      aria-describedby={why ? whyId : undefined}
                      onClick={commit}
                    >
                      {t('imp.commit')}
                    </button>
                  </div>
                </div>
                {codeIssue && (
                  <div
                    role="status"
                    data-testid="imp-code-format"
                    className="space-y-2 rounded border border-ui-warn/50 bg-ui-warn-bg p-3 text-sm text-ui-text"
                  >
                    <p>
                      {t('imp.code.banner', {
                        n: codeIssue.rejected,
                        example: codeIssue.example,
                      })}
                    </p>
                    <p className="text-xs">
                      {oldCode
                        ? t('imp.code.fixHint', { field: oldCode.label })
                        : t('imp.code.noAttr')}
                      {goodCodes > 0 && ' ' + t('imp.code.alsoGood', { m: goodCodes })}
                    </p>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() =>
                        editMapping(codeIssue.column, {
                          target: oldCode?.target ?? 'ignore',
                          definition: oldCode?.definition,
                        })
                      }
                    >
                      {t(oldCode ? 'imp.code.fix' : 'imp.code.skip')}
                    </button>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold">{t('imp.mapping')}</h3>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {profileNotice && (
                      <span role="status" className="text-sm">
                        {profileNotice}
                      </span>
                    )}
                    {profileKey && (
                      <Menu
                        label={t('imp.mapMenu')}
                        tooltip={false}
                        triggerClassName="btn-ghost text-sm"
                        buttonProps={{ disabled: locked }}
                        trigger={
                          <span>
                            {t('imp.mapMenu')} <Mark>▾</Mark>
                          </span>
                        }
                        items={['save', 'restore', 'confirmed'].map((key) => ({
                          key,
                          icon: MAPPING_ICONS[key],
                          label: t(`imp.mapMenu.${key}`),
                          onSelect: () => mappingProfile(key),
                        }))}
                      />
                    )}
                    <button className="btn-ghost text-sm" onClick={() => setShowMap((v) => !v)}>
                      {showMap ? t('imp.hideMap') : t('imp.showMap')}
                    </button>
                  </div>
                </div>
                {showMap && (
                  <fieldset disabled={busy} className="space-y-2">
                    {mapping.map((item) => {
                      const info = report.mappings.find((m) => m.column === item.column) || {}
                      const header = report.headers[item.column] || `#${item.column + 1}`
                      const fate = describeColumn(item, info, defs, t)
                      const group = byTarget.get(item.target)
                      const conflict = group?.length > 1
                      const conflictId = mappingId + '-conflict-' + item.column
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
                              aria-invalid={conflict || undefined}
                              aria-describedby={conflict ? conflictId : undefined}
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
                                  {defs.some(
                                    (other) => other.key !== def.key && other.label === def.label,
                                  )
                                    ? ' · ' + def.key
                                    : ''}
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
                            {conflict ? (
                              <p id={conflictId} className="font-semibold text-ui-err">
                                {lang === 'en'
                                  ? 'These columns use the same field. Choose a different field or skip a column.'
                                  : 'Bu sütunlar aynı alana eşlendi. Farklı bir alan seçin veya bir sütunu atlayın.'}{' '}
                                {group
                                  .map((i) => '#' + (i + 1) + ' ' + report.headers[i])
                                  .join(' · ')}
                              </p>
                            ) : (
                              <>
                                <span
                                  className={`inline-block rounded px-1.5 py-0.5 font-semibold ${BADGE[info.confidence] || BADGE.low}`}
                                >
                                  {t(`imp.conf.${info.confidence || 'low'}`)}
                                </span>{' '}
                                <span className="text-slate-500">
                                  {t(`imp.why.${info.reason || 'manual'}`)}
                                </span>
                                <div
                                  className={fate.warn ? 'text-amber-700 dark:text-amber-300' : ''}
                                >
                                  {fate.text}
                                </div>
                              </>
                            )}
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
                  <Menu
                    label={t('imp.sel.menu')}
                    tooltip={false}
                    align="start"
                    triggerClassName="btn-secondary !py-1 text-xs"
                    buttonProps={{ disabled: locked }}
                    trigger={
                      <span>
                        {t('imp.sel.menu')} <Mark>▾</Mark>
                      </span>
                    }
                    items={[
                      ['all', () => pickRows(rows, 'all')],
                      ['new', () => pickRows(rows, 'new')],
                      ['updates', () => pickRows(rows, 'update')],
                      ['clear', () => new Set()],
                      ['default', () => recommended(rows)],
                    ].map(([key, pick]) => ({
                      key,
                      label: t(`imp.sel.${key}`),
                      onSelect: () => setSelected(pick()),
                    }))}
                  />
                  {!locked && leftOut.length > 0 && (
                    <span data-testid="imp-left-out" className="text-ui-text-2">
                      {t('imp.sel.skipped', { n: leftOut.length })}{' '}
                      <button
                        type="button"
                        className="ui-focus rounded font-semibold text-ui-accent-soft-fg underline"
                        onClick={() =>
                          setSelected((prev) => new Set([...prev, ...leftOut.map((r) => r.number)]))
                        }
                      >
                        {t('imp.sel.addSkipped')}
                      </button>
                    </span>
                  )}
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
                          <label className="flex items-center gap-1.5 whitespace-nowrap">
                            <input
                              type="checkbox"
                              disabled={locked}
                              checked={
                                pickable.size > 0 && [...pickable].every((n) => selected.has(n))
                              }
                              onChange={(event) =>
                                setSelected(event.target.checked ? pickable : new Set())
                              }
                            />
                            {t('imp.sel.all')}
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
                            <th className="p-2">{t('imp.identity')}</th>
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
                                <div className="font-mono">{row.sourceId || row.code || '—'}</div>
                                {row.matchedCode &&
                                  row.matchedCode !== (row.sourceId || row.code) && (
                                    <div>→ {row.matchedCode}</div>
                                  )}
                                <div className="text-xs text-ui-text-2">
                                  {currentDoc?.code || '—'} ·{' '}
                                  {row.data?.attributes?.priority
                                    ? priorityLabel(row.data.attributes.priority, t)
                                    : '—'}
                                </div>
                              </td>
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
