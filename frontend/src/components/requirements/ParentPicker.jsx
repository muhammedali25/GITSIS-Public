// ============================================================================
//  ParentPicker.jsx — Aranabilir ust gereksinim secici (kod + baslik ile
//  filtre). Yalnizca verilen `candidates` listelenir; secenek sayisi
//  sinirlandirilir (buyuk projelerde DOM sisirilmez), secili kayit her zaman
//  listede kalir.
// ============================================================================
import { useMemo, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { getDisplayLabel } from '../../utils/format.js'
import { foldLoose } from '../../utils/search.js'
import TargetRuleHint from '../common/TargetRuleHint.jsx'

const MAX_OPTIONS = 100

export const parentLabel = (r) => `${r.text_id} — ${getDisplayLabel(r).text}`

export default function ParentPicker({
  id,
  value,
  onChange,
  candidates,
  allowNone = true,
  disabled = false,
  // Y-4: tip kuralına uyan ama seçilemeyen adaylar [{ row, reason }] (neden yazıyla gösterilir),
  // kuralın açıklaması ({ key, params }) ve tip yüzünden listelenmeyenlerin sayısı.
  blocked = [],
  rule = null,
  otherTypeCount = 0,
}) {
  const { t } = useLang()
  const [query, setQuery] = useState('')

  const options = useMemo(() => {
    const q = foldLoose(query).trim()
    const matches = q ? candidates.filter((r) => foldLoose(parentLabel(r)).includes(q)) : candidates
    const shown = matches.slice(0, MAX_OPTIONS)
    const selected = candidates.find((r) => r.id === value)
    if (selected && !shown.some((r) => r.id === selected.id)) shown.unshift(selected)
    return { shown, total: matches.length }
  }, [candidates, query, value])

  return (
    <div data-testid="parent-picker" className="space-y-1.5">
      <input
        type="search"
        className="input"
        value={query}
        disabled={disabled}
        onChange={(e) => setQuery(e.target.value)}
        data-ot-arama=""
        placeholder={t('parent.search')}
        aria-label={t('parent.search')}
        data-testid="parent-search"
      />
      <select
        id={id}
        className="input"
        value={value || ''}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value || null)}
        data-testid="parent-select"
      >
        {allowNone && <option value="">{t('parent.none')}</option>}
        {!allowNone && !value && <option value="">{t('parent.choose')}</option>}
        {options.shown.map((r) => (
          <option key={r.id} value={r.id}>
            {parentLabel(r)}
          </option>
        ))}
        {blocked.length > 0 && (
          <optgroup label={t('rule.unavailableGroup')} data-testid="parent-unavailable">
            {blocked.slice(0, MAX_OPTIONS).map(({ row, reason }) => (
              <option key={row.id} value={row.id} disabled>
                {parentLabel(row)} — {t(`rule.reason.${reason}`)}
              </option>
            ))}
          </optgroup>
        )}
      </select>
      <TargetRuleHint rule={rule} otherTypeCount={otherTypeCount} />
      {options.total > MAX_OPTIONS && (
        <p className="text-[11px] text-slate-400">
          {t('parent.more', { shown: MAX_OPTIONS, total: options.total })}
        </p>
      )}
      {candidates.length === 0 && (
        <p className="text-[11px] text-amber-600 dark:text-amber-400">{t('parent.noCandidates')}</p>
      )}
    </div>
  )
}
