import { useLang } from '../../context/LanguageContext.jsx'
import {
  IconEdit,
  IconEye,
  IconLock,
  IconCheckCircle,
  IconShield,
  IconComment,
  IconHistory,
  IconCheck,
  IconXCircle,
} from '../common/Icons.jsx'
import { stageOf, stageText } from './docStage.js'

const styles = {
  draft: [IconEdit, 'bg-ui-surface-2 text-ui-text-2'],
  review: [IconEye, 'bg-ui-info-bg text-ui-info'],
  reviewed: [IconCheck, 'bg-ui-info-bg text-ui-info'],
  control: [IconShield, 'bg-ui-accent-soft text-ui-accent-soft-fg'],
  checked: [IconCheckCircle, 'bg-ui-accent-soft text-ui-accent-soft-fg'],
  approval: [IconHistory, 'bg-ui-warn-bg text-ui-warn'],
  approved: [IconCheckCircle, 'bg-ui-ok-bg text-ui-ok'],
  published: [IconLock, 'bg-ui-ok text-ui-bg'],
  obsolete: [IconXCircle, 'bg-ui-err-bg text-ui-err'],
}
export default function StageBadge({ doc, compact = false }) {
  const { t } = useLang()
  const stage = stageOf(doc)
  const [Icon, tone] = styles[stage] || [
    stage.endsWith('_comments') ? IconComment : IconHistory,
    'bg-ui-warn-bg text-ui-warn',
  ]
  const text = stageText(stage, t)
  if (compact)
    return (
      <span
        role="img"
        aria-label={text}
        title={text}
        data-testid="doc-status"
        data-status={stage}
        className={'inline-grid h-5 w-5 shrink-0 place-items-center rounded-md ' + tone}
      >
        <Icon size={15} aria-hidden="true" />
      </span>
    )
  return (
    <span
      className={`inline-flex min-w-0 max-w-full items-center gap-1 rounded-md px-1.5 text-xs font-semibold leading-5 ${tone}`}
      data-testid="doc-status"
      data-status={stage}
      title={stage === 'published' ? t('docStage.publishedHint') : text}
    >
      <Icon size={13} aria-hidden="true" className="shrink-0" />
      <span className="truncate">{text}</span>
    </span>
  )
}
