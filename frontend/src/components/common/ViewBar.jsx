// ============================================================================
//  ViewBar.jsx  —  Kayitli Gorunum (Saved View) secim ve duzenleme cubugu.
//
//  Filtre cubugunun (FilterBar) yaninda durur ve UC seyi yonetir:
//    1) Gorunum secimi  — kaydedilmis bir duzeni tek tiklamayla uygular
//    2) Sutun duzeni    — hangi sutun gorunur (ALAN / BAG / ISLEMLER ...) ve
//                         hangi sirada (yukari/asagi tasima)
//    3) Satir duzeni    — sayfa basina kayit + siralama olcutu/yonu
//
//  Bu bilesen SUNUM katmanidir: durum ve kalicilik hooks/useEntityViews.js
//  icindedir (FilterBar ile useEntityFilters iliskisinin aynisi).
//
//  Kaydetme, ad degistirme, varsayilan yapma ve silme secim kutusunun yanindaki
//  "Görünümler" menusundedir (ViewMenu.jsx).
// ============================================================================
import { BAR_ICONS } from './actionIcons.js'
import { useEffect, useId, useRef, useState } from 'react'
import ViewMenu from './ViewMenu.jsx'
import { IconChevron } from './Icons.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import {
  PAGE_SIZES,
  moveColumn,
  toggleColumn,
  sortOptionsFromCatalog,
} from '../../utils/viewConfig.js'

export default function ViewBar({
  views = [],
  selected = null,
  selectedId = '',
  onSelect,
  dirty = false,
  catalog = [],
  columnLayout = [],
  onColumnLayout,
  rowLayout,
  onRowLayout,
  onSave, // secili gorunumu guncelle
  onSaveAs, // (name, { scope, isDefault }) => Promise
  onRename, // (name) => Promise; verilmezse satır çizilmez
  onMakeDefault,
  onDelete,
  canShare = false, // proje geneli (paylasilan) gorunum olusturabilir mi (PM)
  compactMenu = false,
  children = null, // süzgeçler: görünüm seçimi ile sütun düzeni arasında, aynı satırda
}) {
  const { t, lang } = useLang()
  const hiddenCount = columnLayout.filter((c) => c.visible === false).length
  const hiddenHint = hiddenCount
    ? lang === 'en'
      ? hiddenCount + ' hidden columns'
      : hiddenCount + ' gizli sütun'
    : undefined
  const [open, setOpen] = useState(false)
  // Açılır pencere düğmenin sağ kenarına hizalanır; düğme sola yakınsa (pencere kenar çubuğunun altına
  // taşacaksa) sol kenara hizalanır.
  const [alignLeft, setAlignLeft] = useState(false)
  const toggleOpen = () => {
    if (!open && panelRef.current) {
      const rect = panelRef.current.getBoundingClientRect()
      const width = Math.min(384, window.innerWidth - 32)
      const bound = panelRef.current.closest('main')?.getBoundingClientRect().left ?? 0
      setAlignLeft(rect.right - width < bound + 8)
    }
    setOpen((v) => !v)
  }
  const panelRef = useRef(null)
  const columnId = useId()

  // Menu disina tiklaninca / Esc'e basilinca kapan (FilterBar ile ayni kural).
  useEffect(() => {
    if (!open) return undefined
    const onDown = (e) => {
      if (panelRef.current && !panelRef.current.contains(e.target)) setOpen(false)
    }
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const labelOf = (c) => catalog.find((x) => x.key === c.key)?.label || c.key
  const lockedOf = (c) => Boolean(catalog.find((x) => x.key === c.key)?.locked)
  const sortOptions = sortOptionsFromCatalog(catalog, t)

  const personal = views.filter((v) => v.scope !== 'project')
  const shared = views.filter((v) => v.scope === 'project')
  const option = (v) => (
    <option key={v.id} value={v.id}>
      {v.isDefault ? '★ ' : ''}
      {v.name}
    </option>
  )

  return (
    <div className={`flex flex-wrap items-center gap-2 ${children ? 'min-w-0 flex-1' : ''}`}>
      {/* Süzgeç satırında kayıtlı görünüm yokken boş seçim kutusu yer tutmaz; ilk görünüm yer imiyle kaydedilir. */}
      {(!children || views.length > 0) && (
        <>
          <label className="sr-only" htmlFor="view-select">
            {t('sv.label')}
          </label>
          <select
            id="view-select"
            className="input !w-auto max-w-44 !py-1.5 text-sm"
            value={selectedId || ''}
            onChange={(e) => onSelect(e.target.value)}
            data-testid="view-select"
            aria-label={t('sv.label')}
          >
            <option value="">{t('sv.none')}</option>
            {personal.length > 0 && (
              <optgroup label={t('sv.mine')}>{personal.map(option)}</optgroup>
            )}
            {shared.length > 0 && <optgroup label={t('sv.shared')}>{shared.map(option)}</optgroup>}
          </select>
        </>
      )}

      <ViewMenu
        compact={compactMenu}
        selected={selected}
        dirty={dirty}
        canEdit={Boolean(selected) && (selected.scope !== 'project' || canShare)}
        canShare={canShare}
        names={views.map((v) => v.name)}
        onSaveAs={onSaveAs}
        onSave={onSave}
        onRename={onRename}
        onMakeDefault={onMakeDefault}
        onDelete={onDelete}
      />

      {dirty && (
        <span
          className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:bg-amber-950/40 dark:text-amber-300"
          data-testid="view-dirty"
        >
          {t('sv.unsaved')}
        </span>
      )}

      {children}

      <div className={`relative ${children ? 'ml-auto' : ''}`} ref={panelRef}>
        <button
          type="button"
          onClick={toggleOpen}
          aria-expanded={open}
          aria-haspopup="true"
          data-testid="view-toggle"
          title={hiddenHint}
          aria-description={hiddenHint}
          data-hidden-columns={hiddenCount || undefined}
          data-icon-only=""
          className={`btn-secondary !py-1.5 text-sm ${open ? 'ring-2 ring-brand-400' : ''}`}
        >
          <BAR_ICONS.layout size={16} />
          {t('sv.layout')}
          <IconChevron size={13} className={open ? '-rotate-90' : 'rotate-90'} />
        </button>

        {open && (
          <div
            data-testid="view-panel"
            role="group"
            aria-label={t('sv.layout')}
            className={`absolute ${alignLeft ? 'left-0' : 'right-0'} z-30 mt-2 max-h-[70vh] w-[min(24rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-slate-200 bg-white p-3 shadow-xl dark:border-slate-700 dark:bg-slate-900`}
          >
            {/* --- Sutunlar: gorunurluk + sira --- */}
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              {t('sv.columns')}
            </p>
            <ul className="space-y-1">
              {columnLayout.map((c, i) => (
                <li
                  key={c.key}
                  className="flex items-center gap-2 rounded-md px-1.5 py-1 hover:bg-slate-50 dark:hover:bg-slate-800/60"
                >
                  <label className="ui-check-hit">
                    <input
                      type="checkbox"
                      className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-brand-600 disabled:opacity-40 dark:border-slate-600"
                      checked={c.visible !== false}
                      disabled={lockedOf(c)}
                      aria-describedby={lockedOf(c) ? `${columnId}-locked-${i}` : undefined}
                      onChange={() => onColumnLayout(toggleColumn(columnLayout, c.key, catalog))}
                      aria-label={labelOf(c)}
                      data-testid={`view-col-${c.key}`}
                    />
                  </label>
                  <span className="flex-1 truncate text-sm text-slate-700 dark:text-slate-200">
                    {labelOf(c)}
                  </span>
                  {lockedOf(c) && (
                    <span id={`${columnId}-locked-${i}`} className="text-xs text-ui-text-2">
                      {t('ux262.c.locked')}
                    </span>
                  )}
                  <button
                    type="button"
                    className="btn-ghost !px-1.5 !py-0.5 disabled:opacity-30"
                    disabled={i === 0}
                    onClick={() => onColumnLayout(moveColumn(columnLayout, c.key, -1))}
                    title={t('sv.moveUp')}
                    aria-label={`${labelOf(c)} — ${t('sv.moveUp')}`}
                    data-testid={`view-col-up-${c.key}`}
                  >
                    <IconChevron size={13} className="-rotate-90" />
                  </button>
                  <button
                    type="button"
                    className="btn-ghost !px-1.5 !py-0.5 disabled:opacity-30"
                    disabled={i === columnLayout.length - 1}
                    onClick={() => onColumnLayout(moveColumn(columnLayout, c.key, 1))}
                    title={t('sv.moveDown')}
                    aria-label={`${labelOf(c)} — ${t('sv.moveDown')}`}
                    data-testid={`view-col-down-${c.key}`}
                  >
                    <IconChevron size={13} className="rotate-90" />
                  </button>
                </li>
              ))}
            </ul>

            {/* --- Satir duzeni: sayfa boyutu + siralama --- */}
            <p className="mb-1.5 mt-3 border-t border-slate-200 pt-2.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-700 dark:text-slate-400">
              {t('sv.rows')}
            </p>
            <div className="space-y-2">
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {t('sv.pageSize')}
                </span>
                <select
                  className="input !py-1.5 text-sm"
                  value={rowLayout.pageSize}
                  onChange={(e) => onRowLayout({ ...rowLayout, pageSize: Number(e.target.value) })}
                  data-testid="view-page-size"
                  aria-label={t('sv.pageSize')}
                >
                  {PAGE_SIZES.map((n) => (
                    <option key={n} value={n}>
                      {n === 0 ? t('sv.allRows') : n}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {t('sv.sortBy')}
                </span>
                <select
                  className="input !py-1.5 text-sm"
                  value={rowLayout.sortBy}
                  onChange={(e) => onRowLayout({ ...rowLayout, sortBy: e.target.value })}
                  data-testid="view-sort-by"
                  aria-label={t('sv.sortBy')}
                >
                  {sortOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {t('sv.sortDir')}
                </span>
                <select
                  className="input !py-1.5 text-sm"
                  value={rowLayout.sortDir}
                  onChange={(e) => onRowLayout({ ...rowLayout, sortDir: e.target.value })}
                  data-testid="view-sort-dir"
                  aria-label={t('sv.sortDir')}
                >
                  <option value="asc">{t('sv.asc')}</option>
                  <option value="desc">{t('sv.desc')}</option>
                </select>
              </label>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
//  Sayfalama cubugu — satir duzenindeki `pageSize` ile birlikte calisir.
//  pageSize=0 (tumu) secildiginde hic gosterilmez.
// ---------------------------------------------------------------------------
export function TablePager({ page, pageCount, pageSize, total, onPage }) {
  const { t } = useLang()
  if (!pageCount || pageCount <= 1 || !total || pageSize === 0) return null
  const first = (page - 1) * pageSize + 1
  const last = Math.min(page * pageSize, total)
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 text-sm text-slate-500 dark:text-slate-400"
      data-testid="table-pager"
    >
      <span>
        {t('sv.pageOf', { page, pageCount, total })}
        {first >= 1 && first <= last && ` · ${t('ux262.c.range', { first, last })}`}
      </span>
      <div className="flex items-center gap-1">
        <button
          type="button"
          className="btn-secondary !py-1 text-sm disabled:opacity-40"
          onClick={() => onPage(page - 1)}
          disabled={page <= 1}
          data-testid="pager-prev"
        >
          <IconChevron size={14} className="rotate-180" />
          {t('sv.prev')}
        </button>
        <button
          type="button"
          className="btn-secondary !py-1 text-sm disabled:opacity-40"
          onClick={() => onPage(page + 1)}
          disabled={page >= pageCount}
          data-testid="pager-next"
        >
          {t('sv.next')}
          <IconChevron size={14} />
        </button>
      </div>
    </div>
  )
}
