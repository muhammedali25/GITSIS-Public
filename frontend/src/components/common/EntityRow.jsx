import { actionTarget } from '../ui/actionContext.js'
// ============================================================================
//  EntityRow.jsx  —  EntityTable satiri (React.memo).
//
//  PERF: 5.000 satirda tek satir secmek ~4,4 sn surdu cunku her durum degisikligi
//  TUM satirlari yeniden cizdiriyordu. Satir artik ayri, bellekli bir bilesendir:
//    * `r0`            satir nesnesi (kimligi degismedikce yeniden cizilmez)
//    * `selected`, `rowActive`, `expanded` satir basina BOOLEAN
//    * `pend/saved/cellErr/fails/editKey/activeKey/tabKey` hucre duzenleme durumunun BU
//      satira ait dilimi (baska satirdaki duzenleme bu satiri cizdirmez)
//    * `c`             tablonun bu satir icin hesapladigi turetilmis degerler (duz veri;
//                      karsilastirma `looseEqual` ile degere gore yapilir)
//    * `sh`            tum satirlarca paylasilan, useMemo ile sabit tutulan yapilandirma
//    * `fn`            KARARLI islev sarmalayicilari: her biri cagri aninda tablonun en
//                      guncel prop'unu cagirir (eski kapanis sorunu yok)
//  Kayit sahibi sayfalarin inline islevleri bu yuzden satirlari bosuna cizdirmez.
// ============================================================================
import '../../styles/motion-lists.css'
import { Fragment, memo, useMemo } from 'react'
import {
  StatusBadge,
  TypeBadge,
  AttrBadge,
  VerificationBadge,
  TestVerificationBadge,
} from './Badge.jsx'
import {
  IconEdit,
  IconPlus,
  IconMove,
  IconTrash,
  IconLink,
  IconEye,
  IconLock,
  IconTarget,
  IconAlert,
  IconChevron,
  IconLoader,
  IconUnlink,
  IconMore,
  IconArrowDown,
  IconFlask,
} from './Icons.jsx'
import LinkExpandPanel from './LinkExpandPanel.jsx'
import Menu from '../ui/Menu.jsx'
import { IconButton } from '../ui/Button.jsx'
import { Badge } from '../ui/Badge.jsx'
import { PlannedMethodCell } from '../spec/PlannedMethodCell.jsx'
import CellEditor from './CellEditor.jsx'
import CellFailure from './CellFailure.jsx'
import { BADGE_GROUP_OF_COLUMN } from '../../utils/badgeGroups.js'
import ItemStatusBadge from '../approval/ItemStatusBadge.jsx'
import ExternalStatusCell from '../integrations/ExternalStatusCell.jsx'
import { needsReview, reviewReasonOf } from '../../utils/reviewState.js'
import { truncate, stripHtml, getDisplayLabel, personnelName } from '../../utils/format.js'
import { assigneeIdsOf } from '../../utils/assignees.js'
import { normalizeField } from '../../utils/valueLabels.js'
import { cellValueOf, overlayRow } from '../../utils/cellEdit.js'
import { looseEqual } from '../../utils/looseEqual.js'

export { looseEqual }

export const EMPTY = Object.freeze({})

export const dash = <span className="text-slate-300 dark:text-slate-600">—</span>
/**
 * Issue #123: "Üst Bağlar" / "Alt Bağlar" sutunlarinin hucresi — bagli
 * kayitlarin KODLARI, tiklanabilir rozetler olarak. Basliklar tooltip'te
 * durur (sutun genisligi satiri sismeden okunabilir kalsin diye); tam
 * liste satir genisletildiginde gorunur.
 */
function CodeList({ items, onOpen }) {
  if (!items || items.length === 0) return dash
  return (
    <div className="flex flex-wrap gap-1">
      {items.map((it) => (
        <button
          key={it.linkId}
          type="button"
          onClick={() => onOpen && onOpen(it)}
          disabled={!onOpen}
          data-testid="link-code"
          data-code={it.node.text_id}
          title={getDisplayLabel(it.node).text}
          className="rounded-md bg-brand-50 px-1.5 py-0.5 font-mono text-[11px] font-bold text-brand-700 transition-colors hover:bg-brand-100 disabled:cursor-default disabled:hover:bg-brand-50 dark:bg-brand-950/40 dark:text-brand-300 dark:hover:bg-brand-900/50"
        >
          {it.node.text_id}
        </button>
      ))}
    </div>
  )
}

function TraceMissing({ label, testId }) {
  return (
    <span
      data-testid={testId}
      className="inline-flex items-center rounded border border-dashed border-ui-line px-1.5 py-0.5 text-[11px] font-semibold leading-none text-ui-text-3"
    >
      {label}
    </span>
  )
}

function TraceCount({ count, missing, icon, label, missingLabel, testId }) {
  if (missing)
    return (
      <span data-testid={`${testId}-missing`} title={missingLabel}>
        <TraceMissing label={`0`} testId={testId} />
        <span className="sr-only">{missingLabel}</span>
      </span>
    )
  return (
    <span
      data-testid={testId}
      title={`${label}: ${count}`}
      className={`inline-flex items-center gap-1 text-xs font-semibold tabular-nums ${count ? 'text-ui-text-2' : 'text-ui-text-3'}`}
    >
      <span aria-hidden="true" className="opacity-70">
        {icon}
      </span>
      {count}
      <span className="sr-only">{label}</span>
    </span>
  )
}

// Hucre hizalamalari sutuna gore sabittir (baslik ve hucre ayni olmali).
export const ALIGN = {
  links: 'text-center',
  approval: 'text-center',
  actions: 'text-right',
}

// UI-13 (1366 px): tablo alandan genis oldugunda ISLEMLER sutunu yatay kaydirmanin
// disinda kalmasin diye sagda yapisik tutulur; baslik/tanim sutunu 147 px'e ezilmesin.
export const STICKY = {
  actions:
    'sticky right-0 z-[1] bg-white shadow-[-6px_0_6px_-6px_rgba(0,0,0,0.15)] dark:bg-slate-900',
}
export const MIN_W = { title: 'min-w-[14rem]' }
export const MIN_W_DENSE = { title: 'min-w-[9rem]' }
export const stickyHead = {
  actions:
    'sticky right-0 z-[1] bg-slate-50 shadow-[-6px_0_6px_-6px_rgba(0,0,0,0.15)] dark:bg-slate-800',
}

function rowPropsEqual(p, n) {
  for (const k of Object.keys(n)) {
    if (k === 'c') {
      if (!looseEqual(p.c, n.c)) return false
    } else if (!Object.is(p[k], n[k])) return false
  }
  return true
}

function EntityRowImpl({
  r0,
  pend,
  rowIndex,
  selected,
  rowActive,
  expanded,
  tabKey,
  activeKey,
  editKey,
  editSeed,
  fillCount,
  saved,
  cellErr,
  fails,
  c,
  sh,
  fn,
}) {
  const {
    t,
    has,
    dense,
    twoLine,
    pad,
    rowHeight,
    treeMode,
    showDescription,
    titleKey,
    testMode,
    actionsMenu,
    shortenCodes,
    codePrefix,
    personnel,
    compList,
    attrDefOf,
    renderKeys,
    gridOn,
    fieldOf,
    optionsOf,
    labelOf,
    cellEntityType,
    projectId,
    expandEnabled,
    expandShowsChildren,
    stickyCode,
    leftExpand,
    leftSelect,
    leftCode,
    stickyBg,
    selectable,
  } = sh
  const L = (name) => (has[name] ? fn[name] : undefined)
  const onToggleExpand = L('onToggleExpand')
  const onOpenSuspect = L('onOpenSuspect')
  const onOpenLinked = L('onOpenLinked')
  const onCopyLink = L('onCopyLink')
  const onImpact = L('onImpact')
  const onAddChild = L('onAddChild')
  const onMove = L('onMove')
  const onDuplicate = L('onDuplicate')
  const onView = L('onView')
  const onEdit = L('onEdit')
  const onDelete = L('onDelete')
  const onManageLinks = L('onManageLinks')
  const onRowActivate = L('onRowActivate')
  const roGrid = gridOn ? { role: 'gridcell', 'aria-readonly': true } : {}

  // Iyimser gorunum: kaydi suren hucrenin yeni degeri hemen gorunur (hata olursa geri doner).
  const r = useMemo(() => {
    if (!gridOn || pend === EMPTY) return r0
    let out = r0
    for (const k of renderKeys) {
      const f = fieldOf(k)
      if (f && k in pend) out = overlayRow(out, f, pend[k])
    }
    return out
  }, [gridOn, pend, r0, renderKeys, fieldOf])

  const locked = Boolean(r.locked)
  const { text: displayTitle, isFallback: titleIsFallback } = getDisplayLabel({
    ...r,
    title: r[titleKey],
  })
  const ctx = {
    ...c,
    locked,
    displayTitle,
    titleIsFallback,
    needsReview: needsReview(r),
    reviewReason: reviewReasonOf(r, t),
  }
  const suspectCount = c.suspectCount
  const linkSummary = c.linkSummary
  const shortCode = (code) =>
    codePrefix && code?.startsWith(codePrefix) ? code.slice(codePrefix.length) : code

  const renderCell = (key, r, ctx) => {
    // Düzenle, Sil ve Taşı'nın kapalı olma nedeni: onaylı madde ya da maddenin dokümanı.
    const closed = ctx.locked ? t('tbl.lockedAction') : ctx.editBlock
    const moveClosed = ctx.locked ? t('tbl.lockedAction') : ctx.moveBlock
    const needsBadge = ctx.needsReview ? (
      <Badge
        tone="warn"
        glyph="!"
        title={ctx.reviewReason}
        data-testid="needs-review-badge"
        className="shrink-0"
      >
        {t('review.badge')}
      </Badge>
    ) : null
    // Aşama 2: açık tartışma sayısı çipi (satır başına istek yok: sayılar toplu okunur).
    const nThreads = ctx.nThreads
    const threadBadge = nThreads ? (
      <Badge
        tone="info"
        glyph="●"
        title={t('review.thread.rowChip', { n: nThreads })}
        data-testid="thread-count-badge"
        className="shrink-0"
      >
        <span aria-hidden="true">{nThreads}</span>
        <span className="sr-only">{t('review.thread.rowChip', { n: nThreads })}</span>
      </Badge>
    ) : null
    const reviewBadge =
      needsBadge || threadBadge ? (
        <>
          {needsBadge}
          {threadBadge}
        </>
      ) : null
    switch (key) {
      case 'code':
        return (
          <div
            className="flex items-center gap-1.5"
            style={treeMode ? { paddingLeft: (r._depth || 0) * 18 } : undefined}
          >
            {treeMode &&
              (r._hasChildren ? (
                <button
                  onClick={() => onToggleExpand && onToggleExpand(r)}
                  aria-label={r._expanded ? t('tree.collapse') : t('tree.expand')}
                  aria-expanded={Boolean(r._expanded)}
                  className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700"
                >
                  {r._loading ? (
                    <IconLoader size={13} className="animate-spin" />
                  ) : (
                    <IconChevron size={13} className={r._expanded ? 'rotate-90' : ''} />
                  )}
                </button>
              ) : (
                <span className="w-6" aria-hidden="true" />
              ))}
            {onRowActivate ? (
              <button
                type="button"
                onClick={() => onRowActivate(r)}
                data-testid="row-open"
                aria-label={`${t('tbl.view')}: ${r.text_id || ''}`}
                aria-pressed={rowActive}
                title={shortenCodes ? r.text_id : undefined}
                className="ui-focus rounded font-mono text-xs font-bold text-brand-700 hover:underline dark:text-brand-300"
              >
                {shortenCodes ? shortCode(r.text_id) : r.text_id}
              </button>
            ) : (
              <span className="font-mono text-xs font-bold text-brand-600 dark:text-brand-400">
                {r.text_id}
              </span>
            )}
            {ctx.locked && (
              <IconLock
                size={13}
                className="text-emerald-600 dark:text-emerald-400"
                title={t('tbl.locked')}
              />
            )}
            {ctx.suspectCount > 0 &&
              (onOpenSuspect ? (
                <button
                  onClick={() => onOpenSuspect(r)}
                  className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-800 transition-colors hover:bg-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-900/50"
                  title={t('tbl.suspectTitle', { n: ctx.suspectCount })}
                  aria-label={t('tbl.suspectTitle', { n: ctx.suspectCount })}
                >
                  <IconAlert size={12} />
                  {ctx.suspectCount}
                </button>
              ) : (
                <span
                  className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
                  title={t('tbl.suspectTitle', { n: ctx.suspectCount })}
                  aria-label={t('tbl.suspectTitle', { n: ctx.suspectCount })}
                >
                  <IconAlert size={12} />
                  {ctx.suspectCount}
                </span>
              ))}
            {/* Issue #123: bagsiz (yetim) kayit ayirt edilebilir olmali.
                "Alt bag beklenen ama alt bagi olmayan" kayit da isaretlenir;
                hicbir bagi olmayan kayitta daha guclu olan YETIM rozeti
                gosterilir (iki rozet ust uste yigilmaz). */}
            {ctx.linkSummary &&
              (ctx.linkSummary.orphan ? (
                <span
                  data-testid="orphan-badge"
                  className="inline-flex items-center gap-0.5 rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rose-700 dark:bg-rose-950/50 dark:text-rose-300"
                  title={t('links.orphanTitle')}
                >
                  <IconUnlink size={11} />
                  {t('links.orphan')}
                </span>
              ) : (
                ctx.linkSummary.missingChildren && (
                  <span
                    data-testid="missing-children-badge"
                    className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
                    title={t('links.missingChildTitle')}
                  >
                    <IconUnlink size={11} />
                    {t('links.missingChild')}
                  </span>
                )
              ))}
          </div>
        )
      case 'title':
        if (dense)
          return (
            <div className="min-w-0 max-w-[40rem]">
              <div className="flex min-w-0 items-center gap-2">
                <div
                  title={ctx.displayTitle}
                  className={`${twoLine ? 'line-clamp-1' : 'truncate'} min-w-0 text-[13px] ${ctx.titleIsFallback ? 'font-medium' : 'font-semibold'} text-slate-800 dark:text-slate-100`}
                >
                  {ctx.displayTitle}
                </div>
                {reviewBadge}
              </div>
              {twoLine && showDescription && r.description != null && !ctx.titleIsFallback && (
                <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                  {truncate(stripHtml(r.description), 110)}
                </div>
              )}
            </div>
          )
        return ctx.titleIsFallback ? (
          <div className="max-w-xl [overflow-wrap:anywhere] font-medium text-slate-800 dark:text-slate-100">
            {ctx.displayTitle}
            {reviewBadge && <span className="ml-2 align-middle">{reviewBadge}</span>}
          </div>
        ) : (
          <>
            <div className="max-w-xl [overflow-wrap:anywhere] font-semibold text-slate-800 dark:text-slate-100">
              {ctx.displayTitle}
              {reviewBadge && <span className="ml-2 align-middle">{reviewBadge}</span>}
            </div>
            {showDescription && r.description != null && (
              <div className="mt-0.5 max-w-md [overflow-wrap:anywhere] text-xs text-slate-500 dark:text-slate-400">
                {truncate(stripHtml(r.description), 110)}
              </div>
            )}
          </>
        )
      case 'type':
        return <TypeBadge value={r.type} />
      case 'field':
        return r.field ? (
          <span
            title={normalizeField(r.field)}
            className={`rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-700 dark:text-slate-300 ${dense ? 'inline-block max-w-[9rem] truncate whitespace-nowrap align-middle' : ''}`}
          >
            {normalizeField(r.field)}
          </span>
        ) : (
          dash
        )
      case 'status':
        // Issue #105 (dogrulama durumu): `verificationFor` verildiyse dort
        // ayri durum + sayac rozeti gosterilir; yoksa eski "Dogrulanamaz"
        // ayrimina (verifiedFor) duser.
        if (testMode) return <TestVerificationBadge tc={r} t={t} />
        if (has.verificationFor) return <VerificationBadge info={ctx.verification} t={t} />
        return has.verifiedFor && !ctx.verified ? (
          <span
            className="inline-flex items-center whitespace-nowrap rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-500 ring-1 ring-inset ring-slate-300 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-700"
            title={t('tbl.unverifiableHint')}
          >
            {t('tbl.unverifiable')}
          </span>
        ) : r.status ? (
          <StatusBadge value={r.status} />
        ) : (
          dash
        )
      case 'workflowState':
        // Tek durum sütunu: yaşam döngüsü, onay ve onay kilidi birlikte.
        return (
          <div className="flex items-center gap-2">
            <ItemStatusBadge
              workflow={ctx.workflow}
              approvalStatus={r.approvalStatus}
              locked={r.locked}
              votes={ctx.info.votes}
              empty={dash}
            />
          </div>
        )
      case 'externalStatus':
        return ctx.external ? <ExternalStatusCell cell={ctx.external} /> : dash
      case 'links':
        return (
          <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-slate-100 px-1.5 text-xs font-bold tabular-nums text-slate-600 dark:bg-slate-700 dark:text-slate-300">
            {ctx.linkCount}
          </span>
        )
      /* --- Issue #123: "Üst Bağlar" / "Alt Bağlar" ayri sutun olarak.
             Varsayilan olarak KAPALIDIR; Gorunum yapilandirmasindan acilir
             (satir genisletmenin alternatifi). --- */
      case 'plannedMethod':
        return r.plannedVerificationMethod ? (
          <PlannedMethodCell method={r.plannedVerificationMethod} />
        ) : (
          dash
        )
      case 'verificationMethod':
        return r.verificationMethod ? t(`tv.method.${r.verificationMethod}`) : dash
      case 'assignees': {
        const names = assigneeIdsOf(r).map((id) => {
          const p = (personnel || []).find((x) => x.id === id)
          return p ? personnelName(p) : ''
        })
        const shown = names.filter(Boolean).join(', ')
        return shown ? (
          <span title={shown} className="block max-w-[11rem] truncate text-[13px] text-ui-text-2">
            {shown}
          </span>
        ) : (
          dash
        )
      }
      case 'component': {
        const c = r.componentId ? (compList || []).find((x) => x.id === r.componentId) : null
        return c ? (
          <span title={c.name} className="block max-w-[11rem] truncate text-[13px] text-ui-text-2">
            {c.name}
          </span>
        ) : (
          dash
        )
      }
      case 'document': {
        const pl = ctx.placement
        return pl ? (
          <span
            data-testid="doc-placement"
            title={pl.title}
            className="whitespace-nowrap font-mono text-xs text-ui-text-2"
          >
            {pl.code}
            {pl.sectionNumber ? ` · ${pl.sectionNumber}` : ''}
          </span>
        ) : (
          dash
        )
      }
      case 'linksUp':
        return <CodeList items={ctx.linkSummary?.parents} onOpen={onOpenLinked} />
      case 'linksDown':
        return (
          <CodeList
            items={[...(ctx.linkSummary?.children || []), ...(ctx.linkSummary?.tests || [])]}
            onOpen={onOpenLinked}
          />
        )
      /* --- Onay Durumu --- */
      case 'approvalStatus':
        return (
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold ${
                ctx.info.approved
                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                  : 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
              }`}
            >
              {testMode
                ? t(ctx.info.approved ? 'tv.def.approved' : 'tv.def.pending')
                : ctx.info.approved
                  ? t('tbl.approved')
                  : t('tbl.pending')}
            </span>
          </div>
        )
      /* --- Iz sutunlari (yeni kabuk): eksik = kirmizi + "!" + metin --- */
      case 'traceUp': {
        const ts = ctx.trace
        if (!ts) return dash
        if (ts.up.count === 0)
          return ts.up.missing ? (
            <TraceMissing label={t('shell.trace.missing')} testId="trace-up-missing" />
          ) : (
            dash
          )
        const shown = ts.up.items.slice(0, 2)
        return (
          <div className="flex items-center gap-1 whitespace-nowrap" data-testid="trace-up">
            {shown.map((it) => (
              <button
                key={it.linkId}
                type="button"
                onClick={() => onOpenLinked && onOpenLinked(it)}
                disabled={!onOpenLinked}
                data-testid="trace-up-chip"
                title={`${it.node.text_id} — ${getDisplayLabel(it.node).text}`}
                className="ui-focus whitespace-nowrap rounded bg-ui-accent-soft px-1.5 py-0.5 font-mono text-[11px] font-bold leading-none text-ui-accent-soft-fg hover:underline disabled:cursor-default"
              >
                {shortCode(it.node.text_id)}
              </button>
            ))}
            {ts.up.count > shown.length && (
              <span className="text-[11px] font-semibold tabular-nums text-ui-text-3">
                +{ts.up.count - shown.length}
              </span>
            )}
          </div>
        )
      }
      case 'traceDown': {
        const ts = ctx.trace
        if (!ts) return dash
        return (
          <TraceCount
            count={ts.down.count}
            missing={ts.down.missing}
            icon={<IconArrowDown size={11} />}
            label={t('shell.trace.down')}
            missingLabel={t('spec.trace.noChildren')}
            testId="trace-down"
          />
        )
      }
      case 'traceTests': {
        const ts = ctx.trace
        if (!ts) return dash
        return (
          <TraceCount
            count={ts.tests.count}
            missing={ts.tests.missing}
            icon={<IconFlask size={11} />}
            label={t('shell.trace.tests')}
            missingLabel={t('shell.trace.noTest')}
            testId="trace-tests"
          />
        )
      }
      case 'actions':
        if (actionsMenu) {
          const items = []
          if (onView) items.push({ key: 'view', label: t('tbl.view'), onSelect: () => onView(r) })
          if (ctx.canEdit && onEdit)
            items.push({
              key: 'edit',
              label: t('tbl.edit'),
              disabled: Boolean(closed),
              reason: closed || undefined,
              onSelect: () => onEdit(r),
            })
          if (onCopyLink)
            items.push({
              key: 'copy',
              glyph: 'copyLink',
              label: t('tbl.copyLink'),
              onSelect: () => onCopyLink(r),
            })
          if (onImpact)
            items.push({ key: 'impact', label: t('tbl.impact'), onSelect: () => onImpact(r) })
          if (ctx.canLinks && onManageLinks)
            items.push({
              key: 'links',
              label: t('tbl.manageLinks'),
              onSelect: () => onManageLinks(r),
            })
          // 2b-2: "İlgili madde oluştur" varsa alt gereksinim eylemi oraya taşınır (tek giriş).
          if (!has.relatedActions && onAddChild && ctx.canAddChild)
            items.push({ key: 'child', label: t('tree.addChild'), onSelect: () => onAddChild(r) })
          if (onMove && ctx.canMove)
            items.push({
              key: 'move',
              label: t('tree.move'),
              disabled: Boolean(moveClosed),
              reason: moveClosed || undefined,
              onSelect: () => onMove(r),
            })
          if (onDuplicate && ctx.canDuplicate)
            items.push({
              key: 'duplicate',
              label: t('tbl2.dup.btn'),
              separatorBefore: true,
              testId: `row-duplicate-${r.id}`,
              onSelect: () => onDuplicate(r),
            })
          if (has.relatedActions)
            fn.relatedActions(r).forEach((a, i) =>
              items.push({
                key: `related-${a.key}`,
                label: `${t('tbl2.rel.group')} › ${a.label}`,
                disabled: a.disabled,
                separatorBefore: i === 0 && !onDuplicate,
                testId: `row-related-${a.key}-${r.id}`,
                onSelect: () =>
                  fn
                    .relatedActions(r)
                    .find((x) => x.key === a.key)
                    ?.onSelect?.(),
              }),
            )
          if (ctx.canDelete && onDelete)
            items.push({
              key: 'delete',
              label: ctx.locked ? t('tbl.lockedAction') : t('tbl.delete'),
              danger: true,
              disabled: Boolean(closed),
              reason: ctx.locked ? undefined : closed || undefined,
              separatorBefore: true,
              testId: `row-delete-${r.id}`,
              onSelect: () => onDelete(r),
            })
          return (
            <div className="ml-row-actions flex items-center justify-end gap-0.5">
              {onView && (
                <IconButton
                  label={t('tbl.view')}
                  size="sm"
                  onClick={() => onView(r)}
                  data-testid={`row-view-${r.id}`}
                >
                  <IconEye size={15} />
                </IconButton>
              )}
              {ctx.canEdit && onEdit && (
                <IconButton
                  label={closed || t('tbl.edit')}
                  size="sm"
                  disabled={Boolean(closed)}
                  onClick={() => onEdit(r)}
                  data-testid={`row-edit-${r.id}`}
                >
                  <IconEdit size={15} />
                </IconButton>
              )}
              {ctx.canLinks && onManageLinks && (
                <IconButton label={t('tbl.manageLinks')} size="sm" onClick={() => onManageLinks(r)}>
                  <IconLink size={15} />
                </IconButton>
              )}
              {items.length > 0 && (
                <Menu
                  label={`${t('shell.moreActions')}: ${r.text_id || ''}`}
                  context
                  items={items}
                  buttonProps={{ 'data-context-button': '', 'data-testid': `row-more-${r.id}` }}
                  buttonClassName="!h-[26px] !w-[26px]"
                  trigger={<IconMore size={15} />}
                />
              )}
            </div>
          )
        }
        return (
          <div className="flex items-center justify-end gap-1">
            {onView && (
              <button
                onClick={() => onView(r)}
                data-icon-only=""
                className="btn-ghost !px-2 !py-1.5 text-slate-500 hover:text-slate-800 dark:hover:text-slate-100"
                title={t('tbl.view')}
                aria-label={t('tbl.view')}
              >
                <IconEye size={16} />
              </button>
            )}
            {onCopyLink && (
              <button
                onClick={() => onCopyLink(r)}
                data-icon-only=""
                className="btn-ghost !px-2 !py-1.5 text-slate-500 hover:text-slate-800 dark:hover:text-slate-100"
                title={t('tbl.copyLink')}
                aria-label={t('tbl.copyLink')}
              >
                <IconLink size={14} />
              </button>
            )}
            {ctx.canLinks && onManageLinks && (
              <button
                onClick={() => onManageLinks(r)}
                data-icon-only=""
                className="btn-ghost !px-2 !py-1.5 text-brand-600 dark:text-brand-400"
                title={t('tbl.manageLinks')}
                aria-label={t('tbl.manageLinks')}
              >
                <IconLink size={16} />
              </button>
            )}
            {onImpact && (
              <button
                onClick={() => onImpact(r)}
                data-icon-only=""
                className="btn-ghost !px-2 !py-1.5 text-violet-600 dark:text-violet-400"
                title={t('tbl.impact')}
                aria-label={t('tbl.impact')}
              >
                <IconTarget size={16} />
              </button>
            )}
            {onAddChild && ctx.canAddChild && (
              <button
                onClick={() => onAddChild(r)}
                data-icon-only=""
                className="btn-ghost !px-2 !py-1.5 text-emerald-600 dark:text-emerald-400"
                title={t('tree.addChild')}
                aria-label={`${t('tree.addChild')}: ${r.text_id || ''}`}
                data-testid={`row-add-child-${r.id}`}
              >
                <IconPlus size={16} />
              </button>
            )}
            {onMove && ctx.canMove && (
              <button
                onClick={() => !moveClosed && onMove(r)}
                disabled={Boolean(moveClosed)}
                data-icon-only=""
                className="btn-ghost !px-2 !py-1.5 text-slate-500 disabled:cursor-not-allowed disabled:opacity-40 hover:text-slate-800 dark:hover:text-slate-100"
                title={moveClosed || t('tree.move')}
                aria-label={`${moveClosed || t('tree.move')}: ${r.text_id || ''}`}
                data-testid={`row-move-${r.id}`}
              >
                <IconMove size={16} />
              </button>
            )}
            {ctx.canEdit && onEdit && (
              <button
                onClick={() => !closed && onEdit(r)}
                disabled={Boolean(closed)}
                data-icon-only=""
                className="btn-ghost !px-2 !py-1.5 disabled:cursor-not-allowed disabled:opacity-40"
                title={closed || t('tbl.edit')}
                aria-label={closed || t('tbl.edit')}
                data-testid={`row-edit-${r.id}`}
              >
                <IconEdit size={16} />
              </button>
            )}
            {ctx.canDelete && onDelete && (
              <button
                onClick={() => !closed && onDelete(r)}
                disabled={Boolean(closed)}
                data-icon-only=""
                className="btn-ghost !px-2 !py-1.5 text-rose-500 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-rose-950/40"
                title={closed || t('tbl.delete')}
                aria-label={closed || t('tbl.delete')}
                data-testid={`row-delete-${r.id}`}
              >
                <IconTrash size={16} />
              </button>
            )}
          </div>
        )
      default: {
        // Modular oznitelik sutunu ('attr:<key>').
        const def = attrDefOf(key)
        if (!def) return null
        const value = (r.attributes || {})[def.key]
        return value != null && value !== '' ? <AttrBadge def={def} value={value} /> : dash
      }
    }
  }

  return (
    <Fragment key={r.id}>
      <tr
        draggable={treeMode && has.rowDraggable ? ctx.draggable : undefined}
        onDragStart={treeMode ? () => has.onRowDragStart && fn.onRowDragStart(r) : undefined}
        onDragEnd={treeMode ? () => has.onRowDragEnd && fn.onRowDragEnd() : undefined}
        onDragOver={
          treeMode
            ? (e) => {
                // preventDefault YALNIZCA gecerli hedefte cagrilir;
                // aksi halde tarayici birakmaya izin vermez.
                if (has.rowDropAllowed && fn.rowDropAllowed(r)) e.preventDefault()
              }
            : undefined
        }
        onDrop={
          treeMode
            ? (e) => {
                e.preventDefault()
                if (has.rowDropAllowed && fn.rowDropAllowed(r)) has.onRowDrop && fn.onRowDrop(r)
              }
            : undefined
        }
        {...(gridOn ? { role: 'row' } : {})}
        data-row-id={r.id}
        {...actionTarget}
        aria-rowindex={rowIndex || undefined}
        data-active={rowActive ? 'true' : undefined}
        data-selected={selected ? 'true' : undefined}
        style={rowHeight ? { height: rowHeight } : undefined}
        onClick={
          has.onRowActivate
            ? (e) => {
                if (e.target.closest('button,a,input,select,textarea,[role="menu"],label')) return
                // Sahip kararı (24.11.2026): satırın herhangi bir hücresine tek tık yan paneli açar;
                // düzenlenebilir hücre de odaklanır. Hücrede düzenleme çift tık / F2 / Enter iledir.
                fn.onRowActivate(r)
              }
            : undefined
        }
        className={`group transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40 ${has.onRowActivate ? 'cursor-pointer' : ''} ${rowActive ? '!bg-ui-accent-soft' : ''} ${selected ? 'bg-brand-50/60 dark:bg-brand-950/20' : ''} ${locked ? 'bg-emerald-50/40 dark:bg-emerald-950/10' : ''} ${suspectCount > 0 ? 'bg-amber-50/50 dark:bg-amber-950/10' : ''} ${treeMode && has.rowDraggable && ctx.draggable ? 'cursor-grab' : ''}`}
      >
        {expandEnabled && (
          <td
            {...roGrid}
            style={stickyCode ? { left: leftExpand } : undefined}
            className={`px-1 ${dense ? 'align-middle' : 'py-3 align-top'} ${stickyCode ? `sticky z-[1] ${stickyBg}` : ''}`}
          >
            <button
              type="button"
              onClick={() => fn.toggleExpanded(r.id)}
              aria-expanded={expanded}
              aria-label={expanded ? t('links.collapse') : t('links.expand')}
              title={expanded ? t('links.collapse') : t('links.expand')}
              data-testid="row-expand-toggle"
              className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700"
            >
              <IconChevron size={14} className={expanded ? 'rotate-90' : ''} />
            </button>
          </td>
        )}
        {selectable && (
          <td
            {...roGrid}
            style={stickyCode ? { left: leftSelect } : undefined}
            className={`w-10 px-2 ${dense ? 'align-middle' : 'py-3 align-top'} ${stickyCode ? `sticky z-[1] ${stickyBg}` : ''}`}
          >
            <label className="ui-check-hit">
              <input
                type="checkbox"
                className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-brand-600 dark:border-slate-600 disabled:opacity-40"
                checked={selected}
                aria-label={t('bulk.selectRow', { code: r.text_id || r.id })}
                disabled={locked && !c.lockedSelectable}
                onClick={(e) => fn.noteShift(e.shiftKey)}
                onChange={() => has.onToggleRow && fn.onToggleRow(r.id)}
              />
            </label>
          </td>
        )}
        {treeMode && (
          <td {...roGrid} className="whitespace-nowrap px-4 py-3 align-top">
            <span className="font-mono text-xs font-semibold text-slate-500 dark:text-slate-400">
              {r._outline}
            </span>
          </td>
        )}
        {renderKeys.map((key) => {
          // Kod hucresi tek satirda kalir; supheli satirlarda sol
          // kenar serittir. Baslik hucresi fallback etiketinde
          // dikeyde ortalanir (tek satirlik icerik).
          const extra =
            key === 'code'
              ? `whitespace-nowrap ${suspectCount > 0 ? 'border-l-4 border-l-amber-400' : ''}`
              : ''
          const valign =
            dense || (key === 'title' && titleIsFallback) ? 'align-middle' : 'align-top'
          const codeSticky = stickyCode && key === 'code' ? `sticky z-[1] ${stickyBg}` : ''
          // --- 2b-2: izgara hucresi ---
          const f = fieldOf(key)
          const editable = Boolean(f) && c.editableSig.includes(`|${key}|`)
          const editingHere = editKey === key
          const isActive = activeKey === key
          const failure = fails?.[key] || null // başarısız kaydın yazılan değeri; vazgeçilene dek hücrede kalır
          const failedHere = Boolean(failure)
          const gridProps = gridOn
            ? {
                role: 'gridcell',
                'aria-readonly': !editable,
                'data-cell-key': key,
                'data-editable': editable ? 'true' : undefined,
                // Pasif hücre: neden ipucunda (onaylı-kilitli, başkası düzenliyor, yaşam döngüsü, izin).
                ...(f && !editable && c.editNote ? { title: c.editNote } : {}),
                ...(failedHere ? { 'aria-invalid': 'true' } : {}),
                tabIndex: isActive || tabKey === key ? 0 : -1,
                onKeyDown: (e) => fn.onCellKeyDown(e, r0, key, editable),
                onFocus: (e) => {
                  if (e.target === e.currentTarget) fn.setActiveCell(r0.id, key)
                },
                onDoubleClick: f ? () => fn.beginEdit(r0, key) : undefined,
                onClick: (e) => {
                  if (e.target.closest('button,a,input,select,textarea,label')) return
                  // Tek tık yalnız odaklar (ikinci tık artık düzenlemeyi açmaz; bkz. satır onClick).
                  if (e.currentTarget !== document.activeElement)
                    e.currentTarget.focus({ preventScroll: true })
                },
              }
            : {}
          return (
            <td
              key={key}
              {...gridProps}
              data-badge-group={BADGE_GROUP_OF_COLUMN[key] || undefined}
              style={stickyCode && key === 'code' ? { left: leftCode } : undefined}
              className={`${pad} ${ALIGN[key] || ''} ${(dense ? MIN_W_DENSE : MIN_W)[key] || ''} ${dense && key === 'actions' ? '' : STICKY[key] || ''} ${valign} ${extra} ${codeSticky} ${dense && key === 'actions' ? `sticky right-0 z-[1] ${stickyBg}` : ''} ${gridOn ? 'outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ui-accent' : ''} ${editable ? 'cursor-cell hover:bg-ui-accent-soft/40' : ''} ${gridOn && f && !editable ? 'cursor-not-allowed' : ''} ${gridOn && key === 'title' ? 'relative' : ''} ${key in pend && !failedHere ? 'bg-ui-accent-soft/60' : ''} ${failedHere ? 'bg-ui-err-bg/40 ring-2 ring-inset ring-ui-err' : ''}`}
            >
              {editingHere && f ? (
                <CellEditor
                  field={f}
                  initial={editSeed != null ? editSeed : cellValueOf(r, f)}
                  seeded={editSeed != null}
                  options={optionsOf(f)}
                  label={`${labelOf(key)}: ${r.text_id || ''}`}
                  onChange={(raw) => {
                    fn.setDraft(raw)
                  }}
                />
              ) : (
                renderCell(key, r, ctx)
              )}
              {gridOn && saved[key] && (
                <span
                  data-testid="cell-saved"
                  className="ml-1 text-[11px] font-bold text-ui-ok"
                  title={t('tbl2.cell.saved')}
                >
                  <span aria-hidden="true">✓</span>
                  <span className="sr-only">{t('tbl2.cell.saved')}</span>
                </span>
              )}
              {gridOn && !editingHere && f && key === 'title' && editable && (
                <button
                  type="button"
                  data-testid="cell-desc-open"
                  tabIndex={-1}
                  aria-label={t('cell.desc.open')}
                  title={`${t('cell.desc.open')} (Shift+F2)`}
                  onClick={(e) => fn.beginDescription(r0, e.currentTarget.closest('td'))}
                  className="ui-focus absolute right-1 top-1 rounded bg-ui-surface px-1 text-[11px] font-semibold text-ui-text-3 opacity-0 shadow-e1 hover:bg-ui-surface-3 focus:opacity-100 group-hover:opacity-100"
                >
                  <span aria-hidden="true">✎</span> {t('cell.desc.short')}
                </button>
              )}
              {gridOn && isActive && editable && !editingHere && fillCount > 0 && (
                <button
                  type="button"
                  data-testid="cell-fill"
                  onClick={() => fn.fillDown(r0, key)}
                  title={`${t('cell.fill.title', { n: fillCount })} (Ctrl+D)`}
                  className="ui-focus mt-0.5 block rounded border border-ui-accent px-1.5 text-[11px] font-semibold text-ui-accent-soft-fg hover:bg-ui-accent-soft"
                >
                  <span aria-hidden="true">⤓</span> {t('cell.fill.label', { n: fillCount })}
                </button>
              )}
              {gridOn && failure && (
                <CellFailure
                  err={{ ...failure.fail, text: failure.text }}
                  row={r0}
                  projectId={projectId}
                  entityType={cellEntityType}
                  onRetry={(extra) => fn.retryCell(r0.id, key, extra)}
                  onDismiss={() => fn.dismissCell(r0.id, key)}
                />
              )}
              {gridOn && !failure && cellErr?.key === key && (
                <div
                  role="alert"
                  data-testid="cell-error"
                  className="mt-0.5 text-[11px] font-semibold text-ui-err"
                >
                  <span aria-hidden="true">✖ </span>
                  {cellErr.text}
                </div>
              )}
            </td>
          )
        })}
      </tr>
      {expanded && (
        <tr data-testid="link-expand-row" className="bg-slate-50/60 dark:bg-slate-900/40">
          <td colSpan={renderKeys.length + 1 + (selectable ? 1 : 0)} className="px-4 pb-4 pt-0">
            <div className="ml-expand">
              <div>
                <LinkExpandPanel
                  summary={linkSummary}
                  onOpen={onOpenLinked}
                  t={t}
                  showChildren={expandShowsChildren}
                />
              </div>
            </div>
          </td>
        </tr>
      )}
    </Fragment>
  )
}

export const EntityRow = memo(EntityRowImpl, rowPropsEqual)
