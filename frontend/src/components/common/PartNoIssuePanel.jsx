// ============================================================================
//  PartNoIssuePanel.jsx — Parça No tutarlılık bulgularının düz listesi (Proje ayarları ›
//  Tutarlılık, PartNoCheckCard). Eski Bileşenler sayfasından taşındı.
// ============================================================================
export default function PartNoIssuePanel({ check, t }) {
  const tone = (severity) =>
    severity === 'error'
      ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
      : severity === 'warn'
        ? 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
  return (
    <div data-testid="partno-panel" className="card max-h-64 overflow-auto p-0">
      <table className="w-full text-left text-xs">
        <thead className="sticky top-0 bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500 dark:bg-slate-800 dark:text-slate-400">
          <tr>
            <th className="px-3 py-2 font-bold">{t('partno.issue.severity')}</th>
            <th className="px-3 py-2 font-bold">{t('partno.issue.code')}</th>
            <th className="px-3 py-2 font-bold">{t('partno.column')}</th>
            <th className="px-3 py-2 font-bold">{t('partno.issue.message')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {check.issues.map((issue, i) => (
            <tr key={`${issue.code}-${issue.requirementId}-${i}`}>
              <td className="px-3 py-1.5">
                <span
                  className={
                    'rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ' + tone(issue.severity)
                  }
                >
                  {t(`partno.severity.${issue.severity}`)}
                </span>
              </td>
              <td className="px-3 py-1.5 text-slate-600 dark:text-slate-400">
                {t(`partno.code.${issue.code}`)}
              </td>
              <td className="px-3 py-1.5 font-mono text-slate-700 dark:text-slate-300">
                {issue.partNo || t('partno.none')}
              </td>
              <td className="px-3 py-1.5 text-slate-700 dark:text-slate-300">{issue.message}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
