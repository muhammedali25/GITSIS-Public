// ============================================================================
//  StepsEditor.jsx  —  Test adimlari editoru: sirali (eylem, beklenen sonuc)
//  satirlari; ekle / sil / yukari-asagi tasi. Duz metin (HTML degil).
//  `rows` = stepsToForm ciktisi ({ key, action, expected }).
// ============================================================================
import { useLiveQuality } from '../quality/useLiveQuality.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { IconPlus, IconTrash } from '../common/Icons.jsx'
import { MAX_STEPS, MAX_STEP_TEXT, moveRow } from '../../utils/testVerification.js'

let seq = 0
export const newStepRow = () => ({ key: `n${(seq += 1)}`, action: '', expected: '' })

export default function StepsEditor({ rows, onChange, projectId, entityId }) {
  const { t, lang } = useLang()
  const live = useLiveQuality({ projectId, html:'', entityType:'testcase', entityId, steps:rows, language:lang === 'en' ? 'en' : 'tr', enabled: Boolean(projectId && rows.length) })
  const setField = (i, field, value) =>
    onChange(rows.map((r, idx) => (idx === i ? { ...r, [field]: value } : r)))
  const remove = (i) => onChange(rows.filter((_, idx) => idx !== i))
  const atLimit = rows.length >= MAX_STEPS

  return (
    <div data-testid="steps-editor" className="space-y-2">
      {rows.length === 0 && (
        <p className="rounded-lg border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
          {t('tv.step.empty')}
        </p>
      )}
      {rows.map((r, i) => (
        <div
          key={r.key}
          data-testid="step-row"
          className="rounded-lg border border-slate-200 p-2 dark:border-slate-700"
        >
          <div className="mb-1.5 flex items-center justify-between">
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
                ↑
              </button>
              <button
                type="button"
                onClick={() => onChange(moveRow(rows, i, 1))}
                disabled={i === rows.length - 1}
                aria-label={t('tv.step.down', { n: i + 1 })}
                data-testid={`step-down-${i}`}
                className="btn-ghost !px-2 !py-1 text-xs disabled:opacity-30"
              >
                ↓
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
            </div>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <textarea
              className="input min-h-[60px] resize-y"
              value={r.action}
              maxLength={MAX_STEP_TEXT}
              onChange={(e) => setField(i, 'action', e.target.value)}
              placeholder={t('tv.step.action')}
              aria-label={`${t('tv.step.action')} ${i + 1}`}
              data-testid={`step-action-${i}`}
            />
            <textarea
              className="input min-h-[60px] resize-y"
              value={r.expected}
              maxLength={MAX_STEP_TEXT}
              onChange={(e) => setField(i, 'expected', e.target.value)}
              placeholder={t('tv.step.expected')}
              aria-label={`${t('tv.step.expected')} ${i + 1}`}
              data-testid={`step-expected-${i}`}
            />
          </div>
          {live.findings.filter(f => !f.waived && f.data?.step === i + 1).map(f => (
            <p key={f.spanKey} className="mt-1.5 text-xs leading-relaxed text-ui-warn" data-testid={'step-hint-' + i} role="status">
              <strong>{t('qa.rule.' + f.ruleId)}</strong> · {f.suggestion}
            </p>
          ))}
        </div>
      ))}
      {live.error && <p role="status" className="text-xs text-ui-text-2">{t('qa.step.unavailable')}</p>}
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
