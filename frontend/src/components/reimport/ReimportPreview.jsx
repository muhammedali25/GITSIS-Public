// ============================================================================
//  ReimportPreview.jsx — Yeniden içe aktarma önizlemesi (13 §7.1): sayaç kartları (yeni / değişen /
//  değişmeyen / dosyada yok / hatalı; onaylı ve düzenleme kilitli satır sayıları), kategori sekmeleri
//  ve satır tabloları. Değişen satırda alan farkı (metin için kelime düzeyinde kırmızı çizgi); kilit
//  bilgisi satır başına; "dosyada yok" satırları yalnız AÇIKÇA seçilirse işlenir (gerekçe zorunlu).
// ============================================================================
import { useMemo, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, Button } from '../ui/index.js'
import { reimportText } from './reimportText.js'
import Redline from '../review/Redline.jsx'
import {
  categoryRows,
  changeFieldName,
  reasonOk,
  rowKey,
  selectCategory,
  toggleRow,
} from '../../utils/templateUtils.js'

const TILES = [
  ['new', 'ok'],
  ['changed', 'warn'],
  ['unchanged', 'neutral'],
  ['missing', 'err'],
  ['error', 'err'],
]
const showVal = (v) =>
  v == null || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v)

function FieldDiff({ c, t }) {
  const name = c.field.startsWith('attributes.')
    ? changeFieldName(c.field)
    : t(`tpl.reimp.field.${c.field}`)
  const label = c.label && c.field.startsWith('attributes.') ? c.label : name
  return (
    <div
      className="rounded border border-ui-line bg-ui-surface px-2 py-1"
      data-testid="field-diff"
      data-field={c.field}
    >
      <p className="text-[10.5px] font-bold uppercase tracking-wide text-ui-text-3">{label}</p>
      {c.simplified && <p className="text-xs text-ui-text-2">{reimportText('simplified')}</p>}
      {c.wordDiff?.ops?.length ? (
        <Redline compact diff={c.wordDiff} />
      ) : (
        <p className="max-h-60 max-w-prose overflow-auto whitespace-pre-wrap text-[12.5px] [overflow-wrap:anywhere]">
          <del className="rounded-sm bg-ui-err-bg px-0.5 text-ui-err line-through">
            {showVal(c.oldValue)}
          </del>{' '}
          <ins className="rounded-sm bg-ui-ok-bg px-0.5 text-ui-ok underline">
            {showVal(c.newValue)}
          </ins>
        </p>
      )}
    </div>
  )
}

function LockBadges({ row, t }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {row.approvalLocked && (
        <Badge tone="warn" title={t('tpl.reimp.lock.approvalHint')} data-testid="lock-approval">
          {t('tpl.reimp.lock.approval')}
        </Badge>
      )}
      {row.editLock && (
        <Badge tone="violet" title={t('tpl.reimp.lock.editHint')} data-testid="lock-edit">
          {t('tpl.reimp.lock.edit', { name: row.editLock.name || '?' })}
        </Badge>
      )}
    </span>
  )
}

export default function ReimportPreview({
  preview,
  tab,
  onTab,
  sel,
  onSel,
  reason,
  onReason,
  disabled,
  canDelete = true,
  // Klasik DOORS: yeni nesnenin tipi profilden gelir; tip seçici gösterilmez.
}) {
  const { t } = useLang()
  const [limit, setLimit] = useState(60)
  const cats = useMemo(() => categoryRows(preview), [preview])
  const counts = preview.counts || {}
  const tileValue = (k) =>
    k === 'missing' ? cats.missing.length : (counts[k] ?? cats[k]?.length ?? 0)
  const rowsOf = tab === 'missing' ? cats.missing : cats[tab] || []
  // Dosyada olmayan kayıtlar da SATIR BAZINDA seçilir (13 §14.2: `missing: { ids, reason }`); hiçbiri
  // varsayılan seçili değildir ve yalnız seçilenler çöp kutusuna taşınır (gerekçe zorunlu).
  const selectable =
    tab === 'changed' ||
    tab === 'new' ||
    (tab === 'missing' && canDelete && !preview.missingBlocked)
  const allOn =
    selectable &&
    rowsOf.length > 0 &&
    rowsOf.every((r) => (tab === 'missing' ? sel.missing.has(r.id) : sel[tab].has(rowKey(r))))

  return (
    <div className="space-y-3" data-testid="reimport-preview">
      {preview.warnings?.length > 0 && (
        <ul
          className="space-y-1 rounded-md bg-ui-warn-bg p-3 text-xs text-ui-text"
          data-testid="reimport-warnings"
        >
          {preview.warnings.map((code) => (
            <li key={code}>{reimportText(code) || code}</li>
          ))}
        </ul>
      )}
      <ul className="flex flex-wrap gap-2" aria-label={t('tpl.reimp.counts')}>
        {TILES.map(([k]) => (
          <li key={k}>
            <button
              type="button"
              aria-pressed={tab === k}
              onClick={() => {
                setLimit(60)
                onTab(k)
              }}
              data-testid={`reimport-tile-${k}`}
              data-value={tileValue(k)}
              className={`ui-focus flex min-w-[110px] flex-col items-start rounded-md border px-3 py-2 text-left ${
                tab === k
                  ? 'border-ui-accent bg-ui-accent-soft'
                  : 'border-ui-line bg-ui-surface hover:bg-ui-surface-2'
              }`}
            >
              <span className="text-xl font-bold tabular-nums leading-none text-ui-text">
                {tileValue(k)}
              </span>
              <span className="mt-1 text-[11px] font-semibold text-ui-text-3">
                {t(`tpl.reimp.tile.${k}`)}
              </span>
            </button>
          </li>
        ))}
        {(counts.approvalLocked > 0 || counts.editLocked > 0) && (
          <li
            className="flex items-center gap-1.5 self-center pl-2 text-[12px] text-ui-text-2"
            data-testid="reimport-lock-counts"
          >
            {counts.approvalLocked > 0 && (
              <Badge tone="warn">
                {t('tpl.reimp.nApprovalLocked', { n: counts.approvalLocked })}
              </Badge>
            )}
            {counts.editLocked > 0 && (
              <Badge tone="violet">{t('tpl.reimp.nEditLocked', { n: counts.editLocked })}</Badge>
            )}
          </li>
        )}
      </ul>

      {tab === 'missing' && (
        <p
          className="rounded-md border border-ui-warn/40 bg-ui-warn-bg px-3 py-2 text-[12px] text-ui-text"
          data-testid="missing-note"
        >
          {t('tpl.reimp.missingNote')}
          {!canDelete && <span className="block">{t('tpl.reimp.noDelete')}</span>}
          {preview.missingBlocked && (
            <span className="block">{reimportText('REIMPORT_UNCERTAIN_MISSING')}</span>
          )}
        </p>
      )}
      {tab === 'changed' && (
        <p className="text-[12px] text-ui-text-3">{t('tpl.reimp.changedNote')}</p>
      )}

      {selectable && rowsOf.length > 0 && (
        <label className="flex items-center gap-2 text-[13px] font-semibold text-ui-text">
          <input
            type="checkbox"
            checked={allOn}
            disabled={disabled}
            onChange={(e) => onSel(selectCategory(sel, tab, rowsOf, e.target.checked))}
            data-testid={`select-all-${tab}`}
          />
          {t('tpl.reimp.selectAll', { n: rowsOf.length })}
        </label>
      )}
      <div className="overflow-x-auto rounded-lg border border-ui-line bg-ui-surface">
        {rowsOf.length === 0 ? (
          <p className="p-4 text-center text-[13px] text-ui-text-3" data-testid="reimport-empty">
            {t('tpl.reimp.emptyTab')}
          </p>
        ) : (
          <table
            className="w-full min-w-[820px] text-left text-[13px]"
            data-testid={`reimport-table-${tab}`}
          >
            <caption className="sr-only">{t(`tpl.reimp.tile.${tab}`)}</caption>
            <thead className="bg-ui-surface-2 text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
              <tr>
                {selectable && (
                  <th scope="col" className="w-8 px-2 py-1.5">
                    <span className="sr-only">{t('tpl.reimp.col.select')}</span>
                  </th>
                )}
                {tab !== 'missing' && (
                  <th scope="col" className="w-14 px-2 py-1.5">
                    {t('tpl.reimp.col.row')}
                  </th>
                )}
                <th scope="col" className="w-28 px-2 py-1.5">
                  {t('tpl.reimp.col.id')}
                </th>
                <th scope="col" className="px-2 py-1.5">
                  {tab === 'changed' ? t('tpl.reimp.col.changes') : t('tpl.reimp.col.title')}
                </th>
                {(tab === 'changed' || tab === 'missing') && (
                  <th scope="col" className="w-48 px-2 py-1.5">
                    {t('tpl.reimp.col.locks')}
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {rowsOf.slice(0, limit).map((r) => {
                const key = tab === 'missing' ? r.id : rowKey(r)
                const checked =
                  tab === 'missing' ? sel.missing.has(r.id) : selectable && sel[tab].has(key)
                return (
                  <tr
                    key={`${tab}-${key}`}
                    data-testid="reimport-row"
                    data-row={r.row ?? undefined}
                    className="border-t border-ui-line align-top"
                  >
                    {selectable && (
                      <td className="px-2 py-1.5">
                        <label className="ui-check-hit">
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={disabled}
                            aria-label={t('tpl.reimp.selectRow', {
                              id: r.textId || r.key || r.row,
                            })}
                            onChange={() => onSel(toggleRow(sel, tab, key))}
                            data-testid="reimport-select"
                          />
                        </label>
                      </td>
                    )}
                    {tab !== 'missing' && (
                      <td className="px-2 py-1.5 tabular-nums text-ui-text-3">{r.row}</td>
                    )}
                    <td className="whitespace-nowrap px-2 py-1.5 font-mono font-semibold text-ui-text-2">
                      {r.textId || r.key || '—'}
                    </td>
                    <td className="px-2 py-1.5">
                      <p className="font-semibold text-ui-text">
                        {r.title || r.preview?.title || '—'}
                      </p>
                      {tab === 'changed' && (
                        <div className="mt-1 space-y-1">
                          {(r.changes || []).map((c) => (
                            <FieldDiff key={c.field} c={c} t={t} />
                          ))}
                        </div>
                      )}
                      {tab === 'new' && r.preview?.description && (
                        <p className="mt-0.5 max-h-44 max-w-prose overflow-auto whitespace-pre-wrap text-xs text-ui-text-2 [overflow-wrap:anywhere]">
                          {r.preview.description}
                        </p>
                      )}
                      {tab === 'error' && (
                        <ul className="mt-0.5 list-disc pl-4 text-[12px] text-ui-err">
                          {(reimportText(r.code) ? [reimportText(r.code)] : r.errors || []).map(
                            (e, i) => (
                              <li key={i}>{e}</li>
                            ),
                          )}
                        </ul>
                      )}
                    </td>
                    {(tab === 'changed' || tab === 'missing') && (
                      <td className="px-2 py-1.5">
                        <LockBadges row={r} t={t} />
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
      {rowsOf.length > limit && (
        <Button size="sm" onClick={() => setLimit(limit + 60)}>
          {reimportText('more')} · {limit} / {rowsOf.length}
        </Button>
      )}

      {sel.missing.size > 0 && (
        <div className="max-w-xl" data-testid="missing-reason-box">
          <label htmlFor="reimp-reason" className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('tpl.reimp.missingReason', { n: sel.missing.size })}{' '}
            <span className="text-ui-err">*</span>
          </label>
          <textarea
            id="reimp-reason"
            rows={2}
            value={reason}
            disabled={disabled}
            onChange={(e) => onReason(e.target.value)}
            aria-invalid={!reasonOk(reason) || undefined}
            data-testid="reimp-reason"
            className="ui-focus w-full rounded-md border border-ui-field bg-ui-surface px-2.5 py-1.5 text-[13px]"
          />
          {!reasonOk(reason) && (
            <p
              role="alert"
              className="mt-0.5 text-[12px] font-medium text-ui-err"
              data-testid="reason-missing"
            >
              {t('tpl.reimp.reasonRequired')}
            </p>
          )}
          <p className="mt-0.5 text-[11px] text-ui-text-3">{t('tpl.reimp.missingTrashNote')}</p>
        </div>
      )}
    </div>
  )
}
