// ============================================================================
//  Canlı Word çıktısı kayıtlı kapak şablonunu kullanır. Şablon seçilmemişse
//  varsayılan profil ve tek seferlik çıktı seçenekleri kullanılabilir.
//  V6 (S10): belge sayfası `table` (Tablo kipinin o anki durumu) verirse "Excel (tablo)" Bağ matrisinin
//  çıktı penceresini EKRANDAKİ Tablo sütunlarıyla açar (POST …/reports/link-matrix/export). `table`
//  verilmeyen yerlerde (ör. V diyagramı kutusu) eski belge tablosu çıktısı kalır.
// ============================================================================
import { useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Menu } from '../ui/index.js'
import { actionTarget } from '../ui/ContextActions.jsx'
import { IconDoc, IconDownload, IconMatrix, IconRefresh, IconSettings } from '../common/Icons.jsx'
import Modal from '../common/Modal.jsx'
import { useExportAccess } from '../templates/ExportChoices.jsx'
import ExportOptionsDialog from '../templates/ExportOptionsDialog.jsx'
import RoundTripLoader from '../roundtrip/RoundTripLoader.jsx'
import { runDocumentExport } from '../templates/exportRun.js'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { nativeDocumentFormat } from '../../utils/documentView.js'
import { canApplyRoundTrip } from '../../utils/templateUtils.js'
import { getWordCover, hasReportPeriod, resolveCover } from '../../services/wordCoverService.js'
import { emitNotice } from '../../utils/notify.js'
import DocTableExportDialog from './DocTableExportDialog.jsx'

export default function SpecExportMenu(props) {
  const { doc } = props
  const nativeFormat =
    nativeDocumentFormat(doc) ||
    (doc?.type?.authoringPurpose === 'text' && doc.officeAvailable ? 'docx' : null)
  return (
    <DocumentExports
      key={JSON.stringify([
        props.projectId,
        props.documentId,
        props.baselineId,
        props.doc?.purposeKey,
        nativeFormat,
      ])}
      {...props}
      nativeFormat={nativeFormat}
    />
  )
}

function DocumentExports({
  projectId,
  documentId,
  typeKey = '',
  baselineId = null,
  doc = null,
  nativeFormat,
  table = null,
  block = false,
  readOnly = false,
  onWordCover,
  // Word gidiş-dönüş içe alması uygulandığında (açık belge yeniden okunsun).
  onApplied,
}) {
  const { t, lang } = useLang()
  const en = lang === 'en'
  const { can, currentUser } = useSafeAuth()
  const { denied, testsDenied } = useExportAccess()
  const spreadsheet = nativeFormat === 'xlsx'
  const invalid = !projectId || !documentId || (doc?.id && doc.id !== documentId)
  const ownerDenied = spreadsheet && currentUser && doc?.ownerId !== currentUser.id
  const blocked = Boolean(denied || invalid || ownerDenied)
  const reason = invalid
    ? t('exportUx.missing')
    : denied
      ? t(spreadsheet ? 'exportUx.spreadsheetDenied' : 'exportUx.denied')
      : ownerDenied
        ? t('exportUx.spreadsheetOwner')
        : undefined
  const [busy, setBusy] = useState(false)
  const [dialog, setDialog] = useState(false)
  const [roundTrip, setRoundTrip] = useState(false)
  const [tableOpen, setTableOpen] = useState(false)
  const exportLabel = t(spreadsheet ? 'exportUx.action' : 'docView.export')
  const scopeKey = spreadsheet
    ? baselineId
      ? 'exportUx.spreadsheetSnapshot'
      : 'exportUx.spreadsheetLive'
    : baselineId
      ? 'exportUx.baselineMenu'
      : 'exportUx.liveMenu'
  const scope = [
    !invalid && doc?.code,
    !invalid &&
      (baselineId
        ? (lang === 'en' ? 'Baseline ' : 'Anahat ') + String(baselineId).slice(0, 8)
        : doc?.versionLabel),
    reason || t(scopeKey),
  ]
    .filter(Boolean)
    .join(' · ')

  // Refresh on each opening, including after editing the cover or changing the document's items.
  const [cover, setCover] = useState(null)
  const request = useRef(0)
  const live = !blocked && !baselineId && !nativeFormat
  const refreshCover = async () => {
    const id = ++request.current
    setCover(null)
    if (!live) return
    try {
      const view = await getWordCover(projectId, documentId)
      if (id === request.current) setCover(resolveCover(view, doc?.purposeKey) || { failed: true })
    } catch {
      if (id === request.current) setCover({ failed: true })
    }
  }
  const saved = live ? cover?.wordCover : null
  const selected = saved?.format
  const restricted =
    testsDenied && cover?.formats?.some((key) => key === 'tdk21' || key === 'tdk22')
  const compatible = Boolean(selected && cover.formats.includes(selected))
  const invalidPeriod = selected === 'tdk38' && !hasReportPeriod(saved.details)
  const periodHint = en
    ? 'A valid reporting period must be saved in Cover details.'
    : 'Kapak Bilgileri’nde geçerli bir rapor dönemi kayıtlı olmalıdır.'
  function wordDisabledReason() {
    if (!live) return reason
    if (!cover) return en ? 'Loading cover details…' : 'Kapak bilgileri yükleniyor…'
    if (cover.failed)
      return en
        ? 'Could not verify the cover. Reopen the menu to retry.'
        : 'Kapak doğrulanamadı. Yeniden denemek için menüyü tekrar açın.'
    if (selected && restricted) return t('exportUx.testsDenied')
    if (selected && !compatible)
      return en
        ? 'The saved template is incompatible. Review Cover details.'
        : 'Kayıtlı şablon uyumsuz. Kapak Bilgileri’ni inceleyin.'
    if (invalidPeriod && (!onWordCover || readOnly || !cover.canEdit)) return periodHint
    return undefined
  }
  const wordReason = wordDisabledReason()
  const matrix =
    compatible && selected === 'tdk14b' && !restricted && cover.canDownloadPlanMatrix !== false
  const showOptions = !nativeFormat && Boolean(baselineId || (saved && !selected))
  const run = async (format, template) => {
    if (busy || blocked || (nativeFormat && format !== nativeFormat)) return
    if (baselineId && format === 'xlsx' && !spreadsheet) return
    if (format === 'docx' && wordReason) return
    if (template === 'tdk38' && invalidPeriod) {
      emitNotice('toast.raw', 'info', { text: periodHint })
      onWordCover?.()
      return
    }
    setBusy(true)
    try {
      const source = spreadsheet
        ? { baselineId, nativeSpreadsheet: true, overrides: { lang } }
        : format === 'xlsx'
          ? { overrides: { lang } }
          : { baselineId }
      await runDocumentExport(
        { projectId, documentId, format, ...source, ...(template ? { template } : {}) },
        t,
      )
    } finally {
      setBusy(false)
    }
  }
  const runTable = () => {
    if (baselineId || busy || invalid || nativeFormat) return
    if (table?.state) setTableOpen(true)
    else return run('xlsx')
  }
  const draft = en ? 'Draft preview' : 'Taslak / Önizleme'
  const general = live && saved && !selected
  const wordLabel =
    nativeFormat === 'docx'
      ? 'Word (.docx)'
      : compatible && !restricted
        ? `Word · ${t(`tpl.source.${selected}`)} · ${draft}`
        : general || baselineId
          ? t('tpl.export.default')
          : 'Word'
  const wordHint = invalidPeriod
    ? periodHint
    : general && cover.canEdit && onWordCover && !readOnly && cover.formats.length
      ? t('tpl.export.unbound')
      : compatible && t(`tpl.source.${selected}.hint`)

  return (
    <>
      <span {...actionTarget} className={block ? 'flex w-full' : 'inline-flex'}>
        <Menu
          label={exportLabel}
          onOpen={refreshCover}
          header={scope}
          items={[
            {
              key: 'native-xlsx',
              hidden: !spreadsheet,
              icon: <IconDownload size={14} />,
              label: t('exportUx.spreadsheet'),
              onSelect: () => run('xlsx'),
              disabled: busy || blocked,
              description: reason,
            },
            {
              key: 'word',
              hidden: spreadsheet,
              icon: <IconDownload size={14} />,
              label:
                invalidPeriod && !wordReason
                  ? `${wordLabel} · ${en ? 'Set reporting period…' : 'Rapor dönemi gir…'}`
                  : wordLabel,
              onSelect: () => run('docx', selected),
              disabled: busy || blocked || Boolean(wordReason),
              description: wordReason || wordHint,
            },
            {
              key: 'tdk14b-matrix',
              hidden: !matrix,
              icon: <IconMatrix size={14} />,
              label: `${t('tpl.export.tdk14bMatrix')} · ${draft}`,
              description: t('tpl.export.tdk14bMatrix.hint'),
              onSelect: () => run('xlsx', selected),
              disabled: busy || blocked,
            },
            {
              key: 'word-cover',
              hidden: !onWordCover || Boolean(baselineId || nativeFormat),
              icon: <IconSettings size={14} />,
              label: en ? 'Cover details' : 'Kapak Bilgileri',
              onSelect: onWordCover,
              disabled: busy || Boolean(invalid),
            },
            {
              key: 'html',
              hidden: Boolean(nativeFormat),
              icon: <IconDoc size={14} />,
              label: t('tpl.export.html'),
              onSelect: () => run('html'),
              disabled: busy || blocked,
              description: reason || t('exportUx.pdf'),
            },
            {
              key: 'xlsx',
              icon: <IconMatrix size={14} />,
              label: t('spec.export.xlsxTable'),
              onSelect: runTable,
              disabled: busy || Boolean(invalid) || (!table?.state && denied),
              description: table?.state ? t('exportUx.matrix') : reason,
              hidden: Boolean(baselineId || nativeFormat),
            },
            {
              key: 'options',
              hidden: !showOptions,
              icon: <IconSettings size={14} />,
              label: t('tpl.export.options'),
              onSelect: () => setDialog(true),
              disabled: busy || blocked,
              description: reason,
              separatorBefore: true,
            },
            {
              key: 'roundtrip',
              icon: <IconRefresh size={14} />,
              label: selected
                ? en
                  ? 'External review copy…'
                  : 'Dış inceleme kopyası…'
                : t('tpl.rt.menu'),
              separatorBefore: Boolean(selected),
              onSelect: () => setRoundTrip('export'),
              hidden: !doc || Boolean(baselineId || nativeFormat),
              disabled: busy || blocked,
              description: reason,
            },
            {
              key: 'reimport',
              icon: <IconRefresh size={14} />,
              label:
                lang === 'en' ? 'Review Reimport Differences' : 'Geri Aktarım Farklarını İncele',
              onSelect: () => setRoundTrip('import'),
              hidden: !doc || readOnly || Boolean(baselineId || nativeFormat),
              disabled: busy || blocked,
              description: reason,
            },
          ]}
          buttonClassName="!w-auto gap-1.5 px-2.5 text-[13px] font-semibold border border-ui-field"
          // block: araç sütununda tam genişlikte düğme (ipucu sarmalayıcısı olmadan).
          tooltip={!block}
          triggerClassName={
            block
              ? 'ui-focus inline-flex h-[26px] w-full items-center justify-center gap-1 rounded-md border border-ui-field bg-ui-surface px-2 text-xs font-semibold text-ui-text hover:bg-ui-surface-2'
              : ''
          }
          buttonProps={{ 'data-testid': 'spec-export-toggle' }}
          trigger={
            <>
              <IconDownload size={15} />
              <span>{exportLabel}</span>
            </>
          }
        />
      </span>
      {roundTrip && doc && !baselineId && !blocked && !nativeFormat && (
        <Modal
          open
          onClose={() => setRoundTrip(false)}
          maxWidth="max-w-5xl"
          title={t('tpl.rt.modalTitle', { code: doc.code || '' })}
          subtitle={t('tpl.rt.sub')}
        >
          <div ref={roundTrip === 'import' ? focusImport : undefined}>
            <RoundTripLoader
              projectId={projectId}
              doc={doc}
              canApply={!readOnly && canApplyRoundTrip(can)}
              onApplied={onApplied}
            />
          </div>
        </Modal>
      )}
      {tableOpen && table?.state && !baselineId && !invalid && !nativeFormat && (
        <DocTableExportDialog
          projectId={projectId}
          state={table.state}
          includeTests={Boolean(table.includeTests)}
          onClose={() => setTableOpen(false)}
        />
      )}
      {dialog && !blocked && showOptions && (
        <ExportOptionsDialog
          open
          onClose={() => setDialog(false)}
          projectId={projectId}
          documentId={documentId}
          baselineId={baselineId}
          typeKey={typeKey}
          documentCode={doc?.code}
          onTable={!baselineId ? runTable : undefined}
        />
      )}
    </>
  )
}

function focusImport(root) {
  const section = root?.querySelector('section[aria-labelledby="rt-imp-h"]')
  if (!section) return
  section.scrollIntoView?.({ block: 'nearest' })
  section.querySelector('button:not(:disabled)')?.focus({ preventScroll: true })
}
