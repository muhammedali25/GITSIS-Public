import CopyButton from '../ui/CopyButton.jsx'
// ============================================================================
//  MatrixToolbar.jsx — Bağ matrisinin araç çubuğu: görünüm (hazır görünümler + kayıtlı görünümler),
//  kapsam, satır biçimi ("Her madde bir satır" / "Her zincir bir satır"), tabloda arama,
//  Sütunlar ve Dışa aktar düğmeleri. Durum çağıran taraftadır; burada yalnız seçim olayları vardır.
//  Kapsam TEK denetimdir: çağıran kendi denetimini verirse (`scopeControl`, örn. Bağ matrisi sayfasının
//  belge seçicisi) kapsam seçici çizilmez. Satır biçimi yalnız `showRows` iken buradadır (Gereksinim
//  İzlenebilirlik Matrisi ya da zincir satırları); aksi halde sütun seçicinin "Daha fazla" bölümündedir.
// ============================================================================
import { useRef } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button } from '../ui/index.js'
import { MATRIX_PRESETS, MATRIX_ROWS } from '../../utils/matrixUrl.js'
import '../../styles/motion-lists.css'

const TOP_DOWN = ['gim', 'tdap']
const PAIR_PRESET = 'pair'

const SELECT =
  'ui-focus h-8 max-w-[280px] rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] text-ui-text'

/** "Satırlar": her madde bir satır / her zincir bir satır. */
export function RowsToggle({ rows = 'item', onRows }) {
  const { t } = useLang()
  return (
    <fieldset className="text-[12px] font-semibold text-ui-text-2" data-testid="matrix-rows">
      <legend>{t('matrix.rows')}</legend>
      <div className="mt-0.5 inline-flex overflow-hidden rounded-md border border-ui-field">
        {MATRIX_ROWS.map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={rows === r}
            onClick={() => rows !== r && onRows?.(r)}
            data-testid={`matrix-rows-${r}`}
            className={`ui-focus h-[30px] px-2.5 text-[12px] font-semibold ${
              rows === r
                ? 'bg-ui-accent-soft text-ui-accent-soft-fg'
                : 'bg-ui-surface text-ui-text-2 hover:bg-ui-surface-2'
            }`}
          >
            {t(`matrix.rows.${r}`)}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

export default function MatrixToolbar({
  presets = [],
  views = [],
  presetKey,
  viewId = null,
  onPreset,
  onView,
  scopes = [],
  scope,
  onScope,
  scopeControl = null,
  rows = 'item',
  onRows,
  showRows = true,
  query = '',
  onQuery,
  columnsOpen = false,
  onColumns,
  onExport,
  onShare,
  exportDisabled = false,
  onReversePair = null,
}) {
  const { t, lang } = useLang()
  // Belge çifti (`pair`) iki belge ister: yalnız belge haritasından açılır, listede yalnız etkinken görünür.
  const presetList = (
    presets.length ? presets : MATRIX_PRESETS.map((key) => ({ key, labelTr: null, labelEn: null }))
  ).filter((p) => p.key !== PAIR_PRESET || presetKey === PAIR_PRESET)
  const presetLabel = (p) =>
    t(`matrix.preset.${p.key}`) !== `matrix.preset.${p.key}`
      ? t(`matrix.preset.${p.key}`)
      : (lang === 'en' ? p.labelEn : p.labelTr) || p.key
  const value = viewId ? `view:${viewId}` : presetKey ? `preset:${presetKey}` : ''
  const pick = (v) => {
    if (v.startsWith('view:')) {
      const view = views.find((x) => x.id === v.slice(5))
      if (view) onView?.(view)
    } else if (v.startsWith('preset:')) onPreset?.(v.slice(7))
  }
  // Tek "yönü çevir" düğmesi: yukarıdan aşağı (gim/tdap) ↔ alttan yukarı (rgim). Son yukarıdan-aşağı
  // görünüm hatırlanır, geri dönüş oraya olur. Kayıtlı görünüm seçiliyken düğme çizilmez.
  const lastTopDown = useRef('gim')
  if (TOP_DOWN.includes(presetKey)) lastTopDown.current = presetKey
  const canReverse =
    !viewId &&
    (TOP_DOWN.includes(presetKey) || presetKey === 'rgim') &&
    presetList.some((p) => p.key === 'rgim')
  const reverseTarget = presetKey === 'rgim' ? lastTopDown.current : 'rgim'
  // Belge çifti: yönü çevirmek satır ve karşı belgenin yerini değiştirir (çağıran verir).
  const canReversePair = !viewId && presetKey === PAIR_PRESET && typeof onReversePair === 'function'
  const own = views.filter((v) => v.scope !== 'project')
  const shared = views.filter((v) => v.scope === 'project')

  return (
    <div
      role="toolbar"
      aria-label={t('matrix.title')}
      data-testid="matrix-toolbar"
      className="flex flex-wrap items-end gap-2 px-4 pb-2"
    >
      <label className="text-[12px] font-semibold text-ui-text-2">
        {t('matrix.view')}
        <select
          value={value}
          onChange={(e) => pick(e.target.value)}
          data-testid="matrix-preset"
          data-active={value || undefined}
          title={value ? t('matrix.view') : undefined}
          className={`${SELECT} mt-0.5 block ${
            value ? '!border-ui-accent bg-ui-accent-soft font-semibold text-ui-accent-soft-fg' : ''
          }`}
        >
          <optgroup label={t('matrix.presets')}>
            {presetList.map((p) => (
              <option key={p.key} value={`preset:${p.key}`}>
                {presetLabel(p)}
              </option>
            ))}
          </optgroup>
          {own.length > 0 && (
            <optgroup label={t('matrix.savedView.private')}>
              {own.map((v) => (
                <option key={v.id} value={`view:${v.id}`}>
                  {v.name}
                </option>
              ))}
            </optgroup>
          )}
          {shared.length > 0 && (
            <optgroup label={t('matrix.savedView.shared')}>
              {shared.map((v) => (
                <option key={v.id} value={`view:${v.id}`}>
                  {v.name}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </label>

      {canReverse && (
        <Button
          onClick={() => onPreset?.(reverseTarget)}
          data-testid="matrix-reverse"
          title={presetLabel({ key: reverseTarget })}
          aria-label={`${t('matrix.reverse')}: ${presetLabel({ key: reverseTarget })}`}
        >
          {t('matrix.reverse')}
        </Button>
      )}
      {canReversePair && (
        <Button
          onClick={() => onReversePair()}
          data-testid="matrix-reverse"
          title={t('matrix.reversePair')}
          aria-label={t('matrix.reversePair')}
        >
          {t('matrix.reverse')}
        </Button>
      )}

      {scopeControl ||
        (scopes.length > 0 && (
          <label className="text-[12px] font-semibold text-ui-text-2">
            {t('matrix.scope')}
            <select
              value={scope || ''}
              onChange={(e) => onScope?.(e.target.value)}
              data-testid="matrix-scope"
              className={`${SELECT} mt-0.5 block`}
            >
              {!scope && <option value="">—</option>}
              {scopes.map((s) => (
                <option key={s} value={s}>
                  {t(`matrix.scope.${s}`)}
                </option>
              ))}
            </select>
          </label>
        ))}

      {showRows && <RowsToggle rows={rows} onRows={onRows} />}

      <label className="text-[12px] font-semibold text-ui-text-2">
        {t('matrix.search')}
        <input
          type="search"
          value={query}
          onChange={(e) => onQuery?.(e.target.value)}
          data-testid="matrix-search"
          className="ui-focus mt-0.5 block h-8 w-48 rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] font-normal text-ui-text"
        />
      </label>

      <div className="ml-auto flex flex-wrap gap-2">
        {onShare && (
          <CopyButton
            variant="ghost"
            onCopy={onShare}
            disabled={exportDisabled}
            data-testid="matrix-share"
          >
            {t('matrix.share')}
          </CopyButton>
        )}
        <Button aria-expanded={columnsOpen} onClick={onColumns} data-testid="matrix-columns">
          {t('matrix.columns')}
        </Button>
        <Button
          variant="primary"
          onClick={onExport}
          disabled={exportDisabled}
          data-testid="matrix-export"
        >
          {t('matrix.export')}
        </Button>
      </div>
    </div>
  )
}
