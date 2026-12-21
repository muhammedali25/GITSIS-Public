// ============================================================================
//  ProductTreeNode.jsx — Ürün ağacı tuvalindeki tek kart (yalnız görünüm; olaylar tuvalde).
//  Yapı: .pt-node (konum: transform, tuval/treeMotion yazar) > .pt-shell (kaldırma, aralanma)
//  > .pt-card (role=treeitem) + seçim halkası + hedef halkası + denetimler.
//  Denetimler ("⋯", "+", aç/kapa) HEP çizilidir; yalnız saydamlıkları değişir (yer ayrılmıştır,
//  üstüne gelince hiçbir şey kaymaz). Klavye odağı kartta (gezici tabIndex); denetimler
//  tabIndex=-1 (klavyede aynı işler kısayollarla ve "⋯" menüsü Shift+F10 ile).
// ============================================================================
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  IconChevron,
  IconDoc,
  IconLink,
  IconMore,
  IconPlus,
} from '../../components/common/Icons.jsx'
import { CARD_H, NODE_W } from './treeLayout.js'
import { motionAllowed, restTransform } from './treeMotion.js'

export const MAX_CHIPS = 3
const STATUS_DOT = {
  draft: 'bg-ui-text-3',
  in_review: 'bg-ui-warn',
  approved: 'bg-ui-ok',
  obsolete: 'bg-ui-err',
}
/** Belge durumu anahtarı: 'In review' / 'in_review' -> 'in_review'. */
export const statusKey = (s) =>
  String(s || 'draft')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
/** Seviye rengi (1..6, döner). */
export const levelTone = (depth) => ((Math.max(1, depth) - 1) % 6) + 1

function ProductTreeNode({
  nodeKey,
  id,
  item,
  pos,
  depth,
  levelLabel,
  docs,
  docCount,
  reqCount,
  kidCount,
  groupedCount = 0,
  hiddenCount,
  open,
  selected,
  focused,
  dim,
  hitNonce,
  invalid,
  placeholder,
  ghost = false,
  pending,
  canEdit,
  menuOpen,
  renaming,
  docHref,
  posInSet,
  setSize,
  t,
  registerNode,
  onRenameDone,
}) {
  const flashRef = useRef(null)
  const groupRef = useRef(null)
  const prevGrouped = useRef(groupedCount)
  const prevHit = useRef(hitNonce)
  const [land, setLand] = useState(() => new Set())
  const [flash, setFlash] = useState(false)
  const prevDocs = useRef(null)
  const docSig = docs.map((d) => d.id).join('|')

  // Görüş alanına geri giren kartta toplama işaretini yeniden oynatma.
  useLayoutEffect(() => {
    const collected = !prevGrouped.current && groupedCount > 0
    prevGrouped.current = groupedCount
    if (collected && motionAllowed()) groupRef.current?.setAttribute('data-collect', '')
  }, [groupedCount])

  // Yeni bağlanan belge: rozet belirir, kart bir kez parlar (ilk çizimde değil).
  useLayoutEffect(() => {
    const ids = docs.map((d) => d.id)
    const before = prevDocs.current
    prevDocs.current = new Set(ids)
    if (!before) return undefined
    const fresh = ids.filter((x) => !before.has(x))
    if (!fresh.length || !motionAllowed()) {
      setLand((old) => (old.size ? new Set() : old))
      setFlash(false)
      return undefined
    }
    setLand(new Set(fresh))
    setFlash(true)
    const timer = setTimeout(() => {
      setLand(new Set())
      setFlash(false)
    }, 560)
    return () => clearTimeout(timer)
    // docSig belge kümesini temsil eder (docs dizisi her çizimde yenidir).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docSig])

  // Yeni görünen kartın kendi girişi var. Yalnız ekrandaki kartta yeni aramayı vurgula.
  useEffect(() => {
    const el = flashRef.current
    const changed = prevHit.current !== hitNonce
    prevHit.current = hitNonce
    if (!changed || !hitNonce || !el || !motionAllowed()) return undefined
    el.setAttribute('data-hit', 'false')
    const raf = requestAnimationFrame(() => el.setAttribute('data-hit', 'true'))
    return () => {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf)
      el.removeAttribute('data-hit')
    }
  }, [hitNonce])

  const setRef = (el) => {
    registerNode?.(nodeKey, el)
  }

  const hasKids = kidCount > 0
  const extra = Math.max(0, docCount - MAX_CHIPS)
  const shown = docs.slice(0, MAX_CHIPS)
  const name = item?.name || ''
  const groupedLabel = groupedCount
    ? t('lang.code') === 'en'
      ? `Show ${groupedCount} grouped parts · ${name}`
      : `Toplanan ${groupedCount} parçayı göster · ${name}`
    : ''
  const partNo = item?.partNo || ''
  const tone = levelTone(depth)
  const ctl = 'pt-ctl ui-focus absolute inline-flex items-center justify-center'
  // Kartın denetimleri (⋯, aç/kapa, +) kartın dışında çizilir (kırpılmasınlar); ağaç öğesine aria-owns ile bağlanır.
  const ctlId = (kind) => `pt-${nodeKey}-${kind}`
  const owns = ghost
    ? undefined
    : [
        ctlId('menu'),
        hasKids ? ctlId('toggle') : null,
        groupedCount ? ctlId('group') : null,
        canEdit ? ctlId('add') : null,
      ]
        .filter(Boolean)
        .join(' ')

  return (
    <div
      ref={setRef}
      className="pt-node"
      data-pt-key={nodeKey}
      data-pt-id={ghost ? undefined : id}
      data-ghost={ghost ? 'true' : undefined}
      data-selected={selected ? 'true' : undefined}
      data-dim={dim ? 'true' : undefined}
      data-invalid={invalid ? 'true' : undefined}
      data-placeholder={placeholder ? 'true' : undefined}
      data-flash={flash ? 'true' : undefined}
      data-menu={menuOpen ? 'true' : undefined}
      data-lv={tone}
      data-testid={ghost ? undefined : `pt-node-${id}`}
      style={{ width: NODE_W, height: CARD_H, transform: restTransform(pos) }}
      aria-hidden={ghost ? 'true' : undefined}
    >
      <div className="pt-shell">
        <div
          role={ghost ? undefined : 'treeitem'}
          aria-level={ghost ? undefined : depth}
          aria-expanded={
            ghost || (!hasKids && !groupedCount) ? undefined : hasKids && Boolean(open)
          }
          aria-selected={ghost ? undefined : Boolean(selected)}
          aria-posinset={ghost ? undefined : posInSet}
          aria-setsize={ghost ? undefined : setSize}
          aria-label={
            ghost ? undefined : [partNo, name, levelLabel, groupedLabel].filter(Boolean).join(' · ')
          }
          aria-owns={owns}
          tabIndex={ghost ? undefined : focused ? 0 : -1}
          className="pt-card"
          data-pending={pending ? 'true' : undefined}
          data-pt-card="true"
          aria-keyshortcuts={ghost ? undefined : 'Shift+F10'}
        >
          <div className="flex h-[22px] items-center gap-1.5 pl-2.5 pr-9 pt-2.5">
            <span
              className="pt-level inline-flex h-5 max-w-[104px] items-center truncate rounded-full px-2 text-xs font-semibold"
              data-testid={ghost ? undefined : `pt-level-${id}`}
            >
              <span className="truncate">{levelLabel}</span>
            </span>
            <span className="flex-1" />
            {docs.length === 0 && docCount > 0 && (
              <span
                className="inline-flex items-center gap-0.5 text-xs tabular-nums text-ui-text-3"
                title={t('pt.card.docs', { n: docCount })}
              >
                <IconDoc size={12} />
                {docCount}
              </span>
            )}
            <span
              className="inline-flex items-center gap-0.5 text-xs tabular-nums text-ui-text-3"
              title={t('pt.card.reqs', { n: reqCount })}
            >
              <IconLink size={12} />
              {reqCount}
            </span>
          </div>
          <div className="mt-2 h-4 truncate px-2.5 font-mono text-xs leading-4 text-ui-text-3">
            {partNo}
          </div>
          {renaming ? (
            <RenameField
              initial={name}
              label={t('pt.rename.label')}
              onDone={(value, refocus) => onRenameDone?.(id, value, refocus)}
            />
          ) : (
            <div
              className="mt-0.5 line-clamp-2 h-9 px-2.5 text-[13px] font-semibold leading-[18px] text-ui-text"
              title={name}
            >
              {name}
            </div>
          )}
          <div className="absolute inset-x-2.5 bottom-2 flex h-6 items-center gap-1 overflow-hidden">
            {shown.map((d) => {
              const chipProps = {
                className:
                  'pt-chip ui-focus inline-flex h-6 min-w-0 max-w-[60px] shrink items-center gap-1 rounded-md border border-ui-line bg-ui-surface-2 px-1.5 text-xs text-ui-text-2 hover:bg-ui-surface-3',
                'data-land': land.has(d.id) ? 'true' : undefined,
                'data-testid': ghost ? undefined : `pt-chip-${id}-${d.id}`,
                title: `${d.code} · ${d.title} · ${t(`spec.status.${statusKey(d.status)}`)}`,
              }
              const inner = (
                <>
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${STATUS_DOT[statusKey(d.status)] || STATUS_DOT.draft}`}
                    aria-hidden="true"
                  />
                  <span className="truncate font-mono">{d.code || '—'}</span>
                </>
              )
              if (ghost)
                return (
                  <span key={d.id} {...chipProps}>
                    {inner}
                  </span>
                )
              return (
                <a
                  key={d.id}
                  href={docHref ? docHref(d.id) : '#'}
                  tabIndex={-1}
                  data-pt-action="doc"
                  data-doc-id={d.id}
                  aria-label={t('pt.card.openDoc', { code: d.code || d.title })}
                  {...chipProps}
                >
                  {inner}
                </a>
              )
            })}
            {extra > 0 && (
              <button
                type="button"
                tabIndex={-1}
                data-pt-action="more-docs"
                className="ui-focus inline-flex h-6 shrink-0 items-center rounded-md px-1.5 text-xs font-semibold text-ui-accent hover:bg-ui-surface-3"
                title={t('pt.card.moreDocs', { n: extra })}
                aria-label={t('pt.card.moreDocs', { n: extra })}
              >
                +{extra}
              </button>
            )}
          </div>
          <div
            ref={flashRef}
            className="pt-flash"
            aria-hidden="true"
            onAnimationEnd={(event) => event.currentTarget.removeAttribute('data-hit')}
          />
        </div>
        <div className="pt-ring" aria-hidden="true" />
        <div className="pt-target" aria-hidden="true" />
        <div className="pt-glow" aria-hidden="true" />
        {!ghost && (
          <button
            type="button"
            tabIndex={-1}
            id={ctlId('menu')}
            data-pt-action="menu"
            aria-haspopup="menu"
            aria-label={t('pt.card.menu', { name })}
            title={t('pt.card.menuShort')}
            className={`${ctl} right-1.5 top-1.5 h-7 w-7 rounded-md text-ui-text-2 hover:bg-ui-surface-3`}
          >
            <IconMore size={14} />
          </button>
        )}
        {hasKids && (
          <button
            type="button"
            tabIndex={-1}
            disabled={ghost}
            id={ctlId('toggle')}
            data-pt-action={ghost ? undefined : 'toggle'}
            aria-expanded={Boolean(open)}
            aria-label={open ? t('pt.card.collapse', { name }) : t('pt.card.expand', { name })}
            title={open ? t('pt.card.collapseShort') : t('pt.card.expandShort')}
            className="pt-toggle ui-focus absolute -bottom-3 left-1/2 inline-flex h-6 -translate-x-1/2 items-center gap-0.5 rounded-full border border-ui-line bg-ui-surface px-2 text-xs font-semibold tabular-nums text-ui-text-2 shadow-e1 hover:text-ui-text"
            data-testid={ghost ? undefined : `pt-toggle-${id}`}
          >
            <span className="pt-toggle-chev inline-flex">
              <IconChevron size={12} />
            </span>
            {open ? kidCount : hiddenCount || kidCount}
          </button>
        )}
        {groupedCount > 0 && !ghost && (
          <button
            type="button"
            tabIndex={-1}
            id={ctlId('group')}
            ref={groupRef}
            data-pt-action="ungroup"
            onAnimationEnd={(event) => event.currentTarget.removeAttribute('data-collect')}
            aria-expanded="false"
            title={groupedLabel}
            aria-label={groupedLabel}
            className={`pt-group ui-focus absolute -bottom-3 inline-flex h-6 items-center rounded-full border border-ui-accent bg-ui-accent-soft px-2 text-xs font-semibold tabular-nums text-ui-accent-soft-fg shadow-e1 ${
              hasKids ? 'left-2' : 'left-1/2 -translate-x-1/2'
            }`}
          >
            +{groupedCount}
          </button>
        )}
        {canEdit && !ghost && (
          <button
            type="button"
            tabIndex={-1}
            id={ctlId('add')}
            data-pt-action="add"
            aria-label={t('pt.card.addChild', { name })}
            title={t('pt.card.addChildShort')}
            className={`${ctl} -bottom-3 h-6 w-6 rounded-full border border-ui-line bg-ui-surface text-ui-accent shadow-e1 hover:bg-ui-accent hover:text-ui-accent-fg ${
              hasKids || groupedCount ? 'left-[calc(50%+34px)]' : 'left-[calc(50%-12px)]'
            }`}
            data-testid={`pt-add-${id}`}
          >
            <IconPlus size={12} />
          </button>
        )}
      </div>
    </div>
  )
}

/** F2 ile yerinde ad değiştirme: aynı kutuda, aynı yazı boyutunda (metin kaymaz). */
function RenameField({ initial, label, onDone }) {
  const [value, setValue] = useState(initial)
  const done = useRef(false)
  const ref = useRef(null)
  useEffect(() => {
    ref.current?.focus()
    ref.current?.select()
  }, [])
  // Odak yalnız Enter / Esc ile kartına döner; başka yere tıklayarak biten düzenleme odağı geri çekmez.
  const finish = (v, refocus) => {
    if (done.current) return
    done.current = true
    onDone(v, refocus)
  }
  return (
    <div className="mt-0.5 h-9 px-2">
      <input
        ref={ref}
        value={value}
        aria-label={label}
        maxLength={200}
        data-testid="pt-rename"
        onChange={(e) => setValue(e.target.value)}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter') {
            e.preventDefault()
            finish(value, true)
          } else if (e.key === 'Escape') {
            e.preventDefault()
            finish(null, true)
          }
        }}
        onBlur={() => finish(value, false)}
        className="ui-focus h-8 w-full rounded-md border border-ui-accent bg-ui-surface px-1.5 text-[13px] font-semibold text-ui-text"
      />
    </div>
  )
}

export default memo(ProductTreeNode)
