// ============================================================================
//  WorkflowEditor.jsx — Yaşam döngüsü tanım düzenleyicisi (5b, sözleşme 15 §2, §7).
//  Görsel durum / geçiş düzenleyici: durumlar (kategori, başlangıç, içeriği kilitler, onay eşlemesi,
//  onay gerektirir, renk), geçişler (nereden[] → nereye, roller, gerekçe, e-imza, koşullar), kapsadığı
//  madde tipleri (veri modelinden), varsayılan / etkin, sıfırlama durumu. Hatalar ALANIN yanında
//  gösterilir (`errors`: [{ field, message }] — istemci ön denetimi + `POST /workflows/validate`).
//  Mevcut durum anahtarları değişmez (öğelerde saklanır); yeni durumun anahtarı serbest.
// ============================================================================
import { useLang } from '../../../context/LanguageContext.jsx'
import { Badge, Button } from '../../../components/ui/index.js'
import { roleDisplayName, selectableRoles } from '../../../utils/roles.js'
import { typeLabel } from '../../../utils/valueLabels.js'
import { isDedicatedType } from '../../../utils/docTypeFeatures.js'
import {
  AUTOMATION_EVENTS,
  CATEGORIES,
  CONDITION_KINDS,
  MAX_AUTOMATIONS,
  MAX_CONDITIONS,
  MAX_STATES,
  MAX_TRANSITIONS,
  REQUIRED_FIELD_KEYS,
  emptyState,
  emptyTransition,
  isHexColor,
} from '../../../utils/workflow.js'

const FIELD =
  'ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] text-ui-text'
const SMALL = 'text-xs font-semibold uppercase tracking-wide text-ui-text-3'
const LEGACY_REVIEW_CONDITIONS = new Set(['closedReview', 'noBlockingFindings'])
const EDITABLE_CONDITIONS = CONDITION_KINDS.filter((kind) => !LEGACY_REVIEW_CONDITIONS.has(kind))

function Err({ errors, path }) {
  const list = (errors || []).filter((e) => e.field === path)
  if (!list.length) return null
  return (
    <span
      role="alert"
      data-testid={`wf-err-${path}`}
      className="mt-0.5 block text-[12px] text-ui-err"
    >
      {list.map((e) => e.message).join(' ')}
    </span>
  )
}

function Check({ checked, onChange, children, disabled, testId }) {
  return (
    <label className="inline-flex items-center gap-1.5 text-[13px] text-ui-text-2">
      <input
        type="checkbox"
        className="h-4 w-4 rounded border-ui-field accent-brand-600"
        checked={Boolean(checked)}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        data-testid={testId}
      />
      {children}
    </label>
  )
}

const replaceAt = (arr, i, patch) => arr.map((x, j) => (j === i ? { ...x, ...patch } : x))

export default function WorkflowEditor({
  draft,
  onChange,
  isNew,
  errors,
  model,
  roles,
  attrDefs,
  counts,
  usedBy,
  docTypes,
}) {
  const { t, lang } = useLang()
  const set = (patch) => onChange({ ...draft, ...patch })
  const reqTypes = model.typeKeys('requirement', { active: false })
  const testTypes = model.typeKeys('test', { active: false })
  const typeName = (k) => model.customLabelOf?.(k, lang) || typeLabel(k, t)

  // --- Durumlar ---------------------------------------------------------------------------
  const setState = (i, patch) => {
    let states = replaceAt(draft.states, i, patch)
    // Tek başlangıç / tek onay durumu: işaretlenince diğerlerinden kalkar.
    if (patch.initial) states = states.map((s, j) => (j === i ? s : { ...s, initial: false }))
    if (patch.approval === 'Approved')
      states = states.map((s, j) => (j === i ? s : { ...s, approval: null }))
    onChange({ ...draft, states })
  }
  const addState = () =>
    set({
      states: [...draft.states, emptyState({ key: `durum_${draft.states.length + 1}`, name: '' })],
    })
  const removeState = (i) => {
    const key = draft.states[i].key
    onChange({
      ...draft,
      states: draft.states.filter((_, j) => j !== i),
      transitions: draft.transitions
        .filter((x) => x.to !== key)
        .map((x) => ({ ...x, from: x.from.filter((f) => f !== key) }))
        .filter((x) => x.from.length > 0),
      resetState: draft.resetState === key ? null : draft.resetState,
      automations: (draft.automations || [])
        .filter((a) => a.to !== key)
        .map((a) => ({ ...a, from: a.from.filter((f) => f !== key) }))
        .filter((a) => a.from.length > 0),
    })
  }

  // --- Geçişler ---------------------------------------------------------------------------
  const setTr = (i, patch) => set({ transitions: replaceAt(draft.transitions, i, patch) })
  const addTr = () =>
    set({
      transitions: [
        ...draft.transitions,
        emptyTransition({ key: `gecis_${draft.transitions.length + 1}` }),
      ],
    })
  const removeTr = (i) => set({ transitions: draft.transitions.filter((_, j) => j !== i) })
  const toggleIn = (list, v) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  const setCond = (ti, ci, patch) =>
    setTr(ti, {
      conditions: draft.transitions[ti].conditions.map((c, j) =>
        j === ci ? { ...c, ...patch } : c,
      ),
    })
  const addCond = (ti, kind) =>
    setTr(ti, {
      conditions: [
        ...draft.transitions[ti].conditions,
        kind === 'requiredFields' ? { kind, fields: ['description'] } : { kind },
      ],
    })
  const delCond = (ti, ci) =>
    setTr(ti, { conditions: draft.transitions[ti].conditions.filter((_, j) => j !== ci) })

  const setAuto = (i, patch) => set({ automations: replaceAt(draft.automations || [], i, patch) })
  const addAuto = () =>
    set({
      automations: [...(draft.automations || []), { event: 'review_closed', from: [], to: '' }],
    })
  const delAuto = (i) => set({ automations: (draft.automations || []).filter((_, j) => j !== i) })

  const fieldChoices = [
    ...REQUIRED_FIELD_KEYS.map((k) => ({ value: k, label: t(`wf.field.${k}`) })),
    ...(attrDefs || []).map((d) => ({ value: `attr:${d.key}`, label: d.label })),
  ]
  const roleLabel = (r) => roleDisplayName(r.key, r.name, t)

  return (
    <div className="space-y-4" data-testid="wf-editor">
      {/* Genel */}
      <section className="rounded-lg border border-ui-line bg-ui-surface p-3">
        <h3 className="mb-2 text-[13px] font-bold text-ui-text">{t('wf.edit.general')}</h3>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="block">
            <span className={SMALL}>{t('wf.edit.key')}</span>
            <input
              className={`${FIELD} font-mono`}
              value={draft.key}
              disabled={!isNew}
              maxLength={40}
              onChange={(e) => set({ key: e.target.value })}
              data-testid="wf-key"
            />
            <Err errors={errors} path="key" />
          </label>
          <label className="block">
            <span className={SMALL}>{t('wf.edit.name')}</span>
            <input
              className={FIELD}
              value={draft.name}
              maxLength={80}
              onChange={(e) => set({ name: e.target.value })}
              data-testid="wf-name"
            />
            <Err errors={errors} path="name" />
          </label>
          <label className="block md:col-span-2">
            <span className={SMALL}>{t('wf.edit.description')}</span>
            <input
              className={FIELD}
              value={draft.description}
              maxLength={300}
              onChange={(e) => set({ description: e.target.value })}
            />
          </label>
        </div>
        <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
          <Check
            checked={draft.isDefault}
            onChange={(v) => set({ isDefault: v })}
            testId="wf-default"
          >
            {t('wf.edit.isDefault')}
          </Check>
          <Check
            checked={draft.isActive}
            disabled={draft.isDefault}
            onChange={(v) => set({ isActive: v })}
            testId="wf-active"
          >
            {t('wf.edit.isActive')}
          </Check>
        </div>
        <Err errors={errors} path="isDefault" />
        {/* Kapsadığı madde tipleri */}
        <fieldset className="mt-3" data-testid="wf-applies">
          <legend className={SMALL}>{t('wf.edit.appliesTo')}</legend>
          <p className="mb-1 text-[12px] text-ui-text-3">
            {draft.isDefault ? t('wf.edit.appliesDefaultHint') : t('wf.edit.appliesHint')}
          </p>
          {[
            ['requirement', reqTypes],
            ['test', testTypes],
          ].map(([kind, keys]) => (
            <div key={kind} className="mb-1 flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="w-24 shrink-0 text-xs font-semibold text-ui-text-2">
                {t(`wf.edit.kind.${kind}`)}
              </span>
              {keys.map((k) => (
                <Check
                  key={k}
                  checked={draft.appliesTo.includes(k)}
                  onChange={() => set({ appliesTo: toggleIn(draft.appliesTo, k) })}
                  testId={`wf-applies-${k}`}
                >
                  {typeName(k)}
                  {usedBy?.[k] && usedBy[k] !== draft.key && (
                    <span
                      className="text-xs text-ui-warn"
                      title={t('wf.edit.takenBy', { key: usedBy[k] })}
                    >
                      ({usedBy[k]})
                    </span>
                  )}
                </Check>
              ))}
            </div>
          ))}
          {/* Ek A.1: belgeler (`document:*` tümü, `document:<tip>` tek tip) */}
          <div
            className="mb-1 flex flex-wrap items-center gap-x-4 gap-y-1"
            data-testid="wf-applies-docs"
          >
            <span className="w-24 shrink-0 text-xs font-semibold text-ui-text-2">
              {t('wf.edit.kind.document')}
            </span>
            <Check
              checked={draft.appliesTo.includes('document:*')}
              onChange={() => set({ appliesTo: toggleIn(draft.appliesTo, 'document:*') })}
              testId="wf-applies-document-all"
            >
              {t('wf.edit.docAll')}
            </Check>
            {(docTypes || [])
              // Belgeye özel tip yalnız zaten seçiliyse görünür (kaldırılabilsin diye).
              .filter(
                (dt) => !isDedicatedType(dt) || draft.appliesTo.includes(`document:${dt.key}`),
              )
              .map((dt) => {
                const k = `document:${dt.key}`
                return (
                  <Check
                    key={k}
                    checked={draft.appliesTo.includes(k)}
                    onChange={() => set({ appliesTo: toggleIn(draft.appliesTo, k) })}
                    testId={`wf-applies-${k}`}
                  >
                    {(lang === 'en' && dt.nameEn) || dt.name || dt.key}
                    {usedBy?.[k] && usedBy[k] !== draft.key && (
                      <span
                        className="text-xs text-ui-warn"
                        title={t('wf.edit.takenBy', { key: usedBy[k] })}
                      >
                        ({usedBy[k]})
                      </span>
                    )}
                  </Check>
                )
              })}
          </div>
          <p className="text-[12px] text-ui-text-3">{t('wf.edit.docHint')}</p>
          <Err errors={errors} path="appliesTo" />
        </fieldset>
      </section>

      {/* Durumlar */}
      <section
        className="rounded-lg border border-ui-line bg-ui-surface p-3"
        data-testid="wf-states"
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="text-[13px] font-bold text-ui-text">
            {t('wf.edit.states')}{' '}
            <span className="text-ui-text-3">
              ({draft.states.length}/{MAX_STATES})
            </span>
          </h3>
          <Button
            size="sm"
            onClick={addState}
            disabled={draft.states.length >= MAX_STATES}
            data-testid="wf-add-state"
          >
            {t('wf.edit.addState')}
          </Button>
        </div>
        {/* Her durumda aynı olan açıklama bölümde bir kez yazılır. */}
        {draft.states.length > 0 && (
          <div className="mb-2 text-[12px] text-ui-text-3">
            <p id="wf-state-required-hint">
              {t('wf.edit.stateRequired')}: {t('wf.edit.stateRequiredHint')}
            </p>
            <p id="wf-state-editroles-hint">
              {t('wf.edit.stateEditRoles')}: {t('wf.edit.stateEditRolesHint')}
            </p>
          </div>
        )}
        <Err errors={errors} path="states" />
        <ul className="space-y-2">
          {draft.states.map((s, i) => {
            const n = counts?.[s.key] || 0
            const existing = !isNew && s._existing
            return (
              <li
                key={i}
                data-testid={`wf-state-${i}`}
                className="rounded-md border border-ui-line bg-ui-surface-2 p-2"
              >
                <div className="grid gap-2 md:grid-cols-[8rem_1fr_1fr_9rem_7rem]">
                  <label className="block">
                    <span className={SMALL}>{t('wf.edit.stateKey')}</span>
                    <input
                      className={`${FIELD} font-mono`}
                      value={s.key}
                      disabled={existing}
                      maxLength={40}
                      onChange={(e) => setState(i, { key: e.target.value })}
                      data-testid={`wf-state-key-${i}`}
                    />
                    <Err errors={errors} path={`states[${i}].key`} />
                  </label>
                  <label className="block">
                    <span className={SMALL}>{t('wf.edit.nameTr')}</span>
                    <input
                      className={FIELD}
                      value={s.name}
                      maxLength={80}
                      onChange={(e) => setState(i, { name: e.target.value })}
                      data-testid={`wf-state-name-${i}`}
                    />
                    <Err errors={errors} path={`states[${i}].name`} />
                  </label>
                  <label className="block">
                    <span className={SMALL}>{t('wf.edit.nameEn')}</span>
                    <input
                      className={FIELD}
                      value={s.nameEn}
                      maxLength={80}
                      onChange={(e) => setState(i, { nameEn: e.target.value })}
                    />
                  </label>
                  <label className="block">
                    <span className={SMALL}>{t('wf.edit.category')}</span>
                    <select
                      className={FIELD}
                      value={s.category}
                      onChange={(e) => setState(i, { category: e.target.value })}
                      data-testid={`wf-state-category-${i}`}
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {t(`wf.category.${c}`)}
                        </option>
                      ))}
                    </select>
                    <Err errors={errors} path={`states[${i}].category`} />
                  </label>
                  <div className="block">
                    <span className={SMALL}>{t('wf.edit.color')}</span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="color"
                        aria-label={t('wf.edit.color')}
                        className="h-8 w-9 cursor-pointer rounded border border-ui-field bg-ui-surface p-0.5"
                        value={isHexColor(s.color) ? s.color : '#64748b'}
                        onChange={(e) => setState(i, { color: e.target.value })}
                        data-testid={`wf-state-color-${i}`}
                      />
                      {s.color && (
                        <button
                          type="button"
                          className="text-xs font-semibold text-ui-text-3 underline"
                          onClick={() => setState(i, { color: '' })}
                        >
                          {t('wf.edit.colorClear')}
                        </button>
                      )}
                    </div>
                    <Err errors={errors} path={`states[${i}].color`} />
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1">
                  <Check
                    checked={s.initial}
                    onChange={(v) => setState(i, { initial: v })}
                    testId={`wf-state-initial-${i}`}
                  >
                    {t('wf.edit.initial')}
                  </Check>
                  <Check
                    checked={s.locksContent}
                    onChange={(v) => setState(i, { locksContent: v })}
                    testId={`wf-state-locks-${i}`}
                  >
                    {t('wf.edit.locksContent')}
                  </Check>
                  <Check
                    checked={s.approval === 'Approved'}
                    onChange={(v) => setState(i, { approval: v ? 'Approved' : null })}
                    testId={`wf-state-approval-${i}`}
                  >
                    {t('wf.edit.approval')}
                  </Check>
                  <Check
                    checked={s.requiresApproval}
                    onChange={(v) => setState(i, { requiresApproval: v })}
                    testId={`wf-state-reqapproval-${i}`}
                  >
                    {t('wf.edit.requiresApproval')}
                  </Check>
                  {n > 0 && (
                    <Badge tone="info" data-testid={`wf-state-count-${i}`}>
                      {t('wf.edit.inUse', { n })}
                    </Badge>
                  )}
                  <button
                    type="button"
                    className="ml-auto text-[12px] font-semibold text-ui-err underline"
                    onClick={() => removeState(i)}
                    data-testid={`wf-state-remove-${i}`}
                  >
                    {t('wf.edit.removeState')}
                  </button>
                </div>
                {/* Ek A.2: durum başına zorunlu alanlar ve yazabilen roller */}
                {s.initial || s.approval === 'Approved' ? (
                  <p
                    className="mt-2 text-[12px] text-ui-text-3"
                    data-testid={`wf-state-rules-na-${i}`}
                  >
                    {t('wf.edit.stateRulesNa')}
                  </p>
                ) : (
                  <div
                    className="mt-2 grid gap-2 md:grid-cols-2"
                    data-testid={`wf-state-rules-${i}`}
                  >
                    <fieldset
                      className="rounded border border-dashed border-ui-line p-2"
                      aria-describedby="wf-state-required-hint"
                    >
                      <legend className={SMALL}>{t('wf.edit.stateRequired')}</legend>
                      <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                        {fieldChoices.map((f) => (
                          <Check
                            key={f.value}
                            checked={(s.requiredFields || []).includes(f.value)}
                            onChange={() =>
                              setState(i, {
                                requiredFields: toggleIn(s.requiredFields || [], f.value),
                              })
                            }
                            testId={`wf-state-reqfield-${i}-${f.value}`}
                          >
                            {f.label}
                          </Check>
                        ))}
                      </div>
                    </fieldset>
                    <fieldset
                      className="rounded border border-dashed border-ui-line p-2"
                      aria-describedby="wf-state-editroles-hint"
                    >
                      <legend className={SMALL}>{t('wf.edit.stateEditRoles')}</legend>
                      <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                        {selectableRoles(roles, s.editRoles).map((r) => (
                          <Check
                            key={r.key}
                            checked={(s.editRoles || []).includes(r.key)}
                            onChange={() =>
                              setState(i, { editRoles: toggleIn(s.editRoles || [], r.key) })
                            }
                            testId={`wf-state-editrole-${i}-${r.key}`}
                          >
                            {roleLabel(r)}
                          </Check>
                        ))}
                        {(!roles || roles.length === 0) &&
                          (s.editRoles || []).map((k) => <Badge key={k}>{k}</Badge>)}
                      </div>
                    </fieldset>
                  </div>
                )}
                <Err errors={errors} path={`states[${i}].requiredFields`} />
                <Err errors={errors} path={`states[${i}].editRoles`} />
                <Err errors={errors} path={`states[${i}]`} />
              </li>
            )
          })}
        </ul>
        <label className="mt-3 block max-w-xs">
          <span className={SMALL}>{t('wf.edit.resetState')}</span>
          <select
            className={FIELD}
            value={draft.resetState || ''}
            onChange={(e) => set({ resetState: e.target.value || null })}
            data-testid="wf-reset-state"
          >
            <option value="">{t('wf.edit.resetNone')}</option>
            {draft.states
              .filter(
                (s) =>
                  s.key &&
                  s.approval !== 'Approved' &&
                  s.category !== 'obsolete' &&
                  !s.requiresApproval,
              )
              .map((s) => (
                <option key={s.key} value={s.key}>
                  {s.name || s.key}
                </option>
              ))}
          </select>
          <span className="mt-0.5 block text-[12px] text-ui-text-3">{t('wf.edit.resetHint')}</span>
          <Err errors={errors} path="resetState" />
        </label>
      </section>

      {/* Geçişler */}
      <section
        className="rounded-lg border border-ui-line bg-ui-surface p-3"
        data-testid="wf-transitions-edit"
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="text-[13px] font-bold text-ui-text">
            {t('wf.edit.transitions')}{' '}
            <span className="text-ui-text-3">
              ({draft.transitions.length}/{MAX_TRANSITIONS})
            </span>
          </h3>
          <Button
            size="sm"
            onClick={addTr}
            disabled={draft.transitions.length >= MAX_TRANSITIONS}
            data-testid="wf-add-transition"
          >
            {t('wf.edit.addTransition')}
          </Button>
        </div>
        <p className="mb-2 text-[12px] text-ui-text-3">{t('wf.edit.transitionsHint')}</p>
        {draft.transitions.length > 0 && (
          <p id="wf-tr-roles-hint" className="mb-2 text-[12px] text-ui-text-3">
            {t('wf.edit.roles')}: {t('wf.edit.rolesHint')}
          </p>
        )}
        <Err errors={errors} path="transitions" />
        <ul className="space-y-2">
          {draft.transitions.map((x, i) => (
            <li
              key={i}
              data-testid={`wf-transition-${i}`}
              className="rounded-md border border-ui-line bg-ui-surface-2 p-2"
            >
              <div className="grid gap-2 md:grid-cols-[9rem_1fr_1fr_11rem]">
                <label className="block">
                  <span className={SMALL}>{t('wf.edit.stateKey')}</span>
                  <input
                    className={`${FIELD} font-mono`}
                    value={x.key}
                    maxLength={40}
                    onChange={(e) => setTr(i, { key: e.target.value })}
                    data-testid={`wf-tr-key-${i}`}
                  />
                  <Err errors={errors} path={`transitions[${i}].key`} />
                </label>
                <label className="block">
                  <span className={SMALL}>{t('wf.edit.nameTr')}</span>
                  <input
                    className={FIELD}
                    value={x.name}
                    maxLength={80}
                    onChange={(e) => setTr(i, { name: e.target.value })}
                    data-testid={`wf-tr-name-${i}`}
                  />
                  <Err errors={errors} path={`transitions[${i}].name`} />
                </label>
                <label className="block">
                  <span className={SMALL}>{t('wf.edit.nameEn')}</span>
                  <input
                    className={FIELD}
                    value={x.nameEn}
                    maxLength={80}
                    onChange={(e) => setTr(i, { nameEn: e.target.value })}
                  />
                </label>
                <label className="block">
                  <span className={SMALL}>{t('wf.edit.to')}</span>
                  <select
                    className={FIELD}
                    value={x.to}
                    onChange={(e) => setTr(i, { to: e.target.value })}
                    data-testid={`wf-tr-to-${i}`}
                  >
                    <option value="">{t('wf.edit.choose')}</option>
                    {draft.states
                      .filter((s) => s.key)
                      .map((s) => (
                        <option key={s.key} value={s.key}>
                          {s.name || s.key}
                          {s.approval === 'Approved' ? ` (${t('wf.edit.byVotesOnly')})` : ''}
                        </option>
                      ))}
                  </select>
                  <Err errors={errors} path={`transitions[${i}].to`} />
                </label>
              </div>
              <div className="mt-2">
                <span className={SMALL}>{t('wf.edit.from')}</span>
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {draft.states
                    .filter((s) => s.key && s.key !== x.to)
                    .map((s) => (
                      <Check
                        key={s.key}
                        checked={x.from.includes(s.key)}
                        onChange={() => setTr(i, { from: toggleIn(x.from, s.key) })}
                        testId={`wf-tr-from-${i}-${s.key}`}
                      >
                        {s.name || s.key}
                      </Check>
                    ))}
                </div>
                <Err errors={errors} path={`transitions[${i}].from`} />
              </div>
              <div className="mt-2" role="group" aria-describedby="wf-tr-roles-hint">
                <span className={SMALL}>{t('wf.edit.roles')}</span>
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {selectableRoles(roles, x.roles).map((r) => (
                    <Check
                      key={r.key}
                      checked={x.roles.includes(r.key)}
                      onChange={() => setTr(i, { roles: toggleIn(x.roles, r.key) })}
                      testId={`wf-tr-role-${i}-${r.key}`}
                    >
                      {roleLabel(r)}
                    </Check>
                  ))}
                  {(!roles || roles.length === 0) && x.roles.map((k) => <Badge key={k}>{k}</Badge>)}
                </div>
                <Err errors={errors} path={`transitions[${i}].roles`} />
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1">
                <Check
                  checked={x.requiresReason}
                  onChange={(v) => setTr(i, { requiresReason: v })}
                  testId={`wf-tr-reason-${i}`}
                >
                  {t('wf.edit.requiresReason')}
                </Check>
                <Check
                  checked={x.requiresSignature}
                  onChange={(v) => setTr(i, { requiresSignature: v })}
                  testId={`wf-tr-sign-${i}`}
                >
                  {t('wf.edit.requiresSignature')}
                </Check>
                {x.requiresSignature && (
                  <label className="inline-flex items-center gap-1.5 text-[13px] text-ui-text-2">
                    {t('wf.edit.signatureMeaning')}
                    <input
                      className={`${FIELD} w-40`}
                      value={x.signatureMeaning}
                      placeholder={x.key}
                      onChange={(e) => setTr(i, { signatureMeaning: e.target.value })}
                    />
                  </label>
                )}
                <button
                  type="button"
                  className="ml-auto text-[12px] font-semibold text-ui-err underline"
                  onClick={() => removeTr(i)}
                  data-testid={`wf-tr-remove-${i}`}
                >
                  {t('wf.edit.removeTransition')}
                </button>
              </div>
              {/* Koşullar */}
              <div className="mt-2 rounded border border-dashed border-ui-line p-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={SMALL}>{t('wf.edit.conditions')}</span>
                  <select
                    className="ui-focus h-7 rounded-md border border-ui-field bg-ui-surface px-1.5 text-[12px]"
                    value=""
                    disabled={x.conditions.length >= MAX_CONDITIONS}
                    onChange={(e) => e.target.value && addCond(i, e.target.value)}
                    aria-label={t('wf.edit.addCondition')}
                    data-testid={`wf-tr-addcond-${i}`}
                  >
                    <option value="">{t('wf.edit.addCondition')}</option>
                    {EDITABLE_CONDITIONS.map((k) => (
                      <option key={k} value={k}>
                        {t(`wf.cond.${k}`)}
                      </option>
                    ))}
                  </select>
                </div>
                {x.conditions.length === 0 && (
                  <p className="mt-1 text-[12px] text-ui-text-3">{t('wf.edit.noConditions')}</p>
                )}
                <ul className="mt-1 space-y-1">
                  {x.conditions.map((c, ci) => {
                    const legacy = LEGACY_REVIEW_CONDITIONS.has(c.kind)
                    return (
                      <li
                        key={ci}
                        className="flex flex-wrap items-start gap-2 text-[13px]"
                        data-testid={`wf-cond-${i}-${ci}`}
                      >
                        <Badge tone={legacy ? 'neutral' : 'info'}>
                          {t(`wf.cond.${c.kind}`)}
                          {legacy && ` (${t('wf.inactive')})`}
                        </Badge>
                        {c.kind === 'requiredFields' && (
                          <span className="flex flex-wrap gap-x-3 gap-y-0.5">
                            {fieldChoices.map((f) => (
                              <Check
                                key={f.value}
                                checked={(c.fields || []).includes(f.value)}
                                onChange={() =>
                                  setCond(i, ci, { fields: toggleIn(c.fields || [], f.value) })
                                }
                                testId={`wf-cond-field-${i}-${ci}-${f.value}`}
                              >
                                {f.label}
                              </Check>
                            ))}
                          </span>
                        )}
                        {!legacy && (
                          <button
                            type="button"
                            className="ml-auto text-[12px] font-semibold text-ui-err underline"
                            onClick={() => delCond(i, ci)}
                            data-testid={`wf-cond-remove-${i}-${ci}`}
                          >
                            {t('wf.edit.removeCondition')}
                          </button>
                        )}
                      </li>
                    )
                  })}
                </ul>
                <Err errors={errors} path={`transitions[${i}].conditions`} />
              </div>
              <Err errors={errors} path={`transitions[${i}]`} />
            </li>
          ))}
        </ul>
      </section>

      {/* Ek A.4: otomatik geçişler */}
      <section
        className="rounded-lg border border-ui-line bg-ui-surface p-3"
        data-testid="wf-automations-edit"
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="text-[13px] font-bold text-ui-text">
            {t('wf.edit.automations')}{' '}
            <span className="text-ui-text-3">
              ({(draft.automations || []).length}/{MAX_AUTOMATIONS})
            </span>
          </h3>
          <Button
            size="sm"
            onClick={addAuto}
            disabled={(draft.automations || []).length >= MAX_AUTOMATIONS}
            data-testid="wf-add-automation"
          >
            {t('wf.edit.addAutomation')}
          </Button>
        </div>
        <p className="mb-2 text-[12px] text-ui-text-3">{t('wf.edit.automationsHint')}</p>
        <Err errors={errors} path="automations" />
        {(draft.automations || []).length === 0 && (
          <p className="text-[12px] text-ui-text-3">{t('wf.edit.noAutomations')}</p>
        )}
        <ul className="space-y-2">
          {(draft.automations || []).map((a, i) => (
            <li
              key={i}
              data-testid={`wf-auto-${i}`}
              className="rounded-md border border-ui-line bg-ui-surface-2 p-2"
            >
              <div className="grid gap-2 md:grid-cols-[14rem_1fr_12rem]">
                <label className="block">
                  <span className={SMALL}>{t('wf.edit.autoEvent')}</span>
                  <select
                    className={FIELD}
                    value={a.event}
                    onChange={(e) => setAuto(i, { event: e.target.value })}
                    data-testid={`wf-auto-event-${i}`}
                  >
                    {AUTOMATION_EVENTS.map((ev) => (
                      <option key={ev} value={ev}>
                        {t(`wf.auto.event.${ev}`)}
                      </option>
                    ))}
                  </select>
                </label>
                <div>
                  <span className={SMALL}>{t('wf.edit.autoFrom')}</span>
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                    {draft.states
                      .filter((s) => s.key && s.key !== a.to)
                      .map((s) => (
                        <Check
                          key={s.key}
                          checked={a.from.includes(s.key)}
                          onChange={() => setAuto(i, { from: toggleIn(a.from, s.key) })}
                          testId={`wf-auto-from-${i}-${s.key}`}
                        >
                          {s.name || s.key}
                        </Check>
                      ))}
                  </div>
                  <Err errors={errors} path={`automations[${i}].from`} />
                </div>
                <label className="block">
                  <span className={SMALL}>{t('wf.edit.autoTo')}</span>
                  <select
                    className={FIELD}
                    value={a.to}
                    onChange={(e) => setAuto(i, { to: e.target.value })}
                    data-testid={`wf-auto-to-${i}`}
                  >
                    <option value="">{t('wf.edit.choose')}</option>
                    {draft.states
                      .filter((s) => s.key)
                      .map((s) => (
                        <option key={s.key} value={s.key}>
                          {s.name || s.key}
                        </option>
                      ))}
                  </select>
                  <Err errors={errors} path={`automations[${i}].to`} />
                </label>
              </div>
              <div className="mt-1 flex justify-end">
                <button
                  type="button"
                  className="text-[12px] font-semibold text-ui-err underline"
                  onClick={() => delAuto(i)}
                  data-testid={`wf-auto-remove-${i}`}
                >
                  {t('wf.edit.removeAutomation')}
                </button>
              </div>
              <Err errors={errors} path={`automations[${i}]`} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
