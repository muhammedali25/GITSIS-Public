// ============================================================================
//  SpecExportMenu.jsx — Belge çıktısı: "Varsayılan profille" tek tık (belge tipinin etkin şablonu +
//  kayıtlı çıktı profili), "Yazdırılabilir HTML" ve "Seçeneklerle…" penceresi (bu dışa aktarma için
//  ezmeler: biçim, şablon, yerleşim, sütunlar, dil, bant, filigran ...) ve "Dış inceleme için Word'e
//  aktar" (gidiş-dönüş). Başarıda kullanılan şablon (`X-Template-Source`) bildirimle gösterilir. 13 §3–§8.
//  V6 (S10): belge sayfası `table` (Tablo kipinin o anki durumu) verirse "Excel (tablo)" Bağ matrisinin
//  çıktı penceresini EKRANDAKİ Tablo sütunlarıyla açar (POST …/reports/link-matrix/export). `table`
//  verilmeyen yerlerde (ör. V diyagramı kutusu) eski belge tablosu çıktısı kalır.
// ============================================================================
import { useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Menu } from '../ui/index.js'
import { IconDoc, IconDownload, IconMatrix, IconRefresh, IconSettings } from '../common/Icons.jsx'
import Modal from '../common/Modal.jsx'
import { useExportAccess } from '../templates/ExportChoices.jsx'
import ExportOptionsDialog from '../templates/ExportOptionsDialog.jsx'
import RoundTripLoader from '../roundtrip/RoundTripLoader.jsx'
import { runDocumentExport } from '../templates/exportRun.js'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { canApplyRoundTrip } from '../../utils/templateUtils.js'
import DocTableExportDialog from './DocTableExportDialog.jsx'

export default function SpecExportMenu({
  projectId,
  documentId,
  typeKey = '',
  baselineId = null,
  doc = null,
  table = null,
  block = false,
  readOnly = false,
  // Word gidiş-dönüş içe alması uygulandığında (açık belge yeniden okunsun).
  onApplied,
}) {
  const { t, lang } = useLang()
  const { can } = useSafeAuth()
  const { denied } = useExportAccess()
  const invalid = !projectId || !documentId || (doc?.id && doc.id !== documentId)
  const blocked = Boolean(denied || invalid)
  const reason = blocked ? t(denied ? 'exportUx.denied' : 'exportUx.missing') : undefined
  const [busy, setBusy] = useState(false)
  const [dialog, setDialog] = useState(false)
  const [roundTrip, setRoundTrip] = useState(false)
  const [tableOpen, setTableOpen] = useState(false)

  const run = async (format) => {
    if (busy || blocked || (baselineId && format === 'xlsx')) return
    setBusy(true)
    try {
      const source = format === 'xlsx' ? { overrides: { lang } } : { baselineId }
      await runDocumentExport({ projectId, documentId, format, ...source }, t)
    } finally {
      setBusy(false)
    }
  }
  const runTable = () => {
    if (baselineId || busy || invalid) return
    if (table?.state) setTableOpen(true)
    else return run('xlsx')
  }

  return (
    <>
      <Menu
        label={t('docView.export')}
        header={reason || t(baselineId ? 'exportUx.baselineMenu' : 'exportUx.liveMenu')}
        items={[
          {
            key: 'default',
            icon: <IconDownload size={14} />,
            label: t('tpl.export.default'),
            onSelect: () => run('docx'),
            disabled: busy || blocked,
            description: reason,
          },
          {
            key: 'html',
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
            hidden: Boolean(baselineId),
          },
          {
            key: 'options',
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
            label: t('tpl.rt.menu'),
            onSelect: () => setRoundTrip(true),
            hidden: !doc || Boolean(baselineId),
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
            <span>{t('docView.export')}</span>
          </>
        }
      />
      {roundTrip && doc && !baselineId && !blocked && (
        <Modal
          open
          onClose={() => setRoundTrip(false)}
          maxWidth="max-w-5xl"
          title={t('tpl.rt.modalTitle', { code: doc.code || '' })}
          subtitle={t('tpl.rt.sub')}
        >
          <RoundTripLoader
            projectId={projectId}
            doc={doc}
            canApply={!readOnly && canApplyRoundTrip(can)}
            onApplied={onApplied}
          />
        </Modal>
      )}
      {tableOpen && table?.state && !baselineId && !invalid && (
        <DocTableExportDialog
          projectId={projectId}
          state={table.state}
          includeTests={Boolean(table.includeTests)}
          onClose={() => setTableOpen(false)}
        />
      )}
      {dialog && !invalid && (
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
