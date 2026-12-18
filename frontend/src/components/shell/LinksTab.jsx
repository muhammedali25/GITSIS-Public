// ============================================================================
//  LinksTab.jsx — Yan panelin "Bağlar" sekmesi (05 §3.3): ↑ Karşıladığı üst gereksinimler (testte
//  "Doğruladığı gereksinimler") · ↓ Onu karşılayan alt gereksinimler · ⚗ Doğrulayan testler.
//  "Şüpheli" rozeti o bağın temizleme penceresini (SuspectClearDialog) açar; "Üst bağı yok" / "Testi yok"
//  rozetleri ekleme formunu doğru bağ türü seçili açar.
//  Liste, tablodaki TOPLU bağ indeksinden (utils/linkIndex.js) okunur; ek istek
//  yoktur. Kaydın her bağı bu TEK listededir (sözlük terimleri ve özel bağ tipleri
//  yalnız varsa ayrı bölüm olur) ve buradan koparılır. "Bağ ekle" yalnız ekleme
//  formunu (LinkManager, panelin İÇİNDE) açar;
//  koparma ikonu yalnız sunucunun izin vereceği bağda çıkar. "Etki analizi" sekmenin sonundadır.
// ============================================================================
import { useMemo, useState } from 'react'
import { getModel } from '../../utils/dataModelStore.js'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { buildLinkIndex, linkSummaryOf } from '../../utils/linkIndex.js'
import { getDisplayLabel } from '../../utils/format.js'
import LinkManager from '../traceability/LinkManager.jsx'
import useUnlinkLink from '../traceability/useUnlinkLink.jsx'
import { LINK_TYPE } from '../../utils/constants.js'
import ItemChangeRequests from '../changes/ItemChangeRequests.jsx'
import SuspectClearDialog from '../suspect/SuspectClearDialog.jsx'
import { canClearLink, clearBody } from '../suspect/suspectUtils.js'
import { clearSuspectBulk } from '../../services/changeService.js'
import { useAuthOptional } from '../../context/AuthContext.jsx'
import { emitNotice } from '../../utils/notify.js'
import { Badge, Button, IconButton, VocabBadge } from '../ui/index.js'
import { testVerificationOf } from '../../utils/testVerification.js'
import { hasTestGap, usesActivityStatus } from '../../utils/verification.js'
import {
  IconArrowDown,
  IconArrowUp,
  IconClose,
  IconFlask,
  IconLink,
  IconList,
  IconPlus,
  IconTarget,
  IconUnlink,
} from '../common/Icons.jsx'

const SYSTEM_SECTIONS = [LINK_TYPE.SATISFIES, LINK_TYPE.VERIFIES, LINK_TYPE.ASSIGNED_TO]
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/**
 * Yerleşik üçlü dışındaki bağlar, kayda göre yönün adıyla bölümlenir (iki yönün adı aynıysa tek bölüm).
 * Dönüş: [{ title, items }]; öteki ucu yüklü olmayan bağ atlanır.
 */
function customSections({ links, row, nodes, model, lang }) {
  const byTitle = new Map()
  for (const l of links) {
    if (SYSTEM_SECTIONS.includes(l.type)) continue
    const outgoing = l.fromId === row.id
    if (!outgoing && l.toId !== row.id) continue
    const other = nodes.get(outgoing ? l.toId : l.fromId)
    if (!other) continue
    const title = model.linkName(l.type, outgoing ? 'forward' : 'backward', lang) || l.type
    if (!byTitle.has(title)) byTitle.set(title, [])
    byTitle.get(title).push({ ...other, linkId: l.id, suspect: Boolean(l.isSuspect ?? l.suspect) })
  }
  return [...byTitle].map(([title, items]) => ({
    title,
    items: items.sort((a, b) =>
      collator.compare(String(a.node.text_id || ''), String(b.node.text_id || '')),
    ),
  }))
}

// Yüklenmemiş koleksiyon (sabit başvuru: bağ indeksi boşuna yeniden kurulmaz).
const NONE = []

function Section({ icon, title, count, missing, testKey, children }) {
  return (
    <section className="mb-4" data-testid={`links-section-${testKey || title}`}>
      <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-ui-text-3">
        <span aria-hidden="true">{icon}</span>
        {title}
        <span className="tabular-nums">({count})</span>
        {missing}
      </h3>
      {children}
    </section>
  )
}

function Item({ item, onOpen, onUnlink, onSuspect, t }) {
  const n = item.node
  // Sözlük terimi panelde açılamaz: düz satır.
  const openable = item.kind !== 'glossary'
  const Body = openable ? 'button' : 'div'
  const suspectBadge = (
    <Badge tone="warn" glyph="!" title={t('shell.trace.suspect')}>
      {t('shell.trace.suspectShort')}
    </Badge>
  )
  return (
    <li className="flex min-w-0 items-center gap-1">
      <Body
        {...(openable ? { type: 'button', onClick: () => onOpen?.(item) } : {})}
        data-testid="panel-link-item"
        data-code={n.text_id}
        className={`flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1 text-left text-[13px] ${openable ? 'ui-focus hover:bg-ui-surface-2' : ''}`}
      >
        {n.type && <VocabBadge family="level" value={n.type} className="shrink-0" />}
        <span className="shrink-0 font-mono text-xs font-bold text-ui-accent-soft-fg">
          {n.text_id}
        </span>
        <span className="min-w-0 flex-1 truncate text-ui-text">
          {n.term || getDisplayLabel(n).text}
        </span>
        {item.suspect && !onSuspect && suspectBadge}
        {item.kind === 'testcase' && (
          <VocabBadge family="testResult" value={testVerificationOf(n)} />
        )}
      </Body>
      {/* Şüpheli rozeti o bağın temizleme penceresini açar (Şüpheli bağlar sayfasıyla aynı pencere). */}
      {item.suspect && onSuspect && (
        <button
          type="button"
          className="ui-focus shrink-0 rounded"
          onClick={() => onSuspect(item)}
          aria-label={t('ec.trace.suspectReview', { code: n.text_id || '' })}
          data-testid="panel-suspect"
        >
          {suspectBadge}
        </button>
      )}
      {onUnlink && (
        <IconButton
          size="sm"
          label={t('link.unlinkTitle')}
          onClick={() => onUnlink(item.linkId)}
          data-testid="panel-unlink"
          className="hover:!text-ui-err"
        >
          <IconUnlink size={14} />
        </IconButton>
      )}
    </li>
  )
}

export default function LinksTab({
  row,
  subjectKind = 'requirement',
  canManageLinks = false,
  onOpen,
  onImpact,
  // Verilirse (izin ve kilit çağıranda denetlenir) "Testler" bölümünde "Test yaz" düğmesi çıkar.
  onWriteTest,
}) {
  const app = useApp()
  const { links = NONE, requirements = NONE, testCases = NONE, glossary = NONE } = app
  const collectionsLoading = app.loading
  const { t, lang } = useLang()
  const auth = useAuthOptional()
  // Ekleme formu: açık mı ve (eksik rozetinden açıldıysa) önceden seçili bağ türü.
  const [manage, setManage] = useState({ open: false, kind: '' })
  const managing = manage.open
  const setManaging = (fn) =>
    setManage((m) => ({ open: typeof fn === 'function' ? fn(m.open) : fn, kind: '' }))
  const openAdd = (kind) => setManage({ open: true, kind })
  // Şüpheli rozetinden açılan temizleme penceresi: { linkId }.
  const [suspectDlg, setSuspectDlg] = useState(null)
  const { canUnlink, requestUnlink, dialogs } = useUnlinkLink()
  const index = useMemo(
    () => buildLinkIndex({ links, requirements, testCases, glossary }),
    [links, requirements, testCases, glossary],
  )
  const s = linkSummaryOf(index, row)
  const isTest = subjectKind === 'test'
  const isGlossary = subjectKind === 'glossary'
  const upMissing = subjectKind === 'requirement' && Boolean(s.expectsParents) && !s.parents.length
  // Test eksiği genelde panel başlığında yazar. Faaliyet yöntemli maddede başlık kayıtlı durumu
  // söyler; "T" de planlıysa eksik yalnız burada, Testler bölümünde işaretlenir.
  const testsMissing =
    subjectKind === 'requirement' && usesActivityStatus(row) && hasTestGap(row, s.tests.length)

  // Proje koleksiyonları arka planda gelirken "bağ yok" denmez (yanıltıcı boş liste); yükleniyor.
  if (collectionsLoading)
    return (
      <p
        role="status"
        data-testid="links-tab-loading"
        className="px-1.5 text-[13px] text-ui-text-3"
      >
        {t('app.loading')}
      </p>
    )

  const linkById = new Map(links.map((l) => [l.id, l]))
  const unlinkById = (id) => requestUnlink(linkById.get(id))
  const nodes = new Map([
    ...requirements.map((node) => [node.id, { kind: 'requirement', node }]),
    ...testCases.map((node) => [node.id, { kind: 'testcase', node }]),
    ...glossary.map((node) => [node.id, { kind: 'glossary', node }]),
  ])
  const custom = customSections({ links, row, nodes, model: getModel(), lang })
  // Şüpheli temizleme yetkisi (ipucu; sunucu esastır): bağın iki ucundan birinde onay ya da lider.
  const endOf = (id) => {
    const e = nodes.get(id)
    return e && { entityType: e.kind === 'testcase' ? 'testcase' : e.kind, type: e.node.type }
  }
  const mayClear = (linkId) => {
    if (!auth) return true
    const l = linkById.get(linkId)
    if (!l) return false
    return canClearLink(
      { from: endOf(l.fromId), to: endOf(l.toId), reviewEnds: ['from', 'to'] },
      { can: auth.can, isProjectLead: auth.isProjectLead },
    )
  }
  const clearSuspect = async ({ reason, resolution }) => {
    const res = await clearSuspectBulk(
      app.projectId,
      clearBody({ linkIds: [suspectDlg.linkId], reason, resolution }),
    )
    setSuspectDlg(null)
    emitNotice('sx.cleared', 'success', { n: res?.clearedLinks ?? 0, c: res?.causes ?? 0 })
    await app.refresh?.()
  }
  const none = <p className="px-1.5 text-[13px] text-ui-text-3">—</p>
  const list = (items) =>
    items.length === 0 ? (
      none
    ) : (
      <ul className="space-y-0.5">
        {items.map((it) => (
          <Item
            key={it.linkId}
            item={it}
            onOpen={onOpen}
            onUnlink={canManageLinks && canUnlink(linkById.get(it.linkId)) ? unlinkById : undefined}
            onSuspect={
              it.suspect && app.projectId && mayClear(it.linkId)
                ? () => setSuspectDlg({ linkId: it.linkId })
                : undefined
            }
            t={t}
          />
        ))}
      </ul>
    )
  // Eksik rozeti: bağ yönetimi izni varsa doğru türle "Bağ ekle"yi açan düğme.
  const missingBadge = (badge, kind, label) =>
    canManageLinks ? (
      <button
        type="button"
        className="ui-focus rounded normal-case tracking-normal"
        onClick={() => openAdd(kind)}
        aria-label={label}
        data-testid={`panel-missing-${kind}`}
      >
        {badge}
      </button>
    ) : (
      badge
    )
  const upTitle = isTest
    ? t('ec.trace.upTest')
    : isGlossary
      ? t('ec.trace.upTerm')
      : t('ec.trace.upReq')

  return (
    <div data-testid="links-tab" className="min-w-0">
      {canManageLinks && (
        <div className="mb-3">
          <Button
            size="sm"
            variant={managing ? 'primary' : 'secondary'}
            onClick={() => setManaging((m) => !m)}
            aria-expanded={managing}
            data-testid="panel-manage-links"
          >
            {managing ? <IconClose size={14} /> : <IconPlus size={14} />}
            {managing ? t('shell.panel.links.done') : t('shell.panel.links.manage')}
          </Button>
        </div>
      )}

      {managing && canManageLinks && (
        <div className="mb-4 min-w-0 rounded-lg border border-ui-line bg-ui-surface-2 p-2">
          <LinkManager
            inline
            open
            onClose={() => setManaging(false)}
            subject={row}
            subjectKind={subjectKind}
            initialKind={manage.kind}
          />
        </div>
      )}

      <Section
        icon={<IconArrowUp size={12} />}
        title={upTitle}
        testKey="up"
        count={s.parents.length}
        missing={
          upMissing &&
          missingBadge(
            <VocabBadge family="trace" value="missing" />,
            'satisfies-up',
            t('ec.trace.addParent'),
          )
        }
      >
        {list(s.parents)}
      </Section>
      {!isTest && !isGlossary && (
        <Section
          icon={<IconArrowDown size={12} />}
          title={t('ec.trace.down')}
          testKey="down"
          count={s.children.length}
        >
          {list(s.children)}
        </Section>
      )}
      {!isTest && !isGlossary && (
        <Section
          icon={<IconFlask size={12} />}
          title={t('ec.trace.tests')}
          testKey="tests"
          count={s.tests.length}
          missing={
            testsMissing &&
            missingBadge(
              <VocabBadge family="trace" value="missing" label={t('shell.trace.noTest')} />,
              'verified-by',
              t('ec.trace.addTest'),
            )
          }
        >
          {onWriteTest && subjectKind === 'requirement' ? (
            <>
              {s.tests.length > 0 && list(s.tests)}
              <Button
                size="sm"
                className="mt-1"
                onClick={() => onWriteTest(row)}
                data-testid="panel-write-test"
              >
                <IconPlus size={14} />
                {t('tf.write')}
              </Button>
            </>
          ) : (
            list(s.tests)
          )}
        </Section>
      )}
      {subjectKind === 'requirement' && s.terms.length > 0 && (
        <Section icon={<IconList size={12} />} title={t('linkadd.terms')} count={s.terms.length}>
          {list(s.terms)}
        </Section>
      )}
      {custom.map((sec) => (
        <Section
          key={sec.title}
          icon={<IconLink size={12} />}
          title={sec.title}
          count={sec.items.length}
        >
          {list(sec.items)}
        </Section>
      ))}
      {!isGlossary && (
        <ItemChangeRequests entityType={isTest ? 'testcase' : 'requirement'} entityId={row.id} />
      )}
      {onImpact && (
        <div className="mt-3">
          <Button size="sm" onClick={() => onImpact(row)} data-testid="panel-impact">
            <IconTarget size={14} />
            {t('tbl.impact')}
          </Button>
        </div>
      )}
      {dialogs}
      <SuspectClearDialog
        open={Boolean(suspectDlg)}
        scope={suspectDlg ? { links: 1, causes: 0 } : null}
        onClose={() => setSuspectDlg(null)}
        onConfirm={clearSuspect}
      />
    </div>
  )
}
