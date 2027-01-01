// ============================================================================
//  Outputs.jsx — "Çıktılar" (görev tanımı 26 §13 madde 4): müşteriye ve kuruma giden her şey tek yerden.
//    1) Belgeler: satırda tek "İndir" menüsü (Word, Excel, PDF), kayıtlı sürümler "⋯" menüsünde.
//       Seçilen dokümanlar birlikte de iner (Word ya da PDF, birden çoksa tek ZIP).
//    2) Bağ matrisi (V6): TEK kart, "Bağlantı Tablosunu aç". Mühendislik modülü açıksa teslim edilen
//       üç matrisin hazır görünümü ve değişim dosyası satırı (ReqIF / ReqIFZ) da çıkar.
//    3) Baseline'lar, Word şablonları (Proje ayarları › Belge tipleri sekmesi) ve denetim paketi (uzman
//       modülü kapalıysa satır yine görünür ve yalnız modül ayarına götürür; burada açılıp kapatılmaz)
//  İndirme mevcut dışa aktarım yoludur (components/templates), matris ve Baseline satırları mevcut sayfalara gider. Belge adları sunucudan gelir. Liste sunucunun
//  okuyucuya gösterdiği belgelerdir; izin ve gizlilik sunucudadır.
// ============================================================================
import { useEffect, useRef, useState } from 'react'
import { useApp } from '../context/AppContext.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { useProject } from '../context/ProjectContext.jsx'
import { downloadBlockReason, downloadBlockText } from '../utils/documentOwnership.js'
import { useLang } from '../context/LanguageContext.jsx'
import { Button, EmptyState, SkeletonRows } from '../components/ui/index.js'
import ContextActions, { actionTarget } from '../components/ui/ContextActions.jsx'
import Menu from '../components/ui/Menu.jsx'
import { copyToClipboard } from '../utils/unsavedText.js'
import { Printer } from '../components/common/ActionScenes.jsx'
import OutcomeIcon from '../components/ui/OutcomeIcon.jsx'
import useOutcomeSignal from '../components/ui/useOutcomeSignal.js'
import { IconChevron, IconSettings } from '../components/common/Icons.jsx'
import { useSpecDocuments } from '../components/spec/useSpecResources.js'
import { runDocumentExport } from '../components/templates/exportRun.js'
import {
  exportFailureText,
  fetchExport,
  savePdf,
  useExportAccess,
} from '../components/templates/ExportChoices.jsx'
import DocExcelDialog from '../components/spec/DocExcelDialog.jsx'
import { documentFileName, documentTypeName, nativeDocumentFormat } from '../utils/documentView.js'
import { zipNames, zipStore } from '../utils/zipStore.js'
import { specErrorText } from '../services/specDocumentsService.js'
import { useExpertModule } from '../hooks/useExpertModules.js'
import NoReadAccess from '../components/common/NoReadAccess.jsx'
import PageBar from '../components/common/PageBar.jsx'
import ListCard from '../components/common/ListCard.jsx'
import { FORM_PAGE } from '../components/common/pageClasses.js'
import LegacyReviews from '../components/review/LegacyReviews.jsx'
import { downloadFile } from '../services/apiClient.js'
import { saveBlob } from '../utils/download.js'
import { emitNotice } from '../utils/notify.js'
import { DELIVERABLE_PRESETS } from './matrix/deliverables.js'

/** Değişim dosyası: tüm katmanlar, .reqif ya da .reqifz (resimler pakette). */
export const reqifPath = (projectId, format) =>
  `/projects/${encodeURIComponent(projectId)}/traceability/export/reqif?${new URLSearchParams({ format })}`

const MAX_BULK = 30
const MAX_BULK_MB = 200

/**
 * Tek "İndir" düğmesi: indirme simgesi, metin ve aşağı ok.
 * Dosya hazırlanırken düğme kapatılmaz, çünkü kapanan düğme klavye odağını kaybettirir. Menü açılmaz.
 */
function DownloadMenu({
  strong = false,
  testId,
  label,
  text,
  items,
  header,
  disabled,
  busy,
  printing = false,
  signal = null,
}) {
  const { t } = useLang()
  return (
    <Menu
      label={label}
      tooltip={false}
      header={header}
      items={busy ? [] : items}
      buttonProps={{
        'data-testid': testId,
        disabled,
        'aria-disabled': busy || undefined,
        'aria-busy': busy || undefined,
      }}
      triggerClassName={`ui-focus inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-transparent px-3 text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-wait aria-disabled:opacity-50 ${
        strong
          ? 'bg-ui-accent-soft text-ui-accent-soft-fg hover:brightness-95 dark:hover:brightness-110'
          : 'text-ui-text-2 hover:bg-ui-surface-3 hover:text-ui-text'
      }`}
      trigger={
        <>
          {busy && printing ? (
            <Printer play size={14} />
          ) : (
            <OutcomeIcon an="indir" signal={signal} size={14} />
          )}{' '}
          {text || t('out.dl.menu')}
          <IconChevron size={12} className="rotate-90" />
        </>
      }
    />
  )
}

/** Bölümler arka arkaya duran, aynı biçimde liste kartlarıdır. */
function Section({ id, title, desc, ...rest }) {
  return (
    <ListCard id={`out-${id}`} title={title} help={desc} data-testid={`outputs-${id}`} {...rest} />
  )
}

// Geniş ekranda her kayıt tek satırdır; sütunlar bütün satırlarda aynı düşey çizgide başlar.
const ROW =
  'grid min-h-11 items-center gap-x-3 gap-y-1 border-t border-ui-line px-4 py-1.5 text-[13px] first:border-t-0'

/** Tek satır: ad + ne olduğunu söyleyen tek cümle + eylem. */
function Row({ testId, title, desc, children }) {
  return (
    <li
      data-testid={testId}
      className={`${ROW} grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[17rem_minmax(0,1fr)_auto]`}
    >
      <p className="font-semibold text-ui-text">{title}</p>
      <p className="text-ui-text-2 max-lg:order-1 max-lg:col-span-2">{desc}</p>
      <div className="-mr-[13px]">{children}</div>
    </li>
  )
}

/** Doküman satırı: seçim kutusu, kod, ad, tür, sürüm ve eylemler. */
function DocRow({ doc: d, lead, version, note, actions, actionsLabel, children }) {
  return (
    <li
      {...(actions && actionTarget)}
      data-testid={`output-doc-${d.code}`}
      className={`${ROW} ${
        lead
          ? 'grid-cols-[1rem_minmax(0,1fr)_auto] lg:grid-cols-[1rem_var(--code)_minmax(0,1fr)_17rem_5rem_auto]'
          : 'grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[var(--code)_minmax(0,1fr)_17rem_5rem_auto]'
      }`}
    >
      {lead}
      <div className="flex min-w-0 items-center gap-2 lg:contents">
        <span className="shrink-0 truncate font-mono text-xs font-bold text-ui-accent-soft-fg">
          {d.code}
        </span>
        <span className="truncate font-semibold text-ui-text" title={d.title}>
          {d.title}
        </span>
      </div>
      <p
        className={`text-ui-text-2 max-lg:order-1 max-lg:-col-end-1 lg:contents ${
          lead ? 'max-lg:col-start-2' : 'max-lg:col-start-1'
        }`}
      >
        <span>{documentTypeName(d)}</span>
        {version && <span className="lg:hidden"> · </span>}
        <span>{version}</span>
      </p>
      <div className="-mr-[9px] flex items-center gap-1 justify-self-end">
        {children}
        {actions && (
          <ContextActions
            label={actionsLabel}
            header={[d.code, d.title].filter(Boolean).join(' · ')}
            items={actions}
          />
        )}
      </div>
      {note && (
        <p
          className={`order-1 -col-end-1 text-xs text-ui-text-2 ${
            lead ? 'col-start-2 lg:col-start-3' : 'col-start-1 lg:col-start-2'
          }`}
        >
          {note}
        </p>
      )}
    </li>
  )
}

export default function Outputs({ onNavigate }) {
  const { projectId } = useApp()
  const auth = useAuth()
  const { can } = auth
  const { t, lang } = useLang()
  const canRead = Boolean(can('read'))
  const { activeProject } = useProject()
  const { documents, officeAvailable, loading, error, reload } = useSpecDocuments(
    projectId,
    canRead,
  )
  const auditOn = useExpertModule('auditPackage', projectId)
  const engineeringOn = useExpertModule('engineering', projectId)
  const [downloads, setDownloads] = useState(() => new Set())
  // PDF alınan satır (toplu işte `bulk`): düğmesinde yazıcı oynar.
  const [printing, setPrinting] = useState(null)
  // İndirilen satır (ya da `bulk`): `value` satırın kimliğidir.
  const [saved, fireSaved] = useOutcomeSignal()
  const savedOf = (id) => (saved?.value === id ? saved : null)
  const [busy, setBusy] = useState(null)
  const [excelDoc, setExcelDoc] = useState(null)
  const [pdfDown, setPdfDown] = useState(false)
  const [selected, setSelected] = useState(() => new Set())
  const [bulk, setBulk] = useState(null) // { done, total }
  const [outcome, setOutcome] = useState(null)
  const bulkRef = useRef(null)

  // Sayfadan ya da projeden çıkınca toplu indirme durur, dosya kaydedilmez.
  useEffect(
    () => () => {
      bulkRef.current?.abort()
      bulkRef.current = null
      setSelected(new Set())
      setBulk(null)
      setOutcome(null)
      setExcelDoc(null)
    },
    [projectId],
  )

  const downloadReqif = async (format) => {
    const key = `reqif:${format}`
    setBusy(key)
    try {
      const { blob, filename } = await downloadFile(reqifPath(projectId, format), {
        fallbackName: `Gitsis_Export.${format}`,
      })
      saveBlob(blob, filename)
      emitNotice('lmp.out.reqifDone', 'success', { file: filename })
    } catch (e) {
      emitNotice('toast.raw', 'error', { text: e?.message || t('lmp.out.reqifFailed') })
    } finally {
      setBusy((b) => (b === key ? null : b))
    }
  }

  const { denied } = useExportAccess()
  const pdfOff = officeAvailable === false || pdfDown
  const wordOf = (doc) => (nativeDocumentFormat(doc) === 'xlsx' ? 'xlsx' : 'docx')
  const blockOf = (doc, format) => {
    // Hiçbir gereksinim türünü okuyamayana sunucu yalnız özgün dokümanın PDF'ini verir.
    if (denied && !(format === 'pdf' && nativeDocumentFormat(doc)))
      return { key: 'exportUx.denied', params: {} }
    const reason = downloadBlockReason(doc, projectId, auth, format)
    if (reason) return { ...reason, pdf: reason.pdf && !pdfOff }
    return format === 'pdf' && pdfOff ? { key: 'spec.office.cover.pdfOff', params: {} } : null
  }
  /** Dokümanın alınabilecek biçimleri. Bulut bağlantılı dokümanın biçimi yoktur. */
  const formatsOf = (doc) => {
    if (!doc.id || doc.cloudUrl) return []
    const native = nativeDocumentFormat(doc)
    const free = Boolean(native) || doc.type?.authoringPurpose === 'text'
    const word = blockOf(doc, 'docx')
    const pdf = blockOf(doc, 'pdf')
    // PDF hizmeti kapalıyken yapısal doküman tarayıcıdan yazdırılabilir.
    const print = !free && pdfOff && !word
    return [
      native !== 'xlsx' && { format: 'docx', block: word },
      (native === 'xlsx' || !free) && { format: 'xlsx', block: blockOf(doc, 'xlsx') },
      { format: print ? 'html' : 'pdf', block: print ? null : pdf },
    ].filter(Boolean)
  }

  const run = async (doc, format) => {
    const native = nativeDocumentFormat(doc)
    if (format === 'pdf') {
      const { off } = await savePdf(
        projectId,
        { documentId: doc.id, ...(native && { overrides: { lang } }) },
        t,
      )
      if (off) setPdfDown(true)
    } else if (format === 'docx' && native) {
      // Kaydedilen dosyanın kendisi iner, çıktı raporu yoktur.
      try {
        const file = await fetchExport(
          projectId,
          { documentId: doc.id, format },
          { name: documentFileName(doc, format) },
        )
        saveBlob(file.blob, file.filename)
        fireSaved(doc.id)
        emitNotice('exportUx.spreadsheetDone', 'success', { file: file.filename })
      } catch (err) {
        emitNotice('toast.raw', 'error', { text: exportFailureText(err, t, format) })
      }
    } else {
      const done = await runDocumentExport(
        format === 'xlsx'
          ? {
              projectId,
              documentId: doc.id,
              format,
              overrides: { lang },
              nativeSpreadsheet: true,
            }
          : { projectId, documentId: doc.id, format },
        t,
      )
      if (done && format !== 'html') fireSaved(doc.id)
    }
  }
  const download = async (doc, format) => {
    if (downloads.has(doc.id)) return
    if (format === 'xlsx' && !nativeDocumentFormat(doc)) {
      setExcelDoc(doc)
      return
    }
    if (format !== 'docx') setPrinting(doc.id)
    setDownloads((prev) => new Set(prev).add(doc.id))
    try {
      await run(doc, format)
    } finally {
      setDownloads((prev) => {
        const next = new Set(prev)
        next.delete(doc.id)
        return next
      })
    }
  }

  const LABEL = {
    docx: ['word', 'out.dl.word'],
    xlsx: ['excel', 'out.dl.excel'],
    pdf: ['pdf', 'out.dl.pdf'],
    html: ['pdf', 'out.dl.printView'],
  }
  const rows = documents.map((doc) => {
    const formats = formatsOf(doc)
    const blocked = formats.find((f) => f.block)?.block
    return {
      doc,
      formats,
      open: formats.some((f) => !f.block),
      reason: doc.cloudUrl ? downloadBlockReason(doc, projectId, auth) : blocked,
    }
  })
  const openRows = rows.filter((row) => row.open)
  // En uzun kod sütunun enini verir; başlıklar her satırda aynı yerde başlar.
  const codeWidth = Math.min(18, Math.max(4, ...documents.map((d) => (d.code || '').length)))
  const noneOpen = auth.accessStatus === 'ready' && rows.length > 0 && !openRows.length
  const noteOf = ({ doc, open, reason }) => {
    if (open) return null
    const owner = noneOpen && doc.ownerName && t('out.dl.owner', { name: doc.ownerName })
    // Sahibin adı satırda bir kez yazılır.
    if (owner && /\.(owner|role)$/.test(reason?.key || '')) return owner
    return [owner, downloadBlockText(t, reason)].filter(Boolean).join(' · ') || null
  }

  const picked = openRows.filter((row) => selected.has(row.doc.id))
  const tooMany = picked.length > MAX_BULK
  const pick = (id, on) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })

  const runBulk = async (kind) => {
    if (bulkRef.current || !picked.length || tooMany) return
    const ctl = new AbortController()
    bulkRef.current = ctl
    setOutcome(null)
    setPrinting(kind === 'pdf' ? 'bulk' : null)
    setBulk({ done: 0, total: picked.length })
    const files = []
    const failed = []
    const check = []
    let size = 0
    let big = false
    for (const { doc } of picked) {
      const format = kind === 'pdf' ? 'pdf' : wordOf(doc)
      const code = doc.code || doc.title
      const block = blockOf(doc, format)
      if (block) failed.push([code, t(block.key, block.params)])
      else
        try {
          const file = await fetchExport(
            projectId,
            {
              documentId: doc.id,
              format,
              ...(nativeDocumentFormat(doc) && format !== 'docx' && { overrides: { lang } }),
            },
            { signal: ctl.signal, name: documentFileName(doc, format) },
          )
          size += file.blob.size
          if (size > MAX_BULK_MB * 1024 * 1024) {
            big = true
            break
          }
          files.push(file)
          // Özgün dosyada rapor yoktur. Yapısal Word'de raporun olmaması da denetim ister.
          const unknown = format === 'docx' && !nativeDocumentFormat(doc) && !file.losses
          if (unknown || Object.keys(file.losses || {}).length) check.push(code)
        } catch (err) {
          if (!ctl.signal.aborted) failed.push([code, exportFailureText(err, t, format)])
        }
      if (ctl.signal.aborted) return
      setBulk((old) => old && { ...old, done: old.done + 1 })
    }
    let name = files[0]?.filename
    let blob = files[0]?.blob
    if (!big && files.length > 1) {
      const parts = []
      for (const file of files)
        parts.push({ name: file.filename, bytes: new Uint8Array(await file.blob.arrayBuffer()) })
      if (ctl.signal.aborted) return
      const date = new Date()
      const day = [date.getDate(), date.getMonth() + 1]
        .map((n) => String(n).padStart(2, '0'))
        .concat(date.getFullYear())
        .join('.')
      const code = activeProject?.codePrefix || activeProject?.name || 'GİTSİS'
      name = zipNames([`${t('out.dl.zipName', { code, date: day })}.zip`])[0]
      blob = zipStore(parts, date)
    }
    bulkRef.current = null
    setBulk(null)
    if (big) {
      setOutcome({ error: true, text: t('out.dl.bulkSize', { n: MAX_BULK_MB }) })
      return
    }
    if (files.length) {
      saveBlob(blob, name)
      if (kind !== 'pdf') fireSaved('bulk')
    }
    const list = failed.map(([code, why]) => `${code} (${why.replace(/\.$/, '')})`).join(', ')
    const checks = check.length ? t('out.dl.check', { list: check.join(', ') }) : ''
    if (!failed.length)
      emitNotice(files.length > 1 ? 'out.dl.bulkOk' : 'exportUx.spreadsheetDone', 'success', {
        n: files.length,
        file: name,
      })
    if (failed.length || checks)
      setOutcome({
        error: failed.length > 0,
        text: [
          failed.length &&
            t(files.length ? 'out.dl.bulkPartial' : 'out.dl.bulkNone', { ok: files.length, list }),
          checks,
        ]
          .filter(Boolean)
          .join(' '),
      })
  }

  const openRecords = (d) => onNavigate('spec-baselines', `doc=${encodeURIComponent(d.id)}`)
  const actionsFor = (d) => [
    {
      key: 'records',
      label: t('sn.out.docs.baselines'),
      testId: `output-baselines-${d.code}`,
      onSelect: () => openRecords(d),
    },
    d.code && {
      key: 'copy',
      label: t('out.dl.copyCode'),
      onSelect: async () => {
        const ok = await copyToClipboard(d.code)
        emitNotice(ok ? 'out.dl.codeCopied' : 'tpl.reimp.copyFailed', ok ? 'success' : 'error')
      },
    },
  ]

  // Okuma izni yokken liste boş gelir; "belge yok" demek yanıltıcı olur.
  if (!canRead) return <NoReadAccess />

  return (
    <div className={FORM_PAGE} data-testid="outputs-page">
      <PageBar title={t('sn.out.title')} help={t('sn.out.sub')} />

      <Section
        id="documents"
        title={t('sn.out.docs.title')}
        desc={t('sn.out.docs.desc')}
        lead={
          openRows.length > 0 && (
            <input
              type="checkbox"
              disabled={Boolean(bulk)}
              checked={picked.length === openRows.length}
              ref={(el) => {
                if (el) el.indeterminate = picked.length > 0 && picked.length < openRows.length
              }}
              onChange={(e) =>
                setSelected(new Set(e.target.checked ? openRows.map((row) => row.doc.id) : []))
              }
              aria-label={t('out.dl.selectAll')}
              data-testid="output-select-all"
            />
          )
        }
        tools={
          picked.length > 0 && (
            <div className="flex items-center gap-3" data-testid="output-bulk">
              {tooMany && (
                <p className="text-xs text-ui-warn" role="status">
                  {t('out.dl.bulkLimit', { n: MAX_BULK })}
                </p>
              )}
              <DownloadMenu
                strong
                testId="output-bulk-download"
                label={t('out.dl.bulk', { n: picked.length })}
                text={
                  bulk ? t('out.dl.bulkProgress', bulk) : t('out.dl.bulk', { n: picked.length })
                }
                busy={Boolean(bulk)}
                printing={printing === 'bulk'}
                signal={savedOf('bulk')}
                disabled={tooMany}
                items={[
                  {
                    key: 'word',
                    label: t(
                      picked.some(({ doc }) => wordOf(doc) === 'xlsx')
                        ? 'out.dl.bulkWord'
                        : 'out.dl.word',
                    ),
                    testId: 'output-bulk-word',
                    onSelect: () => runBulk('word'),
                  },
                  {
                    key: 'pdf',
                    label: t('out.dl.pdf'),
                    testId: 'output-bulk-pdf',
                    disabled: pdfOff,
                    reason: t('spec.office.cover.pdfOff'),
                    onSelect: () => runBulk('pdf'),
                  },
                ]}
              />
            </div>
          )
        }
      >
        {error ? (
          <div role="alert" className="flex items-center gap-3 px-4 py-3 text-sm text-ui-err">
            {specErrorText(error, t, 'spec.list.error')}
            <Button size="sm" onClick={reload}>
              {t('app.retry')}
            </Button>
          </div>
        ) : loading ? (
          <div className="p-3">
            <SkeletonRows rows={3} label={t('app.loading')} />
          </div>
        ) : documents.length === 0 ? (
          <EmptyState
            title={t('sn.out.docs.empty')}
            hint={t('sn.out.docs.emptyHint')}
            action={
              <Button variant="primary" onClick={() => onNavigate('spec-documents')}>
                {t('sn.out.docs.toChain')}
              </Button>
            }
          />
        ) : (
          <>
            {noneOpen && (
              <p className="border-b border-ui-line px-4 py-3 text-[13px] text-ui-text-2">
                {t('out.dl.none')}
              </p>
            )}
            {outcome && (
              <p
                role={outcome.error ? 'alert' : 'status'}
                className={`border-b border-ui-line px-4 py-2 text-[13px] ${
                  outcome.error ? 'text-ui-err' : 'text-ui-warn'
                }`}
                data-testid="output-bulk-result"
              >
                {outcome.text}
              </p>
            )}
            <ul style={{ '--code': `${codeWidth}ch` }}>
              {rows.map((row) => {
                const { doc: d, formats, open, reason } = row
                return (
                  <DocRow
                    key={d.id}
                    doc={d}
                    version={d.versionLabel ? t('sn.out.docs.version', { v: d.versionLabel }) : ''}
                    note={noteOf(row)}
                    actions={d.id && actionsFor(d)}
                    actionsLabel={t('out.dl.moreOf', { code: d.code })}
                    lead={
                      openRows.length > 0 && (
                        <span>
                          {open && (
                            <input
                              type="checkbox"
                              className="block"
                              disabled={Boolean(bulk)}
                              checked={selected.has(d.id)}
                              onChange={(e) => pick(d.id, e.target.checked)}
                              aria-label={t('out.dl.select', { code: d.code })}
                              data-testid={`output-select-${d.code}`}
                            />
                          )}
                        </span>
                      )
                    }
                  >
                    <DownloadMenu
                      testId={`output-download-${d.code}`}
                      label={t('out.dl.menuOf', { code: d.code })}
                      disabled={!open}
                      busy={downloads.has(d.id)}
                      printing={printing === d.id}
                      signal={savedOf(d.id)}
                      header={open ? downloadBlockText(t, reason) || null : null}
                      items={formats.map(({ format, block }) => ({
                        key: format,
                        label: t(LABEL[format][1]),
                        testId: `output-${LABEL[format][0]}-${d.code}`,
                        disabled: Boolean(block),
                        reason: downloadBlockText(t, block),
                        onSelect: () => download(d, format),
                      }))}
                    />
                  </DocRow>
                )
              })}
            </ul>
            <DocExcelDialog
              open={Boolean(excelDoc)}
              projectId={projectId}
              doc={excelDoc}
              onClose={() => setExcelDoc(null)}
            />
          </>
        )}
      </Section>

      <Section id="matrices" title={t('matrix.title')} desc={t('lmp.out.desc')}>
        <ul>
          <Row
            testId="output-link-matrix"
            title={t('out.matrix.open')}
            desc={t('out.matrix.openDesc')}
          >
            <Button
              variant="ghost"
              onClick={() => onNavigate('link-matrix')}
              aria-label={t('out.matrix.open')}
              data-testid="output-open-matrix"
            >
              {t('sn.out.open')}
            </Button>
          </Row>
          {engineeringOn &&
            DELIVERABLE_PRESETS.map((key) => (
              <Row
                key={key}
                testId={`output-preset-${key}`}
                title={t(`matrix.preset.${key}`)}
                desc={t(`lmp.preset.${key}.desc`)}
              >
                <Button
                  variant="ghost"
                  onClick={() => onNavigate('link-matrix', `preset=${key}`)}
                  aria-label={`${t('sn.out.open')} · ${t(`matrix.preset.${key}`)}`}
                  data-testid={`output-matrix-${key}`}
                >
                  {t('sn.out.open')}
                </Button>
              </Row>
            ))}
          {engineeringOn && (
            <Row testId="output-reqif" title={t('lmp.out.exchange')} desc={t('out.reqif.desc')}>
              <DownloadMenu
                testId="output-reqif-download"
                label={`${t('out.dl.menu')} · ${t('lmp.out.exchange')}`}
                busy={Boolean(busy)}
                items={[
                  {
                    key: 'reqif',
                    label: t('lmp.out.reqif'),
                    testId: 'output-reqif-reqif',
                    onSelect: () => downloadReqif('reqif'),
                  },
                  {
                    key: 'reqifz',
                    label: t('lmp.out.reqifz'),
                    description: t('lmp.out.reqifzHint'),
                    testId: 'output-reqif-reqifz',
                    onSelect: () => downloadReqif('reqifz'),
                  },
                ]}
              />
            </Row>
          )}
        </ul>
      </Section>

      <Section id="more" title={t('sn.out.more.title')} desc={t('sn.out.more.desc')}>
        <ul>
          <Row
            testId="output-snapshots"
            title={t('sn.out.more.snapshots')}
            desc={t('sn.out.more.snapshotsDesc')}
          >
            <Button
              variant="ghost"
              onClick={() => onNavigate('snapshots')}
              data-testid="output-open-snapshots"
              aria-label={`${t('sn.out.open')} · ${t('sn.out.more.snapshots')}`}
            >
              {t('sn.out.open')}
            </Button>
          </Row>
          {can('manage_documents') && (
            <Row
              testId="output-templates"
              title={t('sn.out.more.templates')}
              desc={t('sn.out.more.templatesDesc')}
            >
              <Button
                variant="ghost"
                onClick={() => onNavigate('project-settings', 'tab=doctypes')}
                data-testid="output-open-templates"
                aria-label={`${t('sn.out.open')} · ${t('sn.out.more.templates')}`}
              >
                {t('sn.out.open')}
              </Button>
            </Row>
          )}
          <Row
            testId="output-audit-package"
            title={t('auditPackage.title')}
            desc={
              auditOn
                ? t('sn.out.more.auditDesc')
                : `${t('sn.out.more.auditDesc')} ${t('sn.mod.offShort')}`
            }
          >
            {auditOn ? (
              <Button
                variant="ghost"
                onClick={() => onNavigate('audit-packages')}
                data-testid="output-open-audit"
                aria-label={`${t('sn.out.open')} · ${t('auditPackage.title')}`}
              >
                {t('sn.out.open')}
              </Button>
            ) : (
              <Button
                variant="ghost"
                onClick={() => onNavigate('project-settings', 'tab=modules')}
                data-testid="output-audit-module"
              >
                <IconSettings size={16} /> {t('sn.mod.settings')}
              </Button>
            )}
          </Row>
        </ul>
      </Section>

      {/* Eski gözden geçirme kayıtları (salt okunur); kampanya yoksa hiçbir şey çizilmez. */}
      <LegacyReviews projectId={projectId} />
    </div>
  )
}
