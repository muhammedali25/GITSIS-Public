import CopyButton from '../ui/CopyButton.jsx'
// ============================================================================
//  MatrixToolbar.jsx — Bağ matrisinin araç çubuğu: görünüm (hazır görünümler + kayıtlı görünümler),
//  hemen yanında Görünümler menüsü (`viewMenu`), kapsam, satır biçimi ("Her madde bir satır" / "Her zincir
//  bir satır"), tabloda arama, Bayraklar (`flags`), Sütunlar ve Dışa aktar düğmeleri. Durum çağıran taraftadır; burada yalnız
//  seçim olayları vardır.
//  Kapsam TEK denetimdir: çağıran kendi denetimini verirse (`scopeControl`, örn. Bağ matrisi sayfasının
//  belge seçicisi) kapsam seçici çizilmez. Satır biçimi yalnız `showRows` iken buradadır (Gereksinim
//  İzlenebilirlik Matrisi ya da zincir satırları); aksi halde sütun seçicinin "Daha fazla" bölümündedir.
//  Araçlar tek satırdır, alanın adı ekran okuyucuya söylenir. Telefonda kapsam, arama ve bayraklar
//  "Süzgeçler" düğmesinin altında açılır; böylece tablo ilk ekranda görünür.
// ============================================================================
import { cloneElement, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { IconDownload, IconSearch } from '../common/Icons.jsx'
import { IconColumns, IconSort } from '../common/glyphs.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button } from '../ui/index.js'
import { SEGMENT } from '../ui/Tabs.jsx'
import { MATRIX_PRESETS, MATRIX_ROWS } from '../../utils/matrixUrl.js'
import '../../styles/motion-lists.css'
import OutcomeIcon from '../ui/OutcomeIcon.jsx'

const TOP_DOWN = ['gim', 'tdap']
const PAIR_PRESET = 'pair'

/** Satırın eni: [en küçük genişlik, ad]. */
const SIZES = [
  [1300, 'wide'],
  [1030, 'full'],
  [820, 'medium'],
  [550, 'compact'],
  [1, 'small'],
]

// Alan, satırdaki düğmelerin boyuna uzar; boyları temaya göre değişse de aynı kalır.
const SELECT =
  'ui-focus h-full min-h-8 rounded-md border border-ui-field bg-ui-surface px-3 text-[13px] font-normal text-ui-text'

/** "Satırlar": her madde bir satır / her zincir bir satır. `bare`: ad yalnız ekran okuyucuya. */
export function RowsToggle({ rows = 'item', onRows, bare = false }) {
  const { t } = useLang()
  return (
    <fieldset
      className={`text-[12px] font-semibold text-ui-text-2 ${bare ? 'self-stretch' : ''}`}
      data-testid="matrix-rows"
    >
      <legend className={bare ? 'sr-only' : ''}>{t('matrix.rows')}</legend>
      {/* Öbür iki seçenekli geçişlerle aynı görünüm; seçili hap rengini temadan alır. */}
      <div className={`${SEGMENT.wrap} ${bare ? 'h-full' : 'mt-1'}`}>
        {MATRIX_ROWS.map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={rows === r}
            onClick={() => rows !== r && onRows?.(r)}
            data-testid={`matrix-rows-${r}`}
            className={`${SEGMENT.item(rows === r)} aria-pressed:bg-[var(--ui-glass-pill,rgb(var(--ui-surface)))]`}
          >
            {t(`matrix.rows.${r}`)}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

export default function MatrixToolbar({
  flags = null,
  toolsTarget = null,
  presets = [],
  views = [],
  presetKey,
  viewId = null,
  viewMenu = null,
  viewDirty = false,
  onPreset,
  onView,
  scopes = [],
  scope,
  onScope,
  scopeControl = null,
  scopeRequired = false,
  rows = 'item',
  onRows,
  showRows = true,
  query = '',
  onQuery,
  filterCount = 0,
  columnsOpen = false,
  columnsButtonRef,
  onCloseColumns,
  onColumns,
  onExport,
  documentTable = false,
  onShare,
  exportDisabled = false,
  onReversePair = null,
}) {
  const { t, lang } = useLang()
  const bar = useRef(null)
  const filtersId = useId()
  const [size, setSize] = useState('full')
  const [filtersOpen, setFiltersOpen] = useState(false)
  useLayoutEffect(() => {
    const el = bar.current
    if (!el) return
    const measure = () => {
      const fit = SIZES.find(([min]) => el.clientWidth >= min)
      if (fit) setSize(fit[1])
    }
    measure()
    if (typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [toolsTarget])
  // Doküman seçilmeden tablo gelmiyorsa seçici kapalı süzgeçlerin altında kalmaz.
  useEffect(() => {
    if (scopeRequired) setFiltersOpen(true)
  }, [scopeRequired])
  // Dokümanın tablo kipi seyrek işleri dokümanın araç paneline taşır; sayfada hepsi bu satırdadır.
  const page = !toolsTarget
  const small = size === 'small'
  // Satır biçimi seçicisi de buradaysa düğmeler yazısız durur, satır ikiye bölünmez.
  const compact = small || size === 'compact' || (page && showRows && size !== 'wide')
  const moveScope = !page && small
  const folded = page && small
  const iconSize = compact ? 'w-8 !px-0' : ''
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

  const fieldClass =
    'flex min-w-0 items-center gap-2 self-stretch text-xs font-semibold text-ui-text-2'
  const viewField = (
    <label
      className={`${fieldClass} ${page ? 'max-w-[17.5rem] flex-[1.1_1_8rem]' : 'flex-[1.1] max-w-[22rem]'}`}
    >
      <span className="sr-only">{t('matrix.view')}</span>
      <select
        value={value}
        onChange={(e) => pick(e.target.value)}
        data-testid="matrix-preset"
        data-active={value || undefined}
        title={
          views.find((v) => v.id === viewId)?.name ||
          presetLabel(presetList.find((p) => p.key === presetKey) || { key: presetKey }) ||
          t('matrix.view')
        }
        className={`${SELECT} w-full min-w-0 truncate`}
      >
        <optgroup label={t('matrix.presets')}>
          {presetList.map((p) => (
            <option key={p.key} value={`preset:${p.key}`}>
              {presetLabel(p)}
            </option>
          ))}
        </optgroup>
        {own.length > 0 && (
          <optgroup label={t('sv.mine')}>
            {own.map((v) => (
              <option key={v.id} value={`view:${v.id}`}>
                {v.name}
              </option>
            ))}
          </optgroup>
        )}
        {shared.length > 0 && (
          <optgroup label={t('sv.shared')}>
            {shared.map((v) => (
              <option key={v.id} value={`view:${v.id}`}>
                {v.name}
              </option>
            ))}
          </optgroup>
        )}
      </select>
    </label>
  )
  const viewActions = viewMenu && (
    <div className="relative flex shrink-0 items-center gap-2 [&>[data-testid=view-menu]]:h-8 [&>[role=alert]]:max-w-[14rem]">
      {cloneElement(viewMenu, { compact: page && compact })}
      {viewDirty && !moveScope && (
        <span
          className={
            folded
              ? 'absolute right-0 top-0 h-2.5 w-2.5 rounded-full bg-ui-warn'
              : 'inline-flex items-center rounded-full bg-ui-warn-bg px-2 py-0.5 text-xs font-semibold text-ui-warn'
          }
          data-testid="view-dirty"
        >
          <span className={folded ? 'sr-only' : ''}>{t('sv.unsaved')}</span>
        </span>
      )}
    </div>
  )
  const reverse = (label, onClick) => (
    <Button
      onClick={onClick}
      data-testid="matrix-reverse"
      data-icon-only={page ? '' : undefined}
      title={label}
      aria-label={label}
      className={page ? iconSize : ''}
    >
      {page && <IconSort size={16} />}
      {!(page && compact) && t('matrix.reverse')}
    </Button>
  )
  const reverseButton = canReverse
    ? reverse(`${t('matrix.reverse')}: ${presetLabel({ key: reverseTarget })}`, () =>
        onPreset?.(reverseTarget),
      )
    : canReversePair && reverse(t('matrix.reversePair'), () => onReversePair())
  const rowsToggle = showRows && <RowsToggle rows={rows} onRows={onRows} bare={page} />
  const scopeField =
    scopeControl ||
    (scopes.length > 0 && (
      <label
        className={
          moveScope
            ? 'text-xs font-semibold text-ui-text-2'
            : `${fieldClass} ${page ? 'w-full' : 'flex-1 max-w-[21rem]'}`
        }
      >
        <span className={moveScope ? '' : 'sr-only'}>{t('matrix.scope')}</span>
        <select
          value={scope || ''}
          onChange={(e) => onScope?.(e.target.value)}
          data-testid="matrix-scope"
          title={scope ? t(`matrix.scope.${scope}`) : t('matrix.scope')}
          className={`${SELECT} w-full min-w-0 truncate`}
        >
          {!scope && <option value="">—</option>}
          {scopes.map((s) => (
            <option key={s} value={s}>
              {t(`matrix.scope.${s}`)}
            </option>
          ))}
        </select>
      </label>
    ))
  const search = (
    <label
      className={`relative flex min-w-0 items-center self-stretch text-ui-text-2 ${
        !page ? 'flex-1' : folded ? 'flex-[1_1_8rem]' : 'max-w-[18rem] flex-[1_1_9rem]'
      }`}
    >
      <span className="sr-only">{t('matrix.search')}</span>
      <IconSearch size={16} className="pointer-events-none absolute left-3" />
      <input
        type="search"
        value={query}
        onChange={(e) => onQuery?.(e.target.value)}
        data-testid="matrix-search"
        data-ot-arama=""
        placeholder={t('matrix.search')}
        className="ui-focus block h-full min-h-8 w-full min-w-0 rounded-md border border-ui-field bg-ui-surface pl-9 pr-3 text-[13px] font-normal text-ui-text"
      />
    </label>
  )
  const filtersLabel = filterCount
    ? t('matrix.filters.on', { count: filterCount })
    : t('matrix.filters')
  const flagsButton = flags && cloneElement(flags, { compact: compact && !folded })
  const download = onExport && (
    <Button
      onClick={onExport}
      disabled={exportDisabled}
      data-testid="matrix-export"
      data-icon-only=""
      title={t('matrix.exportTable')}
      aria-label={t('matrix.exportTable')}
      className={page ? iconSize : ''}
    >
      <IconDownload size={15} />
      {!(page && compact) && t(compact ? 'matrix.exportTable' : 'matrix.excel')}
    </Button>
  )
  return (
    <div
      ref={bar}
      role="toolbar"
      aria-label={t('matrix.title')}
      data-testid="matrix-toolbar"
      className={`flex min-w-0 items-center gap-2 px-3 pb-3 ${page ? 'flex-wrap' : 'flex-nowrap'}`}
    >
      {viewField}
      {viewActions}
      {page && !folded && (
        <>
          <div className="min-w-0 max-w-[22rem] flex-[1_1_10rem] self-stretch">{scopeField}</div>
          {search}
        </>
      )}
      {!page && !moveScope && scopeField}
      {page && reverseButton}
      {page
        ? !folded && rowsToggle
        : createPortal(
            <>
              {moveScope && scopeField}
              {reverseButton}
              {rowsToggle}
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
              {compact && download}
            </>,
            toolsTarget,
          )}
      {!page && search}

      <div className="ml-auto flex shrink-0 items-center gap-2 whitespace-nowrap">
        {folded ? (
          <Button
            aria-expanded={filtersOpen}
            aria-controls={filtersOpen ? filtersId : undefined}
            aria-label={filtersLabel}
            title={filtersLabel}
            onClick={() => setFiltersOpen((open) => !open)}
            data-testid="matrix-filters"
            data-icon-only=""
            className={`relative w-8 !px-0 ${
              filterCount
                ? '!border-ui-accent bg-ui-accent-soft !text-ui-accent-soft-fg'
                : filtersOpen
                  ? 'bg-ui-surface-3'
                  : ''
            }`}
          >
            <OutcomeIcon an="suzgec" state={filterCount > 0} className="ot-an--noktasiz" />
            {filterCount > 0 && (
              <span
                data-testid="matrix-filters-count"
                className="absolute -right-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-ui-accent px-[3px] text-xs font-semibold leading-none tabular-nums text-ui-accent-fg"
              >
                {filterCount}
              </span>
            )}
          </Button>
        ) : (
          flagsButton
        )}
        <Button
          ref={columnsButtonRef}
          aria-expanded={columnsOpen}
          onKeyDown={(event) => {
            if (
              !documentTable ||
              !columnsOpen ||
              !onCloseColumns ||
              event.key !== 'Escape' ||
              event.defaultPrevented
            )
              return
            event.preventDefault()
            event.stopPropagation()
            onCloseColumns()
          }}
          onClick={onColumns}
          data-testid="matrix-columns"
          data-icon-only=""
          title={t('matrix.columns')}
          aria-label={t('matrix.columns')}
          className={iconSize}
        >
          <IconColumns size={16} />
          {!compact && t('matrix.columns')}
        </Button>
        {(page || !compact) && download}
      </div>
      {folded && rowsToggle && <div className="basis-full">{rowsToggle}</div>}
      {folded && filtersOpen && (
        <div
          id={filtersId}
          className="flex basis-full flex-wrap items-center gap-2"
          data-testid="matrix-filters-panel"
        >
          <div className="min-w-0 basis-full">{scopeField}</div>
          {search}
          {flagsButton}
        </div>
      )}
    </div>
  )
}
