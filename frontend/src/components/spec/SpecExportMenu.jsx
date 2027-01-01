// ============================================================================
//  Canlı Word çıktısı kayıtlı kapak şablonunu kullanır. Şablon seçilmemişse
//  varsayılan profil ve tek seferlik çıktı seçenekleri kullanılabilir.
//  Sıra: Word, Excel, PDF, altında öteki işler. Dosya alınamıyorsa nedeni menünün başlığında bir kez yazar.
// ============================================================================
import { TOOL_ICONS } from '../common/actionIcons.js'
import { Printer } from '../common/ActionScenes.jsx'
import OutcomeIcon from '../ui/OutcomeIcon.jsx'
import useOutcomeSignal from '../ui/useOutcomeSignal.js'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useDocumentWindow } from '../../context/DocumentWindow.jsx'
import { Menu } from '../ui/index.js'
import { actionTarget } from '../ui/ContextActions.jsx'
import { IconDoc, IconDownload, IconMatrix, IconSettings } from '../common/Icons.jsx'
import Modal from '../common/Modal.jsx'
import { useExportAccess, useExportMarking } from '../templates/ExportChoices.jsx'
import ExportOptionsDialog from '../templates/ExportOptionsDialog.jsx'
import RoundTripLoader from '../roundtrip/RoundTripLoader.jsx'
import useTransferProgress from '../../hooks/useTransferProgress.js'
import { formatPercent } from '../../utils/percent.js'
import { runDocumentExport } from '../templates/exportRun.js'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { downloadBlockReason, downloadBlockText } from '../../utils/documentOwnership.js'
import { nativeDocumentFormat } from '../../utils/documentView.js'
import { clearanceDisplay } from '../../utils/clearance.js'
import { canApplyRoundTrip } from '../../utils/templateUtils.js'
import { buildProfileExportPath } from '../../services/templateService.js'
import { getWordCover, hasReportPeriod, resolveCover } from '../../services/wordCoverService.js'
import { emitNotice } from '../../utils/notify.js'
import DocExcelDialog from './DocExcelDialog.jsx'
import usePdfOutput from './usePdfOutput.js'

const FORMATS = ['native-xlsx', 'word', 'xlsx', 'pdf', 'html']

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
        props.typeKey,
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
  block = false,
  readOnly = false,
  onWordCover,
  // Sayfanın kendi PDF işi (usePdfOutput). Verilmezse menü kendi işini kullanır.
  pdf: pagePdf = null,
  officeAvailable,
  // Word gidiş-dönüş içe alması uygulandığında (açık belge yeniden okunsun).
  onApplied,
}) {
  const { t, lang } = useLang()
  const en = lang === 'en'
  const { paused } = useDocumentWindow()
  const auth = useSafeAuth()
  const { can, currentUser } = auth
  const { denied, testsDenied } = useExportAccess()
  const spreadsheet = nativeFormat === 'xlsx'
  const invalid = !projectId || !documentId || (doc?.id && doc.id !== documentId)
  const ownPdf = usePdfOutput({ projectId, doc, officeAvailable })
  const pdf = pagePdf || ownPdf
  const hasPdf = !baselineId && !invalid && Boolean(doc)
  const wordBlock = downloadBlockReason(doc, projectId, auth, nativeFormat || 'docx')
  const blocked = Boolean(denied || invalid || wordBlock)
  const reason = invalid
    ? t('exportUx.missing')
    : denied
      ? t(spreadsheet ? 'exportUx.spreadsheetDenied' : 'exportUx.denied')
      : downloadBlockText(
          t,
          wordBlock && { ...wordBlock, pdf: wordBlock.pdf && hasPdf && !pdf.off },
        ) || undefined
  const [running, setBusy] = useState(false)
  const [downloaded, fireSaved] = useOutcomeSignal()
  const transfer = useTransferProgress()
  const busy = running || pdf.busy
  const [dialog, setDialog] = useState(false)
  const [roundTrip, setRoundTrip] = useState(false)
  const [excelOpen, setExcelOpen] = useState(false)
  const exportLabel = nativeFormat
    ? t(spreadsheet ? 'exportUx.action' : 'docView.export')
    : t('spec.s.exportDocument')
  const scopeKey = spreadsheet
    ? baselineId
      ? 'exportUx.spreadsheetSnapshot'
      : 'exportUx.spreadsheetLive'
    : baselineId
      ? 'exportUx.baselineMenu'
      : 'exportUx.liveMenu'
  const scope = [
    !invalid && doc?.code,
    !invalid && (baselineId ? 'Baseline ' + String(baselineId).slice(0, 8) : doc?.versionLabel),
    reason || t(scopeKey),
  ]
    .filter(Boolean)
    .join(' · ')

  // Refresh on each opening, including after editing the cover or changing the document's items.
  const [cover, setCover] = useState(null)
  const request = useRef(0)
  const live = !blocked && !baselineId && !nativeFormat
  const purpose = doc?.purposeKey
  const refreshCover = useCallback(async () => {
    const id = ++request.current
    setCover(null)
    if (!live) return
    let checked
    try {
      const view = await getWordCover(projectId, documentId)
      checked = resolveCover(view, purpose) || { failed: true }
    } catch {
      checked = { failed: true }
    }
    if (id !== request.current) return
    setCover(checked)
    return checked
  }, [live, projectId, documentId, purpose])
  // Kişi, doküman veya yetki değişince eski yanıt kullanılmaz.
  useEffect(
    () => () => {
      request.current++
    },
    [refreshCover, currentUser?.id, testsDenied, readOnly],
  )

  function wordState(cover) {
    const saved = live ? cover?.wordCover : null
    const selected = saved?.format
    const restricted =
      testsDenied && cover?.formats?.some((key) => key === 'tdk21' || key === 'tdk22')
    const compatible = Boolean(selected && cover.formats.includes(selected))
    const invalidPeriod = selected === 'tdk38' && !hasReportPeriod(saved.details)
    function wordDisabledReason() {
      if (!live) return reason
      if (!cover) return t('spec.s.loadingCoverDetails')
      if (cover.failed) return t('spec.s.couldNotVerifyTheCoverReopen')
      if (selected && restricted) return t('exportUx.testsDenied')
      if (selected && !compatible) return t('spec.s.theSavedTemplateIsIncompatibleReview')
      if (invalidPeriod && (!onWordCover || readOnly || !cover.canEdit)) return periodHint
      return undefined
    }
    return {
      saved,
      selected,
      restricted,
      compatible,
      invalidPeriod,
      wordReason: wordDisabledReason(),
    }
  }
  const periodHint = t('spec.s.aValidReportingPeriodMustBe')
  const { saved, selected, restricted, compatible, invalidPeriod, wordReason } = wordState(cover)
  const matrix =
    compatible && selected === 'tdk14b' && !restricted && cover.canDownloadPlanMatrix !== false
  const showOptions = !nativeFormat && Boolean(baselineId || (saved && !selected))
  // The Word level is read from the server with the same template, and only when the menu opens.
  const [markingFor, setMarkingFor] = useState(null)
  const marking = useExportMarking(
    markingFor && !blocked && !nativeFormat
      ? buildProfileExportPath(projectId, {
          documentId,
          baselineId,
          format: 'docx',
          template: markingFor.template,
        })
      : null,
    markingFor?.revision,
  )
  const openMenu = async () => {
    setMarkingFor(null)
    const state = wordState(await refreshCover())
    if (blocked || nativeFormat || state.wordReason || state.invalidPeriod) return
    setMarkingFor({ template: state.selected, revision: request.current })
  }
  const run = async (format, { checked = cover, planMatrix = false } = {}) => {
    if (busy || blocked || (nativeFormat && format !== nativeFormat)) return
    if (baselineId && format === 'xlsx' && !spreadsheet) return
    const state = wordState(checked)
    if (format === 'docx' && state.wordReason) return
    const template = format === 'docx' || planMatrix ? state.selected : null
    if (template === 'tdk38' && state.invalidPeriod) {
      emitNotice('toast.raw', 'info', { text: periodHint })
      onWordCover?.()
      return
    }
    setBusy(true)
    const onDownloadProgress = transfer.begin()
    try {
      const source = spreadsheet
        ? { baselineId, nativeSpreadsheet: true, overrides: { lang } }
        : format === 'xlsx'
          ? { overrides: { lang } }
          : { baselineId }
      const id = request.current
      const done = await runDocumentExport(
        { projectId, documentId, format, ...source, ...(template ? { template } : {}) },
        t,
        format === 'docx' && !nativeFormat && (baselineId || (state.saved && !state.selected))
          ? {
              en,
              profile: true,
              go: (field) => {
                if (id === request.current) setDialog(field)
              },
            }
          : undefined,
        onDownloadProgress,
      )
      if (done && format !== 'html') fireSaved()
    } finally {
      setBusy(false)
    }
  }
  // The live Word action generates a preview, not the archived publication.
  const previewOnly = Boolean(
    doc?.rights?.completed ||
    doc?.approvalCompletedAt ||
    doc?.milestone === 'published' ||
    (readOnly && doc?.rights?.qdmsManaged),
  )
  const draft = previewOnly ? t('spec.s.preview') : t('spec.s.draftPreview')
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
          onOpen={openMenu}
          header={
            marking
              ? `${scope} · ${t('exportUx.markingMenu', { level: clearanceDisplay(marking.marking, t) })}`
              : scope
          }
          items={[
            {
              key: 'native-xlsx',
              hidden: !spreadsheet,
              icon: <IconDownload size={14} />,
              label: t('exportUx.spreadsheet'),
              onSelect: () => run('xlsx'),
              disabled: busy || blocked,
            },
            {
              key: 'word',
              hidden: spreadsheet,
              icon: <IconDownload size={14} />,
              label:
                invalidPeriod && !wordReason
                  ? `${wordLabel} · ${t('spec.s.setReportingPeriod')}`
                  : wordLabel,
              onSelect: () => run('docx'),
              disabled: busy || blocked || Boolean(wordReason),
              // Engelin nedeni başlıktadır, burada yinelenmez.
              description: blocked ? undefined : wordReason || wordHint,
            },
            {
              key: 'xlsx',
              hidden: Boolean(baselineId || nativeFormat),
              icon: <IconMatrix size={14} />,
              label: 'Excel',
              onSelect: () => setExcelOpen(true),
              disabled: busy || blocked,
            },
            {
              key: 'pdf',
              hidden: !hasPdf,
              icon: <Printer size={14} />,
              label: t(pdf.print ? 'tpl.export.html' : 'exportUx.pdfSave'),
              testId: pdf.print ? 'doc-print' : 'doc-pdf',
              onSelect: pdf.run,
              disabled: busy || pdf.blocked || Boolean(pdf.reason),
              description: blocked && pdf.blocked ? undefined : pdf.reason || undefined,
            },
            {
              key: 'html',
              hidden: !baselineId || Boolean(nativeFormat),
              icon: <IconDoc size={14} />,
              label: t('tpl.export.html'),
              onSelect: () => run('html'),
              disabled: busy || blocked,
            },
            {
              key: 'word-cover',
              hidden: !onWordCover || Boolean(baselineId || nativeFormat),
              icon: <TOOL_ICONS.cover size={14} />,
              label: t('spec.s.coverDetails'),
              onSelect: onWordCover,
              disabled: busy || Boolean(invalid),
            },
            {
              key: 'tdk14b-matrix',
              hidden: !matrix,
              icon: <IconMatrix size={14} />,
              label: `${t('tpl.export.tdk14bMatrix')} · ${draft}`,
              description: t('tpl.export.tdk14bMatrix.hint'),
              onSelect: () => run('xlsx', { planMatrix: true }),
              disabled: busy || blocked,
            },
            {
              key: 'options',
              hidden: !showOptions,
              icon: <IconSettings size={14} />,
              label: t('tpl.export.options'),
              onSelect: () => setDialog(true),
              disabled: busy || blocked,
            },
            {
              key: 'roundtrip',
              icon: <TOOL_ICONS.reviewCopy size={14} />,
              label: selected ? t('spec.s.externalReviewCopy') : t('tpl.rt.menu'),
              onSelect: () => setRoundTrip('export'),
              hidden: !doc || Boolean(baselineId || nativeFormat),
              disabled: busy || blocked,
            },
            {
              key: 'reimport',
              icon: <TOOL_ICONS.reviewReturn size={14} />,
              label: t('spec.s.reviewReimportDifferences'),
              onSelect: () => setRoundTrip('import'),
              hidden: !doc || readOnly || Boolean(baselineId || nativeFormat),
              disabled: busy || blocked,
            },
          ]
            .filter((item) => !item.hidden)
            // Dosya biçimlerinden sonra tek ayraç.
            .map((item, i, list) =>
              i > 0 && !FORMATS.includes(item.key) && FORMATS.includes(list[i - 1].key)
                ? { ...item, separatorBefore: true }
                : item,
            )
            .map((item) => (busy ? { ...item, reason: t('docView.export.busy') } : item))}
          buttonClassName="!w-auto gap-1.5 px-2.5 text-[13px] font-semibold border border-ui-field"
          // block: araç sütununda tam genişlikte düğme (ipucu sarmalayıcısı olmadan).
          tooltip={!block}
          triggerClassName={
            block
              ? 'ui-focus inline-flex h-[26px] w-full items-center justify-center gap-1 rounded-md border border-ui-field bg-ui-surface px-2 text-xs font-semibold text-ui-text hover:bg-ui-surface-2'
              : ''
          }
          buttonProps={{
            'data-testid': 'spec-export-toggle',
            'aria-busy': busy || undefined,
            style: { position: 'relative' },
          }}
          trigger={
            <>
              {pdf.busy ? (
                <Printer play size={15} />
              ) : (
                <OutcomeIcon an="indir" signal={downloaded} size={15} />
              )}
              <span>{exportLabel}</span>
              {running && transfer.progress != null && (
                <span>{formatPercent(transfer.progress)}</span>
              )}
              {busy && (
                <span
                  className="gx-button-progress"
                  aria-hidden="true"
                  data-measured={(running && transfer.progress != null) || undefined}
                  style={
                    running && transfer.progress != null
                      ? { '--gx-transferred': transfer.progress + '%' }
                      : undefined
                  }
                />
              )}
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
      <DocExcelDialog
        open={excelOpen && !paused && !baselineId && !blocked && !nativeFormat}
        projectId={projectId}
        doc={doc}
        onClose={() => setExcelOpen(false)}
      />
      {dialog && !blocked && showOptions && (
        <ExportOptionsDialog
          open
          onClose={() => setDialog(false)}
          projectId={projectId}
          documentId={documentId}
          baselineId={baselineId}
          typeKey={typeKey}
          documentCode={doc?.code}
          initialField={typeof dialog === 'string' ? dialog : null}
          officeAvailable={officeAvailable === false || pdf.off ? false : undefined}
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
