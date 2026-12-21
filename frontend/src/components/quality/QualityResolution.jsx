import { useLangOptional } from '../../context/LanguageContext.jsx'
import { getUiLang } from '../../utils/uiLang.js'
import { useT } from '../rich/useT.js'
import { ruleKey } from './qualityUtils.js'
import { useQualityReveal } from './useQualityReveal.js'
import './quality-motion.css'

export default function QualityResolution({ change }) {
  const t = useT()
  const en = (useLangOptional()?.lang ?? getUiLang()) === 'en'
  const status = useQualityReveal(change, 'qa-resolution-enter')
  if (!change) return null
  const { closed, total, gain } = change
  const rule = closed.size === 1 ? closed.keys().next().value : null
  const label = rule && t(ruleKey(rule))
  return (
    <span
      ref={status}
      role="status"
      data-testid="quality-resolution"
      className="inline-flex max-w-full flex-wrap items-center gap-1.5 rounded bg-ui-ok-bg px-2 py-1 text-xs font-medium text-ui-ok"
    >
      <span aria-hidden="true">✓</span>
      {label && label !== ruleKey(rule) && (
        <span className="qa-resolved-rule truncate">{label}</span>
      )}
      <span className={label && label !== ruleKey(rule) ? 'shrink-0' : 'qa-resolved-rule shrink-0'}>
        {en
          ? total + (total === 1 ? ' finding closed' : ' findings closed')
          : total + ' bulgu kapandı'}
      </span>
      {gain > 0 && (
        <strong className="qa-score-gain shrink-0 tabular-nums">
          +{gain} {en ? (gain === 1 ? 'point' : 'points') : 'puan'}
        </strong>
      )}
    </span>
  )
}
