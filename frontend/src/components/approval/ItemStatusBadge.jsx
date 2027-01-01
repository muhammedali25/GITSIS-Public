// ============================================================================
//  ItemStatusBadge.jsx — listelerde ve belgede kaydın TEK durum rozeti (durağan, C26). Onay
//  kilidi ayrı rozet değil, rozetin içindeki kilit simgesidir.
// ============================================================================
import { Badge } from '../ui/index.js'
import { IconLock } from '../common/Icons.jsx'
import WorkflowBadge from '../workflow/WorkflowBadge.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { itemStatusOf } from '../../utils/itemStatus.js'
import { APPROVAL_STATUS_VIEW } from './approvalState.js'
import { CrossFade } from './MotionBits.jsx'

export default function ItemStatusBadge({
  workflow = null,
  approvalStatus,
  locked = false,
  votes = null,
  // Durum bilinmiyor ve kayıt gönderilmemişse gösterilecek şey (verilmezse "Taslak").
  empty,
}) {
  const { t } = useLang()
  const status = itemStatusOf({ workflow, approvalStatus, locked, votes })
  const lock = status.locked ? (
    <>
      <IconLock size={11} />
      <span className="sr-only">{t('spec.lock.approval')}</span>
    </>
  ) : null
  const common = {
    'data-testid': 'item-status',
    'data-status': status.kind,
    'data-locked': status.locked ? 'true' : undefined,
    title: status.locked ? t('spec.lock.approval') : undefined,
  }
  if (status.kind === 'draft' && empty !== undefined) return empty
  // 37: durum değişince eski ve yeni rozet çapraz solar.
  const fadeId = `${status.kind}:${status.locked ? 'L' : ''}:${status.kind === 'workflow' ? workflow : ''}`
  let badge
  if (status.kind === 'workflow')
    badge = (
      <span className="inline-flex items-center gap-1" {...common}>
        <WorkflowBadge state={workflow} />
        {lock}
      </span>
    )
  else {
    const view = APPROVAL_STATUS_VIEW[status.kind]
    badge = (
      <Badge
        tone={view.tone}
        glyph={view.glyph}
        className="whitespace-nowrap"
        data-durum=""
        {...common}
      >
        {t(view.labelKey)}
        {lock}
      </Badge>
    )
  }
  // C26: tablolarda rozet durağandır (sonsuz nabız yok); dikkat çekme yan paneldedir.
  return <CrossFade id={fadeId}>{badge}</CrossFade>
}
