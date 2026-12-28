import {
  IconAlert,
  IconArrowLeft,
  IconArrowRight,
  IconArrowDown,
  IconArrowUp,
  IconCheck,
  IconComment,
  IconCopy,
  IconDoc,
  IconDownload,
  IconEdit,
  IconEye,
  IconFilter,
  IconFit,
  IconFlask,
  IconHistory,
  IconImage,
  IconInfo,
  IconLayers,
  IconLink,
  IconList,
  IconLock,
  IconMatrix,
  IconMindMap,
  IconMore,
  IconPlay,
  IconPlus,
  IconRefresh,
  IconReview,
  IconSearch,
  IconSettings,
  IconShield,
  IconSidebar,
  IconTarget,
  IconText,
  IconTrash,
  IconUnlink,
  IconUnlock,
  IconUser,
  IconUsers,
  IconUpload,
  IconTestChecklist,
  IconClose,
  IconSend,
} from './Icons.jsx'
import { ADD_KIND_ICONS, BLOCK_ACTION_ICONS, ITEM_ACTION_ICONS, themed } from './actionIcons.js'
import { useThemeTraits } from '../../utils/themeTraits.js'
import * as G from './glyphs.jsx'

const actions = {
  ...BLOCK_ACTION_ICONS,
  ...ITEM_ACTION_ICONS,
  ...ADD_KIND_ICONS,
  __back: IconArrowLeft,
  __more: IconMore,
  new: IconPlus,
  add: IconPlus,
  open: IconDoc,
  detail: IconInfo,
  details: IconInfo,
  view: IconEye,
  props: themed(IconSettings, G.IconDocInfo),
  properties: themed(IconSettings, G.IconDocInfo),
  parallel: themed(IconSidebar, G.IconSideBySide),
  impact: themed(IconMindMap, G.IconImpact),
  orphans: IconUnlink,
  'linked-documents': themed(IconList, IconLink),
  link: themed(IconLink, G.IconLinkPlus),
  links: IconLink,
  unlink: IconUnlink,
  compare: themed(IconMatrix, G.IconCompare),
  dup: IconCopy,
  del: IconTrash,
  purge: IconTrash,
  remove: IconTrash,
  rowDelete: IconTrash,
  colDelete: IconTrash,
  deleteDrawing: IconTrash,
  note: themed(IconText, G.IconNote),
  frame: themed(IconLayers, G.IconFrame),
  color: themed(IconImage, G.IconPalette),
  fit: themed(IconTarget, IconFit),
  comments: IconComment,
  comment: IconComment,
  reply: IconComment,
  history: IconHistory,
  definition: themed(IconTestChecklist, IconFlask),
  test: themed(IconTestChecklist, IconFlask),
  runs: IconPlay,
  derive: themed(IconArrowDown, G.IconDerive),
  promote: themed(IconArrowUp, G.IconToRequirement),
  rename: IconEdit,
  edit: IconEdit,
  copy: IconCopy,
  paste: IconDoc,
  download: IconDownload,
  export: IconDownload,
  import: IconUpload,
  upload: IconUpload,
  filter: IconFilter,
  search: IconSearch,
  refresh: IconRefresh,
  restore: IconRefresh,
  approve: IconCheck,
  resolve: IconCheck,
  review: IconReview,
  assign: IconUser,
  members: IconUsers,
  owner: IconUser,
  lock: IconLock,
  unlock: IconUnlock,
  deactivate: IconLock,
  activate: IconUnlock,
  password: IconSettings,
  permissions: themed(IconShield, G.IconUserLock),
  close: IconClose,
  send: IconSend,
  // "+ Yeni" menüsü (shell/createActions.js)
  'new:spec-document': themed(IconDoc, G.IconDocPlus),
  'new:change-request': themed(IconEdit, G.IconDocPen),
  'new:import': IconUpload,
  'new:document': themed(IconDoc, G.IconPaperclip),
}

/** Yalnız simge kullanan temada çizilen satırlar. Öbür temalar bunları eskisi gibi gösterir. */
const modernActions = {
  map: G.IconDocMap,
  number: G.IconHash,
  drawFrame: G.IconFrame,
  arr: G.IconArrange,
  full: G.IconExpand,
  'export-options': IconDownload,
  copyLink: G.IconLinkCopy,
  toBaseline: IconHistory,
  fromTrash: G.IconBinRestore,
}

/** Bu iş için tanımlı bir simge var mı (yoksa menü satırı simgesiz kalır). */
export const hasIcon = (item) =>
  Boolean(item.glyph) ||
  Object.hasOwn(actions, String(item.key || '')) ||
  Object.hasOwn(modernActions, String(item.key || ''))

// Çöp kutusu yalnız silmedir. Tanınmayan tehlikeli satır uyarı simgesi alır.
export default function ContextIcon({ item }) {
  const { glyphs } = useThemeTraits()
  // `glyph`: aynı anahtar iki ayrı işte kullanılıyorsa camlı temadaki simgeyi seçer.
  const Modern = glyphs && modernActions[item.glyph || item.key]
  if (Modern) return <Modern size={16} />
  const key = String(item.key || '')
  const action = key.startsWith('kind-') ? key.slice(5) : key
  const Icon = Object.hasOwn(actions, action)
    ? actions[action]
    : item.danger
      ? IconAlert
      : item.checked != null
        ? IconCheck
        : IconArrowRight
  return <Icon size={16} />
}
