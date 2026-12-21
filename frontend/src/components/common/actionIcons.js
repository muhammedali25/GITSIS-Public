// ============================================================================
//  actionIcons.js — işlem / bölüm / sayfa anahtarı -> simge. Aynı iş her yerde
//  aynı simgeyle görünsün diye eşleme TEK yerdedir. Simge yalnız yardımcıdır:
//  yanında her zaman metin durur (aria-hidden).
// ============================================================================
import {
  IconAlert,
  IconArrowDown,
  IconArrowLeft,
  IconArrowRight,
  IconArrowUp,
  IconBell,
  IconCheckCircle,
  IconComment,
  IconCopy,
  IconDashboard,
  IconDoc,
  IconDownload,
  IconEdit,
  IconFlask,
  IconHeading,
  IconHistory,
  IconInfo,
  IconLayers,
  IconLink,
  IconList,
  IconMatrix,
  IconMove,
  IconPlay,
  IconRefresh,
  IconReview,
  IconSettings,
  IconShield,
  IconSparkle,
  IconTarget,
  IconText,
  IconTrash,
  IconUnlock,
  IconUpload,
} from './Icons.jsx'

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
  quality: IconShield,
  actions: IconSettings,
  links: IconLink,
  verification: IconFlask,
  'verification-activities': IconReview,
  runs: IconPlay,
  hazards: IconAlert,
  external: IconArrowRight,
  refs: IconList,
  comments: IconComment,
  proposals: IconEdit,
  versions: IconLayers,
  timeline: IconHistory,
  history: IconRefresh,
  baselines: IconLayers,
}

/** Madde işleri (panel "İşlemler" bölümü). */
export const ITEM_ACTION_ICONS = {
  copy: IconLink,
  child: IconArrowDown,
  'related-child': IconArrowDown,
  term: IconList,
  duplicate: IconCopy,
  move: IconMove,
  delete: IconTrash,
  break: IconUnlock,
}

/** Belge bloğu menüsü: metin ve yapı işleri. */
export const BLOCK_ACTION_ICONS = {
  edit: IconEdit,
  indent: IconArrowRight,
  outdent: IconArrowLeft,
  up: IconArrowUp,
  down: IconArrowDown,
  transfer: IconMove,
  break: IconUnlock,
  delete: IconTrash,
}

/** "Ekle" menüsündeki türler. */
export const ADD_KIND_ICONS = {
  heading: IconHeading,
  subheading: IconHeading,
  text: IconText,
  'requirement-new': IconDoc,
  'requirement-existing': IconLink,
  clause: IconList,
  'testItem-new': IconFlask,
  testItem: IconLink,
}

/** İkincil gezinme sekmeleri (sayfa anahtarı). */
export const PAGE_ICONS = {
  'spec-documents': IconLayers,
  'document-compatibility': IconReview,
  'document-library': IconDoc,
  import: IconUpload,
  'link-workbench': IconLink,
  'interface-management': IconLink,
  review: IconCheckCircle,
  notifications: IconBell,
  'change-requests': IconEdit,
  outputs: IconDownload,
  snapshots: IconLayers,
  'link-matrix': IconMatrix,
  dashboard: IconDashboard,
  dashboards: IconDashboard,
  metrics: IconTarget,
  'scheduled-reports': IconHistory,
}

/** İçe aktar merkezinin akışları (utils/importSniff.js IMPORT_FLOWS). */
export const FLOW_ICONS = {
  customerDoc: IconDoc,
  requirementSheet: IconList,
  reimport: IconRefresh,
  viewUpdate: IconEdit,
  traceability: IconLink,
  roundTrip: IconComment,
  doors: IconArrowRight,
  captureRules: IconSettings,
  ai: IconSparkle,
}

/** İşlerim sayfasının bölümleri. */
export const INBOX_ICONS = {
  approvalVotesRequested: IconCheckCircle,
  approvalsReturned: IconRefresh,
  campaignsToReview: IconReview,
  findingsToDisposition: IconAlert,
  findingsToVerify: IconShield,
  proposalsAwaitingDecision: IconEdit,
  needsReview: IconAlert,
  retestsToDo: IconRefresh,
  baselineSignaturesRequested: IconLayers,
  changeRequestsToAnalyse: IconEdit,
  changeRequestsToDecide: IconEdit,
  changeRequestsToImplement: IconEdit,
  changeRequestsToVerify: IconEdit,
  workflowTransitionsToDo: IconRefresh,
  hazardRisksToAccept: IconAlert,
  hazardsOwned: IconAlert,
  myLocks: IconUnlock,
}
