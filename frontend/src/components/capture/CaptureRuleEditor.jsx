// ============================================================================
//  CaptureRuleEditor.jsx — Yakalama kuralı düzenleyici (13 §5.1, `schema: 1`). Her kural türü için bir
//  bölüm: madde numarası (hazır kalıp çipleri + özel düzenli ifade), zorunluluk sözcükleri, başlık
//  algılama (Word stili / desen), tablo sütun eşleme, satır içi öznitelik, yok sayma, sınıflandırma
//  zorlama. Düzenli ifadeler satır içinde doğrulanır (≤300 karakter, `iu`). Kural kümesi kontrollüdür:
//  `rules` + `onChange`. Sunucuya giden biçim `cleanRules(rules)`'tur.
// ============================================================================
import Mark from '../common/Mark.jsx'
import { useId, useMemo, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, Button, Select } from '../ui/index.js'
import {
  ATTR_TARGET_METHOD,
  BUILTIN_FAMILIES,
  CLASSIFY_AS,
  CLAUSE_PRESETS,
  CLAUSE_PRESET_SAMPLES,
  IGNORE_KINDS,
  MAX_RULES,
  OBLIGATION_MATCH,
  OBLIGATION_STRENGTH,
  REGEX_MAX,
  TABLE_ROLES,
  columnRef,
  regexProblem,
  ruleCounts,
  withRuleDefaults,
} from '../../utils/templateUtils.js'

const input =
  'ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] text-ui-text disabled:opacity-60'
const mono = `${input} font-mono`

function RegexInput({ value, onChange, disabled, label, testId, placeholder }) {
  const { t } = useLang()
  const id = useId()
  const problem = value ? regexProblem(value) : null
  return (
    <div className="min-w-0 flex-1">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input
        id={id}
        value={value || ''}
        disabled={disabled}
        spellCheck={false}
        placeholder={placeholder}
        maxLength={REGEX_MAX + 50}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? `${id}-err` : undefined}
        data-testid={testId}
        className={`${mono} ${problem ? '!border-ui-err' : ''}`}
      />
      {problem && (
        <p
          id={`${id}-err`}
          role="alert"
          data-testid={`${testId}-error`}
          className="mt-0.5 text-[11px] font-medium text-ui-err"
        >
          {t(`tpl.cap.regex.${problem}`)}
        </p>
      )}
    </div>
  )
}

function Section({ id, title, hint, count, children, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <section
      data-testid={`rule-section-${id}`}
      className="rounded-lg border border-ui-line bg-ui-surface"
    >
      <h3 className="m-0">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="ui-focus flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left"
        >
          <span aria-hidden="true" className="w-3 text-ui-text-3">
            <Mark>{open ? '▾' : '▸'}</Mark>
          </span>
          <span className="text-[13px] font-bold text-ui-text">{title}</span>
          {count > 0 && (
            <Badge tone="accent" data-testid={`rule-count-${id}`}>
              {count}
            </Badge>
          )}
          <span className="ml-auto text-[11px] font-normal text-ui-text-3">{hint}</span>
        </button>
      </h3>
      {open && <div className="space-y-3 border-t border-ui-line p-3">{children}</div>}
    </section>
  )
}

function RowShell({ children, onRemove, disabled, label }) {
  const { t } = useLang()
  return (
    <li className="flex items-start gap-2 rounded-md border border-ui-line bg-ui-surface-2 p-2">
      <div className="flex min-w-0 flex-1 flex-wrap items-start gap-2">{children}</div>
      <button
        type="button"
        onClick={onRemove}
        disabled={disabled}
        aria-label={t('tpl.cap.remove', { name: label })}
        className="min-w-6 ui-focus rounded px-1.5 py-1 text-ui-err hover:bg-ui-err-bg disabled:opacity-40"
      >
        <Mark>×</Mark>
      </button>
    </li>
  )
}

const Check = ({ checked, onChange, disabled, children, testId }) => (
  <label className="flex items-center gap-1.5 text-[13px] text-ui-text">
    <input
      type="checkbox"
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
      data-testid={testId}
    />
    {children}
  </label>
)

export default function CaptureRuleEditor({
  rules,
  onChange,
  presets = null,
  disabled = false,
  tableHeaders = [],
  attributeKeys = [],
}) {
  const { t } = useLang()
  const r = useMemo(() => withRuleDefaults(rules), [rules])
  const counts = ruleCounts(r)
  const set = (fn) => {
    const next = withRuleDefaults(r)
    fn(next)
    onChange(next)
  }
  const toggleIn = (arr, v, on) => (on ? [...new Set([...arr, v])] : arr.filter((x) => x !== v))
  const obligationPresets = presets?.obligation || []
  const atLimit = (n) => n >= MAX_RULES

  // Tablo: algılanan başlık hücrelerine rol atama
  const table = r.table
  const cols = table?.columns || {}
  const roleOf = (idx, name) => {
    const is = (ref) =>
      ref != null &&
      ref !== '' &&
      (ref === idx || String(ref).toLowerCase() === String(name).toLowerCase())
    if (is(cols.id)) return 'id'
    if (is(cols.text)) return 'text'
    if (is(cols.kind)) return 'kind'
    if (is(cols.section)) return 'section'
    if ((cols.attributes || []).some((a) => is(a.column))) return 'attribute'
    return 'ignore'
  }
  const assignRole = (idx, name, role) =>
    set((n) => {
      const c = n.table.columns
      const ref = String(name || '').trim() ? String(name).trim() : idx
      const same = (x) =>
        x != null && (x === idx || String(x).toLowerCase() === String(name).toLowerCase())
      for (const k of ['id', 'text', 'kind', 'section']) if (same(c[k])) c[k] = null
      c.attributes = (c.attributes || []).filter((a) => !same(a.column))
      if (['id', 'text', 'kind', 'section'].includes(role)) c[role] = ref
      if (role === 'attribute')
        c.attributes.push({
          column: ref,
          target: `attribute:${
            String(name || `kolon${idx}`)
              .toLowerCase()
              .replace(/[^a-z0-9_]+/g, '_')
              .slice(0, 40) || `kolon${idx}`
          }`,
        })
    })

  return (
    <div className="space-y-2" data-testid="capture-rule-editor">
      <Section
        id="clauseNumbering"
        title={t('tpl.cap.sec.clause')}
        hint={t('tpl.cap.sec.clause.hint')}
        count={counts.clauseNumbering}
        defaultOpen
      >
        <Check
          checked={r.builtin.clauseNumbering}
          disabled={disabled}
          onChange={(v) => set((n) => (n.builtin.clauseNumbering = v))}
          testId="builtin-clauseNumbering"
        >
          {t('tpl.cap.builtin.clause')}
        </Check>
        <fieldset>
          <legend className="mb-1 text-xs font-semibold text-ui-text-2">
            {t('tpl.cap.presets')}
          </legend>
          <div className="flex flex-wrap gap-1.5" role="group">
            {CLAUSE_PRESETS.map((p) => {
              const on = r.clauseNumbering.presets.includes(p)
              return (
                <button
                  key={p}
                  type="button"
                  aria-pressed={on}
                  disabled={disabled}
                  data-testid={`preset-${p}`}
                  onClick={() =>
                    set(
                      (n) =>
                        (n.clauseNumbering.presets = toggleIn(n.clauseNumbering.presets, p, !on)),
                    )
                  }
                  className={`ui-focus rounded-full border px-2.5 py-0.5 text-[12px] font-semibold ${
                    on
                      ? 'border-ui-accent bg-ui-accent-soft text-ui-accent-soft-fg'
                      : 'border-ui-field bg-ui-surface text-ui-text-2 hover:bg-ui-surface-2'
                  }`}
                >
                  {on ? '✓ ' : ''}
                  {CLAUSE_PRESET_SAMPLES[p]}
                </button>
              )
            })}
          </div>
        </fieldset>
        <div>
          <p className="mb-1 text-xs font-semibold text-ui-text-2">{t('tpl.cap.patterns')}</p>
          <ul className="space-y-1.5">
            {r.clauseNumbering.patterns.map((p, i) => (
              <RowShell
                key={i}
                disabled={disabled}
                label={t('tpl.cap.sec.clause')}
                onRemove={() => set((n) => n.clauseNumbering.patterns.splice(i, 1))}
              >
                <RegexInput
                  value={p.regex}
                  disabled={disabled}
                  label={t('tpl.cap.regex')}
                  testId={`clause-regex-${i}`}
                  placeholder={String.raw`^(?<no>\d+(?:\.\d+)*)\s+(?<text>.+)$`}
                  onChange={(v) => set((n) => (n.clauseNumbering.patterns[i].regex = v))}
                />
                <Check
                  checked={p.absolute !== false}
                  disabled={disabled}
                  onChange={(v) => set((n) => (n.clauseNumbering.patterns[i].absolute = v))}
                  testId={`clause-absolute-${i}`}
                >
                  {t('tpl.cap.absolute')}
                </Check>
              </RowShell>
            ))}
          </ul>
          <div className="mt-1.5 flex items-center gap-2">
            <Button
              size="sm"
              disabled={disabled || atLimit(r.clauseNumbering.patterns.length)}
              onClick={() =>
                set((n) => n.clauseNumbering.patterns.push({ regex: '', absolute: true }))
              }
              data-testid="add-clause-pattern"
            >
              {t('tpl.cap.addPattern')}
            </Button>
            <span className="text-[11px] text-ui-text-3">{t('tpl.cap.namedGroups')}</span>
          </div>
        </div>
      </Section>

      <Section
        id="obligation"
        title={t('tpl.cap.sec.obligation')}
        hint={t('tpl.cap.sec.obligation.hint')}
        count={counts.obligation}
      >
        <Check
          checked={r.builtin.obligation}
          disabled={disabled}
          onChange={(v) => set((n) => (n.builtin.obligation = v))}
          testId="builtin-obligation"
        >
          {t('tpl.cap.builtin.obligation')}
        </Check>
        <fieldset disabled={disabled || !r.builtin.obligation}>
          <legend className="mb-1 text-xs font-semibold text-ui-text-2">
            {t('tpl.cap.disable')}
          </legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {BUILTIN_FAMILIES.map((f) => (
              <Check
                key={f}
                checked={r.obligation.disable.includes(f)}
                disabled={disabled || !r.builtin.obligation}
                onChange={(v) =>
                  set((n) => (n.obligation.disable = toggleIn(n.obligation.disable, f, v)))
                }
                testId={`disable-${f}`}
              >
                {t(`tpl.cap.family.${f}`)}
              </Check>
            ))}
          </div>
        </fieldset>
        <div>
          <p className="mb-1 text-xs font-semibold text-ui-text-2">{t('tpl.cap.words')}</p>
          <ul className="space-y-1.5">
            {r.obligation.words.map((w, i) => (
              <RowShell
                key={i}
                disabled={disabled}
                label={w.text || t('tpl.cap.sec.obligation')}
                onRemove={() => set((n) => n.obligation.words.splice(i, 1))}
              >
                {w.match === 'regex' ? (
                  <RegexInput
                    value={w.text}
                    disabled={disabled}
                    label={t('tpl.cap.word')}
                    testId={`word-text-${i}`}
                    onChange={(v) => set((n) => (n.obligation.words[i].text = v))}
                  />
                ) : (
                  <div className="min-w-0 flex-1">
                    <label htmlFor={`word-${i}`} className="sr-only">
                      {t('tpl.cap.word')}
                    </label>
                    <input
                      id={`word-${i}`}
                      value={w.text}
                      disabled={disabled}
                      maxLength={100}
                      onChange={(e) => set((n) => (n.obligation.words[i].text = e.target.value))}
                      data-testid={`word-text-${i}`}
                      className={input}
                    />
                  </div>
                )}
                <Select
                  value={w.match || 'word'}
                  disabled={disabled}
                  aria-label={t('tpl.cap.match')}
                  onChange={(e) => set((n) => (n.obligation.words[i].match = e.target.value))}
                  data-testid={`word-match-${i}`}
                  className="!w-44"
                >
                  {OBLIGATION_MATCH.map((m) => (
                    <option key={m} value={m}>
                      {t(`tpl.cap.match.${m}`)}
                    </option>
                  ))}
                </Select>
                <Select
                  value={w.strength || 'strong'}
                  disabled={disabled}
                  aria-label={t('tpl.cap.strength')}
                  onChange={(e) => set((n) => (n.obligation.words[i].strength = e.target.value))}
                  data-testid={`word-strength-${i}`}
                  className="!w-40"
                >
                  {OBLIGATION_STRENGTH.map((m) => (
                    <option key={m} value={m}>
                      {t(`tpl.cap.strength.${m}`)}
                    </option>
                  ))}
                </Select>
              </RowShell>
            ))}
          </ul>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              disabled={disabled || atLimit(r.obligation.words.length)}
              onClick={() =>
                set((n) => n.obligation.words.push({ text: '', match: 'word', strength: 'strong' }))
              }
              data-testid="add-word"
            >
              {t('tpl.cap.addWord')}
            </Button>
            {obligationPresets.length > 0 && (
              <span className="text-[11px] text-ui-text-3">{t('tpl.cap.quickWords')}:</span>
            )}
            {obligationPresets.map((p) => (
              <button
                key={p.key}
                type="button"
                disabled={disabled}
                data-testid={`word-preset-${p.key}`}
                onClick={() =>
                  set((n) => {
                    for (const w of p.words)
                      if (!n.obligation.words.some((x) => x.text === w.text && x.match === w.match))
                        n.obligation.words.push({ ...w })
                  })
                }
                className="ui-focus rounded-full border border-ui-field bg-ui-surface px-2 py-0.5 text-[11px] font-semibold text-ui-text-2 hover:bg-ui-surface-2"
              >
                + {p.words.map((w) => w.text).join(' / ')}
              </button>
            ))}
          </div>
        </div>
      </Section>

      <Section
        id="headings"
        title={t('tpl.cap.sec.headings')}
        hint={t('tpl.cap.sec.headings.hint')}
        count={counts.headings}
      >
        <Check
          checked={r.builtin.headings}
          disabled={disabled}
          onChange={(v) => set((n) => (n.builtin.headings = v))}
          testId="builtin-headings"
        >
          {t('tpl.cap.builtin.headings')}
        </Check>
        <div>
          <p className="mb-1 text-xs font-semibold text-ui-text-2">{t('tpl.cap.headingStyles')}</p>
          <ul className="space-y-1.5">
            {r.headings.styles.map((s, i) => (
              <RowShell
                key={i}
                disabled={disabled}
                label={s.style || t('tpl.cap.headingStyles')}
                onRemove={() => set((n) => n.headings.styles.splice(i, 1))}
              >
                <div className="min-w-0 flex-1">
                  <label htmlFor={`hs-${i}`} className="sr-only">
                    {t('tpl.cap.styleName')}
                  </label>
                  <input
                    id={`hs-${i}`}
                    value={s.style}
                    disabled={disabled}
                    maxLength={100}
                    placeholder={t('tpl.cap.styleName.ph')}
                    onChange={(e) => set((n) => (n.headings.styles[i].style = e.target.value))}
                    data-testid={`style-name-${i}`}
                    className={input}
                  />
                </div>
                <Select
                  value={s.level ?? ''}
                  disabled={disabled}
                  aria-label={t('tpl.cap.level')}
                  onChange={(e) => set((n) => (n.headings.styles[i].level = e.target.value))}
                  data-testid={`style-level-${i}`}
                  className="!w-32"
                >
                  <option value="">{t('tpl.cap.levelAuto')}</option>
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((l) => (
                    <option key={l} value={l}>
                      {t('tpl.cap.levelN', { n: l })}
                    </option>
                  ))}
                </Select>
              </RowShell>
            ))}
          </ul>
          <Button
            size="sm"
            className="mt-1.5"
            disabled={disabled || atLimit(r.headings.styles.length)}
            onClick={() => set((n) => n.headings.styles.push({ style: '', level: '' }))}
            data-testid="add-heading-style"
          >
            {t('tpl.cap.addStyle')}
          </Button>
          <p className="mt-1 text-[11px] text-ui-text-3">{t('tpl.cap.styleHint')}</p>
        </div>
        <div>
          <p className="mb-1 text-xs font-semibold text-ui-text-2">
            {t('tpl.cap.headingPatterns')}
          </p>
          <ul className="space-y-1.5">
            {r.headings.patterns.map((p, i) => (
              <RowShell
                key={i}
                disabled={disabled}
                label={t('tpl.cap.headingPatterns')}
                onRemove={() => set((n) => n.headings.patterns.splice(i, 1))}
              >
                <RegexInput
                  value={p.regex}
                  disabled={disabled}
                  label={t('tpl.cap.regex')}
                  testId={`heading-regex-${i}`}
                  onChange={(v) => set((n) => (n.headings.patterns[i].regex = v))}
                />
                <Select
                  value={p.level ?? ''}
                  disabled={disabled}
                  aria-label={t('tpl.cap.level')}
                  onChange={(e) => set((n) => (n.headings.patterns[i].level = e.target.value))}
                  className="!w-32"
                >
                  <option value="">{t('tpl.cap.levelAuto')}</option>
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((l) => (
                    <option key={l} value={l}>
                      {t('tpl.cap.levelN', { n: l })}
                    </option>
                  ))}
                </Select>
              </RowShell>
            ))}
          </ul>
          <Button
            size="sm"
            className="mt-1.5"
            disabled={disabled || atLimit(r.headings.patterns.length)}
            onClick={() => set((n) => n.headings.patterns.push({ regex: '', level: '' }))}
            data-testid="add-heading-pattern"
          >
            {t('tpl.cap.addPattern')}
          </Button>
        </div>
      </Section>

      <Section
        id="table"
        title={t('tpl.cap.sec.table')}
        hint={t('tpl.cap.sec.table.hint')}
        count={counts.table}
      >
        <Check
          checked={Boolean(table)}
          disabled={disabled}
          onChange={(v) =>
            set((n) => {
              n.table = v
                ? { headerRow: true, rowsAreClauses: false, columns: { text: '', attributes: [] } }
                : null
            })
          }
          testId="table-enabled"
        >
          {t('tpl.cap.table.enable')}
        </Check>
        {table && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-4">
              <Check
                checked={table.headerRow !== false}
                disabled={disabled}
                onChange={(v) => set((n) => (n.table.headerRow = v))}
                testId="table-headerRow"
              >
                {t('tpl.cap.table.headerRow')}
              </Check>
              <Check
                checked={table.rowsAreClauses === true}
                disabled={disabled}
                onChange={(v) => set((n) => (n.table.rowsAreClauses = v))}
                testId="table-rowsAreClauses"
              >
                {t('tpl.cap.table.rowsAreClauses')}
              </Check>
            </div>
            {tableHeaders.length > 0 && (
              <div data-testid="table-detected">
                <p className="mb-1 text-xs font-semibold text-ui-text-2">
                  {t('tpl.cap.table.detected')}
                </p>
                {tableHeaders.slice(0, 3).map((h, hi) => (
                  <div key={hi} className="mb-2 rounded-md border border-ui-line">
                    <p className="border-b border-ui-line bg-ui-surface-2 px-2 py-0.5 text-[11px] text-ui-text-3">
                      {t('tpl.cap.table.line', { n: h.line })}
                    </p>
                    <table className="w-full text-left text-[12px]">
                      <caption className="sr-only">{t('tpl.cap.table.detected')}</caption>
                      <thead className="text-[11px] text-ui-text-3">
                        <tr>
                          <th scope="col" className="px-2 py-0.5">
                            #
                          </th>
                          <th scope="col" className="px-2 py-0.5">
                            {t('tpl.cap.table.header')}
                          </th>
                          <th scope="col" className="px-2 py-0.5">
                            {t('tpl.cap.table.role')}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {h.cells.map((c, ci) => (
                          <tr key={ci} className="border-t border-ui-line">
                            <td className="px-2 py-0.5 tabular-nums text-ui-text-3">{ci + 1}</td>
                            <td className="px-2 py-0.5 font-semibold text-ui-text">{c || '—'}</td>
                            <td className="px-2 py-0.5">
                              <Select
                                value={roleOf(ci + 1, c)}
                                disabled={disabled}
                                aria-label={t('tpl.cap.table.roleFor', { name: c || ci + 1 })}
                                onChange={(e) => assignRole(ci + 1, c, e.target.value)}
                                data-testid={`table-role-${hi}-${ci}`}
                                className="!h-7 !w-44 !text-xs"
                              >
                                {TABLE_ROLES.map((role) => (
                                  <option key={role} value={role}>
                                    {t(`tpl.cap.table.role.${role}`)}
                                  </option>
                                ))}
                              </Select>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
            )}
            <div className="grid gap-3 md:grid-cols-4">
              {['id', 'text', 'kind', 'section'].map((k) => (
                <div key={k}>
                  <label
                    htmlFor={`tc-${k}`}
                    className="mb-1 block text-xs font-semibold text-ui-text-2"
                  >
                    {t(`tpl.cap.table.col.${k}`)}
                    {k === 'text' && <span className="ml-1 text-ui-err">*</span>}
                  </label>
                  <input
                    id={`tc-${k}`}
                    value={cols[k] ?? ''}
                    disabled={disabled}
                    maxLength={100}
                    onChange={(e) => set((n) => (n.table.columns[k] = e.target.value))}
                    aria-invalid={k === 'text' && columnRef(cols.text) === null ? true : undefined}
                    data-testid={`table-col-${k}`}
                    className={input}
                  />
                </div>
              ))}
            </div>
            <p className="text-[11px] text-ui-text-3">{t('tpl.cap.table.colHint')}</p>
            <div>
              <p className="mb-1 text-xs font-semibold text-ui-text-2">
                {t('tpl.cap.table.attrs')}
              </p>
              <ul className="space-y-1.5">
                {(cols.attributes || []).map((a, i) => (
                  <RowShell
                    key={i}
                    disabled={disabled}
                    label={String(a.column || '')}
                    onRemove={() => set((n) => n.table.columns.attributes.splice(i, 1))}
                  >
                    <div className="w-40">
                      <label htmlFor={`ta-c-${i}`} className="sr-only">
                        {t('tpl.cap.table.attrColumn')}
                      </label>
                      <input
                        id={`ta-c-${i}`}
                        value={a.column ?? ''}
                        disabled={disabled}
                        placeholder={t('tpl.cap.table.attrColumn')}
                        onChange={(e) =>
                          set((n) => (n.table.columns.attributes[i].column = e.target.value))
                        }
                        data-testid={`table-attr-column-${i}`}
                        className={input}
                      />
                    </div>
                    <TargetField
                      value={a.target || ''}
                      disabled={disabled}
                      attributeKeys={attributeKeys}
                      testId={`table-attr-target-${i}`}
                      onChange={(v) => set((n) => (n.table.columns.attributes[i].target = v))}
                    />
                  </RowShell>
                ))}
              </ul>
              <Button
                size="sm"
                className="mt-1.5"
                disabled={disabled}
                onClick={() =>
                  set((n) => n.table.columns.attributes.push({ column: '', target: '' }))
                }
                data-testid="add-table-attr"
              >
                {t('tpl.cap.table.addAttr')}
              </Button>
            </div>
          </div>
        )}
      </Section>

      <Section
        id="attributes"
        title={t('tpl.cap.sec.attributes')}
        hint={t('tpl.cap.sec.attributes.hint')}
        count={counts.attributes}
      >
        <ul className="space-y-1.5">
          {r.attributes.map((a, i) => (
            <RowShell
              key={i}
              disabled={disabled}
              label={t('tpl.cap.sec.attributes')}
              onRemove={() => set((n) => n.attributes.splice(i, 1))}
            >
              <RegexInput
                value={a.regex}
                disabled={disabled}
                label={t('tpl.cap.regex')}
                testId={`attr-regex-${i}`}
                placeholder={String.raw`Doğrulama:\s*(?<value>\w+)`}
                onChange={(v) => set((n) => (n.attributes[i].regex = v))}
              />
              <TargetField
                value={a.target || ''}
                disabled={disabled}
                attributeKeys={attributeKeys}
                testId={`attr-target-${i}`}
                onChange={(v) => set((n) => (n.attributes[i].target = v))}
              />
              <Check
                checked={a.strip !== false}
                disabled={disabled}
                onChange={(v) => set((n) => (n.attributes[i].strip = v))}
                testId={`attr-strip-${i}`}
              >
                {t('tpl.cap.attr.strip')}
              </Check>
            </RowShell>
          ))}
        </ul>
        <Button
          size="sm"
          disabled={disabled || atLimit(r.attributes.length)}
          onClick={() =>
            set((n) => n.attributes.push({ regex: '', target: ATTR_TARGET_METHOD, strip: true }))
          }
          data-testid="add-attribute"
        >
          {t('tpl.cap.attr.add')}
        </Button>
        <p className="text-[11px] text-ui-text-3">{t('tpl.cap.attr.hint')}</p>
      </Section>

      <Section
        id="ignore"
        title={t('tpl.cap.sec.ignore')}
        hint={t('tpl.cap.sec.ignore.hint')}
        count={counts.ignore}
      >
        <ul className="space-y-1.5">
          {r.ignore.map((g, i) => (
            <RowShell
              key={i}
              disabled={disabled}
              label={t(`tpl.cap.ignore.${g.kind}`)}
              onRemove={() => set((n) => n.ignore.splice(i, 1))}
            >
              <Select
                value={g.kind}
                disabled={disabled}
                aria-label={t('tpl.cap.ignore.kind')}
                onChange={(e) => set((n) => (n.ignore[i].kind = e.target.value))}
                data-testid={`ignore-kind-${i}`}
                className="!w-56"
              >
                {IGNORE_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {t(`tpl.cap.ignore.${k}`)}
                  </option>
                ))}
              </Select>
              {g.kind === 'pattern' && (
                <RegexInput
                  value={g.regex}
                  disabled={disabled}
                  label={t('tpl.cap.regex')}
                  testId={`ignore-regex-${i}`}
                  placeholder={String.raw`^Sayfa \d+ / \d+$`}
                  onChange={(v) => set((n) => (n.ignore[i].regex = v))}
                />
              )}
              {g.kind === 'repeatedLine' && (
                <div className="w-44">
                  <label htmlFor={`ig-min-${i}`} className="sr-only">
                    {t('tpl.cap.ignore.minRepeats')}
                  </label>
                  <input
                    id={`ig-min-${i}`}
                    type="number"
                    min={2}
                    max={1000}
                    value={g.minRepeats ?? 3}
                    disabled={disabled}
                    onChange={(e) => set((n) => (n.ignore[i].minRepeats = e.target.value))}
                    data-testid={`ignore-min-${i}`}
                    className={input}
                  />
                  <p className="mt-0.5 text-[11px] text-ui-text-3">
                    {t('tpl.cap.ignore.minRepeats')}
                  </p>
                </div>
              )}
              {(g.kind === 'toc' || g.kind === 'revisionTable') && (
                <p className="self-center text-[12px] text-ui-text-3">
                  {t(`tpl.cap.ignore.${g.kind}.hint`)}
                </p>
              )}
            </RowShell>
          ))}
        </ul>
        <Button
          size="sm"
          disabled={disabled || atLimit(r.ignore.length)}
          onClick={() => set((n) => n.ignore.push({ kind: 'repeatedLine', minRepeats: 3 }))}
          data-testid="add-ignore"
        >
          {t('tpl.cap.ignore.add')}
        </Button>
      </Section>

      <Section
        id="classify"
        title={t('tpl.cap.sec.classify')}
        hint={t('tpl.cap.sec.classify.hint')}
        count={counts.classify}
      >
        <ul className="space-y-1.5">
          {r.classify.map((c, i) => (
            <RowShell
              key={i}
              disabled={disabled}
              label={t('tpl.cap.sec.classify')}
              onRemove={() => set((n) => n.classify.splice(i, 1))}
            >
              <RegexInput
                value={c.regex}
                disabled={disabled}
                label={t('tpl.cap.regex')}
                testId={`classify-regex-${i}`}
                placeholder={t('tpl.cap.classify.regexPh')}
                onChange={(v) => set((n) => (n.classify[i].regex = v))}
              />
              <div className="w-44">
                <label htmlFor={`cl-st-${i}`} className="sr-only">
                  {t('tpl.cap.classify.style')}
                </label>
                <input
                  id={`cl-st-${i}`}
                  value={c.style || ''}
                  disabled={disabled}
                  maxLength={100}
                  placeholder={t('tpl.cap.classify.style')}
                  onChange={(e) => set((n) => (n.classify[i].style = e.target.value))}
                  data-testid={`classify-style-${i}`}
                  className={input}
                />
              </div>
              <Select
                value={c.as}
                disabled={disabled}
                aria-label={t('tpl.cap.classify.as')}
                onChange={(e) => set((n) => (n.classify[i].as = e.target.value))}
                data-testid={`classify-as-${i}`}
                className="!w-44"
              >
                {CLASSIFY_AS.map((k) => (
                  <option key={k} value={k}>
                    {t(`chain.ing.sug.${k}`)}
                  </option>
                ))}
              </Select>
            </RowShell>
          ))}
        </ul>
        <Button
          size="sm"
          disabled={disabled || atLimit(r.classify.length)}
          onClick={() => set((n) => n.classify.push({ regex: '', as: 'requirement' }))}
          data-testid="add-classify"
        >
          {t('tpl.cap.classify.add')}
        </Button>
        <p className="text-[11px] text-ui-text-3">{t('tpl.cap.classify.hint')}</p>
      </Section>
    </div>
  )
}

/** Hedef: planlanan doğrulama yöntemi ya da öznitelik anahtarı (listeden ya da serbest). */
function TargetField({ value, onChange, disabled, attributeKeys, testId }) {
  const { t } = useLang()
  const isAttr = value.startsWith('attribute:')
  const key = isAttr ? value.slice(10) : ''
  const known = attributeKeys.includes(key)
  return (
    <div className="flex min-w-0 flex-wrap items-start gap-2">
      <Select
        value={isAttr ? 'attribute' : value || ATTR_TARGET_METHOD}
        disabled={disabled}
        aria-label={t('tpl.cap.attr.target')}
        onChange={(e) =>
          onChange(e.target.value === 'attribute' ? 'attribute:' : ATTR_TARGET_METHOD)
        }
        data-testid={testId}
        className="!w-52"
      >
        <option value={ATTR_TARGET_METHOD}>{t('tpl.cap.attr.target.method')}</option>
        <option value="attribute">{t('tpl.cap.attr.target.attribute')}</option>
      </Select>
      {isAttr && (
        <div className="w-44">
          <input
            value={key}
            disabled={disabled}
            list={`${testId}-keys`}
            maxLength={64}
            aria-label={t('tpl.cap.attr.key')}
            placeholder={t('tpl.cap.attr.key')}
            onChange={(e) => onChange(`attribute:${e.target.value.replace(/[^A-Za-z0-9_]/g, '')}`)}
            data-testid={`${testId}-key`}
            className={`${mono} ${key && !known ? '!border-ui-warn' : ''}`}
          />
          <datalist id={`${testId}-keys`}>
            {attributeKeys.map((k) => (
              <option key={k} value={k} />
            ))}
          </datalist>
          {key && !known && (
            <p className="mt-0.5 text-[11px] text-ui-warn">{t('tpl.cap.attr.newKey')}</p>
          )}
        </div>
      )}
    </div>
  )
}
