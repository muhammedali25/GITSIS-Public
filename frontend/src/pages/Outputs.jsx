import HeadingHelp from '../components/common/HeadingHelp.jsx'
// ============================================================================
//  Outputs.jsx — "Çıktılar" (görev tanımı 26 §13 madde 4): müşteriye ve kuruma giden her şey tek yerden.
//    1) Belgeler: her belge için Word (kurum şablonuyla) ve Excel (tablo) indirme, belgenin Baseline'ları
//    2) Bağ matrisi (V6): TEK kart; teslim edilen üç matris (Teknik İster Doğrulama Matrisi, Gereksinim
//       İzlenebilirlik Matrisi, Doğrulama Matrisi) aynı sayfanın hazır görünümleridir + "Matrisi aç".
//       Altında değişim dosyası satırı: ReqIF / ReqIFZ (mevcut GET …/traceability/export/reqif).
//    3) Baseline'lar, Word şablonları (Proje ayarları › Belge tipleri sekmesi) ve denetim paketi (uzman
//       modülü kapalıysa satır yine görünür ve yalnız modül ayarına götürür; burada açılıp kapatılmaz)
//  Yeni sunucu ucu yoktur: indirme mevcut dışa aktarım işlevidir (components/templates/exportRun.js),
//  matris ve Baseline satırları mevcut sayfalara gider. Belge adları sunucudan gelir. Liste sunucunun
//  okuyucuya gösterdiği belgelerdir; izin ve gizlilik sunucudadır.
// ============================================================================
import { useState } from 'react'
import { useApp } from '../context/AppContext.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import { Button, EmptyState, SkeletonRows } from '../components/ui/index.js'
import ContextActions, { actionTarget } from '../components/ui/ContextActions.jsx'
import { copyToClipboard } from '../utils/unsavedText.js'
import { IconDownload, IconSettings } from '../components/common/Icons.jsx'
import { useSpecDocuments } from '../components/spec/useSpecResources.js'
import { runDocumentExport } from '../components/templates/exportRun.js'
import { nativeDocumentFormat } from '../utils/documentView.js'
import { specErrorText } from '../services/specDocumentsService.js'
import { useExpertModule } from '../hooks/useExpertModules.js'
import NoReadAccess from '../components/common/NoReadAccess.jsx'
import LegacyReviews from '../components/review/LegacyReviews.jsx'
import { downloadFile } from '../services/apiClient.js'
import { saveBlob } from '../utils/download.js'
import { emitNotice } from '../utils/notify.js'
import { DELIVERABLE_PRESETS } from './matrix/deliverables.js'

/** Değişim dosyası: tüm katmanlar, .reqif ya da .reqifz (resimler pakette). */
export const reqifPath = (projectId, format) =>
  `/projects/${encodeURIComponent(projectId)}/traceability/export/reqif?${new URLSearchParams({ format })}`

function Section({ id, title, desc, children }) {
  return (
    <section aria-labelledby={`out-${id}`} data-testid={`outputs-${id}`}>
      <HeadingHelp title={title} help={desc}>
        <h2 id={`out-${id}`} className="text-sm font-bold text-ui-text">
          {title}
        </h2>
      </HeadingHelp>
      <div className="overflow-hidden rounded-lg border border-ui-line bg-ui-surface shadow-e1">
        {children}
      </div>
    </section>
  )
}

/** Tek satır: ad + ne olduğunu söyleyen tek cümle + eylem(ler). */
function Row({ testId, title, code, desc, actions, children }) {
  return (
    <li
      {...(actions && actionTarget)}
      data-testid={testId}
      className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-ui-line px-4 py-3 first:border-t-0"
    >
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 items-baseline gap-2 text-[13px] font-semibold text-ui-text">
          {code && (
            <span className="shrink-0 font-mono text-xs font-bold text-ui-accent-soft-fg">
              {code}
            </span>
          )}
          <span className="truncate" title={title}>
            {title}
          </span>
        </p>
        {desc && <p className="text-xs text-ui-text-3">{desc}</p>}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {children}
        {actions && (
          <ContextActions label={[code, title].filter(Boolean).join(' · ')} items={actions} />
        )}
      </div>
    </li>
  )
}

export default function Outputs({ onNavigate }) {
  const { projectId } = useApp()
  const { can, currentUser } = useAuth()
  const { t, lang } = useLang()
  const canRead = Boolean(can('read'))
  const { documents, loading, error, reload } = useSpecDocuments(projectId, canRead)
  const auditOn = useExpertModule('auditPackage', projectId)
  const [downloads, setDownloads] = useState(() => new Set())
  const [busy, setBusy] = useState(null)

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

  const canDownload = (doc, format) => {
    const native = nativeDocumentFormat(doc)
    if (!native && doc.type?.authoringPurpose !== 'text') return canRead
    return Boolean(
      canRead && currentUser?.id && doc.ownerId === currentUser.id && format === (native || 'docx'),
    )
  }
  const excelLabel = (doc) =>
    t(nativeDocumentFormat(doc) === 'xlsx' ? 'exportUx.spreadsheet' : 'spec.export.xlsxTable')
  const download = async (doc, format) => {
    const key = `${doc.id}:${format}`
    if (!canDownload(doc, format) || !doc.id || downloads.has(key)) return
    setDownloads((prev) => new Set(prev).add(key))
    try {
      await runDocumentExport(
        format === 'xlsx'
          ? {
              projectId,
              documentId: doc.id,
              format,
              overrides: { lang },
              ...(nativeDocumentFormat(doc) === 'xlsx' && { nativeSpreadsheet: true }),
            }
          : { projectId, documentId: doc.id, format: 'docx' },
        t,
      )
    } finally {
      setDownloads((prev) => {
        const next = new Set(prev)
        next.delete(key)
        return next
      })
    }
  }

  const openRecords = (d) => onNavigate('spec-baselines', `doc=${encodeURIComponent(d.id)}`)
  const actionsFor = (d) => [
    canDownload(d, 'docx') && {
      key: 'word',
      label: lang === 'en' ? 'Download as Word' : 'Word Olarak İndir',
      disabled: downloads.has(`${d.id}:docx`),
      onSelect: () => download(d, 'docx'),
    },
    canDownload(d, 'xlsx') && {
      key: 'excel',
      label:
        nativeDocumentFormat(d) === 'xlsx'
          ? excelLabel(d)
          : lang === 'en'
            ? 'Download Excel Table'
            : 'Excel Tablosunu İndir',
      disabled: downloads.has(`${d.id}:xlsx`),
      onSelect: () => download(d, 'xlsx'),
    },
    {
      key: 'records',
      label: lang === 'en' ? 'Open Configuration Records' : 'Konfigürasyon Kayıtlarını Aç',
      separatorBefore: true,
      onSelect: () => openRecords(d),
    },
    d.code && {
      key: 'copy',
      label: lang === 'en' ? 'Copy Document Code' : 'Doküman Kodunu Kopyala',
      onSelect: async () => {
        const ok = await copyToClipboard(d.code)
        emitNotice(ok ? 'tpl.reimp.copied' : 'tpl.reimp.copyFailed', ok ? 'success' : 'error')
      },
    },
  ]

  // Okuma izni yokken liste boş gelir; "belge yok" demek yanıltıcı olur.
  if (!canRead) return <NoReadAccess />

  return (
    <div className="mx-auto max-w-5xl space-y-6" data-testid="outputs-page">
      <div className="gx-page-bar justify-between">
        <HeadingHelp title={t('sn.out.title')} help={t('sn.out.sub')}>
          <h1 className="text-base font-bold tracking-tight text-ui-text">{t('sn.out.title')}</h1>
        </HeadingHelp>
        <Button onClick={() => onNavigate('dashboard', 'analysis=1')}>
          {t('overviewLite.analysis')}
        </Button>
      </div>

      <Section id="documents" title={t('sn.out.docs.title')} desc={t('sn.out.docs.desc')}>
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
          <ul>
            {documents.map((d) => (
              <Row
                key={d.id}
                testId={`output-doc-${d.code}`}
                actions={d.id && actionsFor(d)}
                code={d.code}
                title={d.title}
                desc={[
                  d.type?.name,
                  d.versionLabel ? t('sn.out.docs.version', { v: d.versionLabel }) : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              >
                {canDownload(d, 'docx') && (
                  <Button
                    size="sm"
                    loading={downloads.has(`${d.id}:docx`)}
                    data-context-delegate=""
                    onClick={() => download(d, 'docx')}
                    aria-label={t('sn.out.docs.wordOf', { code: d.code })}
                    data-testid={`output-word-${d.code}`}
                  >
                    <IconDownload size={14} /> {t('sn.out.docs.word')}
                  </Button>
                )}
                {canDownload(d, 'xlsx') && (
                  <Button
                    size="sm"
                    loading={downloads.has(`${d.id}:xlsx`)}
                    data-context-delegate=""
                    onClick={() => download(d, 'xlsx')}
                    aria-label={
                      nativeDocumentFormat(d) === 'xlsx'
                        ? d.code + ' · ' + excelLabel(d)
                        : t('sn.out.docs.excelOf', { code: d.code })
                    }
                    data-testid={`output-excel-${d.code}`}
                  >
                    <IconDownload size={14} /> {excelLabel(d)}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => openRecords(d)}
                  aria-label={t('sn.out.docs.baselinesOf', { code: d.code })}
                  data-testid={`output-baselines-${d.code}`}
                >
                  {t('sn.out.docs.baselines')}
                </Button>
              </Row>
            ))}
          </ul>
        )}
      </Section>

      <Section id="matrices" title={t('matrix.title')} desc={t('lmp.out.desc')}>
        <ul>
          <li
            data-testid="output-link-matrix"
            className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3"
          >
            <div
              role="group"
              aria-label={t('lmp.out.presetsLabel')}
              className="flex min-w-0 flex-1 flex-wrap gap-2"
            >
              {DELIVERABLE_PRESETS.map((key) => (
                <Button
                  key={key}
                  size="sm"
                  title={t(`lmp.preset.${key}.desc`)}
                  onClick={() => onNavigate('link-matrix', `preset=${key}`)}
                  data-testid={`output-matrix-${key}`}
                >
                  {t(`matrix.preset.${key}`)}
                </Button>
              ))}
            </div>
          </li>
          <Row testId="output-reqif" title={t('lmp.out.exchange')} desc={t('lmp.out.exchangeDesc')}>
            <Button
              size="sm"
              loading={busy === 'reqif:reqif'}
              onClick={() => downloadReqif('reqif')}
              data-testid="output-reqif-reqif"
            >
              <IconDownload size={14} /> {t('lmp.out.reqif')}
            </Button>
            <Button
              size="sm"
              loading={busy === 'reqif:reqifz'}
              onClick={() => downloadReqif('reqifz')}
              title={t('lmp.out.reqifzHint')}
              data-testid="output-reqif-reqifz"
            >
              <IconDownload size={14} /> {t('lmp.out.reqifz')}
            </Button>
          </Row>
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
              size="sm"
              onClick={() => onNavigate('snapshots')}
              data-testid="output-open-snapshots"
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
                size="sm"
                onClick={() => onNavigate('project-settings', 'tab=doctypes')}
                data-testid="output-open-templates"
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
                size="sm"
                onClick={() => onNavigate('audit-packages')}
                data-testid="output-open-audit"
              >
                {t('sn.out.open')}
              </Button>
            ) : (
              <Button
                size="sm"
                onClick={() => onNavigate('project-settings', 'tab=modules')}
                data-testid="output-audit-module"
              >
                <IconSettings size={14} /> {t('sn.mod.settings')}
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
