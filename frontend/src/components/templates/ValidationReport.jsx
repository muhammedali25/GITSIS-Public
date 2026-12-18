// ============================================================================
//  ValidationReport.jsx — Word şablonu doğrulama raporu (13 §1.1 TemplateReport): hatalar (neden
//  ile), uyarılar, bulunan / bilinmeyen yer tutucular, stiller, numaralandırma, sayfa düzeni.
//  Sonuç canlı bölge (role=status) içindedir; tablolar başlıklıdır.
// ============================================================================
import { Badge } from '../ui/index.js'
import { useLang } from '../../context/LanguageContext.jsx'
import {
  PLACEHOLDER_ROWS,
  TEMPLATE_WARNING_CODES,
  TPL_ERROR_CODES,
  pageSetupLine,
  reportSummary,
} from '../../utils/templateUtils.js'

const KNOWN = new Set(PLACEHOLDER_ROWS.flatMap(([n, a]) => [n, a]))

function Issue({ item, kind, t }) {
  const known =
    kind === 'error'
      ? TPL_ERROR_CODES.includes(item.code)
      : TEMPLATE_WARNING_CODES.includes(item.code)
  const title = known ? t(`tpl.${kind === 'error' ? 'err' : 'warn'}.${item.code}`) : item.code
  return (
    <li
      data-testid={`report-${kind}`}
      data-code={item.code}
      className={`rounded-md border px-3 py-2 text-[13px] ${
        kind === 'error'
          ? 'border-ui-err/40 bg-ui-err-bg text-ui-text'
          : 'border-ui-warn/40 bg-ui-warn-bg text-ui-text'
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={kind === 'error' ? 'err' : 'warn'}>{item.code}</Badge>
        <span className="font-semibold">{title}</span>
        {item.part && <span className="font-mono text-[11px] text-ui-text-3">{item.part}</span>}
      </div>
      {item.message && (
        <p className="mt-1 text-[12px] text-ui-text-2" data-testid="report-reason">
          {item.message}
        </p>
      )}
    </li>
  )
}

function Section({ title, children, testId }) {
  return (
    <section data-testid={testId} className="rounded-lg border border-ui-line bg-ui-surface p-3">
      <h4 className="mb-1.5 text-[12px] font-bold uppercase tracking-wide text-ui-text-3">
        {title}
      </h4>
      {children}
    </section>
  )
}

export default function ValidationReport({ report, title }) {
  const { t } = useLang()
  if (!report) return null
  const s = reportSummary(report)
  const ph = report.placeholders || []
  const unknown = report.unknownPlaceholders || []
  const mapped = Object.entries(report.styles?.mapped || {})
  const missing = report.styles?.missing || []
  const parts = report.parts || {}
  return (
    <div data-testid="validation-report" className="space-y-3">
      <div role="status" aria-live="polite" className="flex flex-wrap items-center gap-2">
        <h3 className="text-[13px] font-bold text-ui-text">{title || t('tpl.report.title')}</h3>
        {report.fileName && !title && (
          <span className="font-mono text-[12px] text-ui-text-3">{report.fileName}</span>
        )}
        <Badge tone={s.ok ? 'ok' : 'err'} data-testid="report-verdict">
          {s.ok ? t('tpl.report.ok') : t('tpl.report.failed')}
        </Badge>
        {report.isTemplateFile && <Badge tone="info">{t('tpl.report.dotx')}</Badge>}
        <span className="text-[12px] text-ui-text-3" data-testid="report-counts">
          {t('tpl.report.counts', { e: s.errors, w: s.warnings, f: s.found, u: s.unknown })}
        </span>
      </div>

      {s.errors > 0 && (
        <ul className="space-y-1.5" aria-label={t('tpl.report.errors')}>
          {report.errors.map((e, i) => (
            <Issue key={`${e.code}-${i}`} item={e} kind="error" t={t} />
          ))}
        </ul>
      )}
      {s.warnings > 0 && (
        <ul className="space-y-1.5" aria-label={t('tpl.report.warnings')}>
          {report.warnings.map((w, i) => (
            <Issue key={`${w.code}-${i}`} item={w} kind="warning" t={t} />
          ))}
        </ul>
      )}
      {!report.hasContentPlaceholder && s.errors === 0 && (
        <p
          className="rounded-md bg-ui-info-bg px-3 py-1.5 text-[12px] text-ui-info"
          data-testid="report-no-content"
        >
          {t('tpl.report.noContent', { ph: '{{icerik}}' })}
        </p>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        <Section title={t('tpl.report.placeholders')} testId="report-placeholders">
          {ph.length === 0 ? (
            <p className="text-[12px] text-ui-text-3">{t('tpl.report.noPlaceholders')}</p>
          ) : (
            <div className="max-h-56 overflow-auto">
              <table className="w-full text-left text-[12px]">
                <caption className="sr-only">{t('tpl.report.placeholders')}</caption>
                <thead className="text-[11px] text-ui-text-3">
                  <tr>
                    <th scope="col" className="py-0.5 pr-2">
                      {t('tpl.report.col.name')}
                    </th>
                    <th scope="col" className="px-1">
                      {t('tpl.report.col.kind')}
                    </th>
                    <th scope="col" className="px-1">
                      {t('tpl.report.col.where')}
                    </th>
                    <th scope="col" className="px-1 text-right">
                      {t('tpl.report.col.count')}
                    </th>
                    <th scope="col" className="pl-1">
                      {t('tpl.report.col.state')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {ph.map((p, i) => (
                    <tr
                      key={`${p.name}-${p.part}-${i}`}
                      data-testid="report-ph-row"
                      data-known={p.known ? 'yes' : 'no'}
                      className="border-t border-ui-line"
                    >
                      <td className="py-0.5 pr-2 font-mono text-ui-text">{`{{${p.name}}}`}</td>
                      <td className="px-1 text-ui-text-2">
                        {t(`tpl.kind.${p.kind || 'unknown'}`)}
                      </td>
                      <td className="px-1 text-ui-text-2">{t(`tpl.where.${p.where || 'body'}`)}</td>
                      <td className="px-1 text-right tabular-nums">{p.count ?? 1}</td>
                      <td className="pl-1">
                        {p.known || KNOWN.has(p.name) ? (
                          <Badge tone="ok">{t('tpl.report.known')}</Badge>
                        ) : (
                          <Badge tone="warn">{t('tpl.report.unknown')}</Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {unknown.length > 0 && (
            <p className="mt-2 text-[12px] text-ui-text-2" data-testid="report-unknown">
              <span className="font-semibold">{t('tpl.report.unknownList')}: </span>
              {unknown.map((u) => (
                <code
                  key={u}
                  className="mr-1 rounded bg-ui-warn-bg px-1 font-mono text-ui-warn"
                >{`{{${u}}}`}</code>
              ))}
            </p>
          )}
        </Section>

        <div className="space-y-3">
          <Section title={t('tpl.report.styles')} testId="report-styles">
            <p className="text-[12px] text-ui-text-2">
              <span className="font-semibold">{t('tpl.report.stylesMapped')}: </span>
              {mapped.length ? (
                mapped.map(([k]) => (
                  <span
                    key={k}
                    className="mr-1 inline-block rounded bg-ui-surface-3 px-1 font-mono text-[11px]"
                  >
                    {k}
                  </span>
                ))
              ) : (
                <span className="text-ui-text-3">—</span>
              )}
            </p>
            <p className="mt-1 text-[12px] text-ui-text-2" data-testid="report-missing-styles">
              <span className="font-semibold">{t('tpl.report.stylesMissing')}: </span>
              {missing.length ? (
                missing.map((k) => (
                  <span
                    key={k}
                    className="mr-1 inline-block rounded bg-ui-warn-bg px-1 font-mono text-[11px] text-ui-warn"
                  >
                    {k}
                  </span>
                ))
              ) : (
                <span className="text-ui-text-3">{t('tpl.report.none')}</span>
              )}
            </p>
            {missing.length > 0 && (
              <p className="mt-1 text-[11px] text-ui-text-3">{t('tpl.report.stylesMissingHint')}</p>
            )}
          </Section>
          <Section title={t('tpl.report.structure')} testId="report-structure">
            <dl className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[12px]">
              <dt className="text-ui-text-3">{t('tpl.report.numbering')}</dt>
              <dd data-testid="report-numbering">
                {report.numbering?.present
                  ? report.numbering.headingAutoNumber
                    ? t('tpl.report.numberingAuto')
                    : t('tpl.report.numberingPresent')
                  : t('tpl.report.numberingNone')}
              </dd>
              <dt className="text-ui-text-3">{t('tpl.report.page')}</dt>
              <dd data-testid="report-page">{pageSetupLine(report.pageSetup, t) || '—'}</dd>
              <dt className="text-ui-text-3">{t('tpl.report.parts')}</dt>
              <dd data-testid="report-parts">
                {t('tpl.report.partsLine', {
                  h: parts.headers ?? 0,
                  f: parts.footers ?? 0,
                  i: parts.images ?? 0,
                  s: parts.sections ?? 0,
                })}
              </dd>
            </dl>
          </Section>
        </div>
      </div>
    </div>
  )
}
