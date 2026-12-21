import { useLang } from '../../../context/LanguageContext.jsx'
import { IconPlus } from '../../common/Icons.jsx'
import { insertionLabels } from './insertionLabels.js'
import './quickInsert.css'

export default function QuickInsert({ node, writing }) {
  const { lang } = useLang()
  const copy = insertionLabels(lang)
  const anchor = node.requirement?.text_id || node.number || node.heading
  const [where] = writing.placements
  const action =
    node.kind === 'heading' ? copy.section : node.kind === 'text' ? copy.afterText : copy.add
  const name = anchor ? `${action} · ${anchor}` : action
  const trigger = <IconPlus size={16} />
  const className =
    'wr-insert ui-focus inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-ui-line bg-ui-surface text-ui-accent-soft-fg hover:border-ui-accent hover:bg-ui-accent-soft'
  const testId = `quick-insert-${node.id}`
  return (
    <button
      type="button"
      className={className}
      title={name}
      aria-label={name}
      data-testid={testId}
      onClick={() => writing.quickInsert(node.id, where)}
    >
      {trigger}
    </button>
  )
}
