// ============================================================================
//  ImportHubPage.jsx — "İçe Aktar": TEK giriş. Dosyadan önce yalnız bırakma alanı, "Diğer yollar" ve
//  geçmiş görünür. Dosya seçilince türü uzantı ve hızlı içerik bakışıyla sezilir (importSniff.js) ve üç
//  kart çıkar (ImportChoices.jsx): sakla, düzenlenebilir doküman yap, var olanı güncelle. En uygun kart
//  açık gelir. Dosya bu uygulamanın kendi dışa aktarımı, ReqIF ya da şablonsa o yol kartların üstünde ana
//  seçenektir. Öteki işler "Diğer yollar" bölümündedir (OtherPaths.jsx). Her yol var olan bir akışa gider,
//  dosya importHandoff.js ile devredilir.
//  Derin bağ: ?flow=requirement-sheet|view-update[&target=<sayfa>].
// ============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import FileIntentDialog from '../../components/common/FileIntentDialog.jsx'
import DropZone from '../../components/common/DropZone.jsx'
import PageBar from '../../components/common/PageBar.jsx'
import { FORM_PAGE } from '../../components/common/pageClasses.js'
import ViewUpdateModal from '../../components/common/ViewUpdateModal.jsx'
import { FLOW_ICONS } from '../../components/common/actionIcons.js'
import {
  IconArrowRight,
  IconDoc,
  IconImage,
  IconList,
  IconSearch,
  IconUpload,
} from '../../components/common/Icons.jsx'
import ImportChoices, { hasChoice } from '../../components/importHub/ImportChoices.jsx'
import ImportUndoPanel from '../../components/importHub/ImportUndoPanel.jsx'
import OfficeImportDialog, {
  canImportOfficeFile,
  validOfficeFile,
} from '../../components/importHub/OfficeImportDialog.jsx'
import OtherPaths from '../../components/importHub/OtherPaths.jsx'
import { FLOW_DEFS, flowAllowed } from '../../components/importHub/importFlows.js'
import { suggestPurpose } from '../../components/importHub/importPurpose.js'
import { isTestTarget, newImportTargets } from '../../components/importHub/importTargets.js'
import RequirementImportModal from '../../components/requirements/RequirementImportModal.jsx'
import { creatableTypes } from '../../components/spec/ProjectDocumentType.jsx'
import { useDocumentTypes, useSpecDocuments } from '../../components/spec/useSpecResources.js'
import { Button } from '../../components/ui/index.js'
import { useAppOptional } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import {
  DEFAULT_DOCUMENT_CLASSES,
  useDocumentClasses,
} from '../../context/documentClassification.js'
import useDataModel from '../../hooks/useDataModel.js'
import useExpertModules from '../../hooks/useExpertModules.js'
import { uploadDocument } from '../../services/dataService.js'
import {
  fileError,
  inlineImage,
  libraryAccept,
  scanImage,
} from '../../services/fileIntentService.js'
import { TDK_BY_CONTENT } from '../../services/wordCoverService.js'
import { corruptText, packageState } from '../../utils/corruptFile.js'
import { handOffFile } from '../../utils/importHandoff.js'
import { IMPORT_FLOWS, sniffImportFile } from '../../utils/importSniff.js'

// Uzman modüle bağlı akışlar (varsayılan kapalı): satır ve öneri yalnız modül açıkken görünür.
const FLOW_MODULE = { captureRules: 'captureRules', ai: 'ai' }
const URL_FLOW = { 'requirement-sheet': 'requirementSheet', 'view-update': 'viewUpdate' }
// Bu iki akış dosya seçilince kartların içindedir, ayrıca önerilmez.
const CARD_FLOWS = ['customerDoc', 'requirementSheet']
const LINKS = [
  { key: 'link', icon: IconDoc },
  { key: 'requirement', icon: IconList },
  { key: 'inline', icon: IconImage },
]

// U34: bırakma alanının kabul ettiği biçimler (dosya seçicinin `accept` listesiyle aynı).
export const ACCEPTED_FORMATS = [
  '.reqif',
  '.reqifz',
  '.xml',
  '.xlsx',
  '.xls',
  '.csv',
  '.tsv',
  '.docx',
  '.dotx',
  '.pdf',
  '.txt',
  '.md',
  '.json',
  '.png',
  '.jpg',
  '.jpeg',
  '.tif',
  '.tiff',
]
// U34: akışı açan izin -> izin adı anahtarı (yetki yoksa hangi iznin eksik olduğu söylenir).
export const FLOW_PERMISSION = {
  customerDoc: 'fileIntent.ingestPermission',
  requirementSheet: 'eksikD.imp.perm.addRequirement',
  viewUpdate: 'eksikD.imp.perm.write',
  reimport: 'eksikD.imp.perm.write',
  doors: 'eksikD.imp.perm.doors',
  ai: 'eksikD.imp.perm.addRequirement',
}
// U33: önizlemesiz, hemen yazan akışların uyarısı (tıklamadan önce görünür).
const WRITES_NOW = { traceability: 'eksikD.imp.traceWarn' }

export default function ImportHubPage({ onNavigate }) {
  const projectId = useAppOptional()?.projectId
  const { t, lang } = useLang()
  const { can, isProjectLead } = useAuth()
  const { isOn } = useExpertModules()
  const { model } = useDataModel()
  const classes = useDocumentClasses(projectId) ?? DEFAULT_DOCUMENT_CLASSES
  const [params] = useSearchParams()
  const inputRef = useRef(null)
  const dragDepth = useRef(0)
  const workbook = useRef(null)
  // Art arda bırakılan dosyalarda yalnız sonuncusunun sezme sonucu uygulanır.
  const seq = useRef(0)
  const [file, setFile] = useState(null)
  const [fileRevision, setFileRevision] = useState(0)
  const [corrupt, setCorrupt] = useState('') // açılamadığı için alınmayan dosyanın adı
  const [sniff, setSniff] = useState(null) // null | { flow, alternatives, reason }
  const [sample, setSample] = useState(null)
  const [wordHint, setWordHint] = useState(null)
  const [busy, setBusy] = useState(false)
  const [storing, setStoring] = useState(false)
  const [error, setError] = useState('')
  const [over, setOver] = useState(false)
  const [historySlot, setHistorySlot] = useState(null)
  const [multiple, setMultiple] = useState(false)
  const [linked, setLinked] = useState(false)
  const [intent, setIntent] = useState(null)
  const [officeOpen, setOfficeOpen] = useState(false)
  const [modal, setModal] = useState(() => URL_FLOW[params.get('flow')] || null)
  const [modalFile, setModalFile] = useState(null)
  const [otherOpen, setOtherOpen] = useState(false)
  const targetParam = params.get('target') || undefined

  const flowShown = (flow) => !FLOW_MODULE[flow] || isOn(FLOW_MODULE[flow])
  const allowedFor = (flow) => flowAllowed(flow, can, { isProjectLead })
  const needs = (key) => t('eksikD.imp.noPerm', { perm: t(key) })
  const noPermText = (flow) =>
    FLOW_PERMISSION[flow] ? needs(FLOW_PERMISSION[flow]) : t('nav2.imp.noPerm')
  const flowText = (key, field) =>
    t(key === 'customerDoc' ? `fileIntent.ingest.${field}` : `nav2.imp.flow.${key}.${field}`)

  // Sihirbaz sonunda yeni ya da var olan dokümana yazar: iki izin de baştan aranır.
  const canSelect = can('manage_documents') && can('ingest_document')
  const canImportTest = canSelect && Boolean(model.authoringType('test', can))
  const canImportOffice = canImportOfficeFile(can)
  const wizardReason = !allowedFor('customerDoc')
    ? noPermText('customerDoc')
    : !can('manage_documents')
      ? needs('perm.manage_documents.label')
      : !onNavigate
        ? t('nav2.imp.noPerm')
        : ''
  const allow = {
    store: can('write') ? '' : needs('eksikD.imp.perm.write'),
    wizard: wizardReason,
    sheet: allowedFor('requirementSheet') ? '' : noPermText('requirementSheet'),
    test: canImportTest ? '' : t('nav2.imp.noPerm'),
    office: canImportOffice ? '' : t('nav2.imp.noPerm'),
  }
  // Yalnız incelemeye gönderilen Word kopyasını geri yükleyebilen kişi.
  const returnOnly =
    !can('manage_documents') &&
    !['customerDoc', 'requirementSheet', 'traceability', 'doors'].some(allowedFor)

  const typeScope = canSelect ? projectId : null
  const { types } = useDocumentTypes(typeScope)
  const { documents, truncated } = useSpecDocuments(typeScope)
  const projectTypes = creatableTypes(types, documents)
  const importKeys = new Set(newImportTargets(projectTypes).types.map((type) => type.key))
  const canTarget = useCallback(
    (type) => !isTestTarget(type) || Boolean(model.authoringType('test', can)),
    [model, can],
  )

  useEffect(
    () => () => {
      seq.current++
      workbook.current?.controller.abort()
    },
    [],
  )
  // Derin bağ başka bir akışa değişirse pencere de ona uyar.
  const flowParam = params.get('flow')
  useEffect(() => {
    if (URL_FLOW[flowParam]) setModal(URL_FLOW[flowParam])
  }, [flowParam])

  const spreadsheet = /\.xlsx$/i.test(file?.name ?? '')
  const officeFile = validOfficeFile(file)
  useEffect(() => {
    if (!file || !officeFile || spreadsheet || !canSelect) return
    const controller = new AbortController()
    import('../../components/importHub/workbookPreview.js')
      .then(({ wordOutline }) => wordOutline(file, controller.signal))
      .then((outline) => {
        if (!controller.signal.aborted) setWordHint(suggestPurpose(outline, TDK_BY_CONTENT))
      })
      .catch(() => {
        if (!controller.signal.aborted) setWordHint(null)
      })
    return () => controller.abort()
  }, [file, officeFile, spreadsheet, canSelect])
  const hint = useMemo(
    () =>
      spreadsheet && sample
        ? suggestPurpose({ tables: [sample.labels, ...sample.rows] }, TDK_BY_CONTENT)
        : wordHint,
    [spreadsheet, sample, wordHint],
  )

  const detect = async (next, mine, checked) => {
    setBusy(true)
    let result
    try {
      await checked
      if (/\.(docx|xlsx)$/i.test(next.name) && next.size > 20 * 1024 * 1024) {
        result = { flow: null, alternatives: [], reason: 'large' }
      } else if (workbook.current && !(await workbook.current.ready)) {
        // Never send an unbounded workbook.xml back through the legacy inflater.
        result = {
          flow: null,
          alternatives: ['requirementSheet', 'reimport', 'viewUpdate', 'traceability'],
          reason: 'workbook',
        }
      } else if (mine === seq.current) result = await sniffImportFile(next)
    } catch {
      result = { flow: null, alternatives: IMPORT_FLOWS.slice(), reason: 'unknown' }
    }
    if (mine !== seq.current) return
    setSniff(result)
    setBusy(false)
    const known = result.flow ? flowShown(result.flow) : result.reason === 'template'
    setOtherOpen(!known && !hasChoice(next.name))
  }

  const replaceFile = (next) => {
    const mine = ++seq.current
    setFileRevision(mine)
    setFile(next)
    setCorrupt('')
    setError('')
    setWordHint(null)
    setSniff(null)
    setBusy(false)
    setStoring(false)
    workbook.current?.controller.abort()
    workbook.current = null
    setSample(null)
    return mine
  }
  const take = (files) => {
    const next = files?.[0]
    if (!next) return
    const mine = replaceFile(next)
    setMultiple(files.length > 1)
    setLinked(false)
    setIntent(null)
    setModal(null)
    setModalFile(null)
    setOfficeOpen(false)
    // Bozuk paket seçili kalmaz, bu yüzden hiçbir yol ona kart veya düğme çizmez.
    const checked = packageState(next).then((state) => {
      if (state !== 'corrupt' || mine !== seq.current) return
      replaceFile(null)
      setCorrupt(next.name)
    })
    if (/\.xlsx$/i.test(next.name) && next.size >= 22 && next.size <= 20 * 1024 * 1024) {
      const controller = new AbortController()
      const opened = import('../../components/importHub/workbookPreview.js')
        .then(({ openWorkbook }) => openWorkbook(next, controller.signal))
        .catch(() => null)
      workbook.current = { controller, ready: opened.then(Boolean) }
      if (canImportOffice && allowedFor('requirementSheet')) {
        opened
          .then((read) => read?.())
          .catch(() => null)
          .then((data) => {
            if (mine === seq.current) setSample(data ?? null)
          })
      }
    }
    detect(next, mine, checked)
  }

  const start = (flow) => {
    const def = FLOW_DEFS[flow]
    if (!def || busy || !allowedFor(flow) || !flowShown(flow)) return
    if (def.kind === 'modal') {
      setModalFile(file)
      setModal(flow)
      return
    }
    if (file) handOffFile(def.handoff, file)
    onNavigate?.(def.page)
  }
  const openWizard = ({ level, purpose, query }) => {
    handOffFile('ingestion', file, purpose, { level })
    if (query) onNavigate?.('ingestion', query)
    else onNavigate?.('ingestion')
  }
  const store = async (level) => {
    const mine = seq.current
    setStoring(true)
    setError('')
    try {
      const saved = await uploadDocument(projectId, file, '', undefined, level)
      if (!saved?.id) throw new Error()
      if (mine === seq.current)
        onNavigate?.('document-library', `file=${encodeURIComponent(saved.id)}`)
    } catch (e) {
      if (mine === seq.current) setError(fileError(t, e, file.name))
    } finally {
      if (mine === seq.current) setStoring(false)
    }
  }
  const openTemplate = () => {
    handOffFile('template', file)
    onNavigate?.('spec-documents', 'start=template')
  }
  const closeModal = () => {
    setModal(null)
    setModalFile(null)
  }
  const onDrop = (e) => {
    e.preventDefault()
    dragDepth.current = 0
    setOver(false)
    take(e.dataTransfer?.files)
  }

  // Kapalı modülün akışı önerilmez (dosya o türe benzese de); listede de gösterilmez.
  const special =
    sniff?.flow && !CARD_FLOWS.includes(sniff.flow) && flowShown(sniff.flow) ? sniff.flow : null
  const template = sniff?.reason === 'template'
  const SpecialIcon = special ? FLOW_ICONS[special] : null
  const settled = Boolean(file && sniff && !busy)
  const cards = settled && hasChoice(file.name)
  const alternatives = sniff?.alternatives || []
  const inLibrary =
    file && libraryAccept.split(',').some((ext) => file.name.toLowerCase().endsWith(ext))
  const rows = [
    ...[...new Set([...alternatives, ...IMPORT_FLOWS])]
      .filter(
        (flow) =>
          IMPORT_FLOWS.includes(flow) &&
          flow !== special &&
          flowShown(flow) &&
          // Dosya seçiliyken bu işler kartlardadır. Dosyasız açılış kayıtlı taslakları ve kütüphaneyi gösterir.
          !(CARD_FLOWS.includes(flow) && (file || flow === 'requirementSheet')),
      )
      .map((flow) => ({
        key: flow,
        testId: `import-card-${flow}`,
        buttonId: `import-start-${flow}`,
        icon: FLOW_ICONS[flow],
        title: flowText(flow, 'title'),
        desc: flow === 'customerDoc' ? t('hub.wizard.d') : flowText(flow, 'desc'),
        formats: FLOW_DEFS[flow].formats,
        effect: flowText(flow, 'effect'),
        warn: WRITES_NOW[flow] && t(WRITES_NOW[flow]),
        possible: alternatives.includes(flow),
        reason: allowedFor(flow) ? '' : noPermText(flow),
        onSelect: () => start(flow),
      })),
    ...LINKS.filter(({ key }) => inLibrary && (key !== 'inline' || inlineImage(file.name))).map(
      ({ key, icon }) => ({
        key,
        testId: `import-path-${key}`,
        buttonId: `import-intent-${key}`,
        icon,
        title: t(`fileIntent.${key}`),
        desc: t(`hub.${key}.d`),
        reason: allow.store,
        onSelect: () => setIntent(key),
      }),
    ),
    ...(file && scanImage(file.name)
      ? [
          {
            key: 'ocr',
            testId: 'import-path-ocr',
            buttonId: 'import-ocr',
            icon: IconSearch,
            title: t('hub.ocr'),
            desc: t('hub.ocr.d'),
            reason: allow.store || wizardReason,
            onSelect: () => start('customerDoc'),
          },
        ]
      : []),
  ]

  return (
    <div className={FORM_PAGE} data-testid="import-hub">
      <PageBar title={t('nav2.imp.title')} help={t('hub.sub')}>
        <div ref={setHistorySlot} className="ml-auto flex" />
      </PageBar>
      <ImportUndoPanel projectId={projectId} slot={historySlot} />

      {returnOnly && (
        <p className="text-[13px] text-ui-text-2" data-testid="import-return-only">
          {noPermText('customerDoc')} {t('hub.returnOnly')}
        </p>
      )}
      <DropZone
        data-testid="import-drop"
        over={over}
        compact={Boolean(file)}
        title={
          file ? (
            <span
              data-testid="import-file-name"
              className="min-w-0 max-w-full break-all font-semibold text-ui-text"
            >
              {file.name}
              <span className="ml-2 text-xs font-normal tabular-nums text-ui-text-2">
                {t('importUx.bytes', { n: new Intl.NumberFormat(lang).format(file.size) })}
              </span>
            </span>
          ) : (
            t('nav2.imp.drop')
          )
        }
        hint={
          !file && (
            <span className="block break-words [text-wrap:balance]" data-testid="import-formats">
              <span className="font-semibold">{t('eksikD.imp.accepted')}:</span>{' '}
              {ACCEPTED_FORMATS.join('\u00a0· ')}
            </span>
          )
        }
        onDragEnter={(e) => {
          e.preventDefault()
          dragDepth.current += 1
          setOver(true)
        }}
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => {
          dragDepth.current = Math.max(0, dragDepth.current - 1)
          if (!dragDepth.current) setOver(false)
        }}
        onDrop={onDrop}
      >
        <input
          ref={inputRef}
          type="file"
          className="hidden"
          data-testid="import-file-input"
          aria-label={t('nav2.imp.pick')}
          accept={ACCEPTED_FORMATS.join(',')}
          onChange={(e) => {
            take(e.target.files)
            // Aynı dosya yeniden seçilebilsin.
            e.target.value = ''
          }}
        />
        <Button onClick={() => inputRef.current?.click()} data-testid="import-pick">
          <IconUpload size={16} /> {t(file || corrupt ? 'hub.change' : 'nav2.imp.pick')}
        </Button>
      </DropZone>

      {/* Boşken yer kaplamaz; bölge okuyucular için hep sayfada durur. */}
      <div role="status" aria-live="polite" className="!mt-0 [&>p]:mt-3">
        {multiple && file && (
          <p className="break-words text-sm text-ui-warn">
            {t('ux262.f.drop', { name: file.name })}
          </p>
        )}
        {linked && <p className="text-sm">{t('fileIntent.changed')}</p>}
        {corrupt && (
          <p
            role="alert"
            data-testid="import-corrupt"
            className="break-words text-sm font-semibold text-ui-err"
          >
            {corruptText(t, corrupt)}
          </p>
        )}
        {error && (
          <p role="alert" className="break-words text-sm font-semibold text-ui-err">
            {error}
          </p>
        )}
        {busy && <p className="text-[13px] text-ui-text-3">{t('nav2.imp.sniffing')}</p>}
        {settled && !special && !template && (sniff.reason === 'large' || !cards) && (
          <p className="card px-4 py-3 text-[13px] text-ui-text" data-testid="import-unknown">
            {t(sniff.reason === 'large' ? 'importUx.large' : 'nav2.imp.unknown')}
          </p>
        )}
      </div>

      {settled && template && (
        <section className="space-y-3 rounded-xl border border-ui-accent bg-ui-surface p-4 ring-1 ring-ui-accent">
          <p className="text-[13px] text-ui-text" data-testid="import-detected-flow">
            {t('fileIntent.templateHint')}
          </p>
          {!can('manage_documents') && (
            <p className="text-xs font-semibold text-ui-text-2" data-testid="import-noperm">
              {needs('perm.manage_documents.label')}
            </p>
          )}
          <div className="flex justify-end">
            <Button
              variant="soft"
              disabled={!can('manage_documents')}
              data-testid="import-template"
              onClick={openTemplate}
            >
              {t('fileIntent.template')} <IconArrowRight size={14} />
            </Button>
          </div>
        </section>
      )}
      {settled && special && (
        <section
          data-testid="import-detected"
          className="flex flex-wrap items-center gap-3 rounded-xl border border-ui-accent bg-ui-surface px-4 py-3 ring-1 ring-ui-accent"
        >
          <SpecialIcon size={20} className="shrink-0 text-ui-text-2" />
          <div className="min-w-0 flex-1 basis-60">
            <p className="text-[13px] text-ui-text">
              <span className="font-bold">{t('nav2.imp.detected')}</span>{' '}
              <span data-testid="import-detected-flow">{flowText(special, 'title')}</span>
            </p>
            <p className="text-xs text-ui-text-3">{t(`nav2.imp.reason.${sniff.reason}`)}</p>
            <p className="mt-1 text-xs text-ui-text-2">
              <span className="font-semibold">{t('nav2.imp.effect')}:</span>{' '}
              {flowText(special, 'effect')}
            </p>
            {WRITES_NOW[special] && (
              <p className="mt-1 text-xs font-semibold text-ui-warn">{t(WRITES_NOW[special])}</p>
            )}
            {!allowedFor(special) && (
              <p className="mt-1 text-xs font-semibold text-ui-text-2" data-testid="import-noperm">
                {noPermText(special)}
              </p>
            )}
          </div>
          <Button
            variant="soft"
            disabled={!allowedFor(special)}
            onClick={() => start(special)}
            data-testid="import-suggested"
          >
            {t('nav2.imp.continue')} <IconArrowRight size={14} />
          </Button>
        </section>
      )}
      {cards && (
        <ImportChoices
          key={fileRevision}
          file={file}
          projectId={projectId}
          suggest={!special && !template}
          classes={classes}
          allow={allow}
          canTarget={canTarget}
          documents={documents}
          truncated={truncated}
          projectTypes={projectTypes}
          importKeys={importKeys}
          hint={hint}
          sample={sample}
          busy={storing}
          onStore={store}
          onWizard={openWizard}
          onSheet={() => start('requirementSheet')}
          onOffice={() => setOfficeOpen(true)}
        />
      )}

      {!corrupt && (
        <OtherPaths rows={rows} open={otherOpen} onToggle={setOtherOpen} busy={busy || storing} />
      )}

      {modal && !allowedFor(modal) && (
        <p role="alert" className="text-sm text-ui-warn">
          {noPermText(modal)}
        </p>
      )}
      {officeOpen && officeFile && (
        <OfficeImportDialog
          projectId={projectId}
          file={file}
          onClose={() => setOfficeOpen(false)}
          onCreated={(doc) => {
            setOfficeOpen(false)
            replaceFile(null)
            onNavigate?.('spec-document', `doc=${encodeURIComponent(doc.id)}`)
          }}
        />
      )}
      {intent && file && (
        <FileIntentDialog
          file={file}
          initialAction={intent}
          onClose={() => setIntent(null)}
          onNavigate={onNavigate}
          onChanged={() => {
            setLinked(true)
            replaceFile(null)
          }}
        />
      )}
      <RequirementImportModal
        key={`rs-${fileRevision}-${modalFile?.name || 'none'}`}
        open={modal === 'requirementSheet' && allowedFor('requirementSheet')}
        onClose={closeModal}
        initialTargetId={targetParam}
        initialFile={modalFile}
        initialDestination={modalFile ? 'new' : undefined}
      />
      <ViewUpdateModal
        key={`vu-${fileRevision}-${modalFile?.name || 'none'}`}
        open={modal === 'viewUpdate' && allowedFor('viewUpdate')}
        onClose={closeModal}
        importTargetId={targetParam || null}
        initialFile={modalFile}
      />
    </div>
  )
}
