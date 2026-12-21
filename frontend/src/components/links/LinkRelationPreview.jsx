import { useLang } from '../../context/LanguageContext.jsx'
import { LINK_TYPE } from '../../utils/constants.js'

// Stored fromId is the upper requirement. Read the sentence in active voice
// from the lower requirement/test to the item it satisfies or verifies.
export default function LinkRelationPreview({ type, from, to, detail = false }) {
  const { t } = useLang()
  const verifies = type === LINK_TYPE.VERIFIES
  const action = verifies ? t('lw.dlg.verifies') : t('lw.dlg.satisfies')
  const id = (row) => row?.code || row?.text_id
  const card = (row, role, end) => (
    <span
      className="flex min-w-0 flex-col gap-1 rounded-lg border border-ui-line bg-ui-surface-2 px-3 py-2.5 text-left"
      data-testid={detail ? 'lw-detail-' + end : 'lw-preview-' + end}
    >
      <span className="text-xs font-semibold capitalize text-ui-text-2">{role}</span>
      {id(row) && (
        <span className="font-mono text-[13px] font-bold text-ui-accent-soft-fg [overflow-wrap:anywhere]">
          {id(row)}
        </span>
      )}
      <span
        data-preserve-case=""
        className="text-[13px] leading-snug text-ui-text [overflow-wrap:anywhere]"
      >
        {row?.title || row?.body || (!id(row) && t('lw.detail.hidden'))}
      </span>
    </span>
  )
  return (
    <span className="block w-full min-w-0 space-y-2" data-testid="lw-relation-preview">
      <span className="grid grid-cols-1 items-stretch gap-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        {card(to, verifies ? t('lw.detail.verifier') : t('lw.detail.lower'), 'to')}
        <span
          aria-hidden="true"
          className="flex flex-col items-center justify-center gap-1 text-xs font-bold text-ui-accent-soft-fg"
        >
          {action}
          <svg width="54" height="16" viewBox="0 0 54 16" fill="none" className="hidden sm:block">
            <path
              d="M2 8h49m-6-6 6 6-6 6"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <svg width="16" height="24" viewBox="0 0 16 24" fill="none" className="sm:hidden">
            <path
              d="M8 2v20m-6-6 6 6 6-6"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
        {card(from, verifies ? t('lw.detail.verified') : t('lw.detail.upper'), 'from')}
      </span>
      <span
        data-preserve-case=""
        className="block text-center text-[13px] font-semibold leading-5 text-ui-text [overflow-wrap:anywhere]"
        data-testid={detail ? 'lw-detail-type' : 'lw-preview-sentence'}
      >
        {id(to) && id(from)
          ? t(verifies ? 'lw.detail.verifies' : 'lw.detail.satisfies', {
              child: id(to),
              parent: id(from),
            })
          : t('lw.detail.hidden')}
      </span>
    </span>
  )
}
