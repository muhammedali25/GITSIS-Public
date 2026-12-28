// ============================================================================
//  MappingEditor.jsx — OpenProject bağlama eşlemesi (18 §4 `mapping`): gereksinim tipi → iş paketi tipi,
//  varsayılan / kusur tipi, önem → öncelik, dış durum → kusur durum önerisi, içerik değişince yoruma düşme,
//  çekme aralığı. Gereksinim tipi adları veri modelinden gelir (sabit liste yok). "Bağlamayı sına" sonucundaki
//  dış tip ve durum listelerinden seçilir; sına yapılmadıysa kimlik elle yazılır. Öncelik kimlikleri sına
//  yanıtındaki seçeneklerden seçilir; sınama öncesi elle kimlik girişi de korunur.
// ============================================================================
import Mark from '../../../components/common/Mark.jsx'
import { useLang } from '../../../context/LanguageContext.jsx'
import useDataModel from '../../../hooks/useDataModel.js'
import { Button, Field, Input, Select } from '../../../components/ui/index.js'
import { DEFECT_STATUSES } from '../../../services/verificationService.js'
import { SEVERITIES } from '../../../services/integrationService.js'
import { typeLabel } from '../../../utils/valueLabels.js'

function ExternalPick({ value, onChange, options, label, testId, disabled }) {
  const { t } = useLang()
  if (options?.length)
    return (
      <Select
        aria-label={label}
        value={value || ''}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        data-testid={testId}
      >
        <option value="">{t('int.map.none')}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name} (#{o.id})
          </option>
        ))}
        {value && !options.some((o) => o.id === value) && <option value={value}>#{value}</option>}
      </Select>
    )
  return (
    <Input
      aria-label={label}
      value={value || ''}
      disabled={disabled}
      placeholder={t('int.map.idPlaceholder')}
      onChange={(e) => onChange(e.target.value)}
      data-testid={testId}
    />
  )
}

export default function MappingEditor({
  draft,
  onChange,
  remote,
  readOnly = false,
  problem = null,
}) {
  const { t, lang } = useLang()
  const { model } = useDataModel()
  const types = model.reqTypes()
  const labelOf = (k) => model.customLabelOf?.(k, lang) || typeLabel(k, t) || k
  const set = (patch) => onChange({ ...draft, ...patch })
  const remoteTypes = remote?.types || []
  const statuses = remote?.statuses || []
  const rows = draft.statusSuggestions
  const setRow = (i, patch) =>
    set({ statusSuggestions: rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) })
  const bad = (k) => (problem === k ? t('int.map.invalid') : null)

  return (
    <div className="space-y-4" data-testid="mapping-editor">
      <fieldset className="rounded-lg border border-ui-line p-3">
        <legend className="px-1 text-xs font-bold text-ui-text-2">{t('int.map.types')}</legend>
        <p className="mb-2 text-[12px] text-ui-text-3">
          {remote ? t('int.map.typesHint') : t('int.map.typesHintNoTest')}
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {types.map((k) => (
            <div key={k} className="flex items-center gap-2">
              <span className="w-40 shrink-0 truncate text-[13px] font-semibold" title={labelOf(k)}>
                {labelOf(k)}
              </span>
              <ExternalPick
                value={draft.requirementTypes[k]}
                options={remoteTypes}
                disabled={readOnly}
                label={t('int.map.typeFor', { type: labelOf(k) })}
                testId={`map-type-${k}`}
                onChange={(v) => set({ requirementTypes: { ...draft.requirementTypes, [k]: v } })}
              />
            </div>
          ))}
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label={t('int.map.defaultType')} error={bad('defaultTypeId')}>
            <ExternalPick
              value={draft.defaultTypeId}
              options={remoteTypes}
              disabled={readOnly}
              label={t('int.map.defaultType')}
              testId="map-defaultType"
              onChange={(v) => set({ defaultTypeId: v })}
            />
          </Field>
          <Field label={t('int.map.defectType')} error={bad('defectTypeId')}>
            <ExternalPick
              value={draft.defectTypeId}
              options={remoteTypes}
              disabled={readOnly}
              label={t('int.map.defectType')}
              testId="map-defectType"
              onChange={(v) => set({ defectTypeId: v })}
            />
          </Field>
        </div>
      </fieldset>

      <fieldset className="rounded-lg border border-ui-line p-3">
        <legend className="px-1 text-xs font-bold text-ui-text-2">{t('int.map.priority')}</legend>
        <p className="mb-2 text-[12px] text-ui-text-3">{t('int.k2.priorityHint')}</p>
        <div className="grid gap-2 sm:grid-cols-4">
          {SEVERITIES.map((s) => (
            <Field key={s} label={t(`s10.def.sev.${s}`)} error={bad(`severity:${s}`)}>
              <ExternalPick
                value={draft.severityPriority[s] || ''}
                options={remote?.priorities || []}
                disabled={readOnly}
                label={t(`s10.def.sev.${s}`)}
                onChange={(value) =>
                  set({ severityPriority: { ...draft.severityPriority, [s]: value } })
                }
                testId={`map-sev-${s}`}
              />
            </Field>
          ))}
        </div>
      </fieldset>

      <fieldset className="rounded-lg border border-ui-line p-3">
        <legend className="px-1 text-xs font-bold text-ui-text-2">{t('int.map.statuses')}</legend>
        <p className="mb-2 text-[12px] text-ui-text-3">{t('int.map.statusesHint')}</p>
        <ul className="space-y-1.5">
          {rows.map((r, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2" data-testid="map-status-row">
              {statuses.length ? (
                <Select
                  aria-label={t('int.map.extStatus')}
                  value={r.name}
                  disabled={readOnly}
                  className="!w-56"
                  onChange={(e) => setRow(i, { name: e.target.value })}
                  data-testid={`map-status-name-${i}`}
                >
                  <option value="">{t('int.map.none')}</option>
                  {statuses.map((s) => (
                    <option key={s.id} value={s.name}>
                      {s.name}
                      {s.isClosed ? ` · ${t('int.map.closed')}` : ''}
                    </option>
                  ))}
                  {r.name && !statuses.some((s) => s.name === r.name) && (
                    <option value={r.name}>{r.name}</option>
                  )}
                </Select>
              ) : (
                <Input
                  aria-label={t('int.map.extStatus')}
                  className="!w-56"
                  value={r.name}
                  disabled={readOnly}
                  placeholder={t('int.map.extStatus')}
                  onChange={(e) => setRow(i, { name: e.target.value })}
                  data-testid={`map-status-name-${i}`}
                />
              )}
              <span aria-hidden="true">→</span>
              <Select
                aria-label={t('int.map.defectStatus')}
                value={r.status}
                disabled={readOnly}
                className="!w-44"
                onChange={(e) => setRow(i, { status: e.target.value })}
                data-testid={`map-status-value-${i}`}
              >
                {DEFECT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {t(`s10.def.status.${s}`)}
                  </option>
                ))}
              </Select>
              {!readOnly && (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t('int.map.removeRow')}
                  onClick={() => set({ statusSuggestions: rows.filter((_, j) => j !== i) })}
                >
                  <Mark>✕</Mark>
                </Button>
              )}
            </li>
          ))}
        </ul>
        {bad('status:duplicate') && (
          <p role="alert" className="mt-1 text-xs font-medium text-ui-err">
            {t('int.map.statusDuplicate')}
          </p>
        )}
        {!readOnly && (
          <Button
            size="sm"
            className="mt-2"
            onClick={() => set({ statusSuggestions: [...rows, { name: '', status: 'resolved' }] })}
            data-testid="map-status-add"
          >
            {t('int.map.addStatus')}
          </Button>
        )}
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex items-start gap-2 text-[13px]">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 accent-brand-600"
            checked={draft.commentOnChange}
            disabled={readOnly}
            onChange={(e) => set({ commentOnChange: e.target.checked })}
            data-testid="map-comment"
          />
          <span>
            <span className="font-semibold">{t('int.map.comment')}</span>
            <span className="block text-[12px] text-ui-text-3">{t('int.map.commentHint')}</span>
          </span>
        </label>
        <Field
          label={t('int.map.interval')}
          help={t('int.map.intervalHint')}
          error={bad('pullIntervalMinutes')}
        >
          <Input
            type="number"
            min={1}
            max={1440}
            value={draft.pullIntervalMinutes}
            disabled={readOnly}
            onChange={(e) => set({ pullIntervalMinutes: e.target.value })}
            data-testid="map-interval"
          />
        </Field>
      </div>
    </div>
  )
}
