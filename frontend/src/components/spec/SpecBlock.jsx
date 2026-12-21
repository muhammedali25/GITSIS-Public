import LivePeople from './LivePeople.jsx'
import ContextActions, { actionTarget } from '../ui/ContextActions.jsx'
// ============================================================================
//  SpecBlock.jsx — Şartname görünümündeki TEK düğüm: başlık, metin, gereksinim,
//  test maddesi ya da kaynak madde (clause). Erişilebilirlik: kapsayıcı
//  `role=tree`, blok `role=treeitem` (aria-level, aria-selected, roving tabindex).
//  Eylemler SpecContext'ten gelir; blok yalnız kendi verisiyle yeniden çizilir.
// ============================================================================
import { memo, useState } from 'react'
import TestDefinition from '../tests/TestDefinition.jsx'
import '../../styles/motion-shell.css'
import { getModel } from '../../utils/dataModelStore.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, VocabBadge } from '../ui/index.js'
import RichTextEditor from '../common/RichTextEditor.jsx'
import {
  IconArrowDown,
  IconArrowUp,
  IconChevron,
  IconEdit,
  IconFlask,
  IconMore,
  IconPlus,
} from '../common/Icons.jsx'
import { TestVerificationBadge } from '../common/Badge.jsx'
import './spec-focus.css'
import { useSpec } from './SpecContext.js'
import { expectsTest } from '../../utils/verification.js'
import BlockReviewBar from '../review/BlockReviewBar.jsx'
import { looseEqual } from '../../utils/looseEqual.js'
import WritingBadges from './writing/WritingBadges.jsx'
import { RequirementFields } from './WritingLayout.jsx'
import QuickInsert from './writing/QuickInsert.jsx'
import { SectionInfo } from './writing/SectionGuidance.jsx'
import { BLOCK_ACTION_ICONS } from '../common/actionIcons.js'
import ChangeGutter from './changes/ChangeGutter.jsx'
import BlockChangeStrip from './changes/BlockChangeStrip.jsx'
import InlineRedline from './changes/InlineRedline.jsx'
import { compactOps, isPlainHtml } from './changes/changeModel.js'
import { formatDateTime } from '../../utils/format.js'

/** Yan paneli olan blok türleri: maddeye ait işler panelin "İşlemler" bölümündedir. */
const hasItemPanel = (kind) => kind === 'requirement' || kind === 'testItem'

/**
 * Bloktaki MADDEYE ait işler (görev tanımı 27: her iş tek yerde). Gereksinim ve test
 * maddesinde ilgili bloğun menüsünden açılır.
 */
export function blockItemJobs(node, ctx, t) {
  if (!node || !hasItemPanel(node.kind)) return []
  const k = node.kind
  const related = ctx.related?.(node) || {}
  const lock = ctx.lockOf?.(node)
  return [
    k === 'requirement' &&
      related.test &&
      ctx.onVerifyingTest &&
      (!lock || lock.mine) &&
      (!node.requirement?.locked || ctx.isLead) && {
        key: 'test',
        label: t('tf.write'),
        onSelect: () => ctx.onVerifyingTest(node.id),
      },
    k === 'requirement' &&
      related.duplicate && {
        key: 'duplicate',
        label: t('tbl2.dup.btn'),
        onSelect: () => ctx.onDuplicate(node.id),
      },
    ctx.isLead &&
      lock &&
      !lock.mine && {
        key: 'break',
        label: t('spec.act.breakLock'),
        onSelect: () => ctx.onBreakLock(node.id),
      },
  ].filter(Boolean)
}

// Onaylı (anlatı kilitli) belgede başlık / metin / kaynak madde blokları değişmez.
const NARRATIVE_BLOCK_KINDS = ['heading', 'text', 'clause']
const narrativeLockedBlock = (ctx, node) =>
  Boolean(ctx.narrativeLocked) && NARRATIVE_BLOCK_KINDS.includes(node.kind)

export const KIND_TARGETS = { requirement: ['text', 'heading'], text: ['requirement'] }
export function kindTargetsOf(node, ctx) {
  const base = KIND_TARGETS[node?.kind] || []
  const extra = ctx?.kindTargets?.(node) || []
  return [...new Set([...base, ...extra])].filter((k) => k !== node?.kind)
}

// ---- Eylem menüsü (⋯): doküman yapısı ------------------------
function BlockMenu({
  node,
  canStructure,
  canEdit,
  panelAvailable,
  removalPending,
  definitionOpen,
  toggleDefinition,
}) {
  const { t, lang } = useLang()
  const en = lang === 'en'
  const ctx = useSpec()
  const k = node.kind
  // Başka belgeye taşıma ve kalıcı silme yalnız belge yöneticisinindir (sunucu: 403
  // DOCUMENT_MANAGER_REQUIRED); tür değişimi düzenleyebilen herkesindir.
  const manager = ctx.docManager !== false
  // Kilitli anlatı bloğunda yapı eylemleri görünür kalır ama devre dışıdır; neden üzerinde yazar.
  const lock = ctx.lockOf?.(node)
  const held = Boolean(lock && !lock.mine)
  const locked = narrativeLockedBlock(ctx, node) || held
  const lockedProps = locked
    ? { disabled: true, description: held ? t('tbl.lockedAction') : t('ekf.approved.locked') }
    : null
  const kindItems = canStructure
    ? kindTargetsOf(node, ctx).map((to, i) => ({
        key: `kind-${to}`,
        // Onaylı belgede sayfa yeniden açma yolunu söyler (SpecDocument.narrativeBlocked).
        label: `${t('bd.kind.change')} › ${t(`spec.kind.${to}`)}`,
        separatorBefore: i === 0,
        ...lockedProps,
        onSelect: () => ctx.onStructure(`kind:${to}`, node.id),
      }))
    : []
  const tabs = panelAvailable && ctx.onPanel && ctx.panelTabs?.(node)
  const code = node.requirement?.text_id || node.testCase?.text_id || node.clauseNo || node.number
  const items = [
    canStructure &&
      !removalPending &&
      !ctx.qdmsLocked &&
      ctx.canInsertPeer?.(node) && {
        key: 'peer',
        label: en ? 'Insert at Same Level' : 'Aynı Seviyede Ekle',
        onSelect: () => ctx.onInsertPeer(node.id),
      },
    k === 'testItem' &&
      tabs?.runs && {
        key: 'definition',
        label: definitionOpen
          ? en
            ? 'Hide Test Definition'
            : 'Test Tanımını Gizle'
          : en
            ? 'Show Test Definition'
            : 'Test Tanımını Aç',
        onSelect: toggleDefinition,
      },
    tabs?.item && {
      key: 'links',
      label: en ? 'Show Links' : 'Bağları Göster',
      onSelect: () => ctx.onPanel(node.id, 'links'),
    },
    tabs?.runs && {
      key: 'runs',
      label: en ? 'View Test Runs' : 'Koşumları Gör',
      onSelect: () => ctx.onPanel(node.id, 'runs'),
    },
    tabs && {
      key: 'comments',
      label: en ? 'Open Comments' : 'Yorumları Aç',
      onSelect: () => ctx.onPanel(node.id, 'comments'),
    },
    tabs?.item && {
      key: 'history',
      label: en ? 'Open History' : 'Geçmişi Aç',
      onSelect: () => ctx.onPanel(node.id, 'history'),
    },
    canStructure &&
      k === 'clause' &&
      ctx.onPromote && {
        key: 'promote',
        ...lockedProps,
        label: en ? 'Convert to Requirement' : 'Gereksinime Dönüştür',
        onSelect: () => ctx.onPromote(node.id),
      },
    canStructure &&
      canEdit &&
      !removalPending &&
      !ctx.qdmsLocked &&
      !held &&
      k === 'requirement' &&
      ctx.onDerive &&
      ctx.related?.(node)?.child && {
        key: 'derive',
        label: en ? 'Derive in Linked Document' : 'Bağlı Dokümanda Gereksinim Türet',
        onSelect: () => ctx.onDerive(node.id),
      },
    ...(canEdit ? blockItemJobs(node, ctx, t) : []),
    canStructure &&
      k !== 'requirement' &&
      k !== 'testItem' && {
        key: 'indent',
        ...lockedProps,
        label: t('spec.act.indent'),
        shortcut: 'Tab',
        separatorBefore: true,
        onSelect: () => ctx.onStructure('indent', node.id),
      },
    canStructure && {
      key: 'outdent',
      ...lockedProps,
      label: t('spec.act.outdent'),
      shortcut: '⇧Tab',
      onSelect: () => ctx.onStructure('outdent', node.id),
    },
    canStructure && {
      key: 'up',
      ...lockedProps,
      label: t('spec.act.moveUp'),
      shortcut: 'Alt+↑',
      onSelect: () => ctx.onStructure('up', node.id),
    },
    canStructure && {
      key: 'down',
      ...lockedProps,
      label: t('spec.act.moveDown'),
      shortcut: 'Alt+↓',
      onSelect: () => ctx.onStructure('down', node.id),
    },
    canStructure &&
      manager &&
      k !== 'heading' &&
      k !== 'text' && {
        key: 'transfer',
        ...lockedProps,
        label: t('spec.act.transfer'),
        onSelect: () => ctx.onStructure('transfer', node.id),
      },
    !hasItemPanel(k) &&
      ctx.isLead &&
      lock &&
      !lock.mine && {
        key: 'break',
        label: t('spec.act.breakLock'),
        separatorBefore: true,
        onSelect: () => ctx.onBreakLock(node.id),
      },
    ...kindItems,
    // U9: belgeden kaldırma maddeyi korur (heading / text dışında); çöp kutusu en sonda ve ayrık.
    canStructure && {
      key: 'delete',
      ...lockedProps,
      label: t(k === 'heading' || k === 'text' ? 'spec.act.removeBlock' : 'spec.act.deleteNode'),
      shortcut: 'Del',
      danger: true,
      separatorBefore: true,
      onSelect: () => ctx.onStructure('delete', node.id),
    },
    canStructure &&
      manager &&
      k === 'requirement' && {
        key: 'purge',
        ...lockedProps,
        label: t('spec.act.purgeItem'),
        danger: true,
        separatorBefore: true,
        onSelect: () => ctx.onStructure('purge', node.id),
      },
  ]
    .filter(Boolean)
    .map((item) => {
      const Icon = BLOCK_ACTION_ICONS[item.key]
      return Icon ? { ...item, icon: <Icon size={14} /> } : item
    })
  if (!items.length) return null
  const first =
    k === 'requirement'
      ? ['comments', 'links', 'history']
      : k === 'testItem'
        ? ['definition', 'runs', 'links']
        : ['peer', 'comments', 'history']
  const priority = (item) => {
    const index = first.indexOf(item.key)
    return index < 0 ? first.length : index
  }
  items.sort((a, b) => priority(a) - priority(b))
  return (
    <ContextActions
      label={[t(`spec.kind.${k}`), code].filter(Boolean).join(' · ')}
      header={[
        code || t(`spec.kind.${k}`),
        node.requirement?.title || node.testCase?.title || node.heading,
      ]
        .filter(Boolean)
        .join(' · ')
        .slice(0, 110)}
      items={items}
      testId={`block-menu-${node.id}`}
      trigger={<IconMore size={16} />}
    />
  )
}

// ---- Gereksinim iz çipleri ------------------------------------------------------
const chipBase =
  'ui-focus inline-flex h-6 items-center gap-1 rounded-md border px-1.5 font-mono text-xs font-semibold'
const chipOk = 'border-ui-line bg-ui-surface-2 text-ui-text-2 hover:border-ui-accent'
// Eksik bağ bir hata değil, yapılacak iştir: kesikli çerçeveli sakin çip (kırmızı yalnız "Kaldı").
const chipMissing = 'border-dashed border-ui-line bg-transparent text-ui-text-3'
const chipSuspect = 'border-ui-warn/60 bg-ui-warn-bg text-ui-warn'

function TraceChips({ node, record, trace, locked, ctx, t }) {
  const req = node.requirement
  const onOpen = ctx.onOpenRecord
  // Kilitli (onaylı) gereksinime bağı yalnız proje lideri ekler (sunucu: APPROVAL_LOCKED).
  const canWriteTest = Boolean(ctx.related?.(node)?.test) && (!locked || Boolean(ctx.isLead))
  const parents = trace?.parents || []
  const children = trace?.children || []
  const tests = trace?.tests || []
  const suspectChild = children.some((c) => c.suspect)
  const childCodes = children.map((c) => c.node.text_id).join(', ')
  // Planlanan yöntemi test içermeyen maddede (ör. yalnız Analiz) "Test yok" denmez.
  const testGap = tests.length === 0 && expectsTest(record || req)
  // Veri modeli: birincil ust kurali olmayan tip kok; altina gereksinim baglanabilen tip alt bag bekler.
  const m = getModel()
  const isRoot = Boolean(req?.type) && m.hasType(req.type) && m.canBeRoot(req.type)
  const expectsChildren =
    Boolean(req?.type) && m.treeChildTypes(req.type, { active: false }).length > 0
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5" data-testid="trace-chips">
      {parents.map((p) => (
        <button
          key={p.linkId}
          type="button"
          className={`${chipBase} ${p.suspect ? chipSuspect : chipOk}`}
          title={`${t('spec.trace.parent')}: ${p.node.title || ''}${p.suspect ? ` — ${t('shell.trace.suspect')}` : ''}`}
          data-suspect={p.suspect || undefined}
          onClick={(e) => onOpen('requirement', p.node.id, e)}
        >
          <IconArrowUp size={11} />
          {p.node.text_id}
          {p.suspect && (
            <>
              <span aria-hidden="true">!</span>
              <span className="sr-only">{t('shell.trace.suspect')}</span>
            </>
          )}
        </button>
      ))}
      {parents.length === 0 && !isRoot && (
        <span className={`${chipBase} ${chipMissing}`} data-testid="trace-missing-parent">
          <IconArrowUp size={11} />
          {t('spec.trace.noParent')}
        </span>
      )}
      {children.length > 0 ? (
        <span
          className={`${chipBase} ${suspectChild ? chipSuspect : chipOk}`}
          title={suspectChild ? `${childCodes} — ${t('shell.trace.suspect')}` : childCodes}
          data-suspect={suspectChild || undefined}
          data-testid="trace-children"
        >
          <IconArrowDown size={11} />
          {t('spec.trace.children', { n: children.length })}
          {suspectChild && (
            <>
              <span aria-hidden="true">!</span>
              <span className="sr-only">{t('shell.trace.suspect')}</span>
            </>
          )}
        </span>
      ) : (
        expectsChildren && (
          <span className={`${chipBase} ${chipMissing}`} data-testid="trace-missing-children">
            <IconArrowDown size={11} />
            {t('spec.trace.noChildren')}
          </span>
        )
      )}
      {tests.map((x) => (
        <button
          key={x.linkId}
          type="button"
          className={`${chipBase} ${x.suspect ? chipSuspect : chipOk}`}
          title={
            x.suspect ? `${x.node.title || ''} — ${t('ver.suspect.test')}` : x.node.title || ''
          }
          data-suspect={x.suspect || undefined}
          onClick={(e) => onOpen('testcase', x.node.id, e)}
        >
          <IconFlask size={11} />
          {x.node.text_id}
          {x.suspect && (
            <>
              <span aria-hidden="true">!</span>
              <span className="sr-only">{t('shell.trace.suspect')}</span>
            </>
          )}
          <TestVerificationBadge tc={x.node} t={t} />
        </button>
      ))}
      {testGap &&
        (canWriteTest ? (
          <button
            type="button"
            className={`${chipBase} ${chipMissing} hover:border-ui-accent`}
            data-testid="trace-missing-tests"
            title={t('tf.write')}
            aria-label={t('tf.write.chip')}
            onClick={(e) => {
              e.stopPropagation()
              ctx.onVerifyingTest(node.id)
            }}
          >
            <IconFlask size={11} />
            {t('ver.unverifiable')}
            <IconPlus size={11} />
          </button>
        ) : (
          <span className={`${chipBase} ${chipMissing}`} data-testid="trace-missing-tests">
            <IconFlask size={11} />
            {t('ver.unverifiable')}
          </span>
        ))}
    </div>
  )
}

// ---- Ana blok --------------------------------------------------------------------
function SpecBlockImpl({
  node,
  guide,
  canWriteGuide,
  guideBlocked,
  req,
  trace,
  ind,
  selected,
  checked,
  editor,
  lock,
  coverage,
  dropHint,
  hit,
  collapsed,
  canStructure,
  panelAvailable = true,
  canEdit,
  density,
  meta = null,
  // Yerinde düzenleyici: atlanma nedeni (yalnız düzenleyici açıkken) / "kaydedildi" rozeti.
  writing = null,
  // Canlı güncelleme: blok az önce uzaktan gelen değişiklikle yenilendi.
  fresh = false,
  people,
  // Hareket: az önce eklendi / taşındı / taşınan bloğun eski yerinin üstündeki blok.
  entering = false,
  moved = false,
  traceOld = false,
  // Değişiklik izleme (changes/changeModel.buildNodeChanges): kenar çizgisi, satır içi işaretler,
  // yapısal etiketler ve bekleyen kararlar. Düzenlerken işaretler ve şerit gizlenir.
  change = null,
  // eslint-disable-next-line no-unused-vars
  epoch = null,
}) {
  const { t } = useLang()
  const ctx = useSpec()
  const k = node.kind
  const editing = Boolean(editor)
  const [definitionOpen, setDefinitionOpen] = useState(false)
  const showDefinition = definitionOpen && k === 'testItem' && ctx.panelTabs?.(node)?.runs
  const lockedByOther = lock && !lock.mine
  const ring = selected
    ? 'spec-selected-surface'
    : lockedByOther
      ? 'ring-1 ring-ui-violet/60'
      : 'ring-1 ring-ui-line'
  const pad = density === 'compact' ? 'py-1.5' : density === 'comfortable' ? 'py-4' : 'py-2.5'
  // --- Değişiklik izleme ---
  const removalPending = Boolean(change?.tags?.some((x) => x.kind === 'removed' && x.pending))
  const markFields = !editing ? change?.marks?.fields || null : null
  /** Ana alanın satır içi işaretleri (yoksa null: alan her zamanki gibi çizilir). */
  const mark = (field, compact = false) => {
    const m = markFields?.[field]
    if (!m) return null
    return (
      <InlineRedline
        ops={compact ? compactOps(m.ops) : m.ops}
        name={m.name}
        at={m.at}
        color={m.color}
        pending={m.pending}
        testId={`tc-redline-${field}`}
      />
    )
  }
  /**
   * Zengin alan (gövde / açıklama). İçerik HER ZAMAN okunur zengin çizimle kalır (tablo, görsel,
   * formül, liste, biçim onaylayanın gözünden düşmez). Alan düz metinse (yalnız paragraf) işaretler
   * yerinde çizilir; değilse alanın hemen altında kısa fark şeridi (silinen / eklenen, kim · ne zaman).
   */
  const onDiagramComments =
    panelAvailable && ctx.onPanel ? () => ctx.onPanel(node.id, 'comments') : undefined
  const richField = (field, html, entity, empty = null) => {
    const m = markFields?.[field]
    if (m && isPlainHtml(html))
      return (
        <div data-anchor-field={field} className="text-sm text-ui-text">
          {mark(field)}
        </div>
      )
    return (
      <div data-anchor-field={field}>
        {html ? (
          <RichTextEditor
            value={html}
            readOnly
            plain
            minHeight={0}
            entity={entity}
            onDiagramComments={onDiagramComments}
          />
        ) : (
          empty
        )}
        {m && (
          <div
            className={`tc-c${m.color} mt-1 rounded border-l-2 border-ui-line bg-ui-surface-2 px-2 py-1 text-xs text-ui-text-2`}
            data-testid={`tc-field-redline-${field}`}
          >
            {mark(field, true)}
            {m.name && (
              <span className="ml-1 text-ui-text-3">
                · {m.name}
                {m.at ? ` · ${formatDateTime(m.at)}` : ''}
              </span>
            )}
          </div>
        )}
      </div>
    )
  }
  // Oluk her blokta vardır (mutlak konumlu): çizgi belirince hiçbir şey kaymaz.
  const gutter = (
    <ChangeGutter bar={change?.bar || null} nodeId={node.id} onActivate={ctx.onChangeBar} />
  )
  const strip = !editing && change && (
    <BlockChangeStrip change={change} nodeId={node.id} onAction={ctx.onChangeAction} />
  )
  const select = (e) => {
    if (!e.currentTarget.contains(e.target)) return
    if (e.target.closest('button,a,input,label,textarea,select,[contenteditable]')) return
    ctx.onSelect(node.id, e)
  }
  const common = {
    id: `spec-node-${node.id}`,
    'data-node-id': node.id,
    'data-kind': k,
    role: 'treeitem',
    'aria-level': node.depth + 1,
    'aria-selected': selected,
    'data-spec-editing': editing ? '' : undefined,
    tabIndex: selected ? 0 : -1,
    onClick: select,
    ...(!editing && actionTarget),
    'data-enter': entering ? 'true' : undefined,
    'data-moved': moved ? 'true' : undefined,
    'data-trace-old': traceOld ? 'true' : undefined,
    'data-review-muted': meta?.review?.muted ? 'true' : undefined,
    'data-tc-removal': removalPending ? 'true' : undefined,
    'data-tc-resolve': change?.resolve || undefined,
    onDragOver: (e) => ctx.onDragOver(e, node.id),
    onDrop: (e) => ctx.onDrop(e, node.id),
    // Ekran dışı blokların çizim maliyetini atlar (3000 düğüm).
    style: {
      contentVisibility: editing ? 'visible' : 'auto',
      containIntrinsicSize: 'auto 120px',
      marginLeft: ['heading', 'requirement', 'testItem'].includes(k)
        ? 0
        : Math.min(node.depth, 6) * 12,
      ...(meta?.review?.muted && !selected ? { opacity: 0.45 } : null),
    },
  }
  const dropLine = (pos) =>
    dropHint &&
    dropHint.pos === pos && (
      <div
        aria-hidden="true"
        data-testid={`drop-${pos}`}
        className={`absolute left-0 right-0 z-10 h-0.5 ${pos === 'before' ? '-top-1' : '-bottom-1'} ${
          dropHint.valid ? 'bg-ui-ok' : 'bg-ui-err'
        }`}
      />
    )
  const narrLocked = narrativeLockedBlock(ctx, node)
  // Üzerine gelince beliren simgeler (sürükle, düzenle) yerlerini HEP tutar: yalnız saydamlıkları
  // değişir, blokta hiçbir şey kaymaz / boyut değiştirmez. Görünmezken tıklanmaz (dokunmatikte ilk
  // dokunuş bloğu "üzerine gelinmiş" yapar, simgeler belirir; sonraki dokunuş simgeye gider).
  const hoverIcon =
    'ui-focus inline-flex h-6 w-6 shrink-0 items-center justify-center rounded opacity-0 pointer-events-none transition-opacity hover:bg-ui-surface-3 focus-visible:opacity-100 group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto'
  const handle = canStructure && !editing && (
    <button
      type="button"
      draggable={!narrLocked}
      aria-label={t('spec.drag')}
      aria-disabled={narrLocked || undefined}
      title={narrLocked ? t('ekf.approved.locked') : t('spec.drag.hint')}
      onDragStart={(e) => ctx.onDragStart(e, node.id)}
      onDragEnd={ctx.onDragEnd}
      className={`${hoverIcon} text-ui-text-3 ${narrLocked ? 'cursor-not-allowed' : 'cursor-grab'}`}
      data-testid={`drag-${node.id}`}
      data-hover-icon=""
    >
      <span aria-hidden="true" className={narrLocked ? 'opacity-50' : undefined}>
        ⠿
      </span>
    </button>
  )
  const check = !ctx.qdmsLocked && (k === 'requirement' || k === 'clause') && !editing && (
    <label className="ui-check-hit">
      <input
        type="checkbox"
        checked={checked}
        onChange={() => ctx.onToggleCheck(node.id)}
        aria-label={t('spec.select.block', { code: req?.text_id || node.clauseNo || '' })}
        className="h-3.5 w-3.5 shrink-0 accent-[rgb(var(--ui-accent))]"
        data-testid={`check-${node.id}`}
      />
    </label>
  )
  const markers = (
    <>
      <WritingBadges state={writing} />
      {(lock || people?.length > 0) && (
        <LivePeople
          people={people}
          kind="item"
          nodeId={node.id}
          lock={lock?.owned === false ? null : lock?.lock}
          mine={lock?.mine}
        />
      )}
      {fresh && (
        <Badge tone="info" glyph="↻" data-testid="marker-live" title={t('spec.live.badge.hint')}>
          {t('spec.live.badge')}
        </Badge>
      )}
      {ind?.changed && (
        <Badge
          tone="warn"
          glyph="!"
          data-testid="marker-source-changed"
          title={t('spec.src.changed.hint')}
        >
          {t('spec.src.changed')}
        </Badge>
      )}
      {ind?.removed && (
        <Badge
          tone="err"
          glyph="✕"
          data-testid="marker-source-removed"
          title={t('spec.src.removed.hint', { file: node.attributes?.sourceRemovedIn || '' })}
        >
          {t('spec.src.removed')}
        </Badge>
      )}
      {coverage === 'uncovered' && (
        <Badge tone="err" glyph="!" data-testid="marker-uncovered">
          {t('spec.cov.uncovered')}
        </Badge>
      )}
      {coverage === 'orphan' && (
        <Badge tone="err" glyph="!" data-testid="marker-orphan">
          {t('spec.cov.orphan')}
        </Badge>
      )}
    </>
  )
  // Sağ grup: [sürükle] [düzenle] [⋯] — solda yalnız aç/kapa, numara ve içerik kalır.
  const actions = (
    <div
      className="ml-auto flex shrink-0 items-center gap-0.5"
      data-testid={`block-actions-${node.id}`}
    >
      {handle}
      {editing && k === 'requirement' && ctx.onFields && !ctx.qdmsLocked && !lockedByOther && (
        <button
          type="button"
          className="ui-focus rounded px-2 py-1 text-xs font-semibold text-ui-accent-soft-fg hover:bg-ui-surface-2"
          data-window-action=""
          data-testid={`edit-fields-${node.id}`}
          onClick={() => ctx.onFields(node)}
        >
          {t('spec.act.fields')}
        </button>
      )}
      {!editing &&
        canEdit &&
        !lockedByOther &&
        (k === 'requirement' ||
          k === 'heading' ||
          k === 'text' ||
          k === 'clause' ||
          k === 'testItem') && (
          <button
            type="button"
            onClick={() => ctx.onStartEdit(node.id)}
            aria-label={t('spec.act.edit')}
            title={t('spec.act.edit')}
            data-testid={`edit-${node.id}`}
            data-hover-icon=""
            className={`${hoverIcon} text-ui-text-2`}
          >
            <IconEdit size={14} />
          </button>
        )}
      {!editing &&
        canStructure &&
        !ctx.qdmsLocked &&
        !removalPending &&
        writing?.placements?.length > 0 && <QuickInsert node={node} writing={writing} />}
      {!editing && (
        <BlockMenu
          node={node}
          canStructure={canStructure}
          canEdit={canEdit}
          panelAvailable={panelAvailable}
          removalPending={removalPending}
          definitionOpen={showDefinition}
          toggleDefinition={() => setDefinitionOpen((open) => !open)}
        />
      )}
    </div>
  )
  const highlight = hit ? 'bg-ui-warn-bg/40' : ''

  // --- Başlık ---
  if (k === 'heading') {
    const level = Math.min(node.depth + 1, 4)
    const size = level === 1 ? 'text-[18px]' : level === 2 ? 'text-[16px]' : 'text-[15px]'
    return (
      <div className="group relative outline-none" {...common} data-heading-id={node.id}>
        {gutter}
        {dropLine('before')}
        <div
          className={`flex items-baseline gap-3 rounded-md px-2 ${pad} ${ring} ${selected ? 'bg-ui-surface' : 'ring-transparent'} ${highlight}`}
        >
          <button
            type="button"
            onClick={() => ctx.onToggleCollapse(node.id)}
            aria-expanded={!collapsed}
            aria-label={t(collapsed ? 'spec.expand' : 'spec.collapse')}
            className="ui-focus -ml-1 inline-flex h-6 w-6 shrink-0 items-center justify-center self-center rounded text-ui-text-3 hover:bg-ui-surface-3"
            data-testid={`collapse-${node.id}`}
          >
            <IconChevron size={11} className={collapsed ? '' : 'rotate-90'} />
          </button>
          <span
            data-testid="spec-number"
            className={`${size} min-w-[2.5rem] font-bold tabular-nums text-ui-text-2`}
          >
            {node.number}
          </span>
          {editing ? (
            <div className="min-w-0 flex-1">{editor}</div>
          ) : (
            <div className="flex min-w-0 flex-1 items-baseline gap-1">
              <h3
                data-anchor-field="heading"
                className={`${size} min-w-0 font-bold leading-snug text-ui-text [overflow-wrap:anywhere]`}
              >
                {mark('heading') || node.heading || (
                  <span className="italic text-ui-text-3">{t('spec.heading.empty')}</span>
                )}
              </h3>
              {guide && !removalPending && (
                <SectionInfo
                  section={guide}
                  canWrite={canWriteGuide}
                  blocked={guideBlocked}
                  onAction={ctx.onGuideAction}
                />
              )}
            </div>
          )}
          {markers}
          {actions}
        </div>
        {strip}
        {meta && !editing && <BlockReviewBar node={node} meta={meta} />}
        {dropLine('after')}
      </div>
    )
  }

  // --- Serbest metin ---
  if (k === 'text') {
    return (
      <div className="group relative outline-none" {...common}>
        {gutter}
        {dropLine('before')}
        <div
          className={`flex items-start gap-2 rounded-md px-2 ${pad} ${ring} ${selected ? 'bg-ui-surface' : 'ring-transparent'} ${highlight}`}
        >
          <div className="min-w-0 flex-1 pl-0.5">
            {editing ? (
              editor
            ) : node.body || markFields?.body ? (
              richField(
                'body',
                node.body,
                { type: 'documentNode', id: node.id, version: node.version },
                <p className="text-sm italic text-ui-text-3">{t('spec.text.empty')}</p>,
              )
            ) : (
              <p className="text-sm italic text-ui-text-3">{t('spec.text.empty')}</p>
            )}
          </div>
          {markers}
          {actions}
        </div>
        {strip}
        {meta && !editing && <BlockReviewBar node={node} meta={meta} />}
        {dropLine('after')}
      </div>
    )
  }

  // --- Kaynak madde (clause) ---
  if (k === 'clause') {
    const a = node.attributes || {}
    return (
      <div className="group relative outline-none" {...common}>
        {gutter}
        {dropLine('before')}
        <div
          className={`rounded-lg border border-dashed border-ui-field/70 bg-ui-surface-2 px-3 ${pad} ${ring} ${highlight}`}
          data-testid="clause-block"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {check}
            <Badge tone="violet" data-testid="clause-badge">
              {t('spec.clause')}
            </Badge>
            {node.clauseNo && (
              <span className="font-mono text-xs font-semibold text-ui-text-2">
                {node.clauseNo}
              </span>
            )}
            {a.suggested && (
              <Badge tone="info" title={a.rule || ''}>
                {t('spec.clause.suggested', { kind: t(`spec.clause.kind.${a.suggested}`) })}
              </Badge>
            )}
            {node.sourcePage != null && (
              <span className="text-xs text-ui-text-3">
                {t('spec.clause.page', { n: node.sourcePage })}
              </span>
            )}
            {markers}
            {actions}
          </div>
          <div className="mt-1.5">
            {editing ? (
              editor
            ) : markFields?.body ? (
              richField('body', node.body || '', {
                type: 'documentNode',
                id: node.id,
                version: node.version,
              })
            ) : (
              <div data-anchor-field="body">
                <RichTextEditor
                  value={node.body || ''}
                  readOnly
                  onDiagramComments={onDiagramComments}
                  plain
                  minHeight={0}
                  entity={{ type: 'documentNode', id: node.id, version: node.version }}
                />
              </div>
            )}
          </div>
          {a.sourceChanged && a.sourceText && (
            <p
              className="mt-1.5 rounded bg-ui-warn-bg px-2 py-1 text-xs text-ui-warn"
              data-testid="source-new-text"
            >
              <span className="font-semibold">{t('spec.src.newText')}: </span>
              {a.sourceText}
            </p>
          )}
          {!editing && canStructure && (
            <div className="mt-2">
              <button
                type="button"
                onClick={() => ctx.onPromote(node.id)}
                aria-disabled={narrLocked || undefined}
                title={narrLocked ? t('ekf.approved.locked') : undefined}
                data-testid={`promote-${node.id}`}
                className={`ui-focus inline-flex h-7 items-center gap-1 rounded-md border px-2 text-xs font-semibold ${
                  narrLocked
                    ? 'cursor-not-allowed border-ui-line text-ui-text-3'
                    : 'border-ui-accent text-ui-accent-soft-fg hover:bg-ui-accent-soft'
                }`}
              >
                {t('spec.act.promote')}
              </button>
            </div>
          )}
        </div>
        {strip}
        {meta && !editing && <BlockReviewBar node={node} meta={meta} />}
        {dropLine('after')}
      </div>
    )
  }

  // --- Test maddesi ---
  if (k === 'testItem') {
    const tc = node.testCase
    return (
      <div className="group relative outline-none" {...common}>
        {gutter}
        {dropLine('before')}
        <div
          className={`rounded-lg border-l-4 border-l-ui-warn bg-ui-surface px-3 ${pad} ${ring} ${highlight}`}
          data-testid="testitem-block"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <VocabBadge family="level" value="Test Case" />
            <span className="font-mono text-[13px] font-bold text-ui-accent-soft-fg">
              {tc?.text_id}
            </span>

            {markers}
            {actions}
          </div>
          {editing ? (
            <div className="mt-1.5">{editor}</div>
          ) : (
            <>
              <p data-anchor-field="title" className="mt-1 text-[14px] font-semibold text-ui-text">
                {mark('title') || tc?.title}
              </p>
              {(markFields?.description || tc?.description) && (
                <div className="mt-1">
                  {richField('description', tc?.description || '', {
                    type: 'testcase',
                    id: tc?.id,
                    version: tc?.version,
                  })}
                </div>
              )}
              {showDefinition && tc && <TestDefinition row={tc} />}
              {!showDefinition && tc?.steps?.length > 0 && (
                <p className="mt-1 text-xs text-ui-text-3" data-testid="testitem-steps">
                  {t('tbl2.test.stepCount', { n: tc.steps.length })}
                </p>
              )}
            </>
          )}
        </div>
        {strip}
        {meta && !editing && <BlockReviewBar node={node} meta={meta} />}
        {dropLine('after')}
      </div>
    )
  }

  // --- Gereksinim ---
  const r = node.requirement
  const approvedLocked = Boolean(req?.locked ?? r?.locked)
  // Canlı kayıt (`req`, proje koleksiyonundan) henüz gelmediyse bağ / doğrulama durumu BİLİNMİYOR:
  // "üst yok / test yok / doğrulanamaz" gibi yanıltıcı bir eksik bildirilmez; koleksiyon gelince
  // çipler ve doğrulama rozeti görünür (koleksiyonlar sayfa çizildikten sonra arka planda yüklenir).
  const chipsShown = !editing && Boolean(req)
  const compact = !editing && ctx.presentation?.compact !== false
  const title = !editing && (r?.title?.trim() || markFields?.title) && (
    <p data-anchor-field="title" className="text-sm font-semibold text-ui-text">
      {mark('title') || r?.title}
    </p>
  )
  const description = r?.description || ''
  const body =
    !editing &&
    (markFields?.description || description
      ? richField('description', description, {
          type: 'requirement',
          id: r?.id,
          version: r?.version,
        })
      : !title && <p className="text-sm italic text-ui-text-3">{t('docView.noDescription')}</p>)
  // Keep long paragraphs, tables and images at full width. Render each review anchor only once.
  const inlineBody = compact && !title && description.length <= 200 && isPlainHtml(description)
  return (
    <div className="group relative outline-none" {...common}>
      {gutter}
      {dropLine('before')}
      <article
        className={`rounded-lg bg-ui-surface px-3.5 ${pad} shadow-e1 ${ring} ${lockedByOther ? 'border-l-4 border-l-ui-violet' : ''} ${coverage ? 'outline outline-1 outline-dashed outline-ui-err' : ''} ${highlight}`}
        data-testid="req-block"
      >
        <div className="writing-requirement-line flex flex-wrap items-center gap-1.5">
          {check}
          <span
            className="font-mono text-[13px] font-bold text-ui-accent-soft-fg"
            data-testid="req-code"
          >
            {r?.text_id}
          </span>
          {compact && (title || inlineBody) && (
            <div className="min-w-0 flex-[1_1_10rem]">{title || body}</div>
          )}
          {markers}
          {actions}
          {!editing && r && ctx.presentation?.fields?.length > 0 && (
            <RequirementFields record={req || r} fields={ctx.presentation.fields} />
          )}
        </div>
        {editing && <div className="writing-requirement-editor mt-1.5">{editor}</div>}
        {!compact && title && <div className="mt-1.5">{title}</div>}
        {!inlineBody && body && <div className="mt-0.5">{body}</div>}
        {chipsShown && (
          <TraceChips
            node={node}
            record={req}
            trace={trace}
            locked={approvedLocked}
            ctx={ctx}
            t={t}
          />
        )}
      </article>
      {strip}
      {meta && !editing && <BlockReviewBar node={node} meta={meta} />}
      {dropLine('after')}
    </div>
  )
}

// Bellekleme: uretilen nesneler (ind, lock, meta, trace, verification...) DEGERE gore karsilastirilir;
// `epoch` veri degisimini bildirir (menuler canli veriden uretilir). Islev prop'u yoktur.
export default memo(SpecBlockImpl, (p, n) => {
  for (const k of Object.keys(n)) {
    // change: işlemler looseEqual derinliğinden derindedir; nesne girdiler değişince yenilenir.
    if (k === 'node' || k === 'req' || k === 'epoch' || k === 'editor' || k === 'change') {
      if (!Object.is(p[k], n[k])) return false
    } else if (!looseEqual(p[k], n[k])) return false
  }
  return true
})
