import LivePeople from './LivePeople.jsx'
import ContextActions, { actionTarget } from '../ui/ContextActions.jsx'
// ============================================================================
//  SpecBlock.jsx — Şartname görünümündeki TEK düğüm: başlık, metin, gereksinim,
//  test maddesi ya da kaynak madde (clause). Erişilebilirlik: kapsayıcı
//  `role=tree`, blok `role=treeitem` (aria-level, aria-selected, roving tabindex).
//  Eylemler SpecContext'ten gelir; blok yalnız kendi verisiyle yeniden çizilir.
// ============================================================================
import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import TestDefinition from '../tests/TestDefinition.jsx'
import TadSections from './TadSections.jsx'
import { attachStepFields } from './tadSteps.js'
import '../../styles/motion-shell.css'
import { getModel } from '../../utils/dataModelStore.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge } from '../ui/index.js'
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
import { applyAnchorMarks, captureAnchor } from '../review/anchor.js'
import WritingBadges from './writing/WritingBadges.jsx'
import { RequirementFields } from './WritingLayout.jsx'
import QuickInsert from './writing/QuickInsert.jsx'
import { SectionInfo } from './writing/SectionGuidance.jsx'
import { BLOCK_ACTION_ICONS } from '../common/actionIcons.js'
import ChangeGutter from './changes/ChangeGutter.jsx'
import BlockChangeStrip from './changes/BlockChangeStrip.jsx'
import InlineRedline from './changes/InlineRedline.jsx'
import { compactOps, isPlainHtml } from './changes/changeModel.js'
import { formatDateTime, stripHtml } from '../../utils/format.js'
import { leftover, numberWidth } from './documentModel.js'
// Başlık metni tekrarlıyor mu: çıktılar da aynı kuralı kullanır.
import { titleRepeatsText } from '../../../../backend/src/itemTitle.js'

// İlk satırdaki her şey (kutu, ok, numara, kod, ad, düğmeler) 24 px'lik tek satırda durur; kutunun iç
// boşluğu iki yanda 16 px'tir. Ok ve onay kutusu 24 px'lik düğmedir ama 16 px yer tutar.
const FOLD_BUTTON =
  'ui-focus -mx-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-ui-text-2 hover:bg-ui-surface-3 hover:text-ui-text print:hidden'
const CODE =
  'spec-code mr-1 shrink-0 font-mono text-[13px] font-semibold leading-6 text-ui-accent-soft-fg'
// Telefonda ad kendi satırına iner, düğmeler kodun yanında kalır.
const TITLE_BOX = 'min-w-0 flex-[1_1_10rem] max-sm:order-1 max-sm:basis-full'
const PLAIN_CODE = 'font-mono text-xs font-medium leading-6 text-ui-text-2 [overflow-wrap:anywhere]'
const HEADING_SIZE = ['text-[17px]', 'text-[15px]', 'text-sm']
const CARD_PAD = { compact: 'py-2', comfortable: 'py-4' }
const TEXT_PAD = { compact: 'py-0.5', comfortable: 'py-1.5' }

/** Yerinde düzenlenen blok türleri: kalem, menüdeki "Düzenle", çift tık. */
const EDIT_KINDS = ['requirement', 'heading', 'text', 'clause', 'testItem']
/** Bir kerede en çok bu kadar madde taşınır, kaldırılır ya da değiştirilir. */
const BULK_LIMIT = 200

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
  const { t } = useLang()
  const ctx = useSpec()
  // İşaretler bloğu yeniden çizmez: menü açılırken okunur.
  const [, readSelection] = useState(0)
  const k = node.kind
  // İşaretli satırın menüsü işaretlilerin hepsine uygulanır.
  const selection = ctx.selectionOf?.(node.id) || { count: 1, sameKind: true }
  const many = selection.count > 1
  const bulkRow = (label, reason) => ({
    label: many ? t('spec.bulk.n', { label, n: selection.count }) : label,
    primary: many,
    ...(many && (selection.count > BULK_LIMIT || reason)
      ? {
          disabled: true,
          description: selection.count > BULK_LIMIT ? t('spec.bulk.max') : reason,
        }
      : null),
  })
  // Başka belgeye taşıma yalnız belge yöneticisinindir (sunucu: 403
  // DOCUMENT_MANAGER_REQUIRED); tür değişimi düzenleyebilen herkesindir.
  const manager = ctx.docManager !== false
  const canMove = canStructure && !(ctx.tad && node.attributes?.tadCategory)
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
  const additions = []
  if (canStructure && !removalPending && !ctx.qdmsLocked) {
    const add = (key, kind, where, text) => {
      if (!ctx.canInsertRelative?.(node, where, kind)) return
      let label = text
      if (kind === 'heading') {
        const number = ctx.headingNumber?.(node, where)
        label = number ? t('spec.insert.numbered', { label, number }) : label
      }
      additions.push({
        key,
        label,
        primary: true,
        ...lockedProps,
        onSelect: () => ctx.onInsertRelative(node.id, where, kind),
      })
    }
    const heading = k === 'heading'
    const inside = heading ? 'lastChild' : 'after'
    if (ctx.canAddTadCategory && ctx.tad?.definitionsId === node.id) {
      additions.push({
        key: 'tad-category',
        label: t('spec.s.addCategory'),
        primary: true,
        ...lockedProps,
        onSelect: ctx.addTadCategory,
      })
    }
    add('testItem-new', 'testItem-new', inside, t('spec.s.addTest'))
    add('requirement-new', 'requirement-new', inside, t('spec.s.addRequirement'))
    add('text', 'text', heading ? 'firstChild' : 'after', t('spec.s.addText'))
    const section = t('spec.insert.section')
    const subheading = t('spec.insert.subheading')
    add('heading', 'heading', 'after', section)
    add('subheading', 'heading', 'lastChild', subheading)
    if (k === 'clause') add('clause', 'clause', 'after', t('spec.s.addClause'))
  }
  const items = [
    canEdit &&
      !held &&
      !removalPending &&
      EDIT_KINDS.includes(k) && {
        key: 'edit',
        label: t('spec.act.edit'),
        shortcut: 'Enter',
        primary: true,
        onSelect: () => ctx.onStartEdit(node.id),
      },
    ...additions,
    hasItemPanel(k) &&
      canEdit &&
      !held &&
      !removalPending &&
      !ctx.qdmsLocked &&
      ctx.onBulkFields && {
        key: 'fields',
        ...bulkRow(t('spec.bulk.fields'), selection.sameKind ? '' : t('spec.bulk.sameKind')),
        onSelect: () => ctx.onBulkFields(node.id),
      },
    (many || k === 'text') &&
      canMove &&
      !ctx.qdmsLocked &&
      !removalPending &&
      ctx.onMoveText && {
        key: 'moveText',
        ...bulkRow(t('spec.bulk.move')),
        ...lockedProps,
        onSelect: () => ctx.onMoveText(node.id),
      },
    k === 'testItem' &&
      !node.tadNumber &&
      tabs?.runs && {
        key: 'definition',
        label: definitionOpen ? t('spec.s.hideTestDefinition') : t('spec.s.showTestDefinition'),
        onSelect: toggleDefinition,
      },
    tabs?.item && {
      key: 'links',
      label: t('spec.act.links'),
      onSelect: () => ctx.onPanel(node.id, 'links'),
    },
    tabs?.runs && {
      key: 'runs',
      label: t('spec.s.viewTestRuns'),
      onSelect: () => ctx.onPanel(node.id, 'runs'),
    },
    tabs && {
      key: 'comments',
      label: t('spec.s.openComments'),
      onSelect: () => ctx.onPanel(node.id, 'comments'),
    },
    // Gözden geçiren metni değiştirmez, önerir. Öneri yorum kutusunda yazılır.
    tabs &&
      ctx.canSuggest?.(node) && {
        key: 'suggest',
        label: t('spec.act.suggest'),
        icon: <IconEdit size={14} />,
        onSelect: () => ctx.onSuggest(node.id),
      },
    tabs?.item && {
      key: 'history',
      label: t('spec.s.openHistory'),
      onSelect: () => ctx.onPanel(node.id, 'history'),
    },
    canStructure &&
      k === 'clause' &&
      ctx.onPromote && {
        key: 'promote',
        ...lockedProps,
        label: t('spec.s.convertToRequirement'),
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
        label: t('spec.s.deriveInLinkedDocument'),
        onSelect: () => ctx.onDerive(node.id),
      },
    ...(canEdit ? blockItemJobs(node, ctx, t) : []),
    canMove &&
      k !== 'requirement' &&
      k !== 'testItem' && {
        key: 'indent',
        ...lockedProps,
        label: t('spec.act.indent'),
        shortcut: 'Tab',
        separatorBefore: true,
        onSelect: () => ctx.onStructure('indent', node.id),
      },
    canMove &&
      !(ctx.tad?.grouped && k === 'testItem') && {
        key: 'outdent',
        ...lockedProps,
        label: t('spec.act.outdent'),
        shortcut: '⇧Tab',
        onSelect: () => ctx.onStructure('outdent', node.id),
      },
    canMove && {
      key: 'up',
      ...lockedProps,
      label: t('spec.act.moveUp'),
      shortcut: 'Alt+↑',
      onSelect: () => ctx.onStructure('up', node.id),
    },
    canMove && {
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
    // Tek kaldırma satırı. Çöp kutusu seçeneği aynı pencerededir (SpecDocument deleteTarget).
    canStructure && {
      key: 'delete',
      ...bulkRow(t(many ? 'spec.bulk.remove' : 'spec.act.removeItem')),
      ...lockedProps,
      shortcut: many ? undefined : 'Del',
      danger: true,
      separatorBefore: true,
      onSelect: () => (many ? ctx.onBulkRemove(node.id) : ctx.onStructure('delete', node.id)),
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
      ? ['comments', 'suggest', 'links', 'history']
      : k === 'testItem'
        ? ['definition', 'runs', 'links']
        : ['moveText', 'comments', 'suggest', 'history']
  const priority = (item) => {
    if (item.key === 'edit') return -2
    if (item.primary) return -1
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
      onOpen={() => readSelection((n) => n + 1)}
      testId={`block-menu-${node.id}`}
      trigger={<IconMore size={16} />}
    />
  )
}

// ---- Gereksinim iz çipleri ------------------------------------------------------
// Her maddede yinelenir: çerçevesiz ve sessiz, zemini üzerine gelince belirir.
const chipBase =
  'ui-focus inline-flex h-6 items-center gap-1 rounded-md px-2 text-xs font-medium enabled:hover:bg-ui-surface-3 enabled:hover:text-ui-text'
const chipOk = 'text-ui-text-2'
// Eksik bağ bir hata değil, yapılacak iştir (kırmızı yalnız "Kaldı").
const chipMissing = 'text-ui-text-3'
const chipSuspect = 'text-ui-warn'
const chipCode = 'font-mono'
const ALL_TRACES = { parents: true, children: true, tests: true }

/** Eksik üst ya da alt bağ. Bağ kurabilen kişi Bağlantılar sekmesindeki formu buradan açar. */
function MissingChip({ icon, label, action, onAdd, testId }) {
  if (!onAdd)
    return (
      <span className={`${chipBase} ${chipMissing}`} data-testid={testId}>
        {icon}
        {label}
      </span>
    )
  return (
    <button
      type="button"
      className={`${chipBase} ${chipMissing}`}
      data-testid={testId}
      title={action}
      aria-label={`${label}. ${action}`}
      onClick={onAdd}
    >
      {icon}
      {label}
      <IconPlus size={12} />
    </button>
  )
}

function TraceChips({ node, record, trace, locked, panelAvailable, ctx, t }) {
  const req = node.requirement
  const onOpen = ctx.onOpenRecord
  const use = ctx.traceUse || ALL_TRACES
  const openLinks = panelAvailable && ctx.onPanel ? () => ctx.onPanel(node.id, 'links') : null
  const addLink = (kind) =>
    panelAvailable && ctx.canLink?.(node) ? () => ctx.onAddLink(node.id, kind) : undefined
  // Kilitli (onaylı) gereksinime bağı yalnız proje lideri ekler (sunucu: APPROVAL_LOCKED).
  const canWriteTest = Boolean(ctx.related?.(node)?.test) && (!locked || Boolean(ctx.isLead))
  const parents = trace?.parents || []
  const children = trace?.children || []
  const tests = trace?.tests || []
  const suspectChild = children.some((c) => c.suspect)
  const childCodes = children.map((c) => c.node.text_id).join(', ')
  // Planlanan yöntemi test içermeyen maddede (ör. yalnız Analiz) "Test yok" denmez.
  const testGap = use.tests && tests.length === 0 && expectsTest(record || req)
  // Veri modeli: birincil ust kurali olmayan tip kok; altina gereksinim baglanabilen tip alt bag bekler.
  const m = getModel()
  const isRoot = Boolean(req?.type) && m.hasType(req.type) && m.canBeRoot(req.type)
  const expectsChildren =
    Boolean(req?.type) && m.treeChildTypes(req.type, { active: false }).length > 0
  return (
    <div className="-mx-2 mt-2 flex flex-wrap items-center gap-2" data-testid="trace-chips">
      {parents.map((p) => (
        <button
          key={p.linkId}
          type="button"
          className={`${chipBase} ${p.suspect ? chipSuspect : chipOk}`}
          title={`${[t('spec.trace.parent'), p.node.title].filter(Boolean).join(': ')}${p.suspect ? ` — ${t('shell.trace.suspect')}` : ''}`}
          data-suspect={p.suspect || undefined}
          onClick={(e) =>
            // Şüphenin nedeni Bağlantılar sekmesindedir.
            p.suspect && openLinks ? openLinks() : onOpen('requirement', p.node.id, e)
          }
        >
          <IconArrowUp size={12} />
          <span className={chipCode}>{p.node.text_id}</span>
          {p.suspect && (
            <>
              <span aria-hidden="true">!</span>
              <span className="sr-only">{t('shell.trace.suspect')}</span>
            </>
          )}
        </button>
      ))}
      {parents.length === 0 && !isRoot && use.parents && (
        <MissingChip
          icon={<IconArrowUp size={12} />}
          label={t('spec.trace.noParent')}
          action={t('spec.trace.addParent')}
          onAdd={addLink('satisfies-up')}
          testId="trace-missing-parent"
        />
      )}
      {children.length > 0 ? (
        <button
          type="button"
          className={`${chipBase} ${suspectChild ? chipSuspect : chipOk}`}
          title={[t('spec.trace.openLinks'), childCodes, suspectChild && t('shell.trace.suspect')]
            .filter(Boolean)
            .join(' — ')}
          data-suspect={suspectChild || undefined}
          data-testid="trace-children"
          disabled={!openLinks}
          onClick={openLinks || undefined}
        >
          <IconArrowDown size={12} />
          {t('spec.trace.children', { n: children.length })}
          {suspectChild && (
            <>
              <span aria-hidden="true">!</span>
              <span className="sr-only">{t('shell.trace.suspect')}</span>
            </>
          )}
        </button>
      ) : (
        expectsChildren &&
        use.children && (
          <MissingChip
            icon={<IconArrowDown size={12} />}
            label={t('spec.trace.noChildren')}
            action={t('spec.trace.addChild')}
            onAdd={addLink('satisfies-down')}
            testId="trace-missing-children"
          />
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
          <IconFlask size={12} />
          <span className={chipCode}>{x.node.text_id}</span>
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
            className={`${chipBase} ${chipMissing}`}
            data-testid="trace-missing-tests"
            title={t('tf.write')}
            aria-label={t('tf.write.chip')}
            onClick={(e) => {
              e.stopPropagation()
              ctx.onVerifyingTest(node.id)
            }}
          >
            <IconFlask size={12} />
            {t('ver.unverifiable')}
            <IconPlus size={12} />
          </button>
        ) : (
          <span className={`${chipBase} ${chipMissing}`} data-testid="trace-missing-tests">
            <IconFlask size={12} />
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
  foldedSections,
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
  const showDefinition =
    k === 'testItem' && (Boolean(node.tadNumber) || definitionOpen) && ctx.panelTabs?.(node)?.runs
  const lockedByOther = lock && !lock.mine
  // Düzenleyemeyen kişide eski sürümden kalan parça kapalı gelir. Varlığı her zaman yazar.
  const [leftoverOpen, setLeftoverOpen] = useState(false)
  const folds = leftover(node) && !canEdit && !editing
  const folded = folds && !leftoverOpen && !hit
  const leftoverLine = folds && !hit && (
    <p className="text-xs italic text-ui-text-2" data-testid="leftover">
      {folded && `${t('spec.src.leftover')} `}
      <button
        type="button"
        className="ui-focus rounded font-semibold not-italic text-ui-accent-soft-fg hover:underline"
        aria-expanded={!folded}
        onClick={() => setLeftoverOpen((open) => !open)}
      >
        {t(folded ? 'spec.src.leftover.show' : 'spec.src.leftover.hide')}
      </button>
    </p>
  )
  const introKey = k === 'text' && node.attributes?.commonSection?.key
  const introAction =
    introKey &&
    {
      kimlik: t('spec.s.editIdentificationAndPurpose'),
      amac: t('spec.s.editPurpose'),
      konu: t('spec.s.editSubject'),
      giris: t('spec.s.editIntroduction'),
      sistem: t('spec.s.editSystemOverview'),
      ozet: t('spec.s.editDocumentOverview'),
    }[introKey]
  const ring = selected
    ? 'spec-selected-surface'
    : lockedByOther
      ? 'ring-1 ring-ui-violet/60'
      : 'ring-1 ring-ui-line'
  const pad = CARD_PAD[density] || 'py-3'
  // --- Değişiklik izleme ---
  const removalPending = Boolean(change?.tags?.some((x) => x.kind === 'removed' && x.pending))
  const markFields = !editing ? change?.marks?.fields || null : null
  // Üzerine yorum yazılmış sözcüklerin altı noktalı çizilir. Sözcüğe bağlı olmayan yorumda bloğun
  // sol kenarı çizilir. İkisi bir arada çıkmaz.
  const root = useRef(null)
  const anchors = !editing ? meta?.anchors : null
  useLayoutEffect(() => {
    const el = root.current
    if (!el || !anchors?.length) return undefined
    const shown = anchors.filter((a) => !markFields?.[a.field])
    applyAnchorMarks(el, shown, 'ui-anchor-soft')
    return () => applyAnchorMarks(el, [], 'ui-anchor-soft')
  })
  const rootClass = `group relative rounded-lg outline-none${
    !editing && meta?.threads > 0 && !anchors?.length ? ' ui-anchor-soft-block' : ''
  }`
  // Metni tekrarlayan başlık yazılmaz. İşaretli ya da yorumlu başlık görünür kalır.
  const itemRecord = node.requirement || node.testCase
  const repeats = useMemo(
    () => titleRepeatsText(itemRecord?.title, stripHtml(itemRecord?.description)),
    [itemRecord?.title, itemRecord?.description],
  )
  const titleHidden = repeats && !markFields?.title && !anchors?.some((a) => a.field === 'title')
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
        <div data-anchor-field={field} className="text-sm leading-6 text-ui-text">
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
  const startByDoubleClick = (e) => {
    if (editing || !canEdit || lockedByOther || !EDIT_KINDS.includes(k)) return
    if (!e.currentTarget.contains(e.target)) return
    if (
      e.target.closest(
        'button,a,input,label,textarea,select,summary,[contenteditable="true"],[data-tad-section]',
      )
    )
      return
    // Seçilen sözcük imlecin yeri olur. Seçim kalkmazsa yorum çubuğu da açılır.
    const caret = captureAnchor(e.currentTarget)
    window.getSelection?.()?.removeAllRanges()
    ctx.onStartEdit(node.id, null, caret)
  }
  const common = {
    ref: root,
    id: `spec-node-${node.id}`,
    'data-node-id': node.id,
    'data-kind': k,
    role: 'treeitem',
    'aria-level': node.depth + 1,
    'aria-selected': selected,
    'data-spec-editing': editing ? '' : undefined,
    tabIndex: selected ? 0 : -1,
    onClick: select,
    onDoubleClick: startByDoubleClick,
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
      ...(meta?.review?.muted && !selected ? { opacity: 0.45 } : null),
    },
  }
  const dropLine = (pos) =>
    pos === 'after' && (dropHint?.pos === 'intoFirst' || dropHint?.pos === 'into') ? (
      <div
        data-testid={dropHint.pos === 'intoFirst' ? 'drop-into-first' : 'drop-into-last'}
        className={`pointer-events-none absolute bottom-0 left-6 right-0 z-10 border-b-2 text-xs font-semibold ${dropHint.valid ? 'border-ui-ok text-ui-ok' : 'border-ui-err text-ui-err'}`}
      >
        <span className="absolute bottom-0 right-0 rounded-t bg-ui-surface px-2 py-1">
          {dropHint.valid
            ? dropHint.pos === 'intoFirst'
              ? t('spec.s.firstUnderHeadingLabel')
              : t('spec.s.endOfSection')
            : t('spec.s.cannotMoveHere')}
        </span>
      </div>
    ) : (
      dropHint &&
      dropHint.pos === pos && (
        <div
          aria-hidden="true"
          data-testid={`drop-${pos}`}
          className={`absolute left-0 right-0 z-10 h-0.5 ${pos === 'before' ? '-top-1' : '-bottom-1'} ${
            dropHint.valid ? 'bg-ui-ok' : 'bg-ui-err'
          }`}
        >
          {dropHint.valid && (
            <span className="pointer-events-none absolute bottom-0 right-0 z-10 rounded-t bg-ui-surface px-2 py-1 text-xs font-semibold text-ui-ok">
              {pos === 'before'
                ? t('spec.s.before')
                : node.kind === 'heading'
                  ? t('spec.s.afterSection')
                  : t('spec.s.after')}
            </span>
          )}
        </div>
      )
    )
  const narrLocked = narrativeLockedBlock(ctx, node)
  // Üzerine gelince beliren simge (sürükle) yerini HEP tutar: yalnız saydamlığı
  // değişir, blokta hiçbir şey kaymaz / boyut değiştirmez. Görünmezken tıklanmaz (dokunmatikte ilk
  // dokunuş bloğu "üzerine gelinmiş" yapar, simgeler belirir; sonraki dokunuş simgeye gider).
  const hoverIcon =
    'ui-focus inline-flex h-6 w-6 shrink-0 items-center justify-center rounded opacity-0 pointer-events-none transition-opacity hover:bg-ui-surface-3 focus-visible:opacity-100 group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto'
  const handle = canStructure && !editing && !(ctx.tad && node.attributes?.tadCategory) && (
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
  const check = !ctx.qdmsLocked && (hasItemPanel(k) || k === 'clause') && !editing && (
    <label className="ui-check-hit -mx-1">
      <input
        type="checkbox"
        checked={checked}
        onChange={() => ctx.onToggleCheck(node.id)}
        aria-label={t('spec.select.block', {
          code:
            node.requirement?.text_id || req?.text_id || node.clauseNo || node.number || node.id,
        })}
        className="h-4 w-4 shrink-0 accent-[rgb(var(--ui-accent))]"
        data-testid={`check-${node.id}`}
      />
    </label>
  )
  const markers = (
    <div className="flex min-h-6 min-w-0 flex-wrap items-center gap-2 empty:hidden">
      <WritingBadges state={writing} />
      {fresh && (
        <Badge tone="info" glyph="↻" data-testid="marker-live" title={t('spec.live.badge.hint')}>
          {t('spec.live.badge')}
        </Badge>
      )}
      {ind?.changed && !node.attributes?.sourceChanged && (
        <Badge tone="warn" glyph="!" data-testid="marker-changed">
          {t('spec.ind.changed')}
        </Badge>
      )}
      {node.attributes?.sourceChanged && ind?.changed && (
        <Badge
          tone="warn"
          glyph="!"
          data-testid="marker-source-changed"
          title={t('spec.src.changed.hint')}
        >
          {t('spec.src.changed')}
        </Badge>
      )}
      {ind?.removed && !folded && (
        <Badge
          tone="warn"
          glyph="!"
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
    </div>
  )
  // Sağ grup: [sürükle] [ekle] [düzenleyen kişi] [düzenle] [⋯] — solda yalnız aç/kapa, numara ve içerik kalır.
  // Son simge metnin sağ çizgisinde biter.
  const actions = (
    <div
      className="-mr-1 ml-auto flex min-h-6 shrink-0 items-center gap-1"
      data-testid={`block-actions-${node.id}`}
    >
      {handle}
      {!editing && canStructure && !ctx.qdmsLocked && !removalPending && (
        <QuickInsert node={node} writing={writing} />
      )}
      {(lock || people?.length > 0) && (
        <LivePeople
          people={people}
          kind="item"
          nodeId={node.id}
          lock={lock?.owned === false ? null : lock?.lock}
          mine={lock?.mine}
        />
      )}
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
      {!editing && canEdit && !lockedByOther && EDIT_KINDS.includes(k) && (
        <button
          type="button"
          onClick={() => ctx.onStartEdit(node.id)}
          aria-label={introAction || t('spec.act.edit')}
          title={introAction || t('spec.act.edit')}
          data-testid={`edit-${node.id}`}
          className={
            introAction
              ? 'ui-focus inline-flex max-w-32 items-center gap-1 rounded px-1 py-1 text-xs font-medium text-ui-accent hover:underline print:hidden'
              : 'ui-focus inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-ui-text-3 hover:bg-ui-surface-3 hover:text-ui-text print:hidden'
          }
        >
          <IconEdit size={14} />
          {introAction}
        </button>
      )}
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

  const size = HEADING_SIZE[Math.min(node.depth || 0, 2)]
  // --- Başlık ---
  if (k === 'heading') {
    const category = ctx.tad && node.attributes?.tadCategory
    const addCategory = ctx.canAddTadCategory && ctx.tad?.definitionsId === node.id
    const addCase = ctx.canAddTadCase && ctx.tad?.caseIds.has(node.id)
    return (
      <div className={rootClass} {...common} data-heading-id={node.id}>
        {gutter}
        {dropLine('before')}
        <div
          className={`flex items-start gap-2 rounded-lg px-4 py-1 ${ring} ${selected ? 'bg-ui-surface' : 'ring-transparent'} ${highlight}`}
        >
          <button
            type="button"
            onClick={() => ctx.onToggleCollapse(node.id)}
            aria-expanded={!collapsed}
            aria-label={t(collapsed ? 'spec.expand' : 'spec.collapse')}
            className={FOLD_BUTTON}
            data-testid={`collapse-${node.id}`}
          >
            <IconChevron size={14} className={collapsed ? '' : 'rotate-90'} />
          </button>
          <span
            data-testid="spec-number"
            style={numberWidth(node.depth)}
            className={`${size} mr-1 shrink-0 font-semibold leading-6 tabular-nums text-ui-text-2`}
          >
            {node.number}
          </span>
          {editing ? (
            <div className="min-w-0 flex-1">{editor}</div>
          ) : (
            <div
              className={`flex min-w-0 flex-1 items-start gap-x-2 ${category || addCategory || addCase ? 'flex-wrap' : ''}`}
            >
              <h3
                data-anchor-field="heading"
                className={`${size} min-w-0 font-semibold leading-6 text-ui-text [overflow-wrap:anywhere]`}
              >
                {mark('heading') || node.heading || (
                  <span className="italic text-ui-text-3">{t('spec.heading.empty')}</span>
                )}
              </h3>
              {category?.role === 'cases' && category.code && (
                <span className={PLAIN_CODE}>{category.code}</span>
              )}
              {guide && !removalPending && (
                <SectionInfo
                  section={guide}
                  canWrite={canWriteGuide}
                  blocked={guideBlocked}
                  onAction={ctx.onGuideAction}
                />
              )}
              {(addCategory || addCase) && !removalPending && !lockedByOther && (
                <button
                  type="button"
                  className="ui-focus inline-flex h-6 items-center gap-1 rounded-md px-2 text-xs font-semibold text-ui-accent-soft-fg hover:bg-ui-accent-soft"
                  onClick={(e) => {
                    e.stopPropagation()
                    if (addCategory) ctx.addTadCategory()
                    else ctx.addTadCase(node.id)
                  }}
                >
                  <IconPlus size={12} />
                  {addCategory ? t('spec.s.addCategory') : t('spec.s.newTest')}
                </button>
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
      <div className={rootClass} {...common}>
        {gutter}
        {dropLine('before')}
        <div
          className={`flex items-start gap-2 rounded-lg px-4 ${TEXT_PAD[density] || 'py-1'} ${ring} ${selected ? 'bg-ui-surface' : 'ring-transparent'} ${highlight}`}
        >
          <div className="min-w-0 flex-1">
            {leftoverLine}
            {folded ? null : editing ? (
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
      <div className={rootClass} {...common}>
        {gutter}
        {dropLine('before')}
        <div
          className={`rounded-lg bg-ui-surface-2 px-4 ${pad} ${ring} ${highlight}`}
          data-testid="clause-block"
        >
          <div className="flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1">
            {check}
            <Badge tone="violet" data-testid="clause-badge">
              {t('spec.clause')}
            </Badge>
            {node.clauseNo && <span className={PLAIN_CODE}>{node.clauseNo}</span>}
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
          <div className="mt-1">
            {leftoverLine}
            {folded ? null : editing ? (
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
              className="mt-2 rounded-md bg-ui-warn-bg px-2 py-1 text-xs text-ui-warn"
              data-testid="source-new-text"
            >
              <span className="font-semibold">{t('spec.src.newText')}: </span>
              {a.sourceText}
            </p>
          )}
          {!editing && canStructure && (
            <div className="-mx-2 mt-2 flex">
              <button
                type="button"
                onClick={() => ctx.onPromote(node.id)}
                aria-disabled={narrLocked || undefined}
                title={narrLocked ? t('ekf.approved.locked') : undefined}
                data-testid={`promote-${node.id}`}
                className={`ui-focus inline-flex h-6 items-center rounded-md px-2 text-xs font-medium ${
                  narrLocked
                    ? 'cursor-not-allowed text-ui-text-3'
                    : 'text-ui-accent-soft-fg hover:bg-ui-accent-soft'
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
    const sectionKey = editor?.props?.tadSection
    const editMain = editing && !sectionKey
    const addressedSteps =
      showDefinition && node.tadNumber && tc
        ? attachStepFields(Array.isArray(tc.steps) ? tc.steps : [], tc.attributes)
        : undefined
    const sameLine = ctx.presentation?.compact !== false
    const title = !node.tadNumber && !titleHidden && (
      <p data-anchor-field="title" className="text-sm font-semibold leading-6 text-ui-text">
        {mark('title') || tc?.title}
      </p>
    )
    return (
      <div
        className={rootClass}
        {...common}
        data-heading-id={node.tadNumber && showDefinition ? node.id : undefined}
      >
        {gutter}
        {dropLine('before')}
        <div
          className={
            node.tadNumber
              ? `rounded-lg px-4 py-1 ${ring} ${selected ? 'bg-ui-surface' : 'ring-transparent'} ${highlight}`
              : `rounded-lg bg-ui-surface px-4 ${pad} shadow-e1 ${ring} ${highlight}`
          }
          data-testid="testitem-block"
        >
          <div className="writing-requirement-line flex flex-wrap items-start gap-x-2">
            {node.tadNumber ? (
              <>
                {!editMain && (
                  <div className="flex min-w-0 flex-1 items-start gap-2">
                    {showDefinition && tc ? (
                      <button
                        type="button"
                        onClick={() => ctx.onToggleCollapse(node.id)}
                        aria-expanded={!collapsed}
                        aria-label={
                          t(collapsed ? 'spec.expand' : 'spec.collapse') + ' ' + node.tadNumber
                        }
                        disabled={editing}
                        className={FOLD_BUTTON}
                      >
                        <IconChevron size={14} className={collapsed ? '' : 'rotate-90'} />
                      </button>
                    ) : (
                      <span className="w-4 shrink-0" />
                    )}
                    <span
                      style={numberWidth(node.depth)}
                      className={`${size} mr-1 shrink-0 font-semibold leading-6 tabular-nums text-ui-text-2`}
                    >
                      {node.tadNumber}
                    </span>
                    <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                      <h3
                        data-anchor-field="title"
                        className={`${size} min-w-0 font-semibold leading-6 text-ui-text [overflow-wrap:anywhere]`}
                      >
                        {mark('title') || tc?.title || t('spec.s.untitledTest')}
                      </h3>
                      <span className={PLAIN_CODE}>{tc?.text_id}</span>
                    </div>
                  </div>
                )}
                {editMain && <span className={PLAIN_CODE}>{tc?.text_id}</span>}
              </>
            ) : (
              <>
                <span
                  className="inline-flex h-6 w-4 shrink-0 items-center justify-center text-ui-text-3"
                  title={t('spec.kind.testItem')}
                >
                  <IconFlask size={14} />
                  <span className="sr-only">{t('spec.kind.testItem')}</span>
                </span>
                <span className={CODE}>{tc?.text_id}</span>
                {sameLine && !editMain && title && <div className={TITLE_BOX}>{title}</div>}
              </>
            )}

            {markers}
            {actions}
          </div>
          {editMain ? (
            <div className="mt-1">{editor}</div>
          ) : (
            <>
              {!sameLine && title && <div className="mt-1">{title}</div>}
              {!collapsed && (markFields?.description || tc?.description) && (
                <div className="mt-1">
                  {richField('description', tc?.description || '', {
                    type: 'testcase',
                    id: tc?.id,
                    version: tc?.version,
                  })}
                </div>
              )}
              {!node.tadNumber && showDefinition && tc && <TestDefinition row={tc} />}
              {!node.tadNumber && !showDefinition && tc?.steps?.length > 0 && (
                <p className="mt-1 text-xs leading-6 text-ui-text-3" data-testid="testitem-steps">
                  {t('tbl2.test.stepCount', { n: tc.steps.length })}
                </p>
              )}
            </>
          )}
        </div>
        {node.tadNumber && showDefinition && tc && (!collapsed || sectionKey) && (
          <TadSections
            outline={{
              nodeId: node.id,
              folded: foldedSections,
              toggle: ctx.onToggleCollapse,
              start:
                !editing && canEdit && !lockedByOther && !removalPending
                  ? (key) => ctx.onStartEdit(node.id, key)
                  : null,
              active: sectionKey,
              editor: sectionKey ? editor : null,
            }}
            number={node.tadNumber}
            stepRows={addressedSteps}
            attributes={tc.attributes}
            preconditions={tc.preconditions}
            projectId={ctx.projectId}
            documentId={ctx.documentId}
            testCaseId={node.testCaseId || tc.id}
            testVersion={tc.version}
            testType={tc.type}
          >
            <TestDefinition row={{ ...tc, preconditions: '' }} addressedSteps={addressedSteps} />
          </TadSections>
        )}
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
  const title = !editing && !titleHidden && (r?.title?.trim() || markFields?.title) && (
    <p data-anchor-field="title" className="text-sm font-semibold leading-6 text-ui-text">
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
    <div className={rootClass} {...common}>
      {gutter}
      {dropLine('before')}
      <article
        className={`rounded-lg bg-ui-surface px-4 ${pad} shadow-e1 ${ring} ${coverage ? 'outline outline-1 outline-dashed outline-ui-err' : ''} ${highlight}`}
        data-testid="req-block"
      >
        <div className="writing-requirement-line flex flex-wrap items-start gap-x-2">
          {check}
          <span className={CODE} data-testid="req-code">
            {r?.text_id}
          </span>
          {compact && (title || inlineBody) && <div className={TITLE_BOX}>{title || body}</div>}
          {!editing && r && ctx.presentation?.fields?.length > 0 && (
            <RequirementFields record={req || r} fields={ctx.presentation.fields} />
          )}
          {markers}
          {actions}
        </div>
        {editing && <div className="writing-requirement-editor mt-1">{editor}</div>}
        {!compact && title && <div className="mt-1">{title}</div>}
        {!inlineBody && body && <div className="mt-1">{body}</div>}
        {/* Bağlar arkadan gelir; yeri baştan ayrılır, alttaki maddeler kaymaz. */}
        {!editing && !req && ctx.recordsPending && <div aria-hidden="true" className="mt-2 h-6" />}
        {chipsShown && (
          <TraceChips
            node={node}
            record={req}
            trace={trace}
            locked={approvedLocked}
            panelAvailable={panelAvailable}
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
    if (
      k === 'node' ||
      k === 'req' ||
      k === 'epoch' ||
      k === 'editor' ||
      k === 'change' ||
      k === 'foldedSections'
    ) {
      if (!Object.is(p[k], n[k])) return false
    } else if (!looseEqual(p[k], n[k])) return false
  }
  return true
})
