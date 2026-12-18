// ============================================================================
//  ViewUpdateModal.jsx — 2b-2 (Y-1): "Excel'den güncelle". "Bu görünümü Excel'e aktar" dosyasını geri yükler:
//  satırlar kimlikle (yoksa kodla) eşleşir, ALAN DÜZEYİNDE fark gösterilir (eski → yeni), kullanıcı hangi
//  değişikliklerin uygulanacağını seçer. Durumlar: değişti / değişmedi / çakışma (dışa aktarmadan sonra sürüm
//  oynamış) / kilitli / izinsiz / bilinmeyen / geçersiz değer / yeni madde. Dosyada OLMAYAN maddeler listelenir ama
//  hiçbir şey silinmez. Salt okunur sütunlarda yapılan düzenlemeler yok sayılır ve bildirilir. Uygulama toplu
//  güncelleme yoluyla yapılır (tek batch kimliği); yeni satırlar tek içe aktarma sihirbazına gider.
// ============================================================================
import { useEffect, useMemo, useRef, useState } from 'react'
import Modal from './Modal.jsx'
import FileField from './FileField.jsx'
import ChangeNoteField from './ChangeNoteField.jsx'
import { Button } from '../ui/index.js'
import RequirementImportModal from '../requirements/RequirementImportModal.jsx'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { applyViewUpdate, previewViewUpdate } from '../../services/tableService.js'
import { errorText } from '../../utils/errors.js'
import { skipReasonText } from '../../utils/bulkReasons.js'

const SELECTABLE = new Set(['will_change'])
const TONE = {
  will_change: 'bg-ui-ok-bg text-ui-ok',
  changed: 'bg-ui-ok-bg text-ui-ok',
  unchanged: 'bg-ui-surface-2 text-ui-text-2',
  new: 'bg-ui-info-bg text-ui-info',
}

export default function ViewUpdateModal({
  open,
  onClose,
  entityType = 'requirement',
  importTargetId = null,
  // İçe aktar merkezi (2b-3): devredilen dosya açılışta seçili gelir ve önizlenir.
  initialFile = null,
}) {
  const { t } = useLang()
  const { projectId, refresh } = useApp()
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState(null)
  const [selected, setSelected] = useState(new Set())
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const [importOpen, setImportOpen] = useState(false)
  const pickRef = useRef(null)

  useEffect(() => {
    if (open) {
      setFile(null)
      setPreview(null)
      setSelected(new Set())
      setNote('')
      setError('')
      setResult(null)
      if (initialFile) queueMicrotask(() => pickRef.current?.(initialFile))
    }
    // initialFile yalnız açılışta okunur.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const newRows = useMemo(() => (preview?.rows || []).filter((r) => r.status === 'new'), [preview])
  if (!open) return null

  const pick = async (next) => {
    setFile(next)
    setPreview(null)
    setResult(null)
    setError('')
    if (!next) return
    setBusy(true)
    try {
      const out = await previewViewUpdate(projectId, next)
      setPreview(out)
      setSelected(new Set(out.rows.filter((r) => SELECTABLE.has(r.status)).map((r) => r.row)))
    } catch (e) {
      setError(errorText(e, t, t('tbl2.vu.readError')))
    } finally {
      setBusy(false)
    }
  }
  pickRef.current = pick
  const toggle = (row) =>
    setSelected((s) => {
      const n = new Set(s)
      if (n.has(row)) n.delete(row)
      else n.add(row)
      return n
    })
  const apply = async () => {
    setBusy(true)
    setError('')
    try {
      const out = await applyViewUpdate(projectId, file, [...selected], note.trim())
      setResult(out)
      await refresh?.()
    } catch (e) {
      setError(errorText(e, t, t('form.saveError')))
    } finally {
      setBusy(false)
    }
  }

  const c = preview?.counts
  const statusLabel = (s) => t(`tbl2.vu.status.${s}`)

  return (
    <>
      <Modal
        persistent
        open={open}
        onClose={onClose}
        title={t('tbl2.vu.title')}
        subtitle={t('tbl2.vu.subtitle')}
        maxWidth="max-w-4xl"
        footer={
          <div className="ui-dialog-actions">
            {preview && !result && (
              <Button
                variant="primary"
                onClick={apply}
                loading={busy}
                disabled={selected.size === 0}
                data-testid="vu-apply"
              >
                {t('tbl2.vu.apply', { n: selected.size })}
              </Button>
            )}
            <Button onClick={onClose} data-testid="vu-close">
              {result ? t('tbl2.close') : t('tbl2.cancel')}
            </Button>
          </div>
        }
      >
        <div className="space-y-3" data-testid="view-update-modal">
          {error && (
            <div
              role="alert"
              className="rounded-md border border-ui-err/40 bg-ui-err-bg px-3 py-2 text-sm text-ui-err"
            >
              {error}
            </div>
          )}
          {!result && (
            <div>
              <span className="mb-1 block text-xs font-semibold text-ui-text-2">
                {t('tbl2.vu.file')}
              </span>
              <FileField
                accept=".xlsx"
                ariaLabel={t('tbl2.vu.file')}
                testId="vu-file"
                onChange={(e) => pick(e.target.files[0] || null)}
              />
              <p className="mt-1 text-xs text-ui-text-3">{t('tbl2.vu.rules')}</p>
            </div>
          )}
          {busy && !preview && <p className="text-sm text-ui-text-2">{t('tbl2.vu.reading')}</p>}
          {preview && !result && (
            <>
              <p className="text-sm font-semibold text-ui-text" data-testid="vu-summary">
                {t('tbl2.vu.summary', {
                  change: c.changed,
                  same: c.unchanged,
                  conflict: c.conflict,
                  blocked: c.locked + c.notPermitted + c.unknown + c.invalid,
                })}
              </p>
              {preview.rows.length === 0 ? (
                <p className="rounded-md bg-ui-surface-2 px-3 py-2 text-sm text-ui-text-2">
                  {t('tbl2.vu.nothing')}
                </p>
              ) : (
                <div className="max-h-[38vh] overflow-auto rounded-md border border-ui-line">
                  <table className="w-full text-[13px]" data-testid="vu-table">
                    <thead className="sticky top-0 bg-ui-surface-2 text-left text-xs font-semibold text-ui-text-2">
                      <tr>
                        <th scope="col" className="w-8 px-3 py-1.5">
                          <span className="sr-only">{t('tbl2.vu.col.pick')}</span>
                        </th>
                        <th scope="col" className="px-3 py-1.5">
                          {t('tbl2.vu.col.row')}
                        </th>
                        <th scope="col" className="px-3 py-1.5">
                          {t('tbl.th.code')}
                        </th>
                        <th scope="col" className="px-3 py-1.5">
                          {t('tbl2.bulk.col.state')}
                        </th>
                        <th scope="col" className="px-3 py-1.5">
                          {t('tbl2.bulk.col.change')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ui-line">
                      {preview.rows.map((r) => (
                        <tr key={r.row} data-testid="vu-row" data-status={r.status}>
                          <td className="px-3 py-1.5 align-top">
                            <label className="ui-check-hit">
                              <input
                                type="checkbox"
                                disabled={!SELECTABLE.has(r.status)}
                                checked={selected.has(r.row)}
                                onChange={() => toggle(r.row)}
                                aria-label={t('tbl2.vu.pickRow', { code: r.textId || r.row })}
                                className="h-4 w-4 accent-[rgb(var(--ui-accent))]"
                              />
                            </label>
                          </td>
                          <td className="px-3 py-1.5 align-top tabular-nums text-ui-text-3">
                            {r.row}
                          </td>
                          <td className="px-3 py-1.5 align-top">
                            <span className="whitespace-nowrap font-mono text-xs font-bold text-ui-accent-soft-fg">
                              {r.textId || '—'}
                            </span>
                            <div
                              className="max-w-[16rem] truncate text-xs text-ui-text-3"
                              title={r.title}
                            >
                              {r.title}
                            </div>
                          </td>
                          <td className="px-3 py-1.5 align-top">
                            <span
                              className={`inline-flex rounded px-1.5 py-0.5 text-[11px] font-bold ${TONE[r.status] || 'bg-ui-warn-bg text-ui-warn'}`}
                            >
                              {statusLabel(r.status)}
                            </span>
                          </td>
                          <td className="px-3 py-1.5 align-top text-xs text-ui-text-2">
                            {(r.changes || []).map((ch) => (
                              <div key={ch.field}>
                                <span className="font-semibold text-ui-text-2">{ch.label}: </span>
                                <span className="text-ui-text-3">{ch.oldValue ?? '—'}</span>
                                <span aria-hidden="true"> → </span>
                                <span className="font-semibold text-ui-text">
                                  {ch.newValue ?? '—'}
                                </span>
                              </div>
                            ))}
                            {r.message &&
                              ['conflict', 'locked', 'not_permitted', 'unknown'].includes(
                                r.status,
                              ) && (
                                <div className="font-semibold text-ui-warn">
                                  {skipReasonText(r, t)}
                                </div>
                              )}
                            {r.status === 'conflict' && <div>{t('tbl2.vu.reexport')}</div>}
                            {(r.errors || []).map((er) => (
                              <div key={er.field} className="font-semibold text-ui-err">
                                {er.field}: {er.message}
                              </div>
                            ))}
                            {r.status === 'unknown' && !r.message && (
                              <div>{t('tbl2.vu.unknown')}</div>
                            )}
                            {r.status === 'new' && <div>{r.title || t('tbl2.dup.noTitle')}</div>}
                            {r.ignored?.length > 0 && (
                              <div className="mt-0.5 text-ui-text-3" data-testid="vu-ignored">
                                {t('tbl2.vu.ignored', { cols: r.ignored.join(', ') })}
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {c.new > 0 && (
                <div
                  className="flex flex-wrap items-center gap-2 rounded-md border border-ui-line bg-ui-surface-2 px-3 py-2 text-sm"
                  data-testid="vu-new"
                >
                  <span>{t('tbl2.vu.newRows', { n: c.new })}</span>
                  {entityType === 'requirement' ? (
                    <Button
                      size="sm"
                      onClick={() => setImportOpen(true)}
                      data-testid="vu-import-new"
                    >
                      {t('tbl2.vu.importNew')}
                    </Button>
                  ) : (
                    <span className="text-xs text-ui-text-3">{t('tbl2.vu.newTestsNote')}</span>
                  )}
                </div>
              )}
              {preview.missing.length > 0 && (
                <details
                  className="rounded-md border border-ui-line px-3 py-2 text-sm"
                  data-testid="vu-missing"
                >
                  <summary className="cursor-pointer font-semibold text-ui-text-2">
                    {t('tbl2.vu.missing', { n: preview.missing.length })}
                  </summary>
                  <p className="mt-1 text-xs text-ui-text-3">{t('tbl2.vu.missingNote')}</p>
                  <ul className="mt-1 max-h-32 overflow-auto text-xs">
                    {preview.missing.map((m) => (
                      <li key={m.id}>
                        <span className="font-mono font-bold text-ui-text-3">{m.textId}</span>{' '}
                        {m.title}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              <ChangeNoteField value={note} onChange={setNote} variant="ui" />
            </>
          )}
          {result && (
            <div data-testid="vu-result">
              <p className="mb-2 text-sm font-semibold text-ui-text">
                {t('tbl2.bulk.summary.done', {
                  change: result.counts?.changed ?? 0,
                  same: result.counts?.unchanged ?? 0,
                  skip: result.counts?.skipped ?? 0,
                })}
              </p>
              <ul className="max-h-[40vh] divide-y divide-ui-line overflow-auto rounded-md border border-ui-line text-[13px]">
                {result.rows.map((r) => (
                  <li key={r.row} className="flex flex-wrap items-baseline gap-2 px-3 py-1.5">
                    <span className="font-mono text-xs font-bold text-ui-accent-soft-fg">
                      {r.textId}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${TONE[r.status] || 'bg-ui-warn-bg text-ui-warn'}`}
                    >
                      {statusLabel(r.status === 'will_change' ? 'changed' : r.status)}
                    </span>
                    {r.message && (
                      <span className="text-xs text-ui-warn">{skipReasonText(r, t)}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </Modal>
      {importOpen && (
        <RequirementImportModal
          open
          onClose={() => {
            setImportOpen(false)
            refresh?.()
          }}
          initialTargetId={importTargetId}
          initialFile={file}
          initialRows={newRows.map((r) => r.row)}
        />
      )}
    </>
  )
}
