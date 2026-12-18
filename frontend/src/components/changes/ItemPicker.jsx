// ============================================================================
//  ItemPicker.jsx — Kapsam öğesi seçici: gereksinim ve testlerde kod / başlık araması. Seçilen
//  öğeler `{ entityType, entityId, code, title, intendedChange }` olarak döner (kapsam hedefleri).
// ============================================================================
import { useMemo, useState } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Input } from '../ui/index.js'
import { recordLabel, recordSearchText } from '../../utils/format.js'

export default function ItemPicker({ value, onChange, exclude = [] }) {
  const { t } = useLang()
  const { requirements, testCases } = useApp()
  const [q, setQ] = useState('')
  const taken = useMemo(
    () => new Set([...exclude, ...value.map((v) => `${v.entityType}:${v.entityId}`)]),
    [exclude, value],
  )
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase()
    if (!needle) return []
    return [
      ...requirements.map((r) => ({ ...r, entityType: 'requirement' })),
      ...testCases.map((r) => ({ ...r, entityType: 'testcase' })),
    ]
      .filter(
        (r) =>
          !taken.has(`${r.entityType}:${r.id}`) &&
          `${r.text_id} ${recordSearchText(r)}`.toLowerCase().includes(needle),
      )
      .slice(0, 8)
  }, [q, requirements, testCases, taken])
  const add = (r) => {
    onChange([
      ...value,
      {
        entityType: r.entityType,
        entityId: r.id,
        code: r.text_id,
        title: recordLabel(r),
        intendedChange: '',
      },
    ])
    setQ('')
  }
  const patch = (i, p) => onChange(value.map((v, j) => (j === i ? { ...v, ...p } : v)))
  return (
    <div className="space-y-2" data-testid="cr-item-picker">
      <label className="block text-xs font-semibold text-ui-text-2" htmlFor="cr-pick-q">
        {t('cr.targets.add')}
      </label>
      <Input
        id="cr-pick-q"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t('ie.pick.placeholder')}
        data-testid="cr-pick-q"
      />
      {rows.length > 0 && (
        <ul className="divide-y divide-ui-line rounded-lg border border-ui-line bg-ui-surface">
          {rows.map((r) => (
            <li key={`${r.entityType}:${r.id}`}>
              <button
                type="button"
                onClick={() => add(r)}
                data-testid={`cr-pick-${r.id}`}
                className="ui-focus flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] hover:bg-ui-surface-2"
              >
                <span className="font-mono text-xs font-bold text-ui-accent-soft-fg">
                  {r.text_id}
                </span>
                <span className="truncate text-ui-text">{recordLabel(r)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {value.length > 0 && (
        <ul className="space-y-2" data-testid="cr-picked">
          {value.map((v, i) => (
            <li
              key={`${v.entityType}:${v.entityId}`}
              className="rounded-lg border border-ui-line bg-ui-surface px-3 py-2"
            >
              <div className="flex items-center gap-2 text-[13px]">
                <span className="font-mono text-xs font-bold text-ui-accent-soft-fg">{v.code}</span>
                <span className="min-w-0 flex-1 truncate text-ui-text">{v.title}</span>
                <button
                  type="button"
                  className="min-w-6 ui-focus rounded px-1 text-ui-text-3 hover:text-ui-err"
                  aria-label={t('cr.targets.remove', { code: v.code })}
                  onClick={() => onChange(value.filter((_, j) => j !== i))}
                >
                  ×
                </button>
              </div>
              <input
                value={v.intendedChange}
                onChange={(e) => patch(i, { intendedChange: e.target.value })}
                placeholder={t('cr.targets.intended')}
                aria-label={t('cr.targets.intendedFor', { code: v.code })}
                className="ui-focus mt-1.5 h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2.5 text-[13px] text-ui-text"
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
