// ============================================================================
//  TestDefinition.jsx  —  Test tanimi (salt okunur): dogrulama yontemi,
//  on kosullar ve adim tablosu. TUM metinler DUZ METIN olarak cizilir
//  (dangerouslySetInnerHTML yok); satir sonlari whitespace-pre-wrap ile korunur.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'

const LABEL = 'text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400'

export default function TestDefinition({ row }) {
  const { t } = useLang()
  const steps = Array.isArray(row?.steps) ? row.steps : []
  const method = row?.verificationMethod || 'Test'
  return (
    <div className="mb-4 space-y-3" data-testid="test-definition">
      <div className="flex flex-wrap items-center gap-2">
        <span className={LABEL}>{t('tv.method')}</span>
        <span
          data-testid="test-method"
          className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-700 dark:text-slate-200"
        >
          {t(`tv.method.${method}`)}
        </span>
      </div>
      {row?.preconditions ? (
        <div>
          <div className={`mb-1 ${LABEL}`}>{t('tv.preconditions')}</div>
          <p
            data-testid="test-preconditions"
            className="whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200"
          >
            {row.preconditions}
          </p>
        </div>
      ) : null}
      <div>
        <div className={`mb-1 ${LABEL}`}>{t('tv.steps')}</div>
        {steps.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">{t('tv.step.none')}</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
            <table className="w-full text-sm" data-testid="test-steps-table">
              <thead>
                <tr className="bg-slate-50 text-left text-xs font-semibold text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
                  <th className="w-10 px-3 py-2">#</th>
                  <th className="px-3 py-2">{t('tv.step.action')}</th>
                  <th className="px-3 py-2">{t('tv.step.expected')}</th>
                </tr>
              </thead>
              <tbody>
                {steps.map((s, i) => (
                  <tr key={i} className="border-t border-slate-200 align-top dark:border-slate-700">
                    <td className="px-3 py-2 font-mono text-xs text-slate-500">{i + 1}</td>
                    <td className="whitespace-pre-wrap px-3 py-2 text-slate-700 dark:text-slate-200">
                      {s.action}
                    </td>
                    <td className="whitespace-pre-wrap px-3 py-2 text-slate-700 dark:text-slate-200">
                      {s.expected}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
