// ============================================================================
//  MatrixExportDialog.jsx — Bağ matrisini dosyaya aktarma (plan 3.2 `POST …/link-matrix/export`).
//  Varsayılan: EKRANDAKİ sütunlar, ekrandaki sırayla. İstenirse hazır görünümün teslim sütunları
//  Sütunların sırası ve satır kapsamı bu dosya için değiştirilebilir.
//  Gövde matris isteğinin aynısıdır + { format, columns (sıralı), lang }. Hücre değeri istemciden
//  gitmez; dosya salt okunurdur. Yanıtın gizlilik seviyesi (X-Classification-Level) kullanıcıya söylenir.
// ============================================================================
import Mark from '../common/Mark.jsx'
import { useEffect, useMemo, useState } from 'react'
import Modal from '../common/Modal.jsx'
import { Button } from '../ui/index.js'
import { useLang } from '../../context/LanguageContext.jsx'
import {
  EXPORT_FORMATS,
  exportLinkMatrix,
  matrixErrorText,
} from '../../services/linkMatrixService.js'
import { saveBlob } from '../../utils/download.js'
import { clearanceDisplay } from '../../utils/clearance.js'
import { columnLabelOf } from './matrixModel.js'
import { windowTitle } from '../../utils/uiHeading.js'

export default function MatrixExportDialog({
  open,
  documentTable = false,
  onClose,
  projectId,
  body,
  columns = [],
  presetColumns = null,
  catalogueColumns = [],
  requestConfig,
  loadedRows = [],
  visibleKeys,
  selectedIds,
  hasSearch = false,
}) {
  const { t, lang } = useLang()
  const [format, setFormat] = useState('xlsx')
  const [source, setSource] = useState('screen')
  const [excluded, setExcluded] = useState(() => new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [order, setOrder] = useState(null)
  const [scope, setScope] = useState('filtered')
  const [picked, setPicked] = useState(() => new Set())
  const [page, setPage] = useState(0)
  const initial = useMemo(
    () => loadedRows.filter((r) => selectedIds?.has(r.itemId)).map((r) => r.rowKey),
    [loadedRows, selectedIds],
  )
  const initialKey = JSON.stringify(initial)

  useEffect(() => {
    if (!open) return
    setSource('screen')
    setOrder(null)
    setScope(initialKey === '[]' ? 'filtered' : 'picked')
    setPicked(new Set(JSON.parse(initialKey)))
    setPage(0)
    setExcluded(new Set())
    setError('')
    setDone('')
  }, [open, initialKey])

  const labels = useMemo(() => {
    const m = new Map()
    for (const c of catalogueColumns) m.set(c.key, columnLabelOf(c, lang))
    for (const c of columns) if (c.label) m.set(c.key, c.label)
    return m
  }, [catalogueColumns, columns, lang])
  const screenKeys = useMemo(() => columns.map((c) => c.key), [columns])
  const hasHidden = visibleKeys?.length > 0 && visibleKeys.length < screenKeys.length
  const sourceKeys =
    order ||
    (source === 'visible'
      ? visibleKeys
      : source === 'preset' && Array.isArray(presetColumns) && presetColumns.length
        ? presetColumns
        : screenKeys)
  const chosen = sourceKeys.filter((k) => !excluded.has(k))
  const rowKeys =
    scope === 'picked'
      ? [...picked]
      : scope === 'filtered' && hasSearch
        ? loadedRows.map((r) => r.rowKey)
        : null
  const invalidRows = rowKeys && (!rowKeys.length || rowKeys.length > 5000)
  const move = (i, by) => {
    const next = [...sourceKeys]
    next.splice(i + by, 0, next.splice(i, 1)[0])
    setOrder(next)
  }

  const pickSource = (s) => {
    setSource(s)
    setOrder(null)
    setExcluded(new Set())
  }
  const toggle = (key) =>
    setExcluded((cur) => {
      const next = new Set(cur)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  const run = async () => {
    if (!chosen.length) {
      setError(t('matrix.export.none'))
      return
    }
    const config = requestConfig?.() || {}
    setBusy(true)
    setError('')
    setDone('')
    try {
      const res = await exportLinkMatrix(
        projectId,
        {
          ...(body || {}),
          ...(scope === 'all' ? { filters: {}, gaps: [] } : {}),
          ...(rowKeys ? { selectedRowKeys: rowKeys } : {}),
          format,
          columns: [...chosen],
          lang: lang === 'en' ? 'en' : 'tr',
        },
        config,
      )
      if (config.signal?.aborted) return
      saveBlob(res.blob, res.filename)
      const parts = [t('matrix.export.done', { file: res.filename })]
      if (res.classificationLevel != null)
        parts.push(
          t('matrix.export.classification', {
            level: clearanceDisplay(res.classificationLevel, t),
          }),
        )
      setDone(parts.join(' '))
    } catch (e) {
      if (!config.signal?.aborted) setError(matrixErrorText(e, t, '', (key) => labels.get(key)))
    } finally {
      if (!config.signal?.aborted) setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={windowTitle(t(documentTable ? 'matrix.exportTable' : 'matrix.export.title'))}
      subtitle={t('matrix.export.readOnly')}
      maxWidth="max-w-lg"
      footer={
        <>
          <Button
            variant="primary"
            onClick={run}
            loading={busy}
            disabled={!chosen.length || Boolean(invalidRows) || busy}
            data-testid="export-run"
          >
            {t('matrix.export.start')}
          </Button>
          <Button variant="ghost" onClick={onClose}>
            {t('matrix.export.cancel')}
          </Button>
        </>
      }
    >
      <div
        className="space-y-3"
        data-testid="matrix-export-dialog"
        onChange={() => {
          setDone('')
          setError('')
        }}
      >
        <fieldset disabled={busy}>
          <legend className="text-[12px] font-bold text-ui-text-2">
            {t('matrix.export.rows')}
          </legend>
          {['filtered', 'all', 'picked'].map((s) => (
            <label key={s} className="flex items-center gap-2 py-1 text-[13px] text-ui-text">
              <input
                type="radio"
                name="matrix-export-rows"
                checked={s === scope}
                onChange={() => setScope(s)}
                data-testid={`export-rows-${s}`}
              />
              {t(`matrix.export.rows.${s === 'filtered' && hasSearch ? 'search' : s}`, {
                n: s === 'picked' ? picked.size : loadedRows.length,
              })}
            </label>
          ))}
          {scope === 'picked' && (
            <div className="max-h-40 overflow-y-auto border-t border-ui-line">
              {loadedRows.slice(page * 50, page * 50 + 50).map((r, i) => (
                <label key={r.rowKey} className="flex items-center gap-2 py-1 text-[12px]">
                  <input
                    data-testid="export-pick-row"
                    type="checkbox"
                    checked={picked.has(r.rowKey)}
                    onChange={(e) => {
                      const next = new Set(picked)
                      if (e.target.checked) next.add(r.rowKey)
                      else next.delete(r.rowKey)
                      setPicked(next)
                    }}
                  />
                  <span className="truncate">
                    {page * 50 + i + 1}.{' '}
                    {Object.values(r.cells || {})
                      .filter((v) => typeof v === 'string' && v)
                      .slice(0, 3)
                      .join(' · ') || r.rowKey}
                  </span>
                </label>
              ))}
              {loadedRows.length > 50 && (
                <div className="flex justify-between">
                  <button type="button" disabled={!page} onClick={() => setPage(page - 1)}>
                    {t('matrix.export.prev')}
                  </button>
                  <button
                    type="button"
                    disabled={(page + 1) * 50 >= loadedRows.length}
                    onClick={() => setPage(page + 1)}
                  >
                    {t('matrix.export.next')}
                  </button>
                </div>
              )}
            </div>
          )}
          {invalidRows && (
            <p role="alert" className="text-[12px] text-ui-err">
              {t('matrix.err.MATRIX_BAD_SELECTION')}
            </p>
          )}
        </fieldset>
        <fieldset>
          <legend className="text-[12px] font-bold text-ui-text-2">
            {t('matrix.export.format')}
          </legend>
          <div className="mt-1 flex gap-4">
            {EXPORT_FORMATS.map((f) => (
              <label key={f} className="flex items-center gap-1.5 text-[13px] text-ui-text">
                <input
                  type="radio"
                  name="matrix-export-format"
                  value={f}
                  checked={format === f}
                  onChange={() => setFormat(f)}
                  data-testid={`export-format-${f}`}
                />
                {t(`matrix.export.${f}`)}
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="text-[12px] font-bold text-ui-text-2">
            {t('matrix.export.columns')} · {chosen.length}/{sourceKeys.length}
          </legend>
          <p className="text-xs text-ui-text-2">
            {lang === 'en'
              ? 'Select and reorder columns for this file. The table stays unchanged.'
              : 'Bu dosya için sütunları seçip sıralayın. Tablodaki düzen değişmez.'}
          </p>
          {(presetColumns?.length > 0 || hasHidden) && (
            <div className="mt-1 flex flex-wrap gap-4">
              {[
                'screen',
                ...(hasHidden ? ['visible'] : []),
                ...(presetColumns?.length ? ['preset'] : []),
              ].map((s) => (
                <label key={s} className="flex items-center gap-1.5 text-[13px] text-ui-text">
                  <input
                    type="radio"
                    name="matrix-export-source"
                    value={s}
                    checked={source === s}
                    onChange={() => pickSource(s)}
                    data-testid={`export-source-${s}`}
                  />
                  {s === 'screen' && (hasHidden || (documentTable && !visibleKeys))
                    ? lang === 'en'
                      ? 'All columns in this view (including hidden empty columns)'
                      : 'Görünümdeki tüm sütunlar (gizlenen boşlar dahil)'
                    : t(`matrix.export.source.${s}`)}
                </label>
              ))}
            </div>
          )}
          <ol className="mt-2 max-h-64 space-y-0.5 overflow-auto" data-testid="export-columns">
            {sourceKeys.map((key, i) => (
              <li key={key} className="flex items-center">
                <label className="flex flex-1 items-center gap-1.5 text-[12px] text-ui-text">
                  <span className="w-5 tabular-nums text-ui-text-3">{i + 1}.</span>
                  <input
                    type="checkbox"
                    checked={!excluded.has(key)}
                    onChange={() => toggle(key)}
                    data-testid={`export-col-${key}`}
                  />
                  {labels.get(key) || key}
                </label>
                {[-1, 1].map((by) => (
                  <button
                    type="button"
                    key={by}
                    className="px-2 py-1 disabled:opacity-30"
                    disabled={busy || i + by < 0 || i + by >= sourceKeys.length}
                    aria-label={t(by === 1 ? 'matrix.export.down' : 'matrix.export.up', {
                      name: labels.get(key) || key,
                    })}
                    data-testid={`export-move-${by}-${key}`}
                    onClick={() => {
                      move(i, by)
                      setDone('')
                    }}
                  >
                    <Mark>{by === 1 ? '↓' : '↑'}</Mark>
                  </button>
                ))}
              </li>
            ))}
          </ol>
        </fieldset>

        {error && (
          <p
            role="alert"
            data-testid="export-error"
            className="text-[13px] font-medium text-ui-err"
          >
            {error}
          </p>
        )}
        {done && (
          <p role="status" data-testid="export-done" className="text-[13px] font-medium text-ui-ok">
            {done}
          </p>
        )}
      </div>
    </Modal>
  )
}
