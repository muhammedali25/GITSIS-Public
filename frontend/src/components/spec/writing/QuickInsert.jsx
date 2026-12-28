import { useLang } from '../../../context/LanguageContext.jsx'
import { IconPlus } from '../../common/Icons.jsx'
import { insertionLabels } from './insertionLabels.js'
import './quickInsert.css'

export default function QuickInsert({ node, writing }) {
  const { lang } = useLang()
  // Başka bir madde yazılırken düğme kalkar ama yeri durur; başlıklar kaymaz.
  if (writing?.insertRoom) return <span aria-hidden="true" className="w-6 shrink-0" />
  if (!writing?.placements?.length) return null
  const copy = insertionLabels(lang)
  const anchor = node.requirement?.text_id || node.number || node.heading
  const [where] = writing.placements
  const action =
    node.kind === 'heading' ? copy.section : node.kind === 'text' ? copy.afterText : copy.add
  const name = anchor ? `${action} · ${anchor}` : action
  return (
    <button
      type="button"
      className="wr-insert ui-focus inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-ui-text-3 hover:bg-ui-surface-3 hover:text-ui-text print:hidden"
      title={name}
      aria-label={name}
      data-testid={`quick-insert-${node.id}`}
      onClick={() => writing.quickInsert(node.id, where)}
    >
      <IconPlus size={16} />
    </button>
  )
}
