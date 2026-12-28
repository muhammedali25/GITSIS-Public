// ============================================================================
//  StepsEditor.jsx  —  Test adimlari editoru: sirali (eylem, beklenen sonuc)
//  satirlari; ekle / sil / yukari-asagi tasi. TAD alanları zengin metin destekler.
//  `rows` = stepsToForm ciktisi ({ key, action, expected }).
// ============================================================================
import Mark from '../common/Mark.jsx'
import StepRequirements from '../spec/StepRequirements.jsx'
import { useContext, useMemo, useState } from 'react'
import { TadTextEditor } from '../spec/TadText.jsx'
import { isTadRich, tadPlain } from '../spec/tadText.js'
import { StepLinks } from '../spec/tadSteps.js'
import ContextActions, { actionTarget } from '../ui/ContextActions.jsx'
import { useLiveQuality } from '../quality/useLiveQuality.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { IconPlus, IconTrash } from '../common/Icons.jsx'
import { MAX_STEPS, MAX_STEP_TEXT, moveRow } from '../../utils/testVerification.js'

let seq = 0
export const newStepRow = () => ({ key: `n${(seq += 1)}`, action: '', expected: '' })

export default function StepsEditor({
  rows,
  onChange,
  projectId,
  entityId,
  rich = false,
  itemClearance,
  onUploadDelta,
}) {
  const { t, lang } = useLang()
  const stepLinks = useContext(StepLinks)
  const qualityRows = useMemo(
    () => rows.map((r) => ({ ...r, action: tadPlain(r.action), expected: tadPlain(r.expected) })),
    [rows],
  )
  const live = useLiveQuality({
    projectId,
    html: '',
    entityType: 'testcase',
    entityId,
    steps: qualityRows,
    language: lang === 'en' ? 'en' : 'tr',
    enabled: Boolean(projectId && rows.length),
  })
  const setField = (i, field, value) =>
    onChange(rows.map((r, idx) => (idx === i ? { ...r, [field]: value } : r)))
  const en = lang === 'en'
  const [removed, setRemoved] = useState(null)
  const remove = (i) => {
    setRemoved({ row: rows[i], index: i, projectId, entityId })
    onChange(rows.filter((_, idx) => idx !== i))
  }
  const atLimit = rows.length >= MAX_STEPS
  const insert = (index, row = newStepRow()) => {
    if (!atLimit) onChange([...rows.slice(0, index), row, ...rows.slice(index)])
  }

  return (
    <div data-testid="steps-editor" className="space-y-2">
      {removed &&
        removed.projectId === projectId &&
        removed.entityId === entityId &&
        !rows.some((step) => step.key === removed.row.key) && (
          <button
            type="button"
            className="btn-secondary text-xs"
            disabled={atLimit}
            onClick={() => {
              insert(removed.index, removed.row)
              setRemoved(null)
            }}
          >
            {en ? 'Restore removed step' : 'Kaldırılan adımı geri al'}
          </button>
        )}
      {rows.length === 0 && (
        <p className="rounded-lg border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
          {t('tv.step.empty')}
        </p>
      )}
      {rows.map((r, i) => (
        <div
          key={r.key}
          {...actionTarget}
          data-testid="step-row"
          className="rounded-lg border border-slate-200 p-2 dark:border-slate-700"
          style={
            stepLinks ? { containerType: 'inline-size', containerName: 'tad-step' } : undefined
          }
        >
          <div className="mb-1.5 flex flex-wrap items-start gap-2 justify-between">
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
              {t('tv.step.n', { n: i + 1 })}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onChange(moveRow(rows, i, -1))}
                disabled={i === 0}
                aria-label={t('tv.step.up', { n: i + 1 })}
                data-testid={`step-up-${i}`}
                className="btn-ghost !px-2 !py-1 text-xs disabled:opacity-30"
              >
                <Mark>↑</Mark>
              </button>
              <button
                type="button"
                onClick={() => onChange(moveRow(rows, i, 1))}
                disabled={i === rows.length - 1}
                aria-label={t('tv.step.down', { n: i + 1 })}
                data-testid={`step-down-${i}`}
                className="btn-ghost !px-2 !py-1 text-xs disabled:opacity-30"
              >
                <Mark>↓</Mark>
              </button>
              <button
                type="button"
                onClick={() => remove(i)}
                aria-label={t('tv.step.remove', { n: i + 1 })}
                data-testid={`step-remove-${i}`}
                className="btn-ghost !px-2 !py-1 text-rose-500"
              >
                <IconTrash size={14} />
              </button>
              <ContextActions
                label={t('tv.step.n', { n: i + 1 })}
                items={[
                  {
                    key: 'above',
                    label: en ? 'Insert step above' : 'Üstüne adım ekle',
                    disabled: atLimit,
                    onSelect: () => insert(i),
                  },
                  {
                    key: 'below',
                    label: en ? 'Insert step below' : 'Altına adım ekle',
                    disabled: atLimit,
                    onSelect: () => insert(i + 1),
                  },
                  {
                    key: 'up',
                    label: en ? 'Move up' : 'Yukarı taşı',
                    disabled: i === 0,
                    onSelect: () => onChange(moveRow(rows, i, -1)),
                  },
                  {
                    key: 'down',
                    label: en ? 'Move down' : 'Aşağı taşı',
                    disabled: i === rows.length - 1,
                    onSelect: () => onChange(moveRow(rows, i, 1)),
                  },
                  {
                    key: 'copy',
                    label: en ? 'Duplicate step' : 'Adımı çoğalt',
                    disabled: atLimit,
                    onSelect: () => insert(i + 1, { ...r, key: newStepRow().key }),
                  },
                  {
                    key: 'remove',
                    label: en ? 'Remove step' : 'Adımı kaldır',
                    danger: true,
                    separatorBefore: true,
                    onSelect: () => remove(i),
                  },
                ]}
              />
            </div>
          </div>
          <div
            className={
              stepLinks
                ? 'tad-step-fields grid gap-2'
                : 'grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,18rem),1fr))]'
            }
          >
            {['action', 'expected'].map((field) => {
              const name = t('tv.step.' + field)
              const label = name + ' ' + (i + 1)
              const testId = 'step-' + field + '-' + i
              return rich || isTadRich(r[field]) ? (
                <div key={field} className="min-w-0">
                  <span className="mb-1 block text-xs font-semibold text-ui-text-2">{name}</span>
                  <TadTextEditor
                    testId={testId}
                    label={label}
                    value={r[field]}
                    itemClearance={itemClearance}
                    onUploadDelta={onUploadDelta}
                    limit={MAX_STEP_TEXT}
                    onChange={(value) => setField(i, field, value)}
                  />
                </div>
              ) : (
                <textarea
                  key={field}
                  className="input !h-auto !min-h-24 [field-sizing:content] resize-y !leading-relaxed"
                  value={r[field]}
                  maxLength={MAX_STEP_TEXT}
                  onChange={(e) => setField(i, field, e.target.value)}
                  placeholder={name}
                  aria-label={label}
                  data-testid={testId}
                />
              )
            })}
            {stepLinks && (
              <StepRequirements
                step={r}
                number={i + 1}
                en={en}
                update={(value) => setField(i, 'tad_steprefs', value)}
              />
            )}
          </div>
          {live.findings
            .filter((f) => !f.waived && f.data?.step === i + 1)
            .map((f) => (
              <p
                key={f.spanKey}
                className="mt-1.5 text-xs leading-relaxed text-ui-warn"
                data-testid={'step-hint-' + i}
                role="status"
              >
                <strong>{t('qa.rule.' + f.ruleId)}</strong> · {f.suggestion}
              </p>
            ))}
        </div>
      ))}
      {live.error && (
        <p role="status" className="text-xs text-ui-text-2">
          {t('qa.step.unavailable')}
        </p>
      )}
      <button
        type="button"
        onClick={() => onChange([...rows, newStepRow()])}
        disabled={atLimit}
        data-testid="step-add"
        className="btn-secondary !py-1.5 text-xs disabled:opacity-50"
      >
        <IconPlus size={14} /> {t('tv.step.add')}
      </button>
    </div>
  )
}
