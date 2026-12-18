// ============================================================================
//  ViewExcelMenu.jsx — 2b-2 (Y-1, 3.8.6 / 3.8.8): tablonun araç çubuğundaki "Excel" menüsü.
//    * "Bu görünümü Excel'e aktar": GÖRÜNEN sütunlar (öznitelikler, iz kod listeleri, planlanan yöntem dahil),
//      geçerli süzgeç ve sıra, eşleşen TÜM satırlar. Sunucu satırları kimliklerle yeniden okur (gizlilik ve izin
//      uygulanır), akışla XLSX yazar, EXPORT denetimi tutar. Dosya adı ve sütun başlıkları arayüz dilindedir.
//    * "Excel'den güncelle": aynı dosyayı geri yükleme sihirbazı (ViewUpdateModal).
// ============================================================================
import { useState } from 'react'
import { useInRouterContext, useNavigate } from 'react-router-dom'
import { Menu } from '../ui/index.js'
import ViewUpdateModal from './ViewUpdateModal.jsx'
import { useApp } from '../../context/AppContext.jsx'
import { projectPath } from '../../utils/routes.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { exportViewXlsx } from '../../services/tableService.js'
import { emitNotice } from '../../utils/notify.js'
import { errorText } from '../../utils/errors.js'
import { IconMatrix } from './Icons.jsx'

const SKIP = new Set(['actions', 'approval'])

// Router dışında (izole testler) merkez bağlantısı gizlenir; bağlam ömür boyu değişmez.
function useMaybeNavigate() {
  const inRouter = useInRouterContext()
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return inRouter ? useNavigate() : null
}

export default function ViewExcelMenu({
  entityType,
  rowIds, // süzülmüş + sıralanmış TÜM satırların kimlikleri (sayfa değil)
  columnsRef, // EntityTable visibleColumnsRef
  canUpdate = true,
  importTargetId = null,
}) {
  const { t, lang } = useLang()
  const { projectId } = useApp()
  const navigate = useMaybeNavigate()
  const [busy, setBusy] = useState(false)
  const [updateOpen, setUpdateOpen] = useState(false)

  const exportNow = async () => {
    const columns = (columnsRef?.current || []).filter((c) => !SKIP.has(c.key))
    if (!rowIds.length) return emitNotice('toast.raw', 'error', { text: t('tbl2.xl.empty') })
    setBusy(true)
    try {
      const { blob, filename } = await exportViewXlsx(projectId, {
        entityType,
        ids: rowIds,
        columns,
        lang,
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 2000)
      emitNotice('toast.raw', 'success', { text: t('tbl2.xl.exported', { n: rowIds.length }) })
    } catch (e) {
      emitNotice('toast.raw', 'error', { text: errorText(e, t, t('tbl2.xl.exportError')) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Menu
        label={t('tbl2.xl.menu')}
        align="end"
        buttonProps={{ 'data-testid': 'view-excel-menu' }}
        triggerClassName="ui-focus inline-flex h-8 items-center gap-1.5 rounded-md border border-ui-field bg-ui-surface px-2.5 text-[13px] font-semibold text-ui-text hover:bg-ui-surface-2"
        trigger={
          <>
            <IconMatrix size={14} />
            {busy ? t('tbl2.xl.working') : t('tbl2.xl.menu')}
          </>
        }
        items={[
          {
            key: 'export',
            label: t('tbl2.xl.export'),
            disabled: busy || rowIds.length === 0,
            testId: 'view-excel-export',
            onSelect: exportNow,
          },
          {
            key: 'update',
            label: t('tbl2.xl.update'),
            disabled: !canUpdate,
            testId: 'view-excel-update',
            onSelect: () => setUpdateOpen(true),
          },
          // 2b-3 (K-1): tüm içe aktarma seçenekleri tek merkezde.
          ...(navigate && projectId
            ? [
                {
                  key: 'hub',
                  label: t('nav2.imp.allOptions'),
                  testId: 'view-excel-import-hub',
                  onSelect: () => navigate(projectPath(projectId, 'import')),
                },
              ]
            : []),
        ]}
      />
      <ViewUpdateModal
        open={updateOpen}
        onClose={() => setUpdateOpen(false)}
        entityType={entityType}
        importTargetId={importTargetId}
      />
    </>
  )
}
