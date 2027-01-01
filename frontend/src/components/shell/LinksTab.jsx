// ============================================================================
//  LinksTab.jsx — Yan panelin "Bağlar" sekmesi (05 §3.3): ↑ Karşıladığı üst gereksinimler (testte
//  "Doğruladığı gereksinimler") · ↓ Onu karşılayan alt gereksinimler · ⚗ Doğrulayan testler.
//  "Şüpheli" rozeti o bağın temizleme penceresini (SuspectClearDialog) açar; "Üst bağı yok" / "Testi yok"
//  rozetleri ekleme formunu doğru bağ türü seçili açar.
//  Liste, tablodaki TOPLU bağ indeksinden (utils/linkIndex.js) okunur; ek istek
//  yoktur. Kaydın her bağı bu TEK listededir (sözlük terimleri ve özel bağ tipleri
//  yalnız varsa ayrı bölüm olur) ve buradan koparılır. "Bağ ekle" yalnız ekleme
//  formunu (LinkManager, panelin İÇİNDE) açar;
//  koparma ikonu yalnız sunucunun izin vereceği bağda çıkar, onay ya da sahiplik engelinde nedeni yazar.
//  "Etki analizi" sekmenin sonundadır.
// ============================================================================
import { TOOL_ICONS } from '../common/actionIcons.js'
import { useEffect, useMemo, useState } from 'react'
import { getModel } from '../../utils/dataModelStore.js'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { buildLinkIndex, linkSummaryOf } from '../../utils/linkIndex.js'
import { satisfactionSentence } from '../links/linkFlow.js'
import { getDisplayLabel } from '../../utils/format.js'
import LinkManager from '../traceability/LinkManager.jsx'
import useUnlinkLink from '../traceability/useUnlinkLink.jsx'
import { LINK_TYPE } from '../../utils/constants.js'
import ItemChangeRequests from '../changes/ItemChangeRequests.jsx'
import SuspectClearDialog from '../suspect/SuspectClearDialog.jsx'
import { canClearLink, clearBody } from '../suspect/suspectUtils.js'
import { clearSuspectBulk, getLinkSuspectCauses } from '../../services/changeService.js'
import { useAuthOptional } from '../../context/AuthContext.jsx'
import { emitNotice } from '../../utils/notify.js'
import { Badge, Button, IconButton, VocabBadge } from '../ui/index.js'
import { testVerificationOf } from '../../utils/testVerification.js'
import { hasTestGap, usesActivityStatus } from '../../utils/verification.js'
import {
  IconAlert,
  IconArrowDown,
  IconArrowUp,
  IconClose,
  IconFlask,
  IconLink,
  IconList,
  IconPlus,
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

function Item({ item, sentence, onOpen, onUnlink, blocked, onSuspect, t }) {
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
    <li
      title={sentence || undefined}
      className={`flex min-w-0 items-center gap-1 ${blocked || (item.suspect && onSuspect) ? 'flex-wrap' : ''}`}
    >
      <Body
        {...(openable ? { type: 'button', onClick: (e) => onOpen?.(item, e) } : {})}
        data-testid="panel-link-item"
        data-code={n.text_id}
        className={`flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1 text-left text-[13px] ${openable ? 'ui-focus hover:bg-ui-surface-2' : ''}`}
      >
        {n.type && <VocabBadge family="level" value={n.type} className="shrink-0" />}
        <span className="shrink-0 font-mono text-xs font-bold text-ui-accent-soft-fg">
          {n.text_id}
        </span>
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere] text-ui-text">
          {n.term || getDisplayLabel(n).text}
        </span>
        {item.suspect && !onSuspect && suspectBadge}
        {item.kind === 'testcase' && (
          <VocabBadge family="testResult" value={testVerificationOf(n)} />
        )}
      </Body>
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
      {/* O bağın temizleme penceresini açar (Şüpheli Bağlantılar sayfasıyla aynı pencere). */}
      {item.suspect && onSuspect && (
        <button
          type="button"
          className="ui-focus mx-1.5 flex w-full items-center gap-1.5 rounded bg-ui-warn-bg px-2 py-1 text-left text-xs text-ui-text"
          onClick={() => onSuspect(item)}
          aria-label={t('ec.trace.suspectReview', { code: n.text_id || '' })}
          data-testid="panel-suspect"
        >
          <IconAlert size={14} className="shrink-0 text-ui-warn" />
          <span className="min-w-0 flex-1">{t('shell.trace.suspectAct')}</span>
          <span className="font-semibold underline">{t('shell.trace.suspectOpen')}</span>
        </button>
      )}
      {blocked && (
        <p data-testid="panel-unlink-blocked" className="w-full px-1.5 pb-1 text-xs text-ui-text-3">
          {blocked}
        </p>
      )}
      {sentence && (
        <span data-testid="panel-link-sentence" data-preserve-case="" className="sr-only">
          {sentence}
        </span>
      )}
    </li>
  )
}

export default function LinksTab({
  row,
  subjectKind = 'requirement',
  canManageLinks = false,
  // { id, kind }: dışarıdan (dokümandaki eksik çipi) istenen ekleme. `id` değişince form açılır.
  addRequest = null,
  onAddOpened,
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
  const addId = addRequest?.id
  const addKind = addRequest?.kind || ''
  useEffect(() => {
    if (!addId) return
    setManage({ open: true, kind: addKind })
    // İstek bir kez kullanılır, sekmeye dönünce form yeniden açılmaz.
    onAddOpened?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addId, addKind])
  // Şüpheli satırından açılan temizleme penceresi: { linkId, loading, causes }.
  const [suspectDlg, setSuspectDlg] = useState(null)
  const suspectLink = suspectDlg?.linkId
  useEffect(() => {
    if (!suspectLink) return undefined
    let stop = false
    getLinkSuspectCauses(app.projectId, suspectLink)
      .then((res) => {
        if (!stop) setSuspectDlg((d) => d && { ...d, loading: false, causes: res?.causes || [] })
      })
      .catch(() => {
        if (!stop) setSuspectDlg((d) => d && { ...d, loading: false, causes: null })
      })
    return () => {
      stop = true
    }
  }, [app.projectId, suspectLink])
  const { canUnlink, blockText, requestUnlink, dialogs } = useUnlinkLink()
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
  // Ekleme ile kaldırma ayrı kuraldır: kaldırmada sunucunun satırdaki kararı yeter.
  const mayUnlink = (link) => canUnlink(link) && (canManageLinks || link.removeBlock === null)
  // Bağ izni olmayana neden yazılmaz, kaldırma zaten sunulmaz.
  const unlinkBlock = (link) => (link?.removeBlock === 'permission' ? null : blockText(link))
  const peopleById = new Map((app.assignees || NONE).map((p) => [p.id, p.name || p.username]))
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
            sentence={satisfactionSentence(
              linkById.get(it.linkId),
              (id) => nodes.get(id)?.node.text_id,
              t,
            )}
            onOpen={onOpen}
            onUnlink={mayUnlink(linkById.get(it.linkId)) ? unlinkById : undefined}
            blocked={
              // Onaylı maddeye bağ eklenemez ama var olan bağın neden kaldırılamadığı yine yazar.
              canManageLinks || linkById.get(it.linkId)?.removeBlock === 'approved'
                ? unlinkBlock(linkById.get(it.linkId))
                : null
            }
            onSuspect={
              it.suspect && app.projectId && mayClear(it.linkId)
                ? () => setSuspectDlg({ linkId: it.linkId, loading: true, causes: [] })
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
            <TOOL_ICONS.impact size={14} />
            {t('tbl.impact')}
          </Button>
        </div>
      )}
      {dialogs}
      <SuspectClearDialog
        open={Boolean(suspectDlg)}
        scope={suspectDlg ? { links: 1 } : null}
        projectId={app.projectId}
        loading={Boolean(suspectDlg?.loading)}
        causes={
          suspectDlg?.causes?.map((c) => ({ ...c, changedByName: peopleById.get(c.changedBy) })) ??
          null
        }
        onClose={() => setSuspectDlg(null)}
        onConfirm={clearSuspect}
      />
    </div>
  )
}
