// ============================================================================
//  actionIcons.js — işlem / bölüm / sayfa anahtarı -> simge. Aynı iş her yerde
//  aynı simgeyle görünsün diye eşleme TEK yerdedir. Simge yalnız yardımcıdır:
//  yanında metin durur (aria-hidden). `glyphs` özelliği olan temada üst çubuk düğmesi yalnız
//  simgeyle görünür (`data-icon-only`); orada tek anlam tek simgedir ve ipucu adı söyler.
// ============================================================================
import { createElement } from 'react'
import { useThemeTraits } from '../../utils/themeTraits.js'
import * as G from './glyphs.jsx'
import {
  IconAlert,
  IconArrowDown,
  IconArrowLeft,
  IconArrowRight,
  IconArrowUp,
  IconBell,
  IconCheck,
  IconCheckCircle,
  IconComment,
  IconCopy,
  IconDashboard,
  IconDoc,
  IconDownload,
  IconEdit,
  IconEye,
  IconFit,
  IconFlag,
  IconReset,
  IconSidebar,
  IconPlus,
  IconFlask,
  IconFolderPlus,
  IconTestChecklist,
  IconHeading,
  IconHistory,
  IconInfo,
  IconLayers,
  IconLink,
  IconList,
  IconMatrix,
  IconKey,
  IconLock,
  IconMove,
  IconPanelRight,
  IconPlay,
  IconRefresh,
  IconReview,
  IconSend,
  IconSettings,
  IconShield,
  IconSparkle,
  IconTarget,
  IconText,
  IconTrash,
  IconUnlock,
  IconUpload,
  IconUser,
  IconUsers,
} from './Icons.jsx'

/** Temaya göre simge: `modern` yalnız `glyphs` özelliği açık temada çizilir. */
export function themed(plain, modern) {
  function ThemedIcon(props) {
    const Icon = useThemeTraits().glyphs ? modern : plain
    return Icon ? createElement(Icon, props) : null
  }
  ThemedIcon.modern = modern
  return ThemedIcon
}

/** Üst çubuklarda yalnız simgeyle duran işler. Eski temada simgesi olmayan düğme simgesiz kalır. */
export const BAR_ICONS = {
  guide: themed(IconInfo, G.IconVModel),
  appearance: themed(IconSettings, G.IconTextSize),
  panel: themed(IconDoc, IconPanelRight),
  deleted: themed(null, G.IconBinRestore),
  help: themed(null, G.IconHelp),
  fit: themed(null, IconFit),
  add: themed(null, IconPlus),
  addProduct: themed(IconPlus, G.IconCubePlus),
  edit: themed(null, IconEdit),
  run: themed(null, IconPlay),
  print: themed(null, G.IconPrinter),
  export: themed(null, IconDownload),
  import: themed(null, IconUpload),
  table: themed(null, IconMatrix),
  views: themed(null, G.IconBookmark),
  refresh: themed(null, IconRefresh),
  layout: themed(IconList, G.IconColumns),
  compare: themed(IconMatrix, G.IconCompare),
}

/** Doküman araçları, menüler ve bildirimler: işin tek simgesi. */
export const TOOL_ICONS = {
  properties: themed(IconSettings, G.IconDocInfo),
  quality: themed(IconShield, G.IconQuality),
  compare: themed(IconPanelRight, G.IconCompare),
  miniMap: themed(IconSidebar, G.IconMiniMap),
  focus: themed(IconEye, G.IconFocus),
  autosave: themed(IconCheck, G.IconAutosave),
  attachments: themed(null, G.IconPaperclip),
  watch: themed(IconEye, G.IconBellRing),
  impact: themed(IconTarget, G.IconImpact),
  baseline: themed(IconLayers, G.IconDocLock),
  undo: themed(IconReset, G.IconUndo),
  restore: themed(IconReset, G.IconBinRestore),
  help: themed(IconInfo, G.IconHelp),
  language: themed(IconText, G.IconGlobe),
  cover: themed(IconSettings, G.IconCover),
  reviewCopy: themed(IconRefresh, G.IconDocComment),
  reviewReturn: themed(IconRefresh, G.IconDocReturn),
  mapLinks: themed(IconPanelRight, IconLink),
  lastDocument: themed(IconHistory, G.IconDocClock),
  derive: themed(IconArrowDown, G.IconDerive),
  wordTemplates: themed(IconReview, G.IconDocTemplate),
}

/** Üst çubuktaki görünüm seçiciler. */
export const VIEW_ICONS = {
  map: G.IconDocMap,
  list: IconList,
  network: G.IconNodes,
  tree: G.IconTree,
}

/** Madde panelinin sekmeleri. */
export const PANEL_TAB_ICONS = {
  detail: IconDoc,
  links: IconLink,
  comments: IconComment,
  history: IconHistory,
}

/** Madde panelinin açılıp kapanan bölümleri. */
export const PANEL_SECTION_ICONS = {
  detail: IconText,
  approval: IconCheckCircle,
  info: IconInfo,
  quality: themed(IconShield, G.IconQuality),
  actions: themed(IconSettings, G.IconBolt),
  links: IconLink,
  verification: IconFlask,
  'verification-activities': IconReview,
  runs: IconPlay,
  hazards: IconAlert,
  external: themed(IconArrowRight, G.IconExternal),
  refs: themed(IconList, G.IconBookmark),
  comments: IconComment,
  proposals: themed(IconEdit, G.IconBulb),
  versions: IconLayers,
  timeline: themed(IconHistory, G.IconTimeline),
  history: themed(IconRefresh, IconHistory),
  baselines: themed(IconLayers, G.IconDocLock),
}

/** Madde işleri (panel "İşlemler" bölümü). */
export const ITEM_ACTION_ICONS = {
  copy: themed(IconLink, G.IconLinkCopy),
  child: themed(IconArrowDown, G.IconChildPlus),
  'related-child': themed(IconArrowDown, G.IconChildLink),
  term: themed(IconList, G.IconBook),
  duplicate: IconCopy,
  move: IconMove,
  delete: IconTrash,
  break: IconUnlock,
  // Doküman süreci menüsü
  withdraw: themed(IconArrowLeft, G.IconReturn),
  resubmit: themed(IconRefresh, IconSend),
  extend: themed(IconHistory, G.IconCalendarPlus),
  participants: themed(IconUser, IconUsers),
  summary: IconInfo,
  changes: themed(IconEdit, G.IconDiff),
  fixed: themed(IconLayers, G.IconPin),
  conditions: IconList,
}

/** Belge bloğu menüsü: metin ve yapı işleri. */
export const BLOCK_ACTION_ICONS = {
  edit: IconEdit,
  indent: themed(IconArrowRight, G.IconIndent),
  outdent: themed(IconArrowLeft, G.IconOutdent),
  up: IconArrowUp,
  down: IconArrowDown,
  transfer: IconMove,
  moveText: themed(IconMove, G.IconDocArrow),
  fields: themed(IconSettings, G.IconForm),
  break: IconUnlock,
  delete: IconTrash,
}

/** "Ekle" menüsündeki türler. */
export const ADD_KIND_ICONS = {
  heading: IconHeading,
  subheading: themed(IconHeading, G.IconHeading2),
  text: IconText,
  'requirement-new': themed(IconDoc, G.IconDocPlus),
  'requirement-existing': themed(IconLink, G.IconDocSearch),
  clause: IconList,
  'tad-category': IconFolderPlus,
  'testItem-new': themed(IconTestChecklist, G.IconFlaskPlus),
  testItem: themed(IconLink, G.IconFlaskSearch),
}

/** İkincil gezinme sekmeleri (sayfa anahtarı). */
export const PAGE_ICONS = {
  'spec-documents': themed(IconLayers, G.IconDocMap),
  'document-compatibility': themed(IconReview, G.IconDocTemplate),
  'document-library': IconDoc,
  import: IconUpload,
  'link-workbench': IconLink,
  'interface-management': themed(IconLink, G.IconTransfer),
  review: IconCheckCircle,
  notifications: IconBell,
  'change-requests': themed(IconEdit, G.IconDocPen),
  outputs: IconDownload,
  snapshots: themed(IconLayers, G.IconDocLock),
  'link-matrix': IconMatrix,
  dashboard: IconDashboard,
  dashboards: themed(IconDashboard, G.IconColumns),
  metrics: IconTarget,
  'scheduled-reports': themed(IconHistory, G.IconCalendarClock),
}

/** İçe aktar merkezinin akışları (utils/importSniff.js IMPORT_FLOWS). */
export const FLOW_ICONS = {
  customerDoc: IconDoc,
  requirementSheet: themed(IconList, IconMatrix),
  reimport: IconRefresh,
  viewUpdate: IconEdit,
  traceability: IconLink,
  roundTrip: themed(IconComment, G.IconDocReturn),
  doors: themed(IconArrowRight, G.IconDoor),
  captureRules: themed(IconSettings, G.IconSliders),
  ai: IconSparkle,
}

/** Yönetim konsolunun sayfaları. */
export const ADMIN_ICONS = {
  users: IconUsers,
  projects: IconTarget,
  documentPermissions: IconKey,
  roles: themed(IconList, G.IconUserLock),
  logs: IconHistory,
  deletions: themed(IconHistory, G.IconBinRestore),
  ldap: themed(IconShield, G.IconTree),
  smtp: themed(IconKey, IconSend),
  policy: themed(IconShield, IconLock),
  retention: themed(IconHistory, G.IconCalendarClock),
  templates: themed(IconList, G.IconDocTemplate),
  integrations: IconLink,
  status: IconCheckCircle,
  backup: IconDownload,
  account: themed(IconKey, IconUser),
}

/** İşlerim sayfasının bölümleri. */
export const INBOX_ICONS = {
  approvalVotesRequested: IconCheckCircle,
  approvalsReturned: themed(IconRefresh, G.IconReturn),
  campaignsToReview: IconReview,
  findingsToDisposition: themed(IconAlert, IconFlag),
  findingsToVerify: IconShield,
  projectAccessRequests: themed(IconUnlock, IconKey),
  proposalsAwaitingDecision: themed(IconEdit, G.IconBulb),
  needsReview: themed(IconAlert, IconEye),
  retestsToDo: themed(IconRefresh, IconFlask),
  baselineSignaturesRequested: themed(IconLayers, G.IconSignature),
  changeRequestsToAnalyse: themed(IconEdit, G.IconDocSearch),
  changeRequestsToDecide: themed(IconEdit, G.IconDecision),
  changeRequestsToImplement: themed(IconEdit, G.IconWrench),
  changeRequestsToVerify: themed(IconEdit, G.IconDocCheck),
  workflowTransitionsToDo: themed(IconRefresh, G.IconTransfer),
  hazardRisksToAccept: themed(IconAlert, G.IconScale),
  hazardsOwned: IconAlert,
  myLocks: themed(IconUnlock, IconLock),
}
