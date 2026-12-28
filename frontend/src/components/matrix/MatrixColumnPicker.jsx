// ============================================================================
//  MatrixColumnPicker.jsx — Bağ matrisinin sütun seçicisi.
//    * Sütunlar ailelere göre gruplu onay kutularıdır: Madde, Üst madde, Alt madde, Diğer bağlar,
//      Test ve sonuç, Uyum, Eksikler (yalnız okunabilen aileler sunucunun kataloğunda gelir).
//    * Günlük sütunlar doğrudan görünür; kalanı (seviyeye özgü Sistem / Alt sistem sütunları, iz yolu,
//      "Diğer bağlar", onay, gizlilik, son güncelleme…) kapalı "Daha fazla sütun"
//      bölümündedir (matrixModel.EVERYDAY_COLUMNS). Satır biçimi araç çubuğunda değilse oradadır.
//    * Proje öznitelikleri kendi başlığında, en üstte açık durur; yetkisi olan oradan yeni öznitelik ekler
//      (`onManageAttributes`).
//    * Seçili sütunlar tablodaki sırayla listelenir; sola / sağa taşınır ya da kaldırılır.
//    * "Hazır görünüme dön" hazır görünümün sütunlarına geri döner.
//    * Uzun listede yalnız gövde kayar, alttaki düğmeler ve ileti yerinde kalır. Görünüm kaydetme burada
//      değil, araç çubuğundaki Görünümler menüsündedir (common/ViewMenu.jsx).
//  Seçilen satır biçiminde gösterilemeyen sütun kapalıdır (sunucu MATRIX_COLUMN_ROWS kuralı).
// ============================================================================
import Mark from '../common/Mark.jsx'
import { useState } from 'react'
import { RowsToggle } from './MatrixToolbar.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button } from '../ui/index.js'
import { IconPlus } from '../common/Icons.jsx'
import {
  columnFitsRows,
  columnLabelOf,
  groupColumns,
  moveKey,
  splitColumns,
} from './matrixModel.js'

const SMALL_BTN =
  'ui-focus inline-flex h-7 w-7 items-center justify-center rounded text-[12px] text-ui-text-3 hover:bg-ui-surface-3 hover:text-ui-text disabled:pointer-events-none disabled:opacity-40'

const HEADING = 'mb-1 text-xs font-semibold text-ui-text-2'

export default function MatrixColumnPicker({
  columns = [],
  value = [],
  rows = 'item',
  onRows,
  rowsInMore = false,
  linkTypes = null,
  onChange,
  onReset,
  onManageAttributes,
  onClose,
  emptyKeys = [],
  emptyShown = false,
  partial = false,
  onToggleEmpty,
}) {
  const { t, lang } = useLang()
  const [warning, setWarning] = useState('')
  const byKey = new Map(columns.map((c) => [c.key, c]))
  const split = splitColumns(columns)
  const groups = groupColumns(split.everyday)
  const moreGroups = groupColumns(split.more)
  const moreSelected = split.more.filter((c) => value.includes(c.key)).length
  const labelOf = (key) => {
    const label = columnLabelOf(byKey.get(key) || { key }, lang, linkTypes)
    if (emptyShown || !emptyKeys.includes(key)) return label
    return t(partial ? 'matrix.emptyCols.hiddenLoaded' : 'matrix.emptyCols.hidden', { label })
  }

  const toggle = (key, on) => {
    const last = !on && value.length <= 1
    setWarning(last ? t('matrix.columns.atLeastOne') : '')
    if (!last) onChange?.(on ? [...value, key] : value.filter((k) => k !== key))
  }

  const renderColumn = (c) => {
    const fits = columnFitsRows(c, rows)
    const on = value.includes(c.key)
    return (
      <li key={c.key}>
        <label
          className={`flex min-h-7 items-start gap-2 py-1 text-[13px] leading-5 ${
            fits ? 'text-ui-text' : 'text-ui-text-3'
          }`}
          title={fits ? undefined : t('matrix.columns.notForRows')}
        >
          <input
            type="checkbox"
            className="mt-0.5"
            checked={on}
            disabled={!fits && !on}
            onChange={(e) => toggle(c.key, e.target.checked)}
            data-testid={`picker-col-${c.key}`}
          />
          <span>{labelOf(c.key)}</span>
        </label>
      </li>
    )
  }

  const renderGroups = (list, testPrefix) => (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {list.map((g) => (
        <fieldset key={g.key} data-testid={`${testPrefix}-${g.key}`} className="min-w-0">
          <legend className={HEADING}>{t(`matrix.group.${g.key}`)}</legend>
          <ul>{g.list.map(renderColumn)}</ul>
        </fieldset>
      ))}
    </div>
  )

  return (
    <section
      aria-label={t('matrix.columns')}
      data-testid="column-picker"
      className="card mx-3 mb-3 flex max-h-[min(60vh,32rem)] shrink-0 flex-col overflow-hidden"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onClose?.()
        }
      }}
    >
      <div
        role="group"
        aria-label={t('matrix.columns')}
        tabIndex={0}
        data-testid="picker-body"
        className="ui-focus grid min-h-0 flex-1 gap-4 overflow-y-auto overscroll-contain p-4 lg:grid-cols-[1fr_280px]"
      >
        <div className="min-w-0 space-y-4">
          {(split.attributes.length > 0 || onManageAttributes) && (
            <fieldset data-testid="picker-attributes" className="min-w-0">
              <legend className={HEADING}>{t('matrix.columns.attributes')}</legend>
              {split.attributes.length > 0 ? (
                <ul className="grid gap-x-4 sm:grid-cols-2 xl:grid-cols-3">
                  {split.attributes.map(renderColumn)}
                </ul>
              ) : (
                <p className="text-[12px] text-ui-text-3">{t('matrix.columns.noAttributes')}</p>
              )}
              {onManageAttributes && (
                <Button
                  size="sm"
                  className="mt-2"
                  onClick={onManageAttributes}
                  data-testid="picker-new-attribute"
                >
                  <IconPlus size={14} />
                  {t('matrix.columns.newAttribute')}
                </Button>
              )}
            </fieldset>
          )}
          {renderGroups(groups, 'picker-group')}
          {(moreGroups.length > 0 || rowsInMore) && (
            <details data-testid="picker-more">
              <summary
                className="ui-focus cursor-pointer rounded text-xs font-semibold text-ui-text-2"
                data-testid="picker-more-summary"
              >
                {t('matrix.columns.more')}
                {moreSelected > 0 && (
                  <span className="font-semibold text-ui-text-3">
                    {` (${t('matrix.columns.moreSelected', { count: moreSelected })})`}
                  </span>
                )}
              </summary>
              <div className="mt-3 space-y-4">
                {rowsInMore && <RowsToggle rows={rows} onRows={onRows} />}
                {renderGroups(moreGroups, 'picker-more-group')}
              </div>
            </details>
          )}
        </div>

        <div className="min-w-0">
          <h3 className={HEADING}>{t('matrix.columns.selected')}</h3>
          <ol data-testid="picker-order">
            {value.map((key, i) => (
              <li key={key} data-key={key} className="flex items-center text-[13px] leading-5">
                <span className="w-7 shrink-0 tabular-nums text-ui-text-3">{i + 1}.</span>
                <span className="min-w-0 flex-1 truncate" title={labelOf(key)}>
                  {labelOf(key)}
                </span>
                <button
                  type="button"
                  className={SMALL_BTN}
                  disabled={i === 0}
                  aria-label={t('matrix.columns.up', { name: labelOf(key) })}
                  onClick={() => onChange?.(moveKey(value, key, -1))}
                  data-testid={`picker-up-${key}`}
                >
                  <Mark>↑</Mark>
                </button>
                <button
                  type="button"
                  className={SMALL_BTN}
                  disabled={i === value.length - 1}
                  aria-label={t('matrix.columns.down', { name: labelOf(key) })}
                  onClick={() => onChange?.(moveKey(value, key, 1))}
                  data-testid={`picker-down-${key}`}
                >
                  <Mark>↓</Mark>
                </button>
                <button
                  type="button"
                  className={SMALL_BTN}
                  disabled={value.length <= 1}
                  aria-label={t('matrix.columns.remove', { name: labelOf(key) })}
                  onClick={() => toggle(key, false)}
                  data-testid={`picker-remove-${key}`}
                >
                  <Mark>×</Mark>
                </button>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-ui-line px-4 py-2">
        <Button size="sm" onClick={onReset} data-testid="picker-reset">
          {t('matrix.columns.reset')}
        </Button>
        {emptyKeys.length > 0 && (
          <Button size="sm" variant="ghost" onClick={onToggleEmpty} data-testid="picker-empty">
            {t(emptyShown ? 'matrix.emptyCols.hide' : 'matrix.emptyCols.show')}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={onClose} data-testid="picker-close">
          {t('matrix.columns.close')}
        </Button>
        {warning && (
          <p
            role="status"
            data-testid="picker-message"
            className="text-[12px] font-medium text-ui-warn"
          >
            {warning}
          </p>
        )}
      </div>
    </section>
  )
}
