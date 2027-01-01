// ============================================================================
//  Snapshots.jsx  —  Sürüm Yönetimi (Snapshot) sayfası.
//  PM: yeni snapshot alma, silme, listeleme.
//  Personel: listeleme, salt-okunur detay görüntüleme.
//  Issue #8: Sürüm Yönetimi (Snapshot) Altyapısı.
//
//  Issue #128 — BASELINE: snapshot'a sürüm etiketi (v1.0/SRR/PDR/CDR),
//  açıklama ve "resmî baseline" işareti eklenir. Baseline DONDURULUR
//  (normal yoldan silinemez), GERİ YÜKLENEBİLİR (önizleme + zorunlu gerekçe +
//  otomatik güvenlik kopyası) ve KARŞILAŞTIRILABİLİR (baseline ↔ baseline ya
//  da baseline ↔ canlı; CSV/PDF olarak dışa aktarılır).
//
//  KAPSAM: baseline tüm projeyi ya da yalnızca seçili MODÜLLERİ (sol menü
//  sayfaları) dondurabilir. Birden fazla modül seçilirse her modül için ayrı
//  bir baseline alınır ve hepsi tek bir BASELINE SET altında toplanır
//  (DOORS davranışı). Geri yükleme yalnızca baseline'ın kapsamına dokunur;
//  önizlemeden seçilen kayıtlarla KISMİ geri yükleme de yapılabilir.
// ============================================================================
import Mark from '../components/common/Mark.jsx'
import { BAR_ICONS } from '../components/common/actionIcons.js'
import { typeLabel, statusLabel, linkTypeLabel } from '../utils/valueLabels.js'
import { localizeBuiltinAttributes } from '../utils/attributeLabels.js'
import HeadingHelp from '../components/common/HeadingHelp.jsx'
import { useState, useMemo, useRef, useContext } from 'react'
import { useInRouterContext, useSearchParams } from 'react-router-dom'
import ContextActions, { actionTarget } from '../components/ui/ContextActions.jsx'
import { ClassificationProject } from '../context/documentClassification.js'
import { useApp } from '../context/AppContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import { fieldLabel, rawFieldName } from '../components/baselines/baselineUtils.js'
import { auditValueLabel, fixedReason } from '../utils/serverText.js'
import EnTerm from '../components/common/EnTerm.jsx'
import { baselineName, snapshotModuleLabel, snapshotTypeLabel } from '../utils/baselineLabels.js'
import { useAuth } from '../context/AuthContext.jsx'
import {
  formatDateTime,
  getDisplayLabel,
  humanizeIds,
  localDay,
  truncate,
} from '../utils/format.js'
import {
  IconHistory,
  IconPlus,
  IconTrash,
  IconEye,
  IconReset,
  IconEdit,
  IconDownload,
  IconLock,
  IconLoader,
} from '../components/common/Icons.jsx'
import Modal from '../components/common/Modal.jsx'
import { HierarchyByCodePanel } from '../components/common/HierarchyCheckCard.jsx'
import { TABLE, TAB_STRIP, TD, TD_TOOL, TH } from '../components/common/pageClasses.js'
import {
  Button,
  EmptyState,
  Input,
  SkeletonRows,
  Tabs,
  tabPanelProps,
} from '../components/ui/index.js'
import { emitNotice } from '../utils/notify.js'
import { pageNavLabel } from '../utils/pageLabels.js'
import ReasonModal from '../components/common/ReasonModal.jsx'
import Pill, { AttrBadge } from '../components/common/Badge.jsx'
import { getSnapshot, getRestorePreview, getSnapshotDiff } from '../services/dataService.js'
import BlLink, { baselinesHref } from '../components/baselines/BlLink.jsx'
import {
  DIFF_ENTITY_TYPES,
  buildDiffPrintHtml,
  diffToCsv,
  filterEntries,
  formatDiffValue,
  slugifyLabel,
} from '../utils/baselineDiff.js'
import { REQ_PAGES, TEST_PAGES, BASELINE_MODULES } from '../utils/constants.js'
import { reqPageConfig, testPageConfig } from '../utils/pageConfig.js'
import OutcomeIcon from '../components/ui/OutcomeIcon.jsx'
import useOutcomeSignal from '../components/ui/useOutcomeSignal.js'

// Detay modali sayfa boyutu (sunucu en fazla 5000 kabul eder; varsayilan 2000).
const SNAPSHOT_ITEMS_PAGE = 2000

/** `pruned`: saklama politikasiyla silinen kopyalar — dizi (kayitlar) ya da sayi. */
export function prunedCount(pruned) {
  if (Array.isArray(pruned)) return pruned.length
  return Number.isFinite(Number(pruned)) ? Number(pruned) : 0
}

const READINESS_LABELS = {
  suspectLinks: 'snapshot.readiness.suspectLinks',
  unapprovedRequirements: 'snapshot.readiness.unapprovedRequirements',
  unapprovedTests: 'snapshot.readiness.unapprovedTests',
}

/** Onkosul ozetindeki 0'dan buyuk sayisal anahtarlar [anahtar, deger]. */
export function readinessEntries(readiness) {
  if (!readiness || typeof readiness !== 'object') return []
  return Object.entries(readiness).filter(([, v]) => typeof v === 'number' && v > 0)
}

function readinessLabel(key, t) {
  if (READINESS_LABELS[key]) return t(READINESS_LABELS[key])
  // Bilinmeyen anahtar: camelCase -> "camel case" (yine de gosterilir).
  return key.replace(/([A-Z])/g, ' $1').toLowerCase()
}

const dash = <span className="text-slate-300 dark:text-slate-600">—</span>

/** Proje kaydının neyi saklamadığı. Kayıt penceresinde uyarı olarak en üstte durur. */
function ProjectScopeNote({ warn = false }) {
  const { t } = useLang()
  return (
    <p
      className={
        warn ? 'rounded-md bg-ui-warn-bg px-3 py-2 text-sm text-ui-text' : 'text-sm text-ui-text-2'
      }
      data-testid="snapshot-project-coverage"
    >
      {t('snapshot.scopeNote')} {t('snapshot.scopeNoteHistory')}
    </p>
  )
}

const TAB_ENTITY = {
  requirements: 'requirement',
  testcases: 'testcase',
  glossary: 'glossary',
  links: 'link',
}
const tabTypes = new Set(Object.values(TAB_ENTITY))

function SnapshotCounts({ snapshot, total, tabCount }) {
  const { lang, t } = useLang()
  const en = lang === 'en'
  const extra = total - tabCount
  const totalLabel = t('snapshot.totalItems', { count: total })
  if (extra === 0) return <p className="text-sm text-ui-text-2">{totalLabel}</p>
  // Only a complete legacy response can stand in for the server's full counts.
  const counts = new Map()
  const add = (type, count) => {
    if (tabTypes.has(type) || !Number.isInteger(count) || count <= 0) return
    const label = snapshotTypeLabel(type, t)
    counts.set(label, (counts.get(label) || 0) + count)
  }
  if (snapshot.itemCounts) {
    for (const [type, count] of Object.entries(snapshot.itemCounts)) add(type, count)
  } else if (snapshot.items?.length === total) {
    for (const item of snapshot.items) add(item.entityType, 1)
  }
  if ([...counts.values()].reduce((sum, n) => sum + n, 0) !== extra) {
    return (
      <p className="text-sm text-ui-text-2">
        {totalLabel} ·{' '}
        {en
          ? 'The full category breakdown is unavailable.'
          : 'Tüm kategorilerin dağılımı alınamadı.'}
      </p>
    )
  }
  return (
    <details data-testid="snapshot-counts" className="text-sm text-ui-text-2">
      <summary className="ui-focus cursor-pointer font-medium">
        {totalLabel} ·{' '}
        {en
          ? `${tabCount} in tabs · ${extra} additional records`
          : `Sekmelerde ${tabCount} · ${extra} ek kayıt`}
      </summary>
      <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
        {[...counts].map(([label, count]) => (
          <li key={label}>
            {label} · {count}
          </li>
        ))}
      </ul>
    </details>
  )
}

function SnapshotDetailModal({ open, snapshot, onClose, onLoadMore, loadingMore = false }) {
  const { t, lang } = useLang()
  const [activeTab, setActiveTab] = useState('requirements')

  // Snapshot items'leri entityType'a göre grupla (useMemo before early return)
  const itemsByType = useMemo(() => {
    const grouped = {
      requirements: [],
      testcases: [],
      glossary: [],
      links: [],
      attributeDefs: [],
      navLayout: null,
    }
    if (!snapshot?.items) return grouped
    for (const item of snapshot.items) {
      if (item.entityType === 'requirement') grouped.requirements.push(item)
      else if (item.entityType === 'testcase') grouped.testcases.push(item)
      else if (item.entityType === 'glossary') grouped.glossary.push(item)
      else if (item.entityType === 'link') grouped.links.push(item)
      else if (item.entityType === 'attributeDef') grouped.attributeDefs.push(item.data)
      else if (item.entityType === 'navLayout') grouped.navLayout = item.data
    }
    grouped.attributeDefs.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    return grouped
  }, [snapshot?.items])

  // Modular öznitelik sütunları: o anki CANLI şema değil, snapshot'ın KENDİ
  // yakaladığı tanımlar kullanılır — böylece sonradan silinen/yeniden
  // adlandırılan öznitelikler bile bu snapshot'ta doğru görünür.
  const reqAttrDefs = useMemo(
    () =>
      itemsByType.attributeDefs.filter(
        (d) => d.entityType === 'requirement' || d.entityType === 'both',
      ),
    [itemsByType.attributeDefs],
  )
  const tcAttrDefs = useMemo(
    () =>
      itemsByType.attributeDefs.filter(
        (d) => d.entityType === 'testcase' || d.entityType === 'both',
      ),
    [itemsByType.attributeDefs],
  )

  // Sayfa görünen adı — Hierarchy.jsx / TestCases.jsx / Sidebar.jsx ile AYNI
  // mantık (özel ad > varsayılan i18n etiketi, tip filtresi varsa sonek).
  const pageLabel = (item) => {
    const base = item.label || pageNavLabel(t, item.pageKey)
    return base
  }
  const groupLabel = (g) => (g.nameKey ? t(g.nameKey) : g.name)

  // Bir menü sayfasının o snapshot'taki gereksinim/test HAVUZUNDAN hangi
  // kayıtları gösterdiği — Hierarchy.jsx / TestCases.jsx ile AYNI filtre
  // mantığı (tip + alan), ama CANLI veri yerine snapshot'ın kendi verisi
  // üzerinde çalışır.
  const pageItemsFor = (item, pool) => {
    const reqCfg = reqPageConfig(item.pageKey)
    if (reqCfg) {
      const types = reqCfg.allTypes
      return pool.filter(
        (r) =>
          types.includes(r.data.type) && (!item.fieldFilter || r.data.field === item.fieldFilter),
      )
    }
    const testCfg = testPageConfig(item.pageKey)
    if (testCfg) {
      return pool.filter(
        (tc) =>
          testCfg.allTypes.includes(tc.data.type) &&
          (!item.fieldFilter || tc.data.field === item.fieldFilter),
      )
    }
    return []
  }

  // Kullanıcı talebi: "sadece tek büyük havuz değil, o an hangi menü
  // sayfasında neyin olduğunu da görmek istiyorum". Bu yüzden Requirements /
  // Test Cases sekmeleri artık TEK tablo değil, yakalanan menü grup/sayfa
  // sırasıyla BİREBİR eşleşen ayrı bölümler halinde render edilir. Menü
  // yakalanmamış eski bir snapshot ise (navLayout yok) sections boş döner ve
  // eski düz-liste davranışına sorunsuzca geri düşülür.
  const buildSections = (matchesPageKey, pool) => {
    const nav = itemsByType.navLayout
    if (!nav) return { sections: [], unassigned: pool }
    const flatNavItems = [
      ...(nav.groups || []).flatMap((g) =>
        g.items.map((it) => ({ gLabel: groupLabel(g), item: it })),
      ),
      ...(nav.ungrouped || []).map((it) => ({ gLabel: null, item: it })),
    ]
    const sections = []
    const matchedIds = new Set()
    for (const { gLabel, item } of flatNavItems) {
      if (!matchesPageKey(item.pageKey)) continue
      const items = pageItemsFor(item, pool)
      for (const it of items) matchedIds.add(it.entityId)
      sections.push({
        key: item.id || item.pageKey,
        groupLabel: gLabel,
        pageTitle: pageLabel(item),
        items,
      })
    }
    const unassigned = pool.filter((p) => !matchedIds.has(p.entityId))
    return { sections, unassigned }
  }

  if (!open || !snapshot) return null

  // Sunucu sayfali doner (itemCounts = tip basina GERCEK sayi, itemsTotal = toplam):
  // sekme sayaclari yuklenen satirlara degil sunucu sayilarina dayanir.
  const countOf = (type, loaded) => snapshot.itemCounts?.[type] ?? loaded
  const loadedCount = (snapshot.items || []).length
  const totalCount =
    snapshot.itemsTotal ??
    snapshot.itemsPage?.total ??
    (snapshot.itemCounts
      ? Object.values(snapshot.itemCounts).reduce((sum, n) => sum + n, 0)
      : loadedCount)
  const hasMore = Boolean(snapshot.itemsPage?.hasMore)

  const reqSectionData = buildSections((k) => Boolean(REQ_PAGES[k]), itemsByType.requirements)
  const tcSectionData = buildSections((k) => Boolean(TEST_PAGES[k]), itemsByType.testcases)

  const tabs = [
    {
      key: 'requirements',
      label: t('snapshot.tabRequirements'),
      count: countOf('requirement', itemsByType.requirements.length),
    },
    {
      key: 'testcases',
      label: t('snapshot.tabTestCases'),
      count: countOf('testcase', itemsByType.testcases.length),
    },
    {
      key: 'glossary',
      label: t('snapshot.tabGlossary'),
      count: countOf('glossary', itemsByType.glossary.length),
    },
    {
      key: 'links',
      label: t('snapshot.tabLinks'),
      count: countOf('link', itemsByType.links.length),
    },
  ]

  // Öznitelik hücresi: değer snapshot anındaki 'attributes' torbasından okunur
  // (canlı veriden değil) — bkz. EntityTable.jsx ile aynı sözleşme.
  const attrCell = (def, d) => {
    const value = (d.attributes || {})[def.key]
    return (
      <td key={def.id} className="px-4 py-3 text-sm text-center">
        {value != null && value !== '' ? <AttrBadge def={def} value={value} /> : dash}
      </td>
    )
  }

  const renderItem = (item) => {
    const d = item.data
    if (item.entityType === 'requirement') {
      return (
        <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
          <td className="whitespace-nowrap px-4 py-3 text-sm font-mono text-slate-600 dark:text-slate-400">
            {d.text_id}
          </td>
          <td className="px-4 py-3 text-sm text-slate-900 dark:text-white max-w-sm">
            {(() => {
              const { text: displayTitle, isFallback } = getDisplayLabel(d)
              return isFallback ? (
                <div className="font-normal">{displayTitle}</div>
              ) : (
                <div className="truncate">{displayTitle}</div>
              )
            })()}
          </td>
          <td className="px-4 py-3 text-sm text-center">
            <Pill>{typeLabel(d.type, t)}</Pill>
          </td>
          <td className="px-4 py-3 text-sm text-center">
            <Pill>{statusLabel(d.status, t)}</Pill>
          </td>
          {reqAttrDefs.map((def) => attrCell(def, d))}
        </tr>
      )
    }
    if (item.entityType === 'testcase') {
      return (
        <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
          <td className="whitespace-nowrap px-4 py-3 text-sm font-mono text-slate-600 dark:text-slate-400">
            {d.text_id}
          </td>
          <td className="px-4 py-3 text-sm text-slate-900 dark:text-white max-w-sm">
            {(() => {
              const { text: displayTitle, isFallback } = getDisplayLabel(d)
              return isFallback ? (
                <div className="font-normal">{displayTitle}</div>
              ) : (
                <div className="truncate">{displayTitle}</div>
              )
            })()}
          </td>
          <td className="px-4 py-3 text-sm text-center">
            <Pill>{typeLabel(d.type, t)}</Pill>
          </td>
          <td className="px-4 py-3 text-sm text-center">
            <Pill>{statusLabel(d.status, t)}</Pill>
          </td>
          {tcAttrDefs.map((def) => attrCell(def, d))}
        </tr>
      )
    }
    if (item.entityType === 'glossary') {
      return (
        <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
          <td className="whitespace-nowrap px-4 py-3 text-sm font-mono text-slate-600 dark:text-slate-400">
            {d.text_id}
          </td>
          <td className="px-4 py-3 text-sm text-slate-900 dark:text-white">{d.term}</td>
          <td className="px-4 py-3 text-sm max-w-xs truncate" colSpan={4}>
            {d.definition}
          </td>
        </tr>
      )
    }
    // link
    return (
      <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
        <td className="whitespace-nowrap px-4 py-3 text-sm font-mono text-slate-600 dark:text-slate-400">
          {d.text_id || d.id?.slice(0, 8)}
        </td>
        <td className="px-4 py-3 text-sm text-slate-900 dark:text-white">
          {linkTypeLabel(d.type, t)}
        </td>
        <td className="px-4 py-3 text-sm text-slate-500 dark:text-slate-400" colSpan={3}>
          {d.fromTextId || d.fromId?.slice(0, 8)} → {d.toTextId || d.toId?.slice(0, 8)}
        </td>
      </tr>
    )
  }

  const thCell = (key, label, extra) => (
    <th
      key={key}
      className="px-4 py-3 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider"
      {...extra}
    >
      {label}
    </th>
  )

  const reqHeadCells = (
    <>
      {thCell('text_id', t('snapshot.thTextId'))}
      {thCell('title', t('snapshot.thTitle'))}
      {thCell('type', t('snapshot.thType'))}
      {thCell('status', t('snapshot.thStatus'))}
      {localizeBuiltinAttributes(reqAttrDefs, t).map((def) => thCell(def.id, def.label))}
    </>
  )
  const tcHeadCells = (
    <>
      {thCell('text_id', t('snapshot.thTextId'))}
      {thCell('title', t('snapshot.thTitle'))}
      {thCell('type', t('snapshot.thType'))}
      {thCell('status', t('snapshot.thStatus'))}
      {localizeBuiltinAttributes(tcAttrDefs, t).map((def) => thCell(def.id, def.label))}
    </>
  )
  const glossaryHeadCells = (
    <>
      {thCell('text_id', t('snapshot.thTextId'))}
      {thCell('term', t('snapshot.thTerm'))}
      {thCell('definition', t('snapshot.thDefinition'), { colSpan: 4 })}
    </>
  )
  const linksHeadCells = (
    <>
      {thCell('link_id', t('snapshot.thLinkId'))}
      {thCell('link_type', t('snapshot.thLinkType'))}
      {thCell('link_detail', t('snapshot.thLinkDetail'), { colSpan: 3 })}
    </>
  )

  // Tek bir bölümün (sayfanın) tablosu — hem düz sekmelerde (Sözlük/Bağlar)
  // hem de menü sayfasına göre bölünmüş Requirements/Test Cases satırlarında
  // aynı bileşen kullanılır.
  const DataTable = ({ headCells, items, emptyVariant = 'section' }) => {
    if (items.length === 0) {
      if (emptyVariant === 'full') {
        return (
          <div className="flex flex-col items-center justify-center gap-2 py-12 text-slate-400">
            <IconHistory size={30} />
            <p>
              {t('snapshot.noItems', {
                type: snapshotTypeLabel(TAB_ENTITY[activeTab], t).toLocaleLowerCase(lang),
              })}
            </p>
          </div>
        )
      }
      return (
        <div className="flex items-center justify-center py-6 text-sm text-slate-400">
          {t('snapshot.sectionEmpty')}
        </div>
      )
    }
    return (
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead className="bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-700">
            <tr>{headCells}</tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
            {items.map(renderItem)}
          </tbody>
        </table>
      </div>
    )
  }

  // Menü sayfasına göre bölünmüş görünüm: her sayfa kendi başlığı + kendi
  // tablosuyla, sidebar'daki SIRAYLA render edilir. navLayout yakalanmamış
  // eski bir snapshot ise (sections boş) tek düz tabloya geri düşer.
  const SectionedView = ({ sectionData, headCells, pool }) => {
    if (sectionData.sections.length === 0) {
      return (
        <div className="card overflow-hidden">
          <DataTable headCells={headCells} items={pool} emptyVariant="full" />
        </div>
      )
    }
    return (
      <div className="space-y-4">
        {sectionData.sections.map((sec) => (
          <div key={sec.key} className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5 dark:border-slate-700">
              <div className="text-sm">
                {sec.groupLabel && (
                  <span className="mr-1.5 font-semibold uppercase tracking-wide text-slate-400 text-xs">
                    {sec.groupLabel} ·
                  </span>
                )}
                <span className="font-bold text-slate-800 dark:text-slate-100">
                  {sec.pageTitle}
                </span>
              </div>
              <Pill>{sec.items.length}</Pill>
            </div>
            <DataTable headCells={headCells} items={sec.items} />
          </div>
        ))}
        {sectionData.unassigned.length > 0 && (
          <div className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5 dark:border-slate-700">
              <span className="text-sm font-bold text-slate-800 dark:text-slate-100">
                {t('snapshot.notOnAnyPage')}
              </span>
              <Pill>{sectionData.unassigned.length}</Pill>
            </div>
            <DataTable headCells={headCells} items={sectionData.unassigned} />
          </div>
        )}
      </div>
    )
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('snapshot.modalTitle', { name: baselineName(snapshot.name, t) })}
      subtitle={t('snapshot.modalSub', { date: formatDateTime(snapshot.createdAt) })}
      maxWidth="max-w-6xl"
      footer={
        <div className="flex items-center justify-end gap-3">
          <button onClick={onClose} className="btn-secondary">
            {t('common.close')}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <ProjectScopeNote />
        <SnapshotCounts
          snapshot={snapshot}
          total={totalCount}
          tabCount={tabs.reduce((sum, tab) => sum + tab.count, 0)}
        />
        {/* Sekme çubuğu */}
        <Tabs
          as="nav"
          idPrefix="snap-detail"
          ariaLabel={t('snapshot.tabsLabel')}
          value={activeTab}
          onChange={setActiveTab}
          className={TAB_STRIP}
          tabs={tabs.map((tab) => ({
            key: tab.key,
            content: (
              <>
                {tab.label} <Pill>{tab.count}</Pill>
              </>
            ),
          }))}
        />

        <div {...tabPanelProps('snap-detail', activeTab)}>
          {/* Requirements / Test Cases: menü sayfasına göre bölünmüş görünüm —
            kullanıcı talebi: "tek büyük havuz değil, o an hangi sayfada
            neyin olduğunu da görebilmeliyim". */}
          {activeTab === 'requirements' && (
            <SectionedView
              sectionData={reqSectionData}
              headCells={reqHeadCells}
              pool={itemsByType.requirements}
            />
          )}
          {activeTab === 'testcases' && (
            <SectionedView
              sectionData={tcSectionData}
              headCells={tcHeadCells}
              pool={itemsByType.testcases}
            />
          )}
          {activeTab === 'glossary' && (
            <div className="card overflow-hidden">
              <DataTable
                headCells={glossaryHeadCells}
                items={itemsByType.glossary}
                emptyVariant="full"
              />
            </div>
          )}
          {activeTab === 'links' && (
            <div className="card overflow-hidden">
              <DataTable headCells={linksHeadCells} items={itemsByType.links} emptyVariant="full" />
            </div>
          )}
        </div>

        {/* Sayfalama: oge kumesi sayfa sayfa yuklenir (sunucu itemsPage). */}
        {hasMore && (
          <div
            data-testid="snapshot-items-more"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/30 dark:text-amber-300"
          >
            <span>{t('snapshot.itemsPartial', { loaded: loadedCount, total: totalCount })}</span>
            <button
              type="button"
              className="btn-secondary btn-sm"
              disabled={loadingMore}
              onClick={onLoadMore}
              data-testid="snapshot-items-load-more"
            >
              {loadingMore ? t('snapshot.itemsLoading') : t('snapshot.itemsLoadMore')}
            </button>
          </div>
        )}

        {/* Özet */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-slate-500 dark:text-slate-400">
          <span className="font-mono text-slate-400">
            {t('snapshot.createdAt', { date: formatDateTime(snapshot.createdAt) })}
          </span>
        </div>
      </div>
    </Modal>
  )
}

// `modules` bos dizi = TUM PROJE kapsami (backend de `modules` verilmemis
// istegi proje kapsami sayar). Tek modul -> modul baseline'i; birden fazla
// modul -> modul basina bir baseline + hepsini toplayan BASELINE SET.
const EMPTY_FORM = {
  name: '',
  label: '',
  description: '',
  isBaseline: false,
  reason: '',
  modules: [],
}

/**
 * Kapsam secimi: tum proje ya da secili moduller. Modul = sol menu sayfasi
 * (BASELINE_MODULES); anahtarlar backend'e AYNEN gonderilir.
 */
function ScopePicker({ modules, onChange, t }) {
  const projectWide = modules.length === 0
  const toggle = (key) =>
    onChange(modules.includes(key) ? modules.filter((m) => m !== key) : [...modules, key])

  return (
    <div data-testid="snapshot-scope">
      <span
        id="snap-scope-label"
        className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1"
      >
        {t('snapshot.scopeLabel')}
      </span>
      <div
        role="group"
        aria-labelledby="snap-scope-label"
        className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700"
      >
        <label className="flex items-start gap-2.5">
          <input
            type="radio"
            className="mt-0.5"
            checked={projectWide}
            onChange={() => onChange([])}
            data-testid="scope-project"
          />
          <span>
            <span className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
              {t('snapshot.scopeProject')}
            </span>
            <span className="block text-xs text-slate-500 dark:text-slate-400">
              {t('lang.code') === 'en' ? 'Records from all modules.' : 'Tüm modüllerdeki kayıtlar.'}
            </span>
          </span>
        </label>

        <label className="flex items-start gap-2.5">
          <input
            type="radio"
            className="mt-0.5"
            checked={!projectWide}
            // Modul kapsamina gecerken bos birakmak anlamsiz olurdu: ilk
            // modul otomatik secilir, kullanici degistirir.
            onChange={() => onChange([BASELINE_MODULES[0].key])}
            data-testid="scope-module"
          />
          <span>
            <span className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
              {t('snapshot.scopeModule')}
            </span>
            <span className="block text-xs text-slate-500 dark:text-slate-400">
              {t('snapshot.scopeModuleHint')}
            </span>
          </span>
        </label>

        {!projectWide && (
          <div className="ml-6 grid gap-1 sm:grid-cols-2" data-testid="scope-module-list">
            {BASELINE_MODULES.map((m) => (
              <label key={m.key} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={modules.includes(m.key)}
                  onChange={() => toggle(m.key)}
                  data-testid={`scope-module-${m.key}`}
                />
                <span className="text-slate-700 dark:text-slate-200">{t(`module.${m.key}`)}</span>
              </label>
            ))}
          </div>
        )}

        {/* Birden fazla modul, DOORS'taki "baseline set" demektir. */}
        {modules.length > 1 && (
          <p
            className="ml-6 rounded-md bg-brand-50 px-2 py-1 text-xs font-semibold text-brand-700 dark:bg-brand-900/30 dark:text-brand-300"
            data-testid="scope-set-note"
          >
            {t('snapshot.scopeSetNote', { n: modules.length })}
          </p>
        )}
      </div>
    </div>
  )
}

/** Listedeki kapsam / sürüm / set rozetleri. */
function ScopeBadges({ snap, t }) {
  const modules = Array.isArray(snap.modules) && snap.modules.length ? snap.modules : null
  // Aşama 5a: belge baseline'ı — kapsam "Belge" + belge kodu (proje geri yükleme / farkı yok).
  if (snap.scope === 'document') {
    return (
      <>
        <span data-testid={`snapshot-scope-${snap.id}`} className="text-xs text-ui-text-2">
          {t('bl.snap.scopeDocument')}
          {snap.document?.code ? `: ${snap.document.code}` : ''}
        </span>
        {(snap.documentVersionLabel || snap.versionLabel) && (
          <span
            data-testid={`snapshot-docversion-${snap.id}`}
            className="font-mono text-xs text-ui-text-2"
          >
            {snap.documentVersionLabel || snap.versionLabel}
          </span>
        )}
      </>
    )
  }
  return (
    <>
      <span data-testid={`snapshot-scope-${snap.id}`} className="text-xs text-ui-text-2">
        {modules
          ? modules.map((m) => snapshotModuleLabel(m, t)).join(', ')
          : t('snapshot.scopeProjectBadge')}
      </span>
      {/* Surum numarasi modul bazlidir: her modulun sayaci ayri ilerler. */}
      {snap.version != null && (
        <span data-testid={`snapshot-version-${snap.id}`} className="text-xs text-ui-text-2">
          {t('snapshot.versionBadge', { n: snap.version })}
        </span>
      )}
      {snap.set?.name && (
        <span data-testid={`snapshot-set-${snap.id}`} className="text-xs text-ui-text-2">
          {snap.set.name}
        </span>
      )}
    </>
  )
}

/** Belge baseline'ı mı (Aşama 5a)? Proje geri yükleme ve farkı bunlar için DOCUMENT_BASELINE ile reddedilir. */
const isDocBaseline = (snap) => snap?.scope === 'document'

function SnapshotActions({ snap, children, onScope, onView, onRestore, onEdit, busy }) {
  const { t } = useLang()
  const controls = useRef(null)
  const doc = isDocBaseline(snap)
  const managed =
    doc &&
    (snap.document?.rights?.qdmsManaged ||
      snap.document?.qdmsManaged ||
      snap.qdmsManaged ||
      snap.readOnly)
  return (
    <div className="flex items-center justify-end gap-2" ref={controls}>
      {children}
      <ContextActions
        label={baselineName(snap.name, t)}
        items={[
          { key: 'scope', label: t('snapshot.showScope'), onSelect: onScope },
          doc
            ? snap.documentId && {
                key: 'document',
                label: t('bl.snap.openCompare'),
                onSelect: () => controls.current?.querySelector('a[data-baseline-link]')?.click(),
              }
            : {
                key: 'view',
                label: t('snapshot.view'),
                onSelect: onView,
                disabled: busy,
              },
          onEdit &&
            !managed && {
              key: 'edit',
              label: t('snapshot.editMeta'),
              disabled: busy,
              onSelect: onEdit,
            },
          onRestore &&
            !doc && {
              key: 'restore',
              glyph: 'toBaseline',
              label: t('snapshot.restore'),
              disabled: busy,
              separatorBefore: true,
              danger: true,
              onSelect: onRestore,
            },
        ]}
      />
    </div>
  )
}

const KINDS = ['all', 'baseline', 'document', 'manual', 'safety']
const NO_PARAMS = new URLSearchParams()

/** Açık sekme. Adreste `?kind=document` gibi durur, bağlantı sayfayı o sekmeyle açar. */
function useKindFilter() {
  const inRouter = useInRouterContext()
  const [local, setLocal] = useState('all')
  // Yönlendirici bağlamı bileşenin ömrü boyunca değişmez, kanca sırası kararlıdır.
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const [params, setParams] = inRouter ? useSearchParams() : [NO_PARAMS, null]
  if (!setParams) return [local, setLocal]
  const kind = params.get('kind')
  const setKind = (next) =>
    setParams(
      (prev) => {
        const query = new URLSearchParams(prev)
        if (next === 'all') query.delete('kind')
        else query.set('kind', next)
        return query
      },
      { replace: true },
    )
  return [KINDS.includes(kind) ? kind : 'all', setKind]
}

/** Kaydı kimin alabildiği. Kişi listesi okunamadıysa ad da "atanmamış" da yazılmaz. */
function whoSaves(people, t) {
  const names = people.filter((p) => p.roleKey === 'pm' && p.name).map((p) => p.name)
  if (names.length === 0) return t(people.length ? 'snapshot.onlyLeadNone' : 'snapshot.onlyLeadAny')
  const shown = names.slice(0, 3).join(', ')
  return t('snapshot.onlyLead', {
    names: names.length > 3 ? t('spec.waiting.more', { names: shown, n: names.length - 3 }) : shown,
  })
}

export default function SnapshotsPage() {
  const {
    snapshots,
    loading,
    createSnapshot,
    deleteSnapshot,
    updateSnapshot,
    restoreSnapshot,
    projectId,
    assignees,
  } = useApp()
  const { t } = useLang()
  const { isProjectLead } = useAuth()
  const project = useContext(ClassificationProject)
  const [scopeId, setScopeId] = useState(null)
  const scope = scopeId && snapshots.find((row) => row.id === scopeId)
  const [viewing, setViewing] = useState(false)
  // UI-21: olusturan kisi ham UUID yerine ad olarak gosterilir.
  const creatorName = (id) => {
    if (!id) return t('common.unknown')
    const u = (assignees || []).find((a) => a.id === id)
    return u?.name || u?.username || humanizeIds(id, null)
  }
  const [modalOpen, setModalOpen] = useState(false)
  const [form, setForm] = useState(EMPTY_FORM)
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)
  const [selectedSnapshot, setSelectedSnapshot] = useState(null)
  // Silme oncesi zorunlu gerekce (izlenebilirlik) — bkz. ReasonModal.
  const [deleteTarget, setDeleteTarget] = useState(null)
  // Issue #128 ---------------------------------------------------------------
  const [editTarget, setEditTarget] = useState(null) // ust veri duzenleme
  const [restorePlan, setRestorePlan] = useState(null) // { snap, plan } onizleme
  const [restoreReasonFor, setRestoreReasonFor] = useState(null)
  const [restoreResult, setRestoreResult] = useState(null)
  const [diffOpen, setDiffOpen] = useState(false)
  // BSL-29: tur suzgeci (hepsi | baseline | elle | guvenlik kopyasi).
  const [kindFilter, setKindFilter] = useKindFilter()
  const [documentSearch, setDocumentSearch] = useState('')
  // DOM-15: baseline sonrasi onkosul ozeti (engellemez uyari).
  const [readiness, setReadiness] = useState(null)
  const [loadingMore, setLoadingMore] = useState(false)

  // Sunucu bu uclarda PM ister; matriste `manage_snapshots` anahtari yoktur.
  const canManageSnapshots = isProjectLead
  // Geri yukleme TUM proje verisini degistirir: backend yalnizca PM'e izin
  // verir (requirePM), arayuz de ayni cizgiyi tutar.
  const canRestore = isProjectLead

  const closeForm = () => {
    setModalOpen(false)
    setForm(EMPTY_FORM)
    setFormError('')
  }

  const handleCreate = async () => {
    if (!form.name.trim()) return
    setBusy(true)
    setFormError('')
    try {
      const created = await createSnapshot({
        name: form.name.trim(),
        label: form.label.trim() || undefined,
        description: form.description.trim(),
        isBaseline: form.isBaseline,
        reason: form.reason.trim() || undefined,
        // Bos liste = tum proje: backend `modules` verilmemis istegi proje
        // kapsami sayar.
        modules: form.modules.length > 0 ? form.modules : undefined,
      })
      closeForm()
      announceSnapshotResult(created)
    } catch (e) {
      setFormError(e?.message || t('snapshot.createFailed'))
    } finally {
      setBusy(false)
    }
  }

  // Yanit: `pruned` (saklama politikasiyla silinen eski kopyalar; dizi ya da sayi)
  // -> bilgi toast'i; `readiness` (baseline onkosullari) -> engellemez uyari.
  const announceSnapshotResult = (res) => {
    const n = prunedCount(res?.pruned)
    if (n > 0) emitNotice('snapshot.prunedInfo', 'info', { count: n })
    setReadiness(readinessEntries(res?.readiness).length > 0 ? res.readiness : null)
  }

  const handleDelete = (snap) => setDeleteTarget(snap)
  const confirmDelete = async (reason) => {
    // Baseline dondurulmustur: silme ancak ozel izinle (force) gecer.
    await deleteSnapshot(deleteTarget.id, reason, Boolean(deleteTarget.isBaseline))
    setDeleteTarget(null)
  }

  // Geri yukleme: ONCE onizleme (hicbir sey yazmaz), sonra gerekce, sonra
  // uygulama. Kullanici kac kaydin degisecegini gormeden onay veremez.
  const openRestore = async (snap) => {
    if (!canRestore || isDocBaseline(snap) || busy || viewing || restorePlan || restoreReasonFor)
      return
    setBusy(true)
    try {
      // Onizleme SALT OKUNURDUR; kismi secim de bu listeden (entries) yapilir.
      const plan = await getRestorePreview(projectId, snap.id)
      setRestorePlan({ snap, plan })
    } catch (e) {
      emitNotice('toast.raw', 'error', { text: e?.message || t('snapshot.previewFailed') })
    } finally {
      setBusy(false)
    }
  }

  // Kismi geri yukleme: onizlemede secilen kayitlar. null = TAM restore.
  const confirmRestore = async (reason) => {
    const { snap, selection } = restoreReasonFor
    const result = await restoreSnapshot(snap.id, reason, selection)
    setRestoreReasonFor(null)
    setRestorePlan(null)
    setRestoreResult({ snap, result })
    const n = prunedCount(result?.pruned)
    if (n > 0) emitNotice('snapshot.prunedInfo', 'info', { count: n })
  }

  const handleView = async (snap) => {
    if (viewing || busy || isDocBaseline(snap)) return
    setViewing(true)
    try {
      // Sayfali detay: ilk sayfa (sunucu varsayilani 2000) + tip bazli sayilar; gerisi "daha fazla yukle" ile.
      const detail = await getSnapshot(projectId, snap.id)
      setSelectedSnapshot(detail)
    } catch (e) {
      emitNotice('toast.raw', 'error', { text: e?.message || t('snapshot.detailFailed') })
    } finally {
      setViewing(false)
    }
  }

  const loadMoreItems = async () => {
    const cur = selectedSnapshot
    if (!cur || loadingMore) return
    setLoadingMore(true)
    try {
      const more = await getSnapshot(projectId, cur.id, {
        itemsSkip: (cur.items || []).length,
        itemsTake: SNAPSHOT_ITEMS_PAGE,
      })
      setSelectedSnapshot((prev) =>
        prev && prev.id === cur.id
          ? {
              ...prev,
              items: [...(prev.items || []), ...(more.items || [])],
              itemsPage: more.itemsPage,
              itemCounts: more.itemCounts ?? prev.itemCounts,
              itemsTotal: more.itemsTotal ?? prev.itemsTotal,
            }
          : prev,
      )
    } catch (e) {
      emitNotice('toast.raw', 'error', { text: e?.message || t('snapshot.detailFailed') })
    } finally {
      setLoadingMore(false)
    }
  }

  // Tur suzgeci: baseline'lar guvenlik kopyalarinin altinda gomulmesin (BSL-29).
  const kindOf = (snap) =>
    snap.isBaseline ? 'baseline' : snap.kind === 'safety' ? 'safety' : 'manual'
  const kindCounts = useMemo(() => {
    const c = { all: snapshots.length, baseline: 0, document: 0, manual: 0, safety: 0 }
    for (const sn of snapshots) {
      c[kindOf(sn)] += 1
      if (isDocBaseline(sn) && sn.isBaseline) c.document += 1
    }
    return c
  }, [snapshots])
  const documentTab = kindFilter === 'document'
  const visibleSnapshots = useMemo(() => {
    if (kindFilter === 'all') return snapshots
    if (!documentTab) return snapshots.filter((sn) => kindOf(sn) === kindFilter)
    const normalize = (value) => value.toLowerCase().replace(/ı|i\u0307/g, 'i')
    const query = normalize(documentSearch.trim())
    return snapshots.filter(
      (sn) =>
        isDocBaseline(sn) &&
        sn.isBaseline &&
        (!query ||
          normalize(
            [
              sn.document?.code,
              sn.document?.title,
              sn.documentVersionLabel,
              sn.versionLabel,
              sn.label,
              sn.name,
            ].join(' '),
          ).includes(query)),
    )
  }, [kindFilter, documentTab, documentSearch, snapshots])
  const projectRecords = snapshots.filter((sn) => !isDocBaseline(sn))
  const nothingToCompare = !loading && projectRecords.length === 0

  return (
    <div className="space-y-3">
      {scope && (
        <Modal
          open
          onClose={() => setScopeId(null)}
          title={baselineName(scope.name, t)}
          subtitle={t('snapshot.recordScope')}
        >
          <div className="space-y-2 break-words text-sm text-ui-text">
            <p>
              {isDocBaseline(scope)
                ? [
                    t('bl.snap.scopeDocument'),
                    scope.document?.code,
                    scope.document?.title,
                    scope.documentVersionLabel || scope.versionLabel,
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : [
                    t(scope.modules?.length ? 'snapshot.scopeModule' : 'snapshot.scopeProject'),
                    project?.id === projectId && project?.name,
                    scope.version != null && t('snapshot.versionBadge', { n: scope.version }),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
            </p>
            <p>
              {[t(`snapshot.kind.${kindOf(scope)}`), scope.label, formatDateTime(scope.createdAt)]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {Array.isArray(scope.modules) && scope.modules.length > 0 && (
              <p>{scope.modules.map((m) => snapshotModuleLabel(m, t)).join(', ')}</p>
            )}
            {!isDocBaseline(scope) && <ProjectScopeNote />}
          </div>
        </Modal>
      )}
      {/* Başlık + Yeni snapshot butonu */}
      <div className="gx-page-bar">
        <HeadingHelp
          title={t('page.snapshots.title')}
          help={t(canManageSnapshots ? 'page.snapshots.sub' : 'page.snapshots.subMember')}
        >
          <h1 className="text-base font-bold tracking-tight text-ui-text">
            {t('page.snapshots.title')}
          </h1>
        </HeadingHelp>
        {/* Hiç kayıt yokken tek iş kaydetmektir; düğmesi boş durumun içindedir. */}
        {snapshots.length > 0 && (
          <div className="ml-auto flex items-center gap-2">
            {/* Fark raporu okuma yetkisi gerektirmez: denetim gorunumudur. */}
            {nothingToCompare && (
              <span id="snapshot-compare-why" className="text-[13px] text-ui-text-2 max-sm:sr-only">
                {t('snapshot.compareNeedsOne')}
              </span>
            )}
            <Button
              onClick={() => setDiffOpen(true)}
              disabled={projectRecords.length === 0}
              aria-describedby={nothingToCompare ? 'snapshot-compare-why' : undefined}
              data-testid="snapshot-compare"
              data-icon-only=""
            >
              <BAR_ICONS.compare size={16} />
              <span className="max-sm:sr-only">{t('snapshot.compare')}</span>
            </Button>
            {canManageSnapshots && (
              <Button
                variant="soft"
                onClick={() => setModalOpen(true)}
                disabled={loading}
                data-testid="snapshot-new"
                data-icon-only=""
              >
                <IconPlus size={16} />
                <span className="max-sm:sr-only">{t('snapshot.new')}</span>
              </Button>
            )}
          </div>
        )}
      </div>
      {!canManageSnapshots && (
        <p className="text-[13px] text-ui-text-2" data-testid="snapshot-only-lead">
          {whoSaves(assignees || [], t)}
        </p>
      )}

      {/* DOM-15: baseline on kosul ozeti — engellemez, yalnizca bilgilendirir. */}
      {readiness && (
        <div
          role="status"
          data-testid="snapshot-readiness"
          className="flex items-start justify-between gap-3 rounded-xl bg-ui-warn-bg px-4 py-3 text-[13px] text-ui-text"
        >
          <div>
            <p className="font-semibold">{t('snapshot.readinessTitle')}</p>
            <ul className="mt-1 list-disc pl-5">
              {readinessEntries(readiness).map(([key, value]) => (
                <li key={key} data-testid={`readiness-${key}`}>
                  {readinessLabel(key, t)}: <strong>{value}</strong>
                </li>
              ))}
            </ul>
            <p className="mt-1 text-xs text-ui-text-2">{t('snapshot.readinessHint')}</p>
          </div>
          <button
            type="button"
            className="btn-ghost btn-sm"
            aria-label={t('common.close')}
            onClick={() => setReadiness(null)}
          >
            <Mark>×</Mark>
          </button>
        </div>
      )}

      {/* Tur suzgeci (BSL-29) */}
      {snapshots.length > 0 && (
        <Tabs
          idPrefix="snap-kind"
          ariaLabel={t('snapshot.kindFilterLabel')}
          value={kindFilter}
          onChange={setKindFilter}
          className={TAB_STRIP}
          testIdPrefix="snapshot-filter-"
          tabs={KINDS.map((k) => ({
            key: k,
            content: (
              <>
                {t(`snapshot.kind.${k}`)}
                <span className="ml-2 tabular-nums">{kindCounts[k]}</span>
              </>
            ),
          }))}
        />
      )}

      {/* Snapshot listesi */}
      <div className="card overflow-hidden">
        {documentTab && snapshots.length > 0 && (
          <div className="flex min-h-11 flex-wrap items-center gap-3 border-b border-ui-line px-4 py-1.5">
            <Input
              type="search"
              className="min-w-0 sm:max-w-xs"
              aria-label={t('snapshot.docSearch')}
              data-ot-arama=""
              placeholder={t('snapshot.docSearch')}
              value={documentSearch}
              onChange={(event) => setDocumentSearch(event.target.value)}
            />
            <span className="ml-auto text-[13px] text-ui-text-2" role="status">
              {t('snapshot.docCount', { n: visibleSnapshots.length })}
            </span>
          </div>
        )}
        {snapshots.length === 0 && loading ? (
          <SkeletonRows label={t('app.loading')} />
        ) : snapshots.length === 0 ? (
          <EmptyState
            icon={<IconHistory size={32} />}
            title={t('snapshot.emptyTitle')}
            hint={t(canManageSnapshots ? 'snapshot.emptyDesc' : 'snapshot.emptyDescMember')}
            action={
              canManageSnapshots && (
                <Button variant="primary" onClick={() => setModalOpen(true)}>
                  <IconPlus size={16} /> {t('snapshot.new')}
                </Button>
              )
            }
          />
        ) : (
          <div className="relative overflow-x-auto">
            <table className={TABLE}>
              <thead className="border-b border-ui-line text-xs">
                <tr className="h-9">
                  <th scope="col" className={TH}>
                    {t('snapshot.thName')}
                  </th>
                  <th scope="col" className={TH}>
                    <EnTerm text={t('snapshot.thLabel')} />
                  </th>
                  <th scope="col" className={TH}>
                    {t('snapshot.thCreatedBy')}
                  </th>
                  <th scope="col" className={TH}>
                    {t('snapshot.thCreatedAt')}
                  </th>
                  <th scope="col" className={TH}>
                    {t('snapshot.thItems')}
                  </th>
                  <th scope="col" className={`text-right ${TH}`}>
                    {t('snapshot.thActions')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ui-line">
                {visibleSnapshots.length === 0 && (
                  <tr>
                    <td
                      colSpan={6}
                      data-testid="snapshot-filter-empty"
                      className="px-4 py-10 text-center text-[13px] text-ui-text-2"
                    >
                      {t('snapshot.filterEmpty')}
                    </td>
                  </tr>
                )}
                {visibleSnapshots.map((snap) => (
                  <tr {...actionTarget} key={snap.id} className="hover:bg-ui-surface-2">
                    <td className={TD}>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-ui-text">
                          {baselineName(snap.name, t)}
                        </span>
                        {/* Baseline ROZETI: resmi kayitlari siradan ara
                            kayitlardan bir bakista ayirir. */}
                        {snap.isBaseline && (
                          <span
                            data-testid={`snapshot-baseline-${snap.id}`}
                            className="inline-flex items-center gap-1 text-xs text-ui-text-2"
                          >
                            <IconLock size={11} /> <EnTerm text={t('snapshot.baselineBadge')} />
                          </span>
                        )}
                        {kindOf(snap) === 'manual' && (
                          <span className="text-xs text-ui-text-2">
                            {t('snapshot.kind.manual')}
                          </span>
                        )}
                        {snap.kind === 'safety' && (
                          <span className="text-xs text-ui-text-2">
                            {t('snapshot.safetyBadge')}
                          </span>
                        )}
                        {/* Kapsam / modül sürümü / baseline seti (#128) */}
                        <ScopeBadges snap={snap} t={t} />
                      </div>
                      {isDocBaseline(snap) && snap.documentId && snap.isBaseline && (
                        <BlLink
                          to={baselinesHref(projectId, snap.documentId, {
                            baselineId: snap.id,
                            tab: 'detail',
                          })}
                          newTab={false}
                          className="mt-1 inline-block text-[13px] text-ui-accent-soft-fg hover:underline"
                        >
                          {snap.document?.title || t('snapshot.openVersion')}
                        </BlLink>
                      )}
                      {snap.description && (
                        <div className="mt-0.5 text-xs text-ui-text-2">{snap.description}</div>
                      )}
                      {snap.reason && (
                        <div className="mt-0.5 text-xs text-ui-text-2">
                          {t('snapshot.reasonPrefix')}: {fixedReason(snap.reason, t)}
                        </div>
                      )}
                      <div className="text-xs text-ui-text-2 mt-0.5">
                        {t('snapshot.snapshotId', { id: snap.id.slice(0, 8) })}
                      </div>
                    </td>
                    <td className={TD}>
                      {snap.label ? <span className="font-mono">{snap.label}</span> : dash}
                    </td>
                    <td className={TD}>
                      {/* Yayımlayanın adını sürümün kendi sayfası, görebilene yazar. */}
                      {isDocBaseline(snap) && snap.kind !== 'safety'
                        ? dash
                        : creatorName(snap.createdBy)}
                    </td>
                    <td className={`whitespace-nowrap ${TD}`}>{formatDateTime(snap.createdAt)}</td>
                    <td className={TD}>
                      {typeof (snap.itemsTotal ?? snap.items?.length) === 'number' ? (
                        <span className="tabular-nums">{snap.itemsTotal ?? snap.items.length}</span>
                      ) : (
                        dash
                      )}
                    </td>
                    <td className={TD_TOOL}>
                      <SnapshotActions
                        snap={snap}
                        busy={busy || viewing}
                        onScope={() => setScopeId(snap.id)}
                        onView={() => handleView(snap)}
                        onEdit={canManageSnapshots ? () => setEditTarget(snap) : null}
                        onRestore={
                          canRestore && !isDocBaseline(snap) ? () => openRestore(snap) : null
                        }
                      >
                        {isDocBaseline(snap) ? (
                          // Aşama 5a: belge baseline'ı proje geri yükleme / fark uçlarını kullanmaz
                          // (DOCUMENT_BASELINE); belge karşılaştırma ve geri dönüş görünümüne yönlendirilir.
                          <BlLink
                            data-baseline-link=""
                            to={baselinesHref(projectId, snap.documentId, {
                              baselineId: snap.id,
                              tab: 'compare',
                              from: snap.id,
                              to: 'live',
                            })}
                            newTab={false}
                            className="btn-ghost btn-sm !font-sans !text-xs"
                            data-testid={`snapshot-docview-${snap.id}`}
                            title={t('bl.snap.openCompare')}
                          >
                            {t('bl.snap.openCompare')}
                          </BlLink>
                        ) : (
                          <button
                            data-context-delegate=""
                            disabled={busy || viewing}
                            onClick={() => handleView(snap)}
                            className="btn-ghost btn-sm"
                            title={t('snapshot.view')}
                          >
                            <IconEye size={16} />
                          </button>
                        )}
                        {canRestore && !isDocBaseline(snap) && (
                          <button
                            onClick={() => openRestore(snap)}
                            className="btn-ghost btn-sm"
                            title={t('snapshot.restore')}
                            data-testid={`snapshot-restore-${snap.id}`}
                            disabled={busy || viewing}
                          >
                            <IconReset size={16} />
                          </button>
                        )}
                        {canManageSnapshots && (
                          <button
                            onClick={() => setEditTarget(snap)}
                            className="btn-ghost btn-sm"
                            title={t('snapshot.editMeta')}
                            data-testid={`snapshot-edit-${snap.id}`}
                          >
                            <IconEdit size={16} />
                          </button>
                        )}
                        {canManageSnapshots && (
                          <button
                            onClick={() => handleDelete(snap)}
                            className="btn-ghost btn-sm"
                            title={
                              snap.isBaseline ? t('snapshot.deleteBaseline') : t('snapshot.delete')
                            }
                            data-testid={`snapshot-delete-${snap.id}`}
                          >
                            <IconTrash size={16} />
                          </button>
                        )}
                      </SnapshotActions>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Yeni snapshot / baseline modali */}
      <Modal
        open={modalOpen}
        onClose={closeForm}
        persistent
        dirty={JSON.stringify(form) !== JSON.stringify(EMPTY_FORM)}
        title={t('snapshot.newTitle')}
        subtitle={t('snapshot.newSub')}
        maxWidth="max-w-lg"
        footer={
          <div className="flex items-center justify-end gap-3">
            <button
              onClick={handleCreate}
              disabled={busy || !form.name.trim()}
              className="btn-primary"
              data-testid="snapshot-create-submit"
            >
              {t(form.isBaseline ? 'snapshot.createLocked' : 'snapshot.new')}
            </button>
            <button onClick={closeForm} className="btn-secondary">
              {t('common.cancel')}
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <ProjectScopeNote warn />
          <div>
            <label
              htmlFor="snap-f1"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              <EnTerm text={t('snapshot.nameLabel')} />
            </label>
            <input
              id="snap-f1"
              type="text"
              className="input"
              placeholder={t('snapshot.namePlaceholder')}
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              maxLength={100}
              data-testid="snapshot-name-input"
            />
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {t('snapshot.nameHint')}
            </p>
          </div>

          <div>
            <label
              htmlFor="snap-f2"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              <EnTerm text={t('snapshot.labelLabel')} />
            </label>
            <input
              id="snap-f2"
              type="text"
              className="input font-mono"
              placeholder={t('snapshot.labelPlaceholder')}
              value={form.label}
              onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
              maxLength={40}
              data-testid="snapshot-label-input"
            />
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {t('snapshot.labelHint')}
            </p>
          </div>

          <div>
            <label
              htmlFor="snap-f3"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              {t('snapshot.descLabel')}
            </label>
            <textarea
              id="snap-f3"
              className="input"
              rows={2}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              maxLength={500}
              data-testid="snapshot-desc-input"
            />
          </div>

          <ScopePicker
            modules={form.modules}
            onChange={(modules) => setForm((f) => ({ ...f, modules }))}
            t={t}
          />

          <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={form.isBaseline}
              onChange={(e) => setForm((f) => ({ ...f, isBaseline: e.target.checked }))}
              data-testid="snapshot-baseline-checkbox"
            />
            <span>
              <span className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
                {t('snapshot.markBaseline')}
              </span>
              <span className="block text-xs text-slate-500 dark:text-slate-400">
                {t('snapshot.markBaselineHint')}
              </span>
            </span>
          </label>

          {/* Baseline "resmi" bir isarettir: gerekcesiz alinamaz (backend de
              ayni kurali uygular — burasi yalnizca UX). */}
          {form.isBaseline && (
            <div>
              <label
                htmlFor="snap-f4"
                className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                {t('snapshot.reasonLabel')}
              </label>
              <textarea
                id="snap-f4"
                className="input"
                rows={2}
                value={form.reason}
                onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))}
                placeholder={t('snapshot.reasonPlaceholder')}
                maxLength={500}
                data-testid="snapshot-reason-input"
              />
            </div>
          )}

          {formError && (
            <div
              data-testid="snapshot-form-error"
              className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700 dark:bg-rose-900/30 dark:text-rose-300"
            >
              {formError}
            </div>
          )}
        </div>
      </Modal>

      {/* Baseline ust verisi duzenleme (icerik ASLA degismez) */}
      <BaselineMetaModal
        open={Boolean(editTarget)}
        snapshot={editTarget}
        onClose={() => setEditTarget(null)}
        onSave={async (payload) => {
          await updateSnapshot(editTarget.id, payload)
          setEditTarget(null)
        }}
        t={t}
      />

      {/* Geri yukleme onizlemesi — uygulanmadan once ne olacagini gosterir */}
      <RestorePreviewModal
        open={Boolean(restorePlan)}
        data={restorePlan}
        onClose={() => setRestorePlan(null)}
        onConfirm={(selection) => setRestoreReasonFor({ snap: restorePlan.snap, selection })}
        t={t}
      />

      {/* Geri yukleme sonucu: guvenlik kopyasinin adi burada duyurulur ki
          kullanici islemi nasil geri alacagini bilsin. */}
      <Modal
        open={Boolean(restoreResult)}
        onClose={() => setRestoreResult(null)}
        title={t('snapshot.restoreDoneTitle')}
        maxWidth="max-w-md"
      >
        <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300">
          <p data-testid="restore-done">
            {t('snapshot.restoreDoneBody', {
              name: baselineName(restoreResult?.snap?.name || '', t),
            })}
          </p>
          <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-slate-800">
            {t('snapshot.restoreSafetyNote', {
              name: restoreResult?.result?.safetySnapshotName || '',
            })}
          </div>
          <HierarchyByCodePanel
            hierarchy={restoreResult?.result?.hierarchy}
            testId="restore-result-hierarchy"
          />
        </div>
      </Modal>

      {/* Fark raporu */}
      <DiffModal
        open={diffOpen}
        onClose={() => setDiffOpen(false)}
        snapshots={projectRecords}
        projectId={projectId}
        t={t}
      />

      {/* Detay modalı (salt okunur) */}
      <SnapshotDetailModal
        open={!!selectedSnapshot}
        snapshot={selectedSnapshot}
        onClose={() => setSelectedSnapshot(null)}
        onLoadMore={loadMoreItems}
        loadingMore={loadingMore}
      />
      <ReasonModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        itemLabel={baselineName(deleteTarget?.name, t)}
        warning={deleteTarget?.isBaseline ? t('snapshot.deleteBaselineWarning') : undefined}
      />
      {/* Geri yukleme GEREKCESI zorunludur; audit log'a bu metin yazilir. */}
      <ReasonModal
        open={Boolean(restoreReasonFor)}
        onClose={() => setRestoreReasonFor(null)}
        onConfirm={confirmRestore}
        title={t('snapshot.restoreReasonTitle')}
        hint={t('snapshot.restoreReasonHint')}
        placeholder={t('snapshot.restoreReasonPh')}
        confirmLabel={t('snapshot.restoreConfirm')}
        tone="primary"
        itemLabel={baselineName(restoreReasonFor?.snap?.name, t)}
        warning={
          restoreReasonFor?.selection
            ? t('snapshot.restorePartialWarning', { n: restoreReasonFor.selection.length })
            : t('snapshot.restoreWarning')
        }
      />
    </div>
  )
}

// ============================================================================
//  Baseline ust verisi (Issue #128)
//  Snapshot bir FOTOGRAFTIR: icerigi (items) asla degismez. Burada yalnizca
//  ad / surum etiketi / aciklama ve "resmi baseline" isareti duzenlenir.
//  Baseline isaretini koymak da kaldirmak da GEREKCE ister.
// ============================================================================
function BaselineMetaModal({ open, snapshot, onClose, onSave, t }) {
  const [form, setForm] = useState({ name: '', label: '', description: '', isBaseline: false })
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loadedId, setLoadedId] = useState(null)

  // Modal her acilista secili snapshot'in degerleriyle doldurulur.
  if (open && snapshot && loadedId !== snapshot.id) {
    setLoadedId(snapshot.id)
    setForm({
      name: snapshot.name || '',
      label: snapshot.label || '',
      description: snapshot.description || '',
      isBaseline: Boolean(snapshot.isBaseline),
    })
    setReason('')
    setError('')
  }

  if (!open || !snapshot) return null
  const baselineChanged = form.isBaseline !== Boolean(snapshot.isBaseline)
  // Vazgeçilen düzenleme yeniden açılışta görünmesin: bir sonraki açılış kayıttan doldurur.
  const cancel = () => {
    setLoadedId(null)
    onClose()
  }

  const submit = async () => {
    setBusy(true)
    setError('')
    try {
      await onSave({
        name: form.name.trim(),
        label: form.label.trim(),
        description: form.description.trim(),
        isBaseline: form.isBaseline,
        reason: reason.trim() || undefined,
      })
      setLoadedId(null)
    } catch (e) {
      setError(e?.message || t('snapshot.updateFailed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={cancel}
      title={t('snapshot.editMetaTitle')}
      subtitle={t('snapshot.editMetaSub')}
      maxWidth="max-w-lg"
      footer={
        <div className="ui-dialog-actions">
          <button
            type="button"
            onClick={submit}
            className="btn-primary"
            disabled={busy || !form.name.trim() || (baselineChanged && !reason.trim())}
            data-testid="snapshot-meta-save"
          >
            {t('snapshot.save')}
          </button>
          <button type="button" onClick={cancel} className="btn-secondary">
            {t('common.cancel')}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div>
          <label
            htmlFor="snap-f5"
            className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1"
          >
            <EnTerm text={t('snapshot.nameLabel')} />
          </label>
          <input
            id="snap-f5"
            className="input"
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            maxLength={100}
          />
        </div>
        <div>
          <label
            htmlFor="snap-f6"
            className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1"
          >
            <EnTerm text={t('snapshot.labelLabel')} />
          </label>
          <input
            id="snap-f6"
            className="input font-mono"
            value={form.label}
            onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
            placeholder={t('snapshot.labelPlaceholder')}
            maxLength={40}
            data-testid="snapshot-meta-label"
          />
        </div>
        <div>
          <label
            htmlFor="snap-f7"
            className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1"
          >
            {t('snapshot.descLabel')}
          </label>
          <textarea
            id="snap-f7"
            className="input"
            rows={2}
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            maxLength={500}
          />
        </div>
        <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={form.isBaseline}
            onChange={(e) => setForm((f) => ({ ...f, isBaseline: e.target.checked }))}
            data-testid="snapshot-meta-baseline"
          />
          <span>
            <span className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
              {t('snapshot.markBaseline')}
            </span>
            <span className="block text-xs text-slate-500 dark:text-slate-400">
              {t('snapshot.markBaselineHint')}
            </span>
          </span>
        </label>
        {baselineChanged && (
          <div>
            <label
              htmlFor="snap-f8"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              {t('snapshot.reasonLabel')}
            </label>
            <textarea
              id="snap-f8"
              className="input"
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t('snapshot.reasonPlaceholder')}
              maxLength={500}
              data-testid="snapshot-meta-reason"
            />
          </div>
        )}
        {error && (
          <div
            data-testid="snapshot-meta-error"
            className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700 dark:bg-rose-900/30 dark:text-rose-300"
          >
            {error}
          </div>
        )}
      </div>
    </Modal>
  )
}

// ============================================================================
//  Geri yukleme onizlemesi (Issue #128)
//  Uygulamadan ONCE ne olacagini gosterir: kac kayit eklenecek / guncellenecek
//  / silinecek. Onizleme sunucuda da SALT OKUNURDUR (hicbir sey yazmaz).
// ============================================================================
const PREVIEW_ROWS = ['requirement', 'testcase', 'link', 'glossary', 'attributeDef', 'component']

// Onizleme SALT OKUNURDUR: kullanici onaylamadan hicbir sey yazilmaz.
// "Yalnizca secili kayitlar" secenegi KISMI geri yuklemedir — o durumda
// HICBIR SEY SILINMEZ (bkz. backend buildRestorePlan).
// `reason` sunucudan kod (orn. 'clearance') ya da duz metin gelebilir: bilinen
// kod i18n'den, digeri oldugu gibi gosterilir.
function notRestoredReasonText(reason, t) {
  if (!reason) return t('snapshot.notRestored.reason.unknown')
  const key = `snapshot.notRestored.reason.${reason}`
  const text = t(key)
  return text === key ? String(reason) : text
}

/** Kodu ya da parça numarasını tutan kaydın tanınacağı ad. */
function holderName({ field, holder }, t) {
  const title = holder.title ? `“${truncate(holder.title, 60)}”` : ''
  if (field !== 'text_id' && holder.label) return [holder.label, title].filter(Boolean).join(' ')
  // Kod çakışmasında öteki kaydın kodu da aynıdır, kaydı başlığı tanıtır.
  const type = snapshotTypeLabel(holder.entityType, t).toLocaleLowerCase(t('lang.code'))
  return title || t('snapshot.conflict.other', { type })
}

function RestoreConflicts({ conflicts, partial, t }) {
  return (
    <div
      id="restore-conflicts"
      role="status"
      data-testid="restore-conflicts"
      className="rounded-md border border-ui-warn/40 bg-ui-warn-bg px-3 py-2 text-[13px] text-ui-text"
    >
      <p className="font-semibold">
        {t(partial ? 'snapshot.conflict.picked' : 'snapshot.conflict.all')}
      </p>
      <ul className="mt-1 max-h-40 list-disc space-y-1 overflow-y-auto pl-5">
        {conflicts.map((c) => (
          <li key={`${c.entityId}-${c.field}-${c.holder.id}`} data-testid="restore-conflict">
            {t(
              `snapshot.conflict.${c.field === 'text_id' ? 'code' : 'part'}${c.holder.inTrash ? 'InTrash' : ''}`,
              { value: c.value, record: c.label, holder: holderName(c, t) },
            )}
          </li>
        ))}
      </ul>
      {!partial && (
        <p className="mt-1">
          {t('snapshot.conflict.skip', { option: t('snapshot.restorePartial') })}
        </p>
      )}
    </div>
  )
}

function RestorePreviewModal({ open, data, onClose, onConfirm, t }) {
  const [partial, setPartial] = useState(false)
  const [picked, setPicked] = useState([])
  const [loaded, setLoaded] = useState(null)

  // Pencere her açılışta sıfırdan gelir. Önceki önizlemenin seçimi yeni plana taşınmaz.
  if (open && data && loaded !== data) {
    setLoaded(data)
    setPartial(false)
    setPicked([])
  }

  if (!open || !data) return null
  const { snap, plan } = data
  const notRestored = Array.isArray(plan.notRestored) ? plan.notRestored : []
  // Kismi restore yalnizca GERI YUKLENEBILIR kayitlar icindir; silinecekler
  // secilemez (kismi restore silmez).
  const selectable = (plan.entries || []).filter((e) => e.action !== 'delete')
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  const totals = partial ? { added: 0, updated: picked.length, deleted: 0 } : plan.totals
  // Uygulama bu kayıtlarda 409 verir. Kısmi seçimde yalnız işaretli kayıtlar sayılır, çakıştığı kayıt da
  // seçilince numarasını bırakan satır düşer.
  const conflicts = partial
    ? (plan.partialConflicts || []).filter(
        (c) => picked.includes(c.entityId) && !(c.freedIfPicked && picked.includes(c.holder.id)),
      )
    : plan.conflicts || []
  const blocked = conflicts.length > 0
  const confirmDisabled = plan.empty === true || blocked || (partial && picked.length === 0)
  const en = t('lang.code') === 'en'

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('snapshot.restorePreviewTitle')}
      subtitle={
        snap.label ? `${baselineName(snap.name, t)} · ${snap.label}` : baselineName(snap.name, t)
      }
      maxWidth="max-w-xl"
      footer={
        <div className="ui-dialog-actions">
          <button
            type="button"
            onClick={() => onConfirm(partial ? picked : null)}
            className="btn-primary disabled:opacity-60"
            disabled={confirmDisabled}
            aria-describedby={blocked ? 'restore-conflicts' : undefined}
            data-testid="restore-confirm"
          >
            {t('snapshot.restoreContinue')}
          </button>
          <button type="button" onClick={onClose} className="btn-secondary">
            {t('common.cancel')}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {blocked && !partial && <RestoreConflicts conflicts={conflicts} t={t} />}
        <p className="text-sm text-slate-600 dark:text-slate-300">{t('snapshot.restoreExplain')}</p>

        {/* Geri yukleme sonrasi hiyerarsi tutarsizligi onizlemesi (uyari) */}
        <HierarchyByCodePanel hierarchy={plan.hierarchy} testId="restore-preview-hierarchy" />

        {/* KAPSAM: modül baseline'ı yalnızca kendi modülüne dokunur. */}
        <div
          className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300"
          data-testid="restore-scope"
        >
          {Array.isArray(plan.modules) && plan.modules.length
            ? t('snapshot.restoreScopeModule', {
                modules: plan.modules.map((m) => snapshotModuleLabel(m, t)).join(', '),
              })
            : t('snapshot.restoreScopeProject')}
          {plan.externalLinks > 0 &&
            ` · ${t('snapshot.restoreExternalLinks', { n: plan.externalLinks })}`}
          <ProjectScopeNote />
        </div>

        {plan.empty === true && (
          <p role="status" data-testid="restore-empty">
            {en
              ? 'No changes to restore within this scope.'
              : 'Bu kapsamda geri yüklenecek değişiklik yok.'}
          </p>
        )}
        <div className="grid grid-cols-3 gap-2 text-center" data-testid="restore-totals">
          <div className="rounded-lg bg-emerald-50 px-3 py-2 dark:bg-emerald-900/30">
            <div className="text-lg font-bold text-emerald-700 dark:text-emerald-300">
              +{totals.added}
            </div>
            <div className="text-[11px] font-semibold uppercase text-emerald-600 dark:text-emerald-400">
              {t('snapshot.willAdd')}
            </div>
          </div>
          <div className="rounded-lg bg-amber-50 px-3 py-2 dark:bg-amber-900/30">
            <div className="text-lg font-bold text-amber-700 dark:text-amber-300">
              ~{totals.updated}
            </div>
            <div className="text-[11px] font-semibold uppercase text-amber-600 dark:text-amber-400">
              {t('snapshot.willUpdate')}
            </div>
          </div>
          <div className="rounded-lg bg-rose-50 px-3 py-2 dark:bg-rose-900/30">
            <div className="text-lg font-bold text-rose-700 dark:text-rose-300">
              -{totals.deleted}
            </div>
            <div className="text-[11px] font-semibold uppercase text-rose-600 dark:text-rose-400">
              {t('snapshot.willTrash')}
            </div>
          </div>
        </div>

        <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500 dark:bg-slate-800 dark:text-slate-400">
              <tr>
                <th className="px-3 py-2 text-left font-bold">{t('diff.thEntity')}</th>
                <th className="px-3 py-2 font-bold">{t('snapshot.willAdd')}</th>
                <th className="px-3 py-2 font-bold">{t('snapshot.willUpdate')}</th>
                <th className="px-3 py-2 font-bold">{t('snapshot.willTrash')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {PREVIEW_ROWS.map((type) => {
                if (type === 'component' && !plan.summary[type]) return null
                const cell = plan.summary[type] || { added: 0, updated: 0, deleted: 0 }
                return (
                  <tr key={type} data-testid={`restore-row-${type}`}>
                    <td className="px-3 py-1.5 text-slate-700 dark:text-slate-200">
                      {snapshotTypeLabel(type, t)}
                    </td>
                    <td className="px-3 py-1.5 text-center tabular-nums">{cell.added}</td>
                    <td className="px-3 py-1.5 text-center tabular-nums">{cell.updated}</td>
                    <td className="px-3 py-1.5 text-center tabular-nums">{cell.deleted}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        {/* KISMI geri yukleme: baseline icinden yalnizca secili kayitlar. */}
        <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
          <label className="flex items-start gap-2.5">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={partial}
              disabled={plan.empty === true}
              onChange={(e) => setPartial(e.target.checked)}
              data-testid="restore-partial-toggle"
            />
            <span>
              <span className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
                {t('snapshot.restorePartial')}
              </span>
              <span className="block text-xs text-slate-500 dark:text-slate-400">
                {t('snapshot.restorePartialHint')}
              </span>
            </span>
          </label>

          {partial && (
            <div
              className="mt-2 max-h-56 space-y-0.5 overflow-y-auto rounded-md bg-slate-50 p-2 dark:bg-slate-800/60"
              data-testid="restore-partial-list"
            >
              {selectable.length === 0 ? (
                <p className="px-1 py-2 text-xs text-slate-500">
                  {t('snapshot.restoreNothingToPick')}
                </p>
              ) : (
                selectable.map((entry) => (
                  <label
                    key={`${entry.entityType}-${entry.entityId}`}
                    className="flex items-center gap-2 rounded px-1 py-0.5 text-sm hover:bg-white dark:hover:bg-slate-700/50"
                  >
                    <input
                      type="checkbox"
                      checked={picked.includes(entry.entityId)}
                      onChange={() => toggle(entry.entityId)}
                      data-testid={`restore-pick-${entry.entityId}`}
                    />
                    <span className="font-mono text-xs font-semibold text-slate-500 dark:text-slate-400">
                      {snapshotTypeLabel(entry.entityType, t)}
                    </span>
                    <span className="min-w-0 truncate text-slate-700 dark:text-slate-200">
                      {entry.label}
                    </span>
                    <span className="ml-auto shrink-0 text-[11px] uppercase text-slate-400">
                      {t(`snapshot.action.${entry.action}`)}
                    </span>
                  </label>
                ))
              )}
            </div>
          )}
          {blocked && partial && (
            <div className="mt-2">
              <RestoreConflicts conflicts={conflicts} partial t={t} />
            </div>
          )}
        </div>

        {/* Baseline'dan sonra olusturulan kayitlar SILINMEZ: cop kutusuna tasinir. */}
        <div
          className="rounded-lg bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-800 dark:bg-sky-900/30 dark:text-sky-300"
          data-testid="restore-trash-note"
        >
          {t('snapshot.restoreTrashNote')}
        </div>

        {/* Geri yuklenemeyen kayitlar (sunucu `notRestored` dondururse) + nedeni. */}
        {notRestored.length > 0 && (
          <div
            className="rounded-lg border border-rose-200 bg-rose-50 p-3 dark:border-rose-900/50 dark:bg-rose-950/30"
            data-testid="restore-not-restored"
          >
            <div className="text-xs font-bold text-rose-800 dark:text-rose-300">
              {t('snapshot.notRestoredTitle', { n: notRestored.length })}
            </div>
            <ul className="mt-1.5 max-h-40 space-y-1 overflow-y-auto text-xs">
              {notRestored.map((entry, i) => (
                <li
                  key={`${entry.entityType || ''}-${entry.entityId || entry.id || i}`}
                  data-testid="restore-not-restored-item"
                  className="flex flex-wrap items-baseline gap-x-2"
                >
                  {entry.entityType && (
                    <span className="font-mono font-semibold text-rose-700 dark:text-rose-300">
                      {snapshotTypeLabel(entry.entityType, t)}
                    </span>
                  )}
                  <span className="text-slate-800 dark:text-slate-100">
                    {entry.label === entry.entityType && !entry.entityId
                      ? null
                      : entry.label || entry.text_id || entry.entityId || entry.id}
                  </span>
                  <span className="text-rose-700 dark:text-rose-300">
                    {notRestoredReasonText(entry.reason, t)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">
          {t('snapshot.restoreLockNote')}
        </div>
      </div>
    </Modal>
  )
}

// ============================================================================
//  Fark raporu (Issue #128)
//  Iki baseline ya da baseline <-> CANLI durum karsilastirilir. Fark HESABI
//  backend'dedir (src/baselines.js); burasi secim, filtre ve DISA AKTARIM
//  (CSV / PDF) katmanidir — rapor denetim kaydi olarak saklanabilmeli.
// ============================================================================
const LIVE_REF = 'live'

function download(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

function DiffModal({ open, onClose, snapshots, projectId, t }) {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState(LIVE_REF)
  const [diff, setDiff] = useState(null)
  const [status, setStatus] = useState('all')
  const [entityType, setEntityType] = useState('all')
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // Varsayilan sol taraf: en yeni BASELINE, yoksa en yeni snapshot — "su an
  // neredeyiz, en son resmi noktadan ne kadar uzaklastik" en sik sorulan soru.
  const defaultFrom = useMemo(() => {
    const baseline = snapshots.find((s) => s.isBaseline)
    return (baseline || snapshots[0])?.id || ''
  }, [snapshots])

  if (open && !from && defaultFrom) setFrom(defaultFrom)

  const nameOf = (ref) => {
    if (ref === LIVE_REF) return t('diff.live')
    const snap = snapshots.find((s) => s.id === ref)
    if (!snap) return ref
    return snap.label ? `${baselineName(snap.name, t)} (${snap.label})` : baselineName(snap.name, t)
  }

  const run = async () => {
    setBusy(true)
    setError('')
    setDiff(null)
    try {
      setDiff(await getSnapshotDiff(projectId, from, to))
    } catch (e) {
      setError(e?.message || t('diff.failed'))
    } finally {
      setBusy(false)
    }
  }

  const visible = useMemo(
    () => filterEntries(diff?.entries, { status, entityType, query }),
    [diff, status, entityType, query],
  )
  const comparedTypes = useMemo(
    () => [
      ...new Set([
        ...DIFF_ENTITY_TYPES.map((e) => e.key),
        ...(diff?.entries || []).map((e) => e.entityType),
      ]),
    ],
    [diff],
  )

  const labelOf = (key) =>
    ['added', 'removed', 'changed'].includes(key)
      ? t(`diff.status.${key}`)
      : snapshotTypeLabel(key, t)

  const summaryText = diff
    ? t('diff.summary', {
        added: diff.totals.added,
        removed: diff.totals.removed,
        changed: diff.totals.changed,
      })
    : ''

  const headers = [t('diff.thEntity'), t('diff.thRecord'), t('diff.thStatus'), t('diff.thChanges')]
  const fieldName = (key, type) => fieldLabel(key, t, type)
  const baseName = () =>
    `fark-${slugifyLabel(nameOf(from))}-${slugifyLabel(nameOf(to))}-${localDay()}`

  const [downloaded, fireDownloaded] = useOutcomeSignal()
  const exportCsv = () => {
    const csv = diffToCsv(diff, { headers, labelOf, fieldName, emptyLabel: t('diff.empty') })
    download(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), `${baseName()}.csv`)
    fireDownloaded()
  }

  const exportPdf = () => {
    const html = buildDiffPrintHtml({
      documentTitle: t('diff.reportTitle'),
      projectName: '',
      fromLabel: nameOf(from),
      toLabel: nameOf(to),
      summaryText,
      headers,
      diff,
      labelOf,
      fieldName,
      emptyLabel: t('diff.empty'),
    })
    const win = window.open('', '_blank')
    if (!win) {
      setError(t('diff.popupBlocked'))
      return
    }
    win.document.write(html)
    win.document.close()
    win.focus()
    win.print()
  }

  if (!open) return null

  const tone = (s) =>
    s === 'added'
      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
      : s === 'removed'
        ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'
        : 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'

  return (
    <Modal open={open} onClose={onClose} title={t('diff.title')} help={t('diff.sub')} fullScreen>
      <div className="space-y-4">
        <ProjectScopeNote />
        {/* Taraf secimi */}
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex-1 min-w-[12rem]">
            <span className="mb-1 block text-xs font-semibold uppercase text-slate-500">
              {t('diff.from')}
            </span>
            <select
              className="input w-full"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              data-testid="diff-from"
            >
              {snapshots.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.isBaseline ? '★ ' : ''}
                  {nameOf(s.id)}
                </option>
              ))}
              <option value={LIVE_REF}>{t('diff.live')}</option>
            </select>
          </label>
          <label className="flex-1 min-w-[12rem]">
            <span className="mb-1 block text-xs font-semibold uppercase text-slate-500">
              {t('diff.to')}
            </span>
            <select
              className="input w-full"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              data-testid="diff-to"
            >
              <option value={LIVE_REF}>{t('diff.live')}</option>
              {snapshots.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.isBaseline ? '★ ' : ''}
                  {nameOf(s.id)}
                </option>
              ))}
            </select>
          </label>
          <button
            onClick={run}
            className="btn-primary"
            disabled={busy || !from}
            data-testid="diff-run"
          >
            {busy ? <IconLoader size={16} className="animate-spin" /> : t('diff.run')}
          </button>
        </div>

        {error && (
          <div
            data-testid="diff-error"
            className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700 dark:bg-rose-900/30 dark:text-rose-300"
          >
            {error}
          </div>
        )}

        {diff && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span
                data-testid="diff-summary"
                className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300"
              >
                {summaryText}
              </span>
              <select
                className="input !py-1 text-xs"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                aria-label={t('diff.thStatus')}
                data-testid="diff-status-filter"
              >
                <option value="all">{t('diff.allStatuses')}</option>
                <option value="added">{t('diff.status.added')}</option>
                <option value="removed">{t('diff.status.removed')}</option>
                <option value="changed">{t('diff.status.changed')}</option>
              </select>
              <select
                className="input !py-1 text-xs"
                value={entityType}
                onChange={(e) => setEntityType(e.target.value)}
                aria-label={t('diff.thEntity')}
                data-testid="diff-entity-filter"
              >
                <option value="all">{t('diff.allEntities')}</option>
                {comparedTypes.map((type) => (
                  <option key={type} value={type}>
                    {snapshotTypeLabel(type, t)}
                  </option>
                ))}
              </select>
              <input
                className="input !py-1 text-xs"
                data-ot-arama=""
                placeholder={t('diff.search')}
                aria-label={t('diff.search')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                data-testid="diff-search"
              />
              <div className="flex-1" />
              <button
                onClick={exportCsv}
                className="btn-secondary btn-sm"
                data-testid="diff-export-csv"
              >
                <OutcomeIcon an="indir" signal={downloaded} size={14} /> CSV
              </button>
              <button
                onClick={exportPdf}
                className="btn-secondary btn-sm"
                data-testid="diff-export-pdf"
              >
                <IconDownload size={14} /> PDF
              </button>
            </div>

            <div className="overflow-auto rounded-lg border border-slate-200 dark:border-slate-700">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                  <tr>
                    <th className="px-3 py-2 text-left font-bold">{t('diff.thEntity')}</th>
                    <th className="px-3 py-2 text-left font-bold">{t('diff.thRecord')}</th>
                    <th className="px-3 py-2 text-left font-bold">{t('diff.thStatus')}</th>
                    <th className="px-3 py-2 text-left font-bold">{t('diff.thChanges')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {visible.length === 0 && (
                    <tr>
                      <td
                        colSpan={4}
                        className="px-3 py-10 text-center text-slate-500 dark:text-slate-400"
                        data-testid="diff-empty"
                      >
                        {diff.entries?.length
                          ? t('diff.noChanges')
                          : t('lang.code') === 'en'
                            ? 'No differences in the compared records.'
                            : 'Karşılaştırılan kayıtlarda fark yok.'}
                      </td>
                    </tr>
                  )}
                  {visible.map((entry) => (
                    <tr
                      key={`${entry.entityType}-${entry.entityId}`}
                      data-testid={`diff-row-${entry.entityId}`}
                    >
                      <td className="px-3 py-1.5 text-slate-600 dark:text-slate-400">
                        {labelOf(entry.entityType)}
                      </td>
                      {/* Gereksinim ve testte etiket koddur; terim, bağ vb. serbest metin sarılır. */}
                      <td
                        className={
                          'px-3 py-1.5 font-mono text-xs text-slate-800 dark:text-slate-100' +
                          (['requirement', 'testcase'].includes(entry.entityType)
                            ? ' whitespace-nowrap'
                            : '')
                        }
                      >
                        {entry.label}
                      </td>
                      <td className="px-3 py-1.5">
                        <span
                          className={
                            'rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ' +
                            tone(entry.status)
                          }
                        >
                          {t(`diff.status.${entry.status}`)}
                        </span>
                      </td>
                      <td className="px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300">
                        {entry.fields.length === 0 ? (
                          dash
                        ) : (
                          <ul className="space-y-0.5">
                            {entry.fields.map((f) => (
                              <li key={f.field} className="break-words">
                                <span
                                  className="font-semibold"
                                  title={rawFieldName(f.field, entry.entityType)}
                                >
                                  {fieldName(f.field, entry.entityType)}
                                </span>
                                :{' '}
                                {entry.status !== 'added' && (
                                  <span
                                    className={
                                      entry.status === 'changed'
                                        ? 'text-rose-600 line-through dark:text-rose-400'
                                        : 'text-rose-700 dark:text-rose-300'
                                    }
                                  >
                                    {formatDiffValue(auditValueLabel(null, f.field, f.from, t), {
                                      emptyLabel: t('diff.empty'),
                                    })}
                                  </span>
                                )}{' '}
                                {entry.status !== 'removed' && (
                                  <span className="text-emerald-700 dark:text-emerald-400">
                                    {formatDiffValue(auditValueLabel(null, f.field, f.to, t), {
                                      emptyLabel: t('diff.empty'),
                                    })}
                                  </span>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
