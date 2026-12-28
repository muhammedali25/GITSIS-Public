// ============================================================================
//  HazardItemPicker.jsx — Tek öğe seçici: gereksinim (ve isteğe bağlı test) arar, kod / başlık süzgeci.
//  `onPick({ entityType, id, code, title })`. `exclude`: "tür:kimlik" kümesi (zaten bağlı olanlar çıkar).
// ============================================================================
import { useMemo, useState } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Input } from '../ui/index.js'
import { recordLabel, recordSearchText } from '../../utils/format.js'
import { foldLoose } from '../../utils/search.js'

export default function HazardItemPicker({
  onPick,
  includeTests = false,
  exclude = null,
  testId = 'hazard-picker',
}) {
  const { t } = useLang()
  const { requirements, testCases } = useApp()
  const [q, setQ] = useState('')
  const rows = useMemo(() => {
    const needle = foldLoose(q).trim()
    const all = [
      ...(requirements || []).map((r) => ({ ...r, entityType: 'requirement' })),
      ...(includeTests ? (testCases || []).map((r) => ({ ...r, entityType: 'testcase' })) : []),
    ].filter((r) => !exclude?.has(`${r.entityType}:${r.id}`))
    if (!needle) return all.slice(0, 8)
    return all
      .filter((r) => foldLoose(`${r.text_id} ${recordSearchText(r)}`).includes(needle))
      .slice(0, 10)
  }, [q, requirements, testCases, includeTests, exclude])
  return (
    <div className="space-y-2" data-testid={testId}>
      <Input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t('ie.pick.placeholder')}
        aria-label={t('hz.link.search')}
        data-testid={`${testId}-q`}
      />
      <ul className="max-h-56 divide-y divide-ui-line overflow-auto rounded-lg border border-ui-line bg-ui-surface">
        {rows.map((r) => (
          <li key={`${r.entityType}:${r.id}`}>
            <button
              type="button"
              onClick={() =>
                onPick({
                  entityType: r.entityType,
                  id: r.id,
                  code: r.text_id,
                  title: recordLabel(r),
                })
              }
              data-testid={`${testId}-${r.id}`}
              className="ui-focus flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] hover:bg-ui-surface-2"
            >
              <span className="font-mono text-xs font-bold text-ui-accent-soft-fg">
                {r.text_id}
              </span>
              <span className="min-w-0 flex-1 truncate text-ui-text">{recordLabel(r)}</span>
              {includeTests && (
                <span className="shrink-0 text-[11px] text-ui-text-3">
                  {t(r.entityType === 'testcase' ? 'hz.link.test' : 'hz.link.requirement')}
                </span>
              )}
            </button>
          </li>
        ))}
        {rows.length === 0 && <li className="px-3 py-2 text-[13px] text-ui-text-3">—</li>}
      </ul>
    </div>
  )
}
