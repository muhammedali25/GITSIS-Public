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
//    * "Görünümü kaydet" ad + (proje sorumlusu için) "Projeyle paylaş" ile kayıtlı görünüm oluşturur.
//  Seçilen satır biçiminde gösterilemeyen sütun kapalıdır (sunucu MATRIX_COLUMN_ROWS kuralı).
// ============================================================================
import { useState } from 'react'
import { RowsToggle } from './MatrixToolbar.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button } from '../ui/index.js'
import { IconPlus } from '../common/Icons.jsx'
import { chainErrorText } from '../chain/chainUtils.js'
import {
  columnFitsRows,
  columnLabelOf,
  groupColumns,
  moveKey,
  splitColumns,
} from './matrixModel.js'

const SMALL_BTN =
  'ui-focus inline-flex h-6 w-6 items-center justify-center rounded border border-ui-line bg-ui-surface text-[12px] text-ui-text-2 hover:bg-ui-surface-2 disabled:opacity-40'

export default function MatrixColumnPicker({
  columns = [],
  value = [],
  rows = 'item',
  onRows,
  rowsInMore = false,
  linkTypes = null,
  onChange,
  onReset,
  onSaveView,
  canShare = false,
  onManageAttributes,
  onClose,
}) {
  const { t, lang } = useLang()
  const [name, setName] = useState('')
  const [shared, setShared] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState({ tone: '', text: '' })
  const byKey = new Map(columns.map((c) => [c.key, c]))
  const split = splitColumns(columns)
  const groups = groupColumns(split.everyday)
  const moreGroups = groupColumns(split.more)
  const moreSelected = split.more.filter((c) => value.includes(c.key)).length
  const labelOf = (key) => columnLabelOf(byKey.get(key) || { key }, lang, linkTypes)

  const toggle = (key, on) => {
    if (on) onChange?.([...value, key])
    else if (value.length > 1) onChange?.(value.filter((k) => k !== key))
    else setMessage({ tone: 'warn', text: t('matrix.columns.atLeastOne') })
  }

  const renderColumn = (c) => {
    const fits = columnFitsRows(c, rows)
    const on = value.includes(c.key)
    return (
      <li key={c.key}>
        <label
          className={`flex items-start gap-1.5 text-[12px] ${
            fits ? 'text-ui-text' : 'text-ui-text-3'
          }`}
          title={fits ? undefined : t('matrix.columns.notForRows')}
        >
          <input
            type="checkbox"
            className="mt-0.5 h-3.5 w-3.5"
            checked={on}
            disabled={!fits && !on}
            onChange={(e) => toggle(c.key, e.target.checked)}
            data-testid={`picker-col-${c.key}`}
          />
          <span>{columnLabelOf(c, lang, linkTypes)}</span>
        </label>
      </li>
    )
  }

  const renderGroups = (list, testPrefix) => (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {list.map((g) => (
        <fieldset key={g.key} data-testid={`${testPrefix}-${g.key}`} className="min-w-0">
          <legend className="mb-1 text-[12px] font-bold text-ui-text-2">
            {t(`matrix.group.${g.key}`)}
          </legend>
          <ul className="space-y-0.5">{g.list.map(renderColumn)}</ul>
        </fieldset>
      ))}
    </div>
  )

  const save = async (e) => {
    e.preventDefault()
    const n = name.trim()
    if (!n) {
      setMessage({ tone: 'err', text: t('matrix.savedView.nameRequired') })
      return
    }
    setSaving(true)
    setMessage({ tone: '', text: '' })
    try {
      await onSaveView?.({ name: n, shared: canShare && shared })
      setName('')
      setShared(false)
      setMessage({ tone: 'ok', text: t('matrix.savedView.saved', { name: n }) })
    } catch (err) {
      setMessage({ tone: 'err', text: chainErrorText(err, t, t('form.saveError')) })
    } finally {
      setSaving(false)
    }
  }

  return (
    <section
      aria-label={t('matrix.columns')}
      data-testid="column-picker"
      className="mx-4 mb-2 rounded-md border border-ui-line bg-ui-surface p-3"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onClose?.()
        }
      }}
    >
      <div className="grid gap-3 lg:grid-cols-[1fr_280px]">
        <div className="min-w-0 space-y-3">
          {(split.attributes.length > 0 || onManageAttributes) && (
            <fieldset data-testid="picker-attributes" className="min-w-0">
              <legend className="mb-1 text-[12px] font-bold text-ui-text-2">
                {t('matrix.columns.attributes')}
              </legend>
              {split.attributes.length > 0 ? (
                <ul className="grid gap-x-3 gap-y-0.5 sm:grid-cols-2 xl:grid-cols-3">
                  {split.attributes.map(renderColumn)}
                </ul>
              ) : (
                <p className="text-[12px] text-ui-text-3">{t('matrix.columns.noAttributes')}</p>
              )}
              {onManageAttributes && (
                <Button
                  size="sm"
                  className="mt-1.5"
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
            <details
              data-testid="picker-more"
              className="rounded-md border border-ui-line px-2 py-1.5"
            >
              <summary
                className="ui-focus cursor-pointer text-[12px] font-bold text-ui-text-2"
                data-testid="picker-more-summary"
              >
                {t('matrix.columns.more')}
                {moreSelected > 0 && (
                  <span className="font-semibold text-ui-text-3">
                    {` (${t('matrix.columns.moreSelected', { count: moreSelected })})`}
                  </span>
                )}
              </summary>
              <div className="mt-2 space-y-3">
                {rowsInMore && <RowsToggle rows={rows} onRows={onRows} />}
                {renderGroups(moreGroups, 'picker-more-group')}
              </div>
            </details>
          )}
        </div>

        <div className="min-w-0">
          <h3 className="mb-1 text-[12px] font-bold text-ui-text-2">
            {t('matrix.columns.selected')}
          </h3>
          <ol className="space-y-1" data-testid="picker-order">
            {value.map((key, i) => (
              <li
                key={key}
                data-key={key}
                className="flex items-center gap-1 rounded border border-ui-line px-1.5 py-0.5 text-[12px]"
              >
                <span className="w-5 shrink-0 tabular-nums text-ui-text-3">{i + 1}.</span>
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
                  ↑
                </button>
                <button
                  type="button"
                  className={SMALL_BTN}
                  disabled={i === value.length - 1}
                  aria-label={t('matrix.columns.down', { name: labelOf(key) })}
                  onClick={() => onChange?.(moveKey(value, key, 1))}
                  data-testid={`picker-down-${key}`}
                >
                  ↓
                </button>
                <button
                  type="button"
                  className={SMALL_BTN}
                  disabled={value.length <= 1}
                  aria-label={t('matrix.columns.remove', { name: labelOf(key) })}
                  onClick={() => toggle(key, false)}
                  data-testid={`picker-remove-${key}`}
                >
                  ×
                </button>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-end justify-between gap-3 border-t border-ui-line pt-2">
        <div className="flex gap-2">
          <Button size="sm" onClick={onReset} data-testid="picker-reset">
            {t('matrix.columns.reset')}
          </Button>
          <Button size="sm" variant="ghost" onClick={onClose} data-testid="picker-close">
            {t('matrix.columns.close')}
          </Button>
        </div>
        {onSaveView && (
          <form className="flex flex-wrap items-end gap-2" onSubmit={save}>
            <label className="text-[12px] font-semibold text-ui-text-2">
              {t('matrix.savedView.name')}
              <input
                value={name}
                maxLength={80}
                onChange={(e) => setName(e.target.value)}
                data-testid="picker-view-name"
                className="ui-focus mt-0.5 block h-7 w-52 rounded border border-ui-field bg-ui-surface px-2 text-[12px] font-normal text-ui-text"
              />
            </label>
            {canShare && (
              <label className="flex items-center gap-1 text-[12px] text-ui-text-2">
                <input
                  type="checkbox"
                  checked={shared}
                  onChange={(e) => setShared(e.target.checked)}
                  data-testid="picker-view-shared"
                  className="h-3.5 w-3.5"
                />
                {t('matrix.savedView.shared')}
              </label>
            )}
            <Button
              size="sm"
              variant="primary"
              type="submit"
              loading={saving}
              data-testid="picker-view-save"
            >
              {t('matrix.savedView.save')}
            </Button>
          </form>
        )}
      </div>
      {message.text && (
        <p
          role={message.tone === 'err' ? 'alert' : 'status'}
          data-testid="picker-message"
          className={`mt-1 text-[12px] font-medium ${
            message.tone === 'err'
              ? 'text-ui-err'
              : message.tone === 'ok'
                ? 'text-ui-ok'
                : 'text-ui-warn'
          }`}
        >
          {message.text}
        </p>
      )}
    </section>
  )
}
