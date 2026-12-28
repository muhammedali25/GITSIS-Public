// ============================================================================
//  ViewModal.jsx  —  Goz (Read) ikonuyla acilan detay modali.
//  Ust kisimda meta bilgiler (tip/alan/oncelik/durum/DAL), altinda ATANAN
//  KISILER (coklu atama, atama sirasiyla); en altta zengin metin editorlu
//  ACIKLAMA alani. Yazma izni yoksa veya kayit kilitliyse salt-okunur.
//  Aciklama kaydi onSaveDescription(row, html) ile ust bilesene iletilir.
//
//  Atanan kisiler listede (EntityTable) AYRI BIR SUTUN OLARAK GOSTERILMEZ:
//  coklu atamada satiri sisirdigi icin tek yeri burasidir.
// ============================================================================
import { useEffect, useId, useMemo, useState } from 'react'
import { useItemAddress } from '../../hooks/useItemAddress.js'
import Modal from './Modal.jsx'
import RichTextEditor from './RichTextEditor.jsx'
import RichContent from '../rich/RichContent.jsx'
import ChangeNoteField from './ChangeNoteField.jsx'
import QualityPanel from '../quality/QualityPanel.jsx'
import ItemAiTestDraft from '../quality/ItemAiTestDraft.jsx'
import VerificationActivityPanel from '../verification/activities/VerificationActivityPanel.jsx'
import ReferencesPanel from '../rich/ReferencesPanel.jsx'
import { entityTypeOf } from '../quality/qualityUtils.js'
import { isChangeNoteRequired } from '../../utils/errors.js'
import { TabList, tabPanelProps } from './Tabs.jsx'
import useUnsavedGuard from '../../hooks/useUnsavedGuard.jsx'
import useDataModel from '../../hooks/useDataModel.js'
import useEditability from '../../hooks/useEditability.js'
import HistoryTab from './HistoryTab.jsx'
import TimelineTab from '../timeline/TimelineTab.jsx'
import BaselinesTab from './BaselinesTab.jsx'
import ItemVersionsTab from '../baselines/ItemVersionsTab.jsx'
import DiscussionTab from '../review/DiscussionTab.jsx'
import ProposalsTab from '../review/ProposalsTab.jsx'
import { useThreads } from '../review/useThreads.js'
import { DiscussionContext, useDiscussionCtx } from '../review/DiscussionContext.js'
import { listProposals } from '../../services/discussionService.js'
import ApprovalPanel from './ApprovalPanel.jsx'
import ItemChainStrip from '../trace-visuals/ItemChainStrip.jsx'
import ApprovalSection from '../approval/ApprovalSection.jsx'
import { resolveNotificationLocation } from '../review/notificationNav.js'
import PanelSection from '../shell/PanelSection.jsx'
import ItemActions from '../shell/ItemActions.jsx'
import { readPref, writePref } from '../../utils/uiPrefs.js'
import { documentBlock } from '../../utils/cellEdit.js'
import ItemLifecycle from '../workflow/ItemLifecycle.jsx'
import WorkflowBadge from '../workflow/WorkflowBadge.jsx'
import useItemWorkflow from '../../hooks/useItemWorkflow.js'
import { badgeOf } from '../../utils/workflow.js'
import {
  StatusBadge,
  PriorityBadge,
  TypeBadge,
  DalBadge,
  VerificationBadge,
  TestVerificationBadge,
  DefinitionApprovalBadge,
  RequirementStatusBadge,
} from './Badge.jsx'
import TestDefinition from '../tests/TestDefinition.jsx'
import { TadText } from '../spec/TadText.jsx'
import { isTadField, isTadRich } from '../spec/tadText.js'
import TestRunsTab from '../tests/TestRunsTab.jsx'
import TestRunModal from '../tests/TestRunModal.jsx'
import ItemHazardsTab from '../hazards/ItemHazardsTab.jsx'
import ItemExternalLinks from '../integrations/ItemExternalLinks.jsx'
import DoorsIdentity from '../integrations/DoorsIdentity.jsx'
import useIntegrationBindings from '../../hooks/useIntegrationBindings.js'
import useHazardModule from '../../hooks/useHazardModule.js'
import { useSafeNavigate } from '../../hooks/useSafeNavigate.js'
import { projectPath, specDocumentPath, openDocumentId } from '../../utils/routes.js'
import { IconCheck, IconEdit, IconPlay } from './Icons.jsx'
import { Button } from '../ui/Button.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { normalizeField } from '../../utils/valueLabels.js'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { componentKeyOf } from '../../utils/permissions.js'
import { Badge } from '../ui/Badge.jsx'
import { PlannedMethodCell } from '../spec/PlannedMethodCell.jsx'
import { needsReview, reviewReasonOf } from '../../utils/reviewState.js'
import { formatDateTime, getDisplayLabel } from '../../utils/format.js'
import { assigneeNamesOf } from '../../utils/assignees.js'
import {
  VERIFICATION,
  buildVerificationIndex,
  requirementStatusState,
  usesActivityStatus,
  verificationOf,
} from '../../utils/verification.js'
import { freshestRows } from '../../utils/queryTable.js'
import { PANEL_SECTION_ICONS, PANEL_TAB_ICONS } from './actionIcons.js'

const BUILTIN_KEYS = new Set(['priority', 'dal_level'])

/** contentEditable'in yazdigi bicime normallestirir (kirli karsilastirmasi icin). */
function normalizeHtml(s) {
  if (!s) return ''
  if (typeof document === 'undefined') return s
  const el = document.createElement('div')
  el.innerHTML = s
  return el.innerHTML
}

/** Sağlayıcı yoksa (yalıtılmış bileşen testi) yetkili proje erişimi yoktur. */
function useOptionalAuth() {
  try {
    return useAuth()
  } catch {
    return null
  }
}

/**
 * Yan panelin sekmeleri (görev tanımı 27 §5): eşit genişlikte dört sekme; her sekmenin içinde
 * açılıp kapanan bölümler bu sırayla durur. Her iş yalnız bir bölümdedir.
 */
const PANEL_GROUPS = [
  {
    key: 'detail',
    labelKey: 'ap.tab.item',
    members: ['detail', 'approval', 'info', 'quality', 'actions'],
  },
  {
    key: 'links',
    labelKey: 'ap.tab.links',
    members: [
      'links',
      'verification',
      'verification-activities',
      'runs',
      'hazards',
      'external',
      'refs',
    ],
  },
  { key: 'comments', labelKey: 'ap.tab.comments', members: ['comments', 'proposals'] },
  {
    key: 'history',
    labelKey: 'view.tab.history',
    members: ['versions', 'timeline', 'history', 'baselines'],
  },
]
const SECTION_PREF = 'panelSections'
/** Açılışta açık bölümler; "Madde" dışındaki sekmelerde ilk bölüm de açıktır. */
const OPEN_BY_DEFAULT = new Set(['detail', 'approval', 'runs'])

/**
 * Kayıt ayrıntısının GÖVDESİ (sekmeler + içerik + kaydet mantığı). Çerçeve (modal ya da
 * yan panel) `shell` ile verilir: ({ title, subtitle, tabs, body, footer, requestClose, dirty,
 * guardDialog }) => element. Böylece Klasik görünümdeki modal ve yeni kabuktaki sağ panel
 * AYNI içeriği paylaşır (Özellikler / Geçmiş / Yorumlar / Baseline'lar / Koşumlar).
 */
export function RecordView({
  shell,
  // Yan panel uyarlaması: ek sekmeler (örn. Bağlar) ve sekmeli / bölümlü yerleşim.
  extraTabs = [],
  panel = false,
  open,
  row: rowProp,
  canWrite = false,
  showStatus = true,
  // Issue #143: "Alan" (disiplin) rozeti. Gereksinim Haritasi ve Bilesenler
  // ekranlari URUN kirilimini anlatir; Alan orada bir kirilim olcusu degildir
  // ve kutu/rozet kalabaligina donuyordu. O sayfalar false gecer; gereksinim
  // listelerinde rozet aynen durur.
  showField = true,
  // Kaynak dokuman satirina tiklandiginda cagirilir (dokumani acip pasaji
  // vurgulamak icin). Verilmezse "Kaynak" satiri salt bilgi olarak gosterilir.
  onOpenSource,
  // Yorumlar sekmesi: 'requirement' | 'testcase' | 'glossary'. Verilmezse
  // sekme HIC gosterilmez (yorumu olmayan varliklar icin).
  commentEntityType = null,
  // QDMS kaydının geçmiş klasik tartışmaları için yalnız okuma erişimi.
  readOnlyDiscussionEntityType = null,
  historical = false,
  // Issue #57: gereksinimlerde salt okunur "Gecmis" (versiyon) sekmesi.
  // Yalnizca kaynagi gereksinim olan sayfalar (Hierarchy) iletir; testlerin
  // backend'de versiyon gecmisi yoktur, bu yuzden varsayilan false'dur.
  showHistory = false,
  // Issue #105: gereksinimlerde "Doğrulama" bolumu — bu kaydi DOGRULAYAN
  // (Verifies) test senaryolari, tek tek sonuclariyla listelenir. Boylece
  // "neden hala bekliyor / neden başarısız" sorusu modalda cevaplanir.
  showVerification = false,
  // Issue #126: kalici "Onaylar" paneli — 'requirement' | 'testcase'.
  // Onay bilgisi (kim onayladi / kim reddetti / kimin oyu bekleniyor) artik
  // PM'e ozel "Onay Detayi" modalinin ardinda degil, kaydi inceleyen HER
  // kullaniciya burada gorunur. Verilmezse panel hic cizilmez.
  approvalEntityType = null,
  // Issue #128: "Baseline'lar" sekmesi — bu kaydin icinde bulundugu modul
  // baseline'lari, o surumdeki hali ve canli halle alan bazinda farki.
  // Deger kaydin tipidir: 'requirement' | 'testcase' | 'glossary'.
  // Verilmezse sekme hic cizilmez.
  baselineEntityType = null,
  // Test senaryosu: dogrulama yontemi / on kosul / adim tablosu, IKI ayri rozet
  // (tanim onayi + dogrulama sonucu) ve "Koşumlar" sekmesi. `canRecordRun`
  // (test bileseninde `execute_test` izni; `write`ten BAGIMSIZ) "Koştur" dugmesini acar (yan panelde
  // "Madde" sekmesinde, klasik pencerede "Koşumlar" sekmesinde).
  showTestRuns = false,
  canRecordRun = false,
  // Etki analizi eylemi (testlerde: dogruladigi gereksinimler + ust zincir).
  onImpact = null,
  onClose,
  onSaveDescription,
  // Aşama 2: öneri kabul/ret yetkisi (varsayılan: yazma izni). Şartname görünümünde panel
  // salt okunur olsa da öğeye yazabilen kullanıcı öneriyi karara bağlayabilir.
  canDecideProposals = null,
  // Öneri kabul edilince (öğe değişti): üst bileşen kendi verisini tazeler.
  onProposalApplied = null,
  statusLabel: _statusLabel,
  // Salt okunur notu (varsayilan: "Salt okunur ..."). Sartname gorunumu "belgede duzenleyin" der.
  readOnlyNote = null,
  // Görev tanımı 27: paneldeki tek "Düzenle" düğmesi (verilmezse satır içi düzenleyici).
  onEditRecord = null,
  // Sayfa maddenin dokümanını tanıyorsa Düzenle'yi kapatan neden (docTable.js `ownerBlockOf`).
  ownerBlock = null,
  // Paneldeki "İşlemler" bölümü: { key, label, onSelect, disabled?, danger?, closedBy? } listesi ve ek
  // düğme. `closedBy`: maddenin dokümanı bu işi kapatıyorsa hangi neden geçerli ('edit' | 'move').
  itemActions = null,
  actionsExtra = null,
}) {
  const { t } = useLang()
  const {
    attributeDefs,
    personnel,
    projectId,
    loadedProjectId,
    links,
    testCases,
    requirements,
    refresh,
  } = useApp()
  // Çağıran, pencere açıldığı andaki satırı verebilir: aynı kayıt proje koleksiyonunda daha tazeyse
  // (koşum, onay, düzenleme) o gösterilir. Geçmiş ve silinmiş kayıt olduğu gibi kalır.
  const testRow = commentEntityType === 'testcase' || showTestRuns
  const liveList = testRow ? testCases : requirements
  const row = useMemo(() => {
    const frozen =
      !rowProp ||
      historical ||
      rowProp.deletedAt ||
      commentEntityType === 'glossary' ||
      (loadedProjectId && loadedProjectId !== projectId)
    if (frozen) return rowProp
    const [fresh] = freshestRows([rowProp], liveList)
    // Birleştirme: çağıranın satıra eklediği alanlar kaybolmaz.
    return fresh === rowProp ? rowProp : { ...rowProp, ...fresh }
  }, [rowProp, liveList, historical, commentEntityType, loadedProjectId, projectId])
  // Yan panelin "Koştur" penceresi; her kayıttan sonra "Koşumlar" listesi yeniden okunur.
  const [runOpen, setRunOpen] = useState(false)
  const [runsKey, setRunsKey] = useState(0)
  const [html, setHtml] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  // Aşama 6 (14 §11.2): politika değişiklik notu istiyorsa (400 CHANGE_NOTE_REQUIRED) not alanı açılır.
  const [noteRequired, setNoteRequired] = useState(false)
  const [changeNote, setChangeNote] = useState('')
  const [selectedTab, setTab] = useState('detail')
  const [groupMemory, setGroupMemory] = useState({})
  const tabUid = useId()
  const docEntity = ['requirement', 'testcase'].includes(commentEntityType)
    ? commentEntityType
    : null
  const asked = useEditability({
    projectId,
    entity: docEntity,
    rows: row ? [row] : [],
    enabled: Boolean(
      open && docEntity && canWrite && !row?.locked && !row?.deletedAt && !historical,
    ),
  })
  const docBlock = documentBlock(asked.itemOf(row?.id), t, ownerBlock)
  const editable = canWrite && !row?.locked && !docBlock.edit
  // FE-09: aciklama duzenlenmis ama kaydedilmemisse kapatmadan once sor.
  // contentEditable innerHTML'i normallestirir; karsilastirma da normallestirilir.
  const dirty = Boolean(open && editable && normalizeHtml(html) !== normalizeHtml(row?.description))
  const { requestClose, dialog: guardDialog } = useUnsavedGuard({ open, dirty, onClose })
  // Yorumlar burada (sekmede degil) cekilir: sekme ROZETI, sekme acilmadan
  // once yorum sayisini gosterebilsin.
  const discussionEntityType = readOnlyDiscussionEntityType ?? commentEntityType
  const showComments = Boolean(discussionEntityType)
  const threadsApi = useThreads(projectId, discussionEntityType, showComments ? row?.id : null, {
    enabled: showComments,
  })
  const showProposals = Boolean(commentEntityType && commentEntityType !== 'glossary')
  const [openProposals, setOpenProposals] = useState(0)
  const discCtx = useDiscussionCtx()
  // Derin bağ ?item=<kayıt>&thread=<zincir> (arama sonucu, bildirim): Tartışmalar sekmesi açılır, zincir odaklanır.
  const address = useItemAddress(row?.id)
  const urlThread = address?.get('thread') || null
  const urlRun = showTestRuns && !historical && !urlThread ? address?.get('run') : null
  useEffect(() => {
    if (!open || !showProposals || !row?.id || !projectId) return undefined
    let alive = true
    listProposals(projectId, {
      entityType: commentEntityType,
      entityId: row.id,
      status: 'open',
      limit: 100,
    })
      .then(
        (r) => alive && setOpenProposals((r?.data || []).filter((x) => x.status === 'open').length),
      )
      .catch(() => alive && setOpenProposals(0))
    return () => {
      alive = false
    }
  }, [open, showProposals, row?.id, row?.version, projectId, commentEntityType])
  const activeThreads = threadsApi.threads.filter((x) => x.status !== 'resolved').length
  const showBaselines = Boolean(baselineEntityType)
  // Adım 10 / 5b: yaşam döngüsü yalnız gereksinim ve testte (sözleşme 15 §4).
  const wfType =
    open && row?.id && (commentEntityType === 'requirement' || commentEntityType === 'testcase')
      ? commentEntityType
      : null
  const wf = useItemWorkflow(wfType, row?.id, [row?.version, row?.approvalStatus, row?.locked])
  const [lockedOffer, setLockedOffer] = useState(null)
  // Aşama 5a: "Sürümler" sekmesi (sürüm listesi, karşılaştırma, eski sürüme dönme) gereksinim ve testte.
  const showVersions = commentEntityType === 'requirement' || commentEntityType === 'testcase'
  // Aşama 6: Kalite ve Atıflar sekmeleri aynı varlıklar için (gereksinim, test).
  const showQuality = showVersions && Boolean(projectId)
  // Adım 10 (İP-9.7): "Tehlikeler" sekmesi yalnız modül açıkken (gereksinim ve test).
  const hazardMod = useHazardModule()
  const safeNavigate = useSafeNavigate()
  const showHazards = showVersions && Boolean(projectId) && hazardMod.enabled
  // Adım 11: "Dış bağlar" sekmesi yalnız gereksinimde ve projede en az bir dış sistem bağlaması varsa.
  const extBindings = useIntegrationBindings(projectId, {
    enabled: Boolean(open && commentEntityType === 'requirement'),
  })
  const showExternal = commentEntityType === 'requirement' && extBindings.enabled
  const auth = useOptionalAuth()
  const canDo = auth?.can
  // K11 scope follows model publication as well as the effective role and item.
  useDataModel()
  const activitySourceId =
    commentEntityType === 'requirement' && !row?.deletedAt && !historical ? row?.id : null
  const activitySourceKey = JSON.stringify([projectId, auth?.currentUser?.id, activitySourceId])
  const listedRequirement = useMemo(() => {
    if (!activitySourceId || (loadedProjectId && loadedProjectId !== projectId)) return null
    return requirements?.find((item) => item.id === activitySourceId) ?? null
  }, [activitySourceId, loadedProjectId, projectId, requirements])
  const [listedSourceKey, setListedSourceKey] = useState(null)
  useEffect(() => {
    if (listedRequirement && loadedProjectId === projectId) setListedSourceKey(activitySourceKey)
  }, [listedRequirement, loadedProjectId, projectId, activitySourceKey])
  // A known source disappearing from the current project's refreshed results
  // retires its private panel. Document-only sources can be outside this list.
  const activitySourceRemoved =
    loadedProjectId === projectId && listedSourceKey === activitySourceKey
  const activityRequirement =
    activitySourceId && (listedRequirement ?? (activitySourceRemoved ? null : row))
  const showActivities = Boolean(
    open &&
    projectId &&
    activityRequirement?.type &&
    auth?.currentUser?.id &&
    auth?.accessStatus === 'ready' &&
    auth.projectAccess?.projectId === projectId &&
    canDo?.('read', componentKeyOf('requirement', activityRequirement.type)),
  )
  const activityVerification =
    showVerification && showActivities && usesActivityStatus(activityRequirement)
  const tab = selectedTab === 'verification-activities' && !showActivities ? 'detail' : selectedTab
  const canRevert = canDo
    ? canDo(
        'write',
        componentKeyOf(commentEntityType === 'testcase' ? 'test' : 'requirement', row?.type),
      )
    : false
  const showHistoryTab = showHistory || commentEntityType === 'testcase'
  const showTimeline = Boolean(
    projectId && row && ['requirement', 'testcase'].includes(commentEntityType),
  )
  const showTabs =
    showTimeline ||
    showHistoryTab ||
    showComments ||
    showBaselines ||
    showTestRuns ||
    showVersions ||
    showHazards ||
    showExternal ||
    extraTabs.length > 0

  // Dogrulama ozeti yalnizca istendiginde (gereksinim sayfalari) hesaplanir.
  const verificationSource = activityRequirement || row
  const verification = useMemo(() => {
    if (!showVerification || !row?.id) return null
    const index = buildVerificationIndex(links, testCases, [verificationSource])
    return verificationOf(index, row.id)
  }, [showVerification, row?.id, verificationSource, links, testCases])
  // Supheli bag varken kayitli "dogrulandi" burada da blok ve tablolar gibi "bekliyor" gosterilir.
  let activityRequirementStatus = activityVerification ? activityRequirement.status : null
  if (
    requirementStatusState(activityRequirementStatus) === VERIFICATION.VERIFIED &&
    verification?.state === VERIFICATION.PENDING
  )
    activityRequirementStatus = 'In Review'

  // Yan panel bölümlerinin açık / kapalı tercihi (kullanıcı başına, tarayıcıda).
  const userId = auth?.currentUser?.id ?? null
  const [sectionPrefs, setSectionPrefs] = useState(() => readPref(userId, SECTION_PREF, {}) || {})
  useEffect(() => {
    setSectionPrefs(readPref(userId, SECTION_PREF, {}) || {})
  }, [userId])
  // Derin bağ ya da "tartışmayı aç" isteğiyle açılması istenen bölüm.
  const [requested, setRequested] = useState(null)

  // Satir ayni kaydin tazelenmis hali olabilir (kosum kaydi sonrasi yeniden
  // cekme); yalniz kayit/surum degisince taslak aciklama sifirlanir.
  useEffect(() => {
    if (open) {
      setHtml(row?.description || '')
      setSaveError('')
      setLockedOffer(null)
      setNoteRequired(false)
      setChangeNote('')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, row?.id, row?.version])

  // Yeni kayit acildiginda her zaman Detay sekmesinden basla.
  useEffect(() => {
    if (open) {
      setTab('detail')
      setGroupMemory({})
      setRequested(null)
    }
  }, [open, row?.id])

  useEffect(() => {
    if (!showActivities)
      setTab((current) => (current === 'verification-activities' ? 'detail' : current))
  }, [showActivities])

  // Derin bağ / belge görünümü: "Tartışmalar" sekmesini bu kayıt için açar.
  useEffect(() => {
    const req = discCtx?.tabRequest
    if (open && req && row?.id && req.entityId === row.id) {
      setTab(req.tab || 'comments')
      setRequested(req.tab || 'comments')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [discCtx?.tabRequest?.nonce, open, row?.id])

  // Zincir bağlamı yoksa (şartname dışı sayfalar) URL'deki zincir odağı bağlam olarak iletilir.
  const threadCtx = useMemo(
    () => (urlThread && !discCtx ? { focusThreadId: urlThread } : discCtx),
    [urlThread, discCtx],
  )
  useEffect(() => {
    if (open && urlThread) {
      setTab('comments')
      setRequested('comments')
    } else if (open && urlRun) {
      setTab('runs')
      setRequested('runs')
    }
  }, [open, urlThread, urlRun, row?.id])

  if (!row) return null

  const customAttrEntries = Object.entries(row.attributes || {}).filter(
    ([k, v]) => !BUILTIN_KEYS.has(k) && v !== null && v !== undefined && v !== '',
  )
  const labelFor = (key) => attributeDefs.find((d) => d.key === key)?.label || key
  // Satirda yalnizca id'ler tasinir; adlar burada cozulur (atama sirasi korunur).
  const assigneeNames = assigneeNamesOf(row, personnel)

  const save = async () => {
    setSaving(true)
    setSaveError('')
    try {
      const note = changeNote.trim()
      if (noteRequired && note.length < 3) {
        setSaveError(t('p6.note.required'))
        return
      }
      await onSaveDescription?.(row, html, note ? { changeNote: note } : {})
      onClose?.()
    } catch (err) {
      // Sessiz kalmaz: 409 surum cakismasi, 403 yetki, 413 boyut vb.
      if (isChangeNoteRequired(err)) setNoteRequired(true)
      // 409 WORKFLOW_LOCKED (15 §6.1): öğe kilitleyen bir yaşam döngüsü durumunda; geçişi teklif et.
      if (err?.code === 'WORKFLOW_LOCKED') {
        setLockedOffer(err.data || {})
        wf.reload?.()
      }
      setSaveError(
        err?.code === 'VERSION_CONFLICT'
          ? t('form.versionConflict')
          : err?.code === 'WORKFLOW_LOCKED'
            ? t('wf.err.WORKFLOW_LOCKED_STATE', {
                state: err.data?.stateName || err.data?.state || '',
              })
            : err?.message || t('form.saveError'),
      )
    } finally {
      setSaving(false)
    }
  }

  // Yaprak görünümler. Klasik pencerede her biri sekmedir; yan panelde 4 sekmeye toplanır ve
  // sekmenin içinde açılıp kapanan bölüm olur (görev tanımı 27 §5). Eski sekme kimlikleri
  // (history/timeline/versions/baselines/refs/proposals/…) aynen çalışır.
  const leafTabs = [
    { key: 'detail', label: t('view.tab.detail'), show: true },
    ...extraTabs.map((x) => ({ key: x.key, label: x.label, show: true })),
    { key: 'history', label: t('view.tab.history'), show: showHistoryTab },
    { key: 'timeline', label: t('itemTimeline.tab'), show: showTimeline },
    {
      key: 'comments',
      // Rozet: yorum varsa sayisi baslikta gosterilir.
      label: activeThreads
        ? t('review.tab.discussionsCount', { n: activeThreads })
        : t('review.tab.discussions'),
      show: showComments,
    },
    {
      key: 'proposals',
      label: openProposals
        ? t('review.tab.proposalsCount', { n: openProposals })
        : t('review.tab.proposals'),
      show: showProposals,
    },
    {
      key: 'baselines',
      label: panel ? t('shell.panel.tab.baselines') : t('view.tab.baselines'),
      show: showBaselines,
    },
    { key: 'versions', label: t('bl.tab.versions'), show: showVersions },
    { key: 'quality', label: t('qa.tab'), show: showQuality },
    { key: 'refs', label: t('rich.refs.tab'), show: showQuality },
    {
      key: 'verification-activities',
      label: t('verificationActivity.title'),
      show: showActivities,
    },
    { key: 'runs', label: t('tv.tab.runs'), show: showTestRuns },
    { key: 'hazards', label: t('hz.item.tab'), show: showHazards },
    { key: 'external', label: t('int.item.tab'), show: showExternal },
    // Yalnız yan panelde bölüm olanlar (klasik pencerede ayrıntı sekmesinin içindedir).
    {
      key: 'approval',
      label: t('ap.sec.approval'),
      show: panel && Boolean(approvalEntityType || (wfType && wf.data)),
    },
    { key: 'info', label: t('ap.sec.info'), show: panel },
    { key: 'verification', label: t('ap.sec.verification'), show: panel && Boolean(verification) },
    {
      key: 'actions',
      label: t('ap.sec.actions'),
      show: panel && Boolean(itemActions?.length || actionsExtra),
    },
  ].filter((x) => x.show)
  const visibleLeaf = new Set(leafTabs.map((x) => x.key))
  const panelGroups = panel
    ? PANEL_GROUPS.map((g) => ({
        ...g,
        label: t(g.labelKey),
        count: g.key === 'comments' ? activeThreads : 0,
        members: [
          ...g.members,
          ...(g.key === 'links'
            ? extraTabs.map((x) => x.key).filter((k) => !g.members.includes(k))
            : []),
        ].filter((k) => visibleLeaf.has(k)),
      })).filter((g) => g.members.length > 0)
    : []
  const groupOf = (leaf) => panelGroups.find((g) => g.members.includes(leaf))
  const activeGroup = panel ? groupOf(tab) || panelGroups[0] : null
  // Bölüm adı sekme adını tekrar etmez (Geçmiş/Geçmiş, Yorumlar/Yorumlar).
  const SECTION_LABEL_KEY = {
    detail: 'ap.sec.text',
    history: 'panel.sub.transitions',
    comments: 'ap.sec.threads',
    links: 'panel.sub.links',
  }
  const sectionTitle = (k) =>
    SECTION_LABEL_KEY[k] ? t(SECTION_LABEL_KEY[k]) : leafTabs.find((x) => x.key === k)?.label
  const selectGroup = (gk) => {
    const g = panelGroups.find((x) => x.key === gk)
    if (!g) return
    const remembered = groupMemory[gk]
    setTab(g.members.includes(remembered) ? remembered : g.members[0])
  }
  const onLeafChange = (k) => {
    setTab(k)
    const g = panel ? groupOf(k) : null
    if (g) setGroupMemory((m) => ({ ...m, [g.key]: k }))
  }
  const isOpen = (k) =>
    requested === k ||
    (sectionPrefs[k] ??
      (OPEN_BY_DEFAULT.has(k) || (activeGroup?.key !== 'detail' && activeGroup?.members[0] === k)))
  const toggleSection = (k) => {
    const next = !isOpen(k)
    if (requested === k) setRequested(null)
    const prefs = { ...sectionPrefs, [k]: next }
    setSectionPrefs(prefs)
    writePref(userId, SECTION_PREF, prefs)
    if (next) onLeafChange(k)
  }
  const openLeaf = (k) => {
    onLeafChange(k)
    setRequested(k)
  }

  // Panelde tek "Düzenle" eylemi verildiyse satır içi düzenleyici (ve Kaydet) yoktur.
  const showSave = panel
    ? editable && !onEditRecord && ((activeGroup?.key === 'detail' && isOpen('detail')) || dirty)
    : tab === 'detail' && editable
  const footer =
    panel && !showSave && !saveError && !lockedOffer ? null : (
      <div className={`flex flex-col gap-2 ${panel ? 'items-stretch' : 'items-end'}`}>
        {noteRequired && showSave && (
          <div className="w-full" data-testid="view-note-required">
            <ChangeNoteField value={changeNote} onChange={setChangeNote} required />
          </div>
        )}
        {saveError && (
          <div
            role="alert"
            data-testid="view-save-error"
            className="w-full rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-900/30 dark:text-rose-300"
          >
            {saveError}
          </div>
        )}
        {lockedOffer && wfType && wf.data && (
          <ItemLifecycle
            variant="offer"
            entityType={wfType}
            row={row}
            workflow={wf}
            onChanged={() => setLockedOffer(null)}
          />
        )}
        <div className={panel ? 'flex flex-col gap-2' : 'ui-dialog-actions'}>
          {showSave && (
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className={`btn-primary disabled:opacity-60 ${panel ? 'w-full justify-center' : ''}`}
            >
              <IconCheck size={16} /> {saving ? t('view.saving') : t('view.save')}
            </button>
          )}
          {!panel && onImpact && (
            <button
              type="button"
              onClick={() => onImpact(row)}
              className="btn-secondary"
              data-testid="view-impact"
            >
              {t('tbl.impact')}
            </button>
          )}
          {!panel && (
            <button type="button" onClick={requestClose} className="btn-secondary">
              {t(showSave ? 'form.cancel' : 'view.close')}
            </button>
          )}
        </div>
      </div>
    )

  const richEntity = showQuality
    ? { type: entityTypeOf(commentEntityType), id: row.id, version: row.version, own: true }
    : null
  /* DOM-27: surum / olusturan / son degisiklik */
  const metaLine = (row.version != null || row.author || row.updatedAt) && (
    <p data-testid="view-record-meta" className="mb-2 text-xs text-slate-500 dark:text-slate-400">
      {[
        row.version != null ? t('view.meta.version', { v: row.version }) : null,
        row.author ? t('view.meta.author', { name: row.author }) : null,
        row.updatedAt ? t('view.meta.updated', { date: formatDateTime(row.updatedAt) }) : null,
      ]
        .filter(Boolean)
        .join(' · ')}
    </p>
  )
  const doors = commentEntityType === 'requirement' && (
    <DoorsIdentity projectId={projectId} entityId={row.id} enabled={Boolean(open)} />
  )
  // Öncelik, planlanan yöntem ve doğrulama özeti (metnin yanında gerekli olanlar).
  const keyChips = (
    <>
      {row.priority && <PriorityBadge value={row.priority} />}
      {row.plannedVerificationMethod && (
        <PlannedMethodCell method={row.plannedVerificationMethod} />
      )}
      {panel ? (
        // Yan panel onay durumunu Onay bölümünde gösterir; burada yalnız x/y bağlı test sayacı
        // ve (doğrulama kapalıyken) eski durum rozeti kalır.
        showTestRuns || activityVerification ? null : showVerification && verification ? (
          verification.total > 0 && (
            <span
              className="text-xs font-semibold tabular-nums text-ui-text-2"
              data-testid="panel-verification-counter"
            >
              {t('panel.counter', { ok: verification.approved, n: verification.total })}
              {verification.suspect > 0 &&
                ` · ${t('panel.counterSuspect', { s: verification.suspect })}`}
            </span>
          )
        ) : (
          showStatus && row.status && <StatusBadge value={row.status} />
        )
      ) : showTestRuns ? (
        <>
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            {t('tv.label.definition')}
          </span>
          <DefinitionApprovalBadge tc={row} t={t} />
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            {t('tv.label.verification')}
          </span>
          <TestVerificationBadge tc={row} t={t} />
        </>
      ) : activityVerification ? null : showVerification && verification ? (
        <VerificationBadge info={verification} t={t} />
      ) : (
        showStatus && row.status && <StatusBadge value={row.status} />
      )}
      {!panel && activityVerification && activityRequirementStatus && !showTestRuns && (
        <span
          className="inline-flex flex-wrap items-center gap-1.5"
          data-testid="view-requirement-status"
        >
          <span className="text-xs font-semibold text-ui-text-3">
            {t('verificationActivity.requirementStatus')}
          </span>
          <RequirementStatusBadge status={activityRequirementStatus} t={t} />
        </span>
      )}
    </>
  )
  const extraChips = (
    <>
      {row.dal_level && <DalBadge value={row.dal_level} />}
      {showField && row.field && (
        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-700 dark:text-slate-300">
          {normalizeField(row.field)}
        </span>
      )}
      {customAttrEntries.map(([k, v]) =>
        testRow && isTadField(k) && isTadRich(v) ? (
          <div key={k} className="min-w-0 w-full text-sm">
            <strong>{labelFor(k)}</strong>
            <TadText value={v} />
          </div>
        ) : (
          <span
            key={k}
            className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-700 dark:text-slate-300"
            title={labelFor(k)}
          >
            {labelFor(k)}: {String(v)}
          </span>
        ),
      )}
    </>
  )
  /* Atanan kisiler: coklu atama, ATAMA SIRASIYLA (ilk kisi birincil sorumlu). */
  const assignees = assigneeNames.length > 0 && (
    <div className="mb-4" data-testid="view-assignees">
      <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        {t('view.assignees')}
      </div>
      <ol className="flex flex-wrap gap-1.5">
        {assigneeNames.map((name, i) => (
          <li
            key={`${name}-${i}`}
            className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 py-0.5 pl-1.5 pr-2.5 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-200 dark:bg-slate-700 dark:text-slate-200 dark:ring-slate-600"
          >
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-brand-600 text-[10px] font-bold tabular-nums text-white">
              {i + 1}
            </span>
            {name}
          </li>
        ))}
      </ol>
    </div>
  )
  /* Bagli testler ve gorunur sonuclari. */
  const verificationList = showVerification && verification && (
    <div className={panel ? '' : 'mb-4'} data-testid="view-verification">
      {!panel && (
        <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          {t(activityVerification ? 'verificationActivity.linkedTests' : 'ver.title')}
        </div>
      )}
      {verification.total === 0 ? (
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
          {t(
            activityVerification
              ? 'verificationActivity.noVisibleLinkedTests'
              : 'ver.unverifiable.hint',
          )}
        </p>
      ) : (
        <ul className="space-y-1.5">
          {verification.tests.map((tc) => (
            <li
              key={tc.id}
              className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-1.5 dark:border-slate-700"
            >
              <span className="min-w-0 truncate text-sm text-slate-700 dark:text-slate-200">
                <span className="mr-2 font-mono text-xs font-bold text-slate-500 dark:text-slate-400">
                  {tc.text_id || t('ver.unknownTest')}
                </span>
                {tc.title || ''}
              </span>
              <span className="flex shrink-0 items-center gap-1.5">
                {tc.suspect && (
                  <Badge
                    tone="warn"
                    glyph="!"
                    title={t('ver.suspect.test')}
                    data-testid="view-verification-suspect"
                  >
                    {t('shell.trace.suspect')}
                  </Badge>
                )}
                {tc.status || tc.verificationStatus ? (
                  <TestVerificationBadge tc={tc} t={t} />
                ) : (
                  <span className="text-xs text-slate-400">{t('ver.resultPending')}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      <ItemChainStrip row={row} requirements={requirements} links={links} testCases={testCases} />
    </div>
  )
  /* Kaynak izlenebilirligi: dokuman silinse de alinti ve ad kopyasi kalir. */
  const source = (row.sourceDocumentId || row.sourceQuote) && (
    <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800/60">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          {t('view.source')}
        </span>
        {row.sourceDocumentId ? (
          <button
            type="button"
            onClick={() => onOpenSource?.(row)}
            disabled={!onOpenSource}
            data-testid="view-source-open"
            className="text-sm font-semibold text-brand-600 hover:underline disabled:cursor-default disabled:text-slate-600 disabled:no-underline dark:text-brand-400 dark:disabled:text-slate-300"
          >
            {row.sourceDocumentName || t('view.sourceDocument')}
          </button>
        ) : (
          <span className="text-sm font-medium text-amber-700 dark:text-amber-400">
            {t('view.sourceDeleted', { name: row.sourceDocumentName || '—' })}
          </span>
        )}
      </div>
      {row.sourceQuote && (
        <p className="mt-1 line-clamp-3 text-xs italic text-slate-600 dark:text-slate-400">
          “{row.sourceQuote}”
        </p>
      )}
    </div>
  )
  const editor = (
    <>
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          {t('view.description')}
        </span>
        {!editable && (
          <span className="text-[11px] text-slate-400">
            {readOnlyNote || (canWrite && !row.locked && docBlock.edit) || t('view.readonly')}
          </span>
        )}
      </div>
      <RichTextEditor
        value={html}
        onChange={setHtml}
        readOnly={!editable}
        ariaLabel={t('view.description')}
        entity={richEntity}
        quality={
          showQuality
            ? { itemType: row.type, entityType: entityTypeOf(commentEntityType), entityId: row.id }
            : null
        }
        itemClearance={row.clearanceLevel}
      />
    </>
  )

  const classicDetail = (
    <>
      {metaLine}
      {doors}
      {/* Meta bilgiler */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {row.type && <TypeBadge value={row.type} />}
        {wf.data && <WorkflowBadge state={badgeOf(wf.data.state)} />}
        {needsReview(row) && (
          <Badge
            tone="warn"
            glyph="!"
            title={reviewReasonOf(row, t)}
            data-testid="view-needs-review"
          >
            {t('review.badge')}
          </Badge>
        )}
        {keyChips}
        {extraChips}
      </div>
      {showTestRuns && <TestDefinition row={row} />}
      {assignees}
      {/* Onaylar (Issue #126): kim onayladi / reddetti / kimin oyu bekleniyor. */}
      {wfType && wf.data && (
        <ItemLifecycle entityType={wfType} row={row} workflow={wf} attrLabel={labelFor} />
      )}
      {approvalEntityType && <ApprovalPanel entityType={approvalEntityType} row={row} />}
      {verificationList}
      {source}
      {editor}
    </>
  )

  // --- Yan panel bölümleri ---------------------------------------------------
  // Test koşumu panelde TEK yerdedir: "Madde" sekmesinin başındaki "Koştur".
  const canRunHere = panel && showTestRuns && canRecordRun && !row.deletedAt && !historical
  const textSection = (
    <>
      {canRunHere && (
        <Button
          variant="primary"
          className="mb-3 w-full"
          onClick={() => setRunOpen(true)}
          data-testid="panel-run"
        >
          <IconPlay size={14} />
          {t('tf.run')}
        </Button>
      )}
      <div className="mb-3 flex flex-wrap items-center gap-2 empty:hidden">{keyChips}</div>
      {showTestRuns && <TestDefinition row={row} />}
      {onEditRecord || !editable ? (
        // Okuma görünümü: metin düz yazılır; düzenleme yetkisi varsa tek "Düzenle" düğmesi.
        <>
          {row.description ? (
            <RichContent
              html={row.description}
              plain
              entity={richEntity}
              testId="panel-description"
            />
          ) : (
            !showTestRuns && <p className="text-sm text-ui-text-3">{t('ap.noText')}</p>
          )}
          {onEditRecord && !row.locked && (
            <Button
              className="mt-3 w-full"
              onClick={() => onEditRecord(row)}
              disabled={Boolean(docBlock.edit)}
              data-testid="panel-edit"
            >
              <IconEdit size={14} />
              {t('ap.edit')}
            </Button>
          )}
          {onEditRecord && !row.locked && docBlock.edit && (
            <p className="mt-1.5 text-xs text-ui-text-2" data-testid="panel-edit-reason">
              {docBlock.edit}
            </p>
          )}
        </>
      ) : (
        editor
      )}
    </>
  )
  const infoSection = (
    <>
      {metaLine}
      {doors}
      <div className="mb-3 flex flex-wrap items-center gap-2 empty:hidden">
        {row.type && <TypeBadge value={row.type} />}
        {extraChips}
      </div>
      {assignees}
      {source}
    </>
  )
  const approvalSection = approvalEntityType ? (
    <ApprovalSection
      entityType={approvalEntityType}
      row={row}
      workflow={wf}
      threads={showComments ? threadsApi : null}
      canWriteItem={canWrite || canRevert}
      isProjectLead={Boolean(auth?.isProjectLead)}
      isOversight={auth?.projectAccess?.roleKey === 'yonetici'}
      onChanged={onProposalApplied}
      onOpenComments={showComments ? () => openLeaf('comments') : null}
      onOpenQuality={showQuality ? () => openLeaf('quality') : null}
      onOpenDocument={safeNavigate ? (id) => safeNavigate(specDocumentPath(projectId, id)) : null}
      currentDocumentId={openDocumentId()}
      onOpenTarget={
        safeNavigate
          ? (target) => {
              const loc = resolveNotificationLocation({ target })
              const query = loc.search ? `?${loc.search}` : ''
              safeNavigate(`${projectPath(projectId, loc.page)}${query}`)
            }
          : null
      }
      attrLabel={labelFor}
    />
  ) : (
    wfType &&
    wf.data && <ItemLifecycle entityType={wfType} row={row} workflow={wf} attrLabel={labelFor} />
  )

  const renderLeaf = (key) => {
    const extra = extraTabs.find((x) => x.key === key)
    if (extra) return extra.render({ row })
    if (key === 'comments' && showComments)
      return (
        <DiscussionContext.Provider value={threadCtx}>
          <DiscussionTab
            entityType={discussionEntityType}
            entityId={row.id}
            fields={row}
            canComment={!readOnlyDiscussionEntityType}
            api={threadsApi}
          />
        </DiscussionContext.Provider>
      )
    if (key === 'proposals' && showProposals)
      return (
        <ProposalsTab
          entityType={commentEntityType}
          entityId={row.id}
          row={row}
          canDecide={canDecideProposals ?? canWrite}
          onApplied={onProposalApplied}
          methodLabels={{}}
        />
      )
    if (key === 'history' && showHistoryTab)
      return <HistoryTab row={row} entityType={commentEntityType} legacy={showHistory} />
    if (key === 'timeline' && showTimeline)
      return (
        <TimelineTab
          projectId={projectId}
          entityType={commentEntityType}
          entityId={row.id}
          itemVersion={row.version}
        />
      )
    if (key === 'hazards' && showHazards)
      return (
        <ItemHazardsTab
          projectId={projectId}
          entityType={commentEntityType}
          entityId={row.id}
          onOpenHazard={(id) =>
            safeNavigate?.(`${projectPath(projectId, 'hazards')}?hazard=${encodeURIComponent(id)}`)
          }
        />
      )
    if (key === 'external' && showExternal)
      return (
        <ItemExternalLinks
          projectId={projectId}
          entityType="requirement"
          entityId={row.id}
          canWrite={canWrite}
        />
      )
    if (key === 'verification-activities' && showActivities)
      return (
        <VerificationActivityPanel
          projectId={projectId}
          requirement={activityRequirement}
          onRecorded={() => refresh?.()}
        />
      )
    if (key === 'runs' && showTestRuns)
      return (
        <TestRunsTab
          row={row}
          targetRunId={urlRun}
          canRecord={canRecordRun}
          showRecordButton={!panel}
          reloadKey={runsKey}
        />
      )
    if (key === 'versions' && showVersions)
      return (
        <ItemVersionsTab
          projectId={projectId}
          kind={commentEntityType}
          itemId={row.id}
          currentVersion={row.version}
          canRevert={canRevert && !row.deletedAt}
          onReverted={() => {
            refresh?.()
            onProposalApplied?.()
          }}
        />
      )
    if (key === 'quality' && showQuality)
      return (
        <>
          <QualityPanel
            projectId={projectId}
            entityType={entityTypeOf(commentEntityType)}
            id={row.id}
            version={row.version}
            canWrite={canWrite}
            canAssist={canWrite}
            row={row}
            currentHtml={row.description || ''}
            onProposalCreated={() => {
              setOpenProposals((n) => n + 1)
              onProposalApplied?.()
            }}
          />
          {canDo && commentEntityType === 'requirement' && (
            <ItemAiTestDraft
              projectId={projectId}
              requirementId={row.id}
              onCreated={() => {
                refresh?.()
                onProposalApplied?.()
              }}
            />
          )}
        </>
      )
    if (key === 'refs' && showQuality)
      return (
        <ReferencesPanel
          projectId={projectId}
          entityType={entityTypeOf(commentEntityType)}
          id={row.id}
          version={row.version}
        />
      )
    if (key === 'baselines' && showBaselines)
      return <BaselinesTab entityType={baselineEntityType} row={row} />
    if (!panel) return classicDetail
    if (key === 'approval') return approvalSection
    if (key === 'info') return infoSection
    if (key === 'verification') return verificationList
    if (key === 'actions')
      return (
        <ItemActions
          actions={(itemActions || []).map((a) => {
            const reason = !a.disabled && docBlock[a.closedBy]
            return reason ? { ...a, disabled: true, reason } : a
          })}
        >
          {actionsExtra}
        </ItemActions>
      )
    return textSection
  }

  const body = panel ? (
    <>
      <TabList
        idPrefix={`${tabUid}-view`}
        ariaLabel={t('view.tabsLabel')}
        value={activeGroup.key}
        onChange={selectGroup}
        testIdPrefix="view-tab-"
        className="-mx-3 mb-3 grid auto-cols-fr grid-flow-col border-b border-ui-line px-2"
        tabClassName={(active) =>
          `ui-focus -mb-px min-w-0 truncate border-b-2 px-1 pb-1.5 pt-2 text-center text-xs font-semibold transition-colors ${
            active
              ? 'border-ui-accent text-ui-accent-soft-fg'
              : 'border-transparent text-ui-text-2 hover:text-ui-text'
          }`
        }
        tabs={panelGroups.map((g) => {
          const Icon = PANEL_TAB_ICONS[g.key]
          return {
            key: g.key,
            label: (
              // Simge üstte: dört eşit sütunda ad (sayaçla birlikte) kesilmez.
              <span className="flex max-w-full flex-col items-center gap-0.5">
                <span className="flex items-center gap-1">
                  {Icon && <Icon size={14} className="shrink-0" />}
                  {g.count ? (
                    <span
                      className="rounded-full bg-ui-surface-3 px-1 text-[10px] leading-[14px] tabular-nums"
                      data-testid={`view-tab-count-${g.key}`}
                    >
                      {g.count}
                    </span>
                  ) : null}
                </span>
                <span className="max-w-full truncate">{g.label}</span>
              </span>
            ),
          }
        })}
      />
      <div {...tabPanelProps(`${tabUid}-view`, activeGroup.key)}>
        <div className="space-y-2">
          {activeGroup.members.map((k) => (
            <PanelSection
              key={`${row.id}:${k}`}
              id={k}
              title={sectionTitle(k)}
              icon={PANEL_SECTION_ICONS[k]}
              open={isOpen(k)}
              onToggle={() => toggleSection(k)}
            >
              {renderLeaf(k)}
            </PanelSection>
          ))}
        </div>
      </div>
      {guardDialog}
      {canRunHere && (
        <TestRunModal
          open={runOpen}
          onClose={() => setRunOpen(false)}
          testCase={row}
          onSaved={() => setRunsKey((k) => k + 1)}
        />
      )}
    </>
  ) : (
    <>
      {showTabs && (
        <TabList
          idPrefix={`${tabUid}-view`}
          ariaLabel={t('view.tabsLabel')}
          value={tab}
          onChange={setTab}
          testIdPrefix="view-tab-"
          className="mb-4 flex gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1 dark:bg-slate-800/70"
          tabClassName={(active) =>
            `flex-auto shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-semibold transition-colors ${
              active
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100'
            }`
          }
          tabs={leafTabs}
        />
      )}
      <div {...tabPanelProps(`${tabUid}-view`, tab)}>{renderLeaf(tab)}</div>
      {guardDialog}
    </>
  )

  return shell({
    title: `${row.text_id} — ${getDisplayLabel(row).text}`,
    subtitle: t('view.title'),
    body,
    footer,
    requestClose,
    dirty,
    row,
    workflow: wf,
    activityVerification,
    activityRequirementStatus,
  })
}

/** Klasik modal çerçevesi. */
export default function ViewModal(props) {
  return (
    <RecordView
      {...props}
      shell={({ title, subtitle, body, footer, requestClose, dirty }) => (
        <Modal
          persistent={dirty}
          open={props.open}
          onClose={requestClose}
          title={title}
          subtitle={subtitle}
          maxWidth="max-w-3xl"
          footer={footer}
        >
          {body}
        </Modal>
      )}
    />
  )
}
