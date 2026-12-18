import FileIntentDialog from '../../components/common/FileIntentDialog.jsx'
import { inlineImage, libraryAccept } from '../../services/fileIntentService.js'
import HeadingHelp from '../../components/common/HeadingHelp.jsx'
// ============================================================================
//  ImportHubPage.jsx — "İçe aktar" merkezi (Aşama 2b-3, K-1): TEK giriş. Kullanıcıya "ne içe aktarmak
//  istiyorsunuz?" sorulur ve mevcut akışlara yönlendirilir (yinelenmez):
//    müşteri belgesi → madde (sihirbaz) · tablo (Excel/CSV) → gereksinim · dışa aktarılan görünümden
//    güncelle · ReqIF / izlenebilirlik Excel · yapay zekâ ile belge analizi.
//  Sayfa açılışta yalnız bırakma alanını gösterir. Dosyanın türü uzantı + hızlı içerik bakışıyla sezilir
//  (importSniff.js), TEK yol önerilir ve dosya akışa devredilir (importHandoff.js). Diğer akışlar kapalı
//  "Başka yol" bölümündedir; öneri yoksa ya da kullanılamıyorsa bölüm kendiliğinden açılır. Her yol mevcut
//  verilere ne olacağını açıkça söyler. Derin bağ: ?flow=requirement-sheet|view-update[&target=<sayfa>].
// ============================================================================
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext.jsx'
import { useAppOptional } from '../../context/AppContext.jsx'
import ImportUndoPanel from '../../components/importHub/ImportUndoPanel.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, Button } from '../../components/ui/index.js'
import { FLOW_ICONS } from '../../components/common/actionIcons.js'
import { IconArrowRight, IconUpload } from '../../components/common/Icons.jsx'
import RequirementImportModal from '../../components/requirements/RequirementImportModal.jsx'
import ViewUpdateModal from '../../components/common/ViewUpdateModal.jsx'
import { FLOW_DEFS, flowAllowed } from '../../components/importHub/importFlows.js'
import { handOffFile } from '../../utils/importHandoff.js'
import { IMPORT_FLOWS, sniffImportFile } from '../../utils/importSniff.js'
import useExpertModules from '../../hooks/useExpertModules.js'

// Uzman modüle bağlı akışlar (varsayılan kapalı): kart ve öneri yalnız modül açıkken görünür.
const FLOW_MODULE = { captureRules: 'captureRules', ai: 'ai' }

const URL_FLOW = { 'requirement-sheet': 'requirementSheet', 'view-update': 'viewUpdate' }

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
// U33: önizlemesiz, hemen yazan akışların kart uyarısı (tıklamadan önce görünür).
const WRITES_NOW = { traceability: 'eksikD.imp.traceWarn' }
// U34: "Hangi yol?" kısa kılavuzu: dosya -> akış.
const GUIDE = [
  'customerDoc',
  'requirementSheet',
  'viewUpdate',
  'traceability',
  'roundTrip',
  'doors',
]

export default function ImportHubPage({ onNavigate }) {
  const projectId = useAppOptional()?.projectId
  const { t, lang } = useLang()
  const { can, isProjectLead } = useAuth()
  const { isOn } = useExpertModules()
  const flowShown = (flow) => !FLOW_MODULE[flow] || isOn(FLOW_MODULE[flow])
  const [params] = useSearchParams()
  const inputRef = useRef(null)
  const [file, setFile] = useState(null)
  const [linked, setLinked] = useState(false)
  const [intent, setIntent] = useState(null)
  const flowText = (key, field) =>
    t(key === 'customerDoc' ? `fileIntent.ingest.${field}` : `nav2.imp.flow.${key}.${field}`)
  const [sniff, setSniff] = useState(null) // null | { flow, alternatives, reason }
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  const dragDepth = useRef(0)
  const [multiple, setMultiple] = useState(false)
  const [modal, setModal] = useState(() => URL_FLOW[params.get('flow')] || null)
  const [modalFile, setModalFile] = useState(null)
  const targetParam = params.get('target') || undefined
  const [otherOpen, setOtherOpen] = useState(false)
  // Art arda bırakılan dosyalarda yalnız sonuncusunun sezme sonucu uygulanır.
  const seq = useRef(0)

  // Derin bağ başka bir akışa değişirse modal da ona uyar.
  const flowParam = params.get('flow')
  useEffect(() => {
    if (URL_FLOW[flowParam]) setModal(URL_FLOW[flowParam])
  }, [flowParam])

  const allowedFor = (flow) => flowAllowed(flow, can, { isProjectLead })
  const noPermText = (flow) =>
    FLOW_PERMISSION[flow]
      ? t('eksikD.imp.noPerm', { perm: t(FLOW_PERMISSION[flow]) })
      : t('nav2.imp.noPerm')

  const take = async (files) => {
    const next = files?.[0]
    if (!next) return
    const mine = ++seq.current
    setMultiple(files.length > 1)
    setLinked(false)
    setIntent(null)
    setFile(next)
    setSniff(null)
    setBusy(true)
    let result
    try {
      // Çok büyük Office arşivlerini yalnızca yol önermek için belleğe alma.
      if (/\.(docx|xlsx)$/i.test(next.name) && next.size > 20 * 1024 * 1024) {
        result = { flow: null, alternatives: [], reason: 'large' }
      } else result = await sniffImportFile(next)
    } catch {
      result = { flow: null, alternatives: IMPORT_FLOWS.slice(), reason: 'unknown' }
    }
    if (mine !== seq.current) return
    setSniff(result)
    setBusy(false)
    const usable = result.flow && flowShown(result.flow) && allowedFor(result.flow)
    setOtherOpen(!usable && !['image', 'template', 'workbook'].includes(result.reason))
  }

  const start = (flow, withFile = file) => {
    const def = FLOW_DEFS[flow]
    if (!def || busy || !allowedFor(flow) || !flowShown(flow)) return
    if (def.kind === 'modal') {
      setModalFile(withFile || null)
      setModal(flow)
      return
    }
    if (withFile) handOffFile(def.handoff, withFile)
    onNavigate?.(def.page)
  }

  const onDrop = (e) => {
    e.preventDefault()
    dragDepth.current = 0
    setOver(false)
    take(e.dataTransfer?.files)
  }

  const closeModal = () => {
    setModal(null)
    setModalFile(null)
  }

  // Kapalı modülün akışı önerilmez (dosya o türe benzese de); listede de gösterilmez.
  const suggested = sniff?.flow && flowShown(sniff.flow) ? sniff.flow : null
  const alternatives = sniff?.alternatives || []
  // "Başka yol": sezmenin alternatifleri önce (sezme sırasıyla), kalanlar kayıt sırasıyla.
  const others = [...new Set([...alternatives, ...IMPORT_FLOWS])].filter(
    (f) => IMPORT_FLOWS.includes(f) && f !== suggested && flowShown(f),
  )
  const fileChoice = ['image', 'template', 'workbook'].includes(sniff?.reason)
  const libraryFile =
    file && libraryAccept.split(',').some((ext) => file.name.toLowerCase().endsWith(ext))
  const fileActions =
    libraryFile &&
    ['store', 'link', ...(inlineImage(file.name) ? ['inline'] : []), 'requirement'].map((key) => (
      <Button
        key={key}
        variant={key === 'store' && fileChoice ? 'primary' : 'secondary'}
        disabled={!can('write')}
        data-testid={`import-intent-${key}`}
        onClick={() => setIntent(key)}
      >
        {t(`fileIntent.${key}`)}
      </Button>
    ))
  const SuggestedIcon = suggested ? FLOW_ICONS[suggested] : null

  return (
    <div className="mx-auto max-w-3xl" data-testid="import-hub">
      <div className="gx-page-bar mb-3">
        <HeadingHelp title={t('nav2.imp.title')} help={t('nav2.imp.sub')}>
          <h1 className="text-base font-bold tracking-tight text-ui-text">{t('nav2.imp.title')}</h1>
        </HeadingHelp>
      </div>

      <div
        data-testid="import-drop"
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
        className={`mb-4 flex flex-col items-center gap-2 rounded-xl border-2 border-dashed px-4 py-6 text-center motion-safe:transition-colors ${
          over ? 'border-ui-accent bg-ui-accent-soft' : 'border-ui-field bg-ui-surface-2'
        }`}
      >
        <p className="text-sm font-semibold text-ui-text">{t('nav2.imp.drop')}</p>
        <p className="text-xs text-ui-text-3">{t('fileIntent.dropHint')}</p>
        <p className="max-w-full break-words text-xs text-ui-text-2" data-testid="import-formats">
          <span className="font-semibold">{t('eksikD.imp.accepted')}:</span>{' '}
          {ACCEPTED_FORMATS.join(' · ')}
        </p>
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
          <IconUpload size={14} /> {t('nav2.imp.pick')}
        </Button>
        {file && (
          <p
            data-testid="import-file-name"
            className="max-w-full break-all text-xs font-semibold text-ui-text-2"
          >
            {file.name}
            <span className="ml-2 font-normal tabular-nums">
              {t('importUx.bytes', { n: new Intl.NumberFormat(lang).format(file.size) })}
            </span>
          </p>
        )}
      </div>

      <div role="status" aria-live="polite" className="mb-4 min-h-[1.25rem]">
        {multiple && file && (
          <p className="mb-2 break-words text-sm text-ui-warn">
            {t('ux262.f.drop', { name: file.name })}
          </p>
        )}
        {linked && <p>{t('fileIntent.changed')}</p>}
        {busy && <p className="text-[13px] text-ui-text-3">{t('nav2.imp.sniffing')}</p>}
        {sniff && !busy && (
          <div data-testid="import-detected">
            {fileChoice ? (
              <div className="space-y-3 rounded-lg border border-ui-line bg-ui-surface p-4">
                <p className="font-semibold" data-testid="import-detected-flow">
                  {t(`fileIntent.${sniff.reason}Hint`)}
                </p>
                {sniff.reason === 'template' ? (
                  <Button
                    variant="primary"
                    disabled={!can('manage_documents')}
                    data-testid="import-template"
                    onClick={() => {
                      handOffFile('template', file)
                      onNavigate?.('spec-documents', 'start=template')
                    }}
                  >
                    {t('fileIntent.template')}
                  </Button>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {fileActions}
                    {sniff.reason === 'image' ? (
                      <Button
                        disabled={!can('write') || !allowedFor('customerDoc')}
                        data-testid="import-ocr"
                        onClick={() => start('customerDoc')}
                      >
                        {t('fileIntent.ocr')}
                      </Button>
                    ) : (
                      <Button
                        disabled={!allowedFor('requirementSheet')}
                        data-testid="import-extract"
                        onClick={() => start('requirementSheet')}
                      >
                        {t('fileIntent.extract')}
                      </Button>
                    )}
                  </div>
                )}
              </div>
            ) : suggested ? (
              <div
                data-testid={`import-card-${suggested}`}
                data-suggested="true"
                className="flex flex-wrap items-center gap-3 rounded-lg border border-ui-accent bg-ui-surface px-4 py-3 ring-1 ring-ui-accent"
              >
                <SuggestedIcon size={20} className="shrink-0 text-ui-text-2" />
                <div className="min-w-0 flex-1 basis-60">
                  <p className="text-[13px] text-ui-text">
                    <span className="font-bold">{t('nav2.imp.detected')}</span>{' '}
                    <span data-testid="import-detected-flow">{flowText(suggested, 'title')}</span>
                  </p>
                  <p className="text-xs text-ui-text-3">{t(`nav2.imp.reason.${sniff.reason}`)}</p>
                  <p className="mt-1 text-xs text-ui-text-2">
                    <span className="font-semibold">{t('nav2.imp.effect')}:</span>{' '}
                    {flowText(suggested, 'effect')}
                  </p>
                  {WRITES_NOW[suggested] && (
                    <p className="mt-1 text-xs font-semibold text-ui-warn">
                      {t(WRITES_NOW[suggested])}
                    </p>
                  )}
                  {!allowedFor(suggested) && (
                    <p
                      className="mt-1 text-xs font-semibold text-ui-text-2"
                      data-testid="import-noperm"
                    >
                      {noPermText(suggested)}
                    </p>
                  )}
                </div>
                <Button
                  variant="primary"
                  disabled={!allowedFor(suggested)}
                  onClick={() => start(suggested)}
                  data-testid="import-continue"
                >
                  {t('nav2.imp.continue')} <IconArrowRight size={14} />
                </Button>
              </div>
            ) : (
              <p
                className="rounded-lg border border-ui-line bg-ui-surface px-3 py-2.5 text-[13px] text-ui-text"
                data-testid="import-unknown"
              >
                {t(sniff.reason === 'large' ? 'importUx.large' : 'nav2.imp.unknown')}
              </p>
            )}
            {!fileChoice && libraryFile && (
              <div className="mt-2 flex flex-wrap gap-2">{fileActions}</div>
            )}
          </div>
        )}
      </div>

      <details
        data-testid="import-guide"
        className="mb-4 rounded-lg border border-ui-line bg-ui-surface"
      >
        <summary className="ui-focus cursor-pointer rounded-lg px-4 py-3 text-[13px] font-semibold text-ui-text">
          {t('eksikD.imp.guide')}
        </summary>
        <ul className="space-y-1 border-t border-ui-line px-4 py-3 text-[13px] text-ui-text-2">
          {GUIDE.filter(flowShown).map((flow) => (
            <li key={flow}>
              <span className="font-semibold text-ui-text">
                {flow === 'customerDoc' ? t('fileIntent.guide') : t(`eksikD.imp.guide.${flow}`)}
              </span>
              {' → '}
              {flowText(flow, 'title')}
            </li>
          ))}
        </ul>
      </details>

      {!['image', 'template'].includes(sniff?.reason) && (
        <details
          data-testid="import-other"
          open={otherOpen}
          onToggle={(e) => setOtherOpen(e.currentTarget.open)}
          className="rounded-lg border border-ui-line bg-ui-surface"
        >
          <summary className="ui-focus cursor-pointer rounded-lg px-4 py-3 text-[13px] font-semibold text-ui-text">
            {t('nav2.imp.other')}
          </summary>
          <ul
            aria-label={t('nav2.imp.cards')}
            className="divide-y divide-ui-line border-t border-ui-line"
          >
            {others.map((flow) => {
              const allowed = allowedFor(flow)
              const FlowIcon = FLOW_ICONS[flow]
              return (
                <li key={flow} data-testid={`import-card-${flow}`}>
                  <button
                    type="button"
                    data-testid={`import-start-${flow}`}
                    disabled={!allowed || busy}
                    onClick={() => start(flow)}
                    className="ui-focus flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-ui-surface-2 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <FlowIcon size={18} className="mt-0.5 shrink-0 text-ui-text-2" />
                    <span className="block min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-ui-text">
                          {flowText(flow, 'title')}
                        </span>
                        {alternatives.includes(flow) && (
                          <Badge tone="neutral">{t('nav2.imp.alt')}</Badge>
                        )}
                      </span>
                      <span className="block text-[13px] text-ui-text-2">
                        {flowText(flow, 'desc')}
                      </span>
                      <span className="mt-1 block text-xs text-ui-text-3">
                        <span className="font-semibold">{t('nav2.imp.formats')}:</span>{' '}
                        {FLOW_DEFS[flow].formats}
                      </span>
                      <span className="block text-xs text-ui-text-3">
                        <span className="font-semibold">{t('nav2.imp.effect')}:</span>{' '}
                        {flowText(flow, 'effect')}
                      </span>
                      {WRITES_NOW[flow] && (
                        <span className="mt-1 block text-xs font-semibold text-ui-warn">
                          {t(WRITES_NOW[flow])}
                        </span>
                      )}
                      {!allowed && (
                        <span className="mt-1 block text-xs font-semibold text-ui-text-2">
                          {noPermText(flow)}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </details>
      )}

      <ImportUndoPanel projectId={projectId} />
      {modal && !allowedFor(modal) && (
        <p role="alert" className="mt-2 text-sm text-ui-warn">
          {noPermText(modal)}
        </p>
      )}
      {intent && file && (
        <FileIntentDialog
          file={file}
          initialAction={intent}
          onClose={() => setIntent(null)}
          onNavigate={onNavigate}
          onChanged={() => {
            setLinked(true)
            setFile(null)
            setSniff(null)
          }}
        />
      )}
      <RequirementImportModal
        key={`rs-${modalFile?.name || 'none'}`}
        open={modal === 'requirementSheet' && allowedFor('requirementSheet')}
        onClose={closeModal}
        initialTargetId={targetParam}
        initialFile={modalFile}
      />
      <ViewUpdateModal
        key={`vu-${modalFile?.name || 'none'}`}
        open={modal === 'viewUpdate' && allowedFor('viewUpdate')}
        onClose={closeModal}
        importTargetId={targetParam || null}
        initialFile={modalFile}
      />
    </div>
  )
}
