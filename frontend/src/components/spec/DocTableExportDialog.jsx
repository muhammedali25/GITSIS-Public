// ============================================================================
//  DocTableExportDialog.jsx — V6 (S10): belgenin "Excel (tablo)" çıktısı = belgenin Tablo
//  görünümünün dosyası. Belge sayfasının Tablo durumu (hazır görünüm, kapsam, sütunlar, eksikler)
//  alınır; Bağ matrisinin çıktı penceresi (MatrixExportDialog) EKRANDAKİ Tablo sütunlarıyla,
//  aynı sırayla açılır. Gövde matris isteğinin aynısıdır (POST …/reports/link-matrix/export);
//  hücre değeri istemciden gitmez, dosya salt okunurdur.
//  Pencere yalnız açıkken bağlanır: katalog yalnız o zaman okunur.
// ============================================================================
import { useMemo } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useMatrixCatalogue } from '../../hooks/useLinkMatrix.js'
import { matrixRequestBody } from '../../services/linkMatrixService.js'
import { emptyMatrixState } from '../../utils/matrixUrl.js'
import MatrixExportDialog from '../matrix/MatrixExportDialog.jsx'
import { columnLabelOf, fitColumns } from '../matrix/matrixModel.js'

/**
 * Tablo durumundan ekrandaki sütun anahtarları: kullanıcının seçtikleri, yoksa hazır görünümün
 * ekran sütunları (katalogdakiler ve satır biçimine uyanlar, sıra korunur).
 */
export function tableColumnKeys(state, catalogue) {
  if (!catalogue) return []
  const presetDef = catalogue.presets?.find((p) => p.key === state.preset) || null
  const rows = state.rows || presetDef?.rows || 'item'
  const base = state.cols?.length ? state.cols : presetDef?.columns || []
  return fitColumns(base, catalogue.columns || [], rows).keys
}

export default function DocTableExportDialog({
  projectId,
  state: tableState,
  includeTests = false,
  onClose,
}) {
  const { lang } = useLang()
  const { catalogue } = useMatrixCatalogue(projectId)
  const state = useMemo(() => ({ ...emptyMatrixState(), ...(tableState || {}) }), [tableState])
  const presetDef = catalogue?.presets?.find((p) => p.key === state.preset) || null
  const columns = useMemo(() => {
    const byKey = new Map((catalogue?.columns || []).map((c) => [c.key, c]))
    return tableColumnKeys(state, catalogue).map((key) => ({
      key,
      label: columnLabelOf(byKey.get(key), lang),
    }))
  }, [state, catalogue, lang])
  const body = useMemo(
    () => matrixRequestBody(state, { lang: lang === 'en' ? 'en' : 'tr', includeTests }),
    [state, lang, includeTests],
  )
  return (
    <MatrixExportDialog
      open
      onClose={onClose}
      projectId={projectId}
      body={body}
      columns={columns}
      presetColumns={presetDef?.exportColumns || null}
      catalogueColumns={catalogue?.columns || []}
    />
  )
}
