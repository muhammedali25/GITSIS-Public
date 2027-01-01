import { useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { missingMeaningNames } from '../../components/baselines/baselineUtils.js'
import { Badge, Button } from '../../components/ui/index.js'
import { clearanceDisplay } from '../../utils/clearance.js'
import { formatDateTime } from '../../utils/format.js'
import { formatBytes } from '../../utils/formatBytes.js'
import OutcomeIcon from '../../components/ui/OutcomeIcon.jsx'
import useOutcomeSignal from '../../components/ui/useOutcomeSignal.js'

export { formatBytes }

export const cell = 'border-b border-ui-line px-3 py-2 text-left align-top'

export function useAuditText() {
  const { lang, t } = useLang()
  return { lang, t, text: (key, vars) => t(`auditPackage.${key}`, vars) }
}

export function formatPackageDate(value, lang) {
  if (!value) return '—'
  void lang // ortak biçim arayüz dilini kendisi okur
  return formatDateTime(value)
}

export function knownText(text, key, fallback) {
  const translated = text(key)
  return translated === `auditPackage.${key}` ? fallback : translated
}

export function auditError(text, error) {
  return knownText(text, `error.${error?.code || 'generic'}`, text('error.generic'))
}

export function AuditError({ error }) {
  const { text } = useAuditText()
  if (!error) return null
  return (
    <p className="text-sm text-ui-err" role="alert">
      {auditError(text, error)}
    </p>
  )
}

export function AuditReadState({ resource }) {
  const { text } = useAuditText()
  return (
    <>
      {resource.loading && (
        <p className="text-sm text-ui-text-3" role="status">
          {text('loading')}
        </p>
      )}
      {resource.error && (
        <div className="flex flex-wrap items-center gap-2">
          <AuditError error={resource.error} />
          <Button size="sm" onClick={resource.reload}>
            {text('refresh')}
          </Button>
        </div>
      )}
    </>
  )
}

export function Qualification({ value }) {
  const { text, lang } = useAuditText()
  return (
    <aside className="rounded-md border border-ui-line bg-ui-surface-2 p-3 text-sm text-ui-text-2">
      {(lang === 'tr' && value) || text('qualification')}
    </aside>
  )
}

export function Classification({ level }) {
  const { t } = useAuditText()
  return level ? <Badge>{clearanceDisplay(level, t)}</Badge> : '—'
}

export function Basis({ value }) {
  const { text } = useAuditText()
  if (!value) return '—'
  return (
    <Badge tone={value === 'live' ? 'info' : 'neutral'}>
      {knownText(text, `basis.${value}`, value)}
    </Badge>
  )
}

export function WarningList({ warnings = [] }) {
  const { text } = useAuditText()
  if (!warnings.length) return null
  return (
    <section className="rounded-md border border-ui-line p-3">
      <h3 className="font-semibold">{text('warnings')}</h3>
      <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
        {warnings.map((warning, index) => (
          <li
            key={`${warning.code}:${index}`}
            className={warning.blocking ? 'text-ui-err' : 'text-ui-text-2'}
          >
            {knownText(text, `warning.${warning.code}`, text('error.generic'))}
          </li>
        ))}
      </ul>
    </section>
  )
}

export function BaselineCards({ baselines = [] }) {
  const { text, t, lang } = useAuditText()
  if (!baselines.length) return null
  return (
    <section>
      <h3 className="font-semibold">{text('baselines')}</h3>
      <ul className="mt-2 grid gap-2 md:grid-cols-2">
        {baselines.map((baseline) => (
          <li key={baseline.id} className="min-w-0 space-y-1 rounded-md border border-ui-line p-3">
            <div className="flex flex-wrap items-center gap-2 break-words font-medium">
              {[baseline.documentCode, baseline.name, baseline.versionLabel]
                .filter(Boolean)
                .join(' · ')}
              <Classification level={baseline.clearanceLevel} />
            </div>
            {baseline.integrity && (
              <Badge tone={baseline.integrity.ok ? 'ok' : 'err'}>
                {text(baseline.integrity.ok ? 'integrity.ok' : 'integrity.failed')}
              </Badge>
            )}
            {baseline.signature?.status && (
              <p className="text-sm text-ui-text-2">
                {t(`bl.sig.status.${baseline.signature.status}`)}
              </p>
            )}
            {baseline.signature?.missingMeanings?.length > 0 && (
              <p className="text-sm text-ui-text-2">
                {text('signatureMissing', {
                  meanings: missingMeaningNames(
                    baseline.signature,
                    lang,
                    baseline.signatories,
                  ).join(', '),
                })}
              </p>
            )}
            <p className="break-words text-sm text-ui-text-2">
              {baseline.previousBaseline?.hidden
                ? text('previous.hidden')
                : baseline.previousBaseline
                  ? `${text('previous')} · ${baseline.previousBaseline.name || baseline.previousBaseline.versionLabel}`
                  : text('previous.none')}
            </p>
            {baseline.redline && <Badge>{text('redlineIncluded')}</Badge>}
          </li>
        ))}
      </ul>
    </section>
  )
}

export function FileTable({ files = [] }) {
  const { text, lang } = useAuditText()
  const [copy, setCopy] = useState(null)
  const [copied, fireCopied] = useOutcomeSignal()
  if (!files.length) return null

  async function copyHash(file) {
    try {
      await navigator.clipboard.writeText(file.sha256)
      setCopy({ path: file.path, ok: true })
      fireCopied()
    } catch {
      setCopy({ path: file.path, ok: false })
    }
  }

  return (
    <div className="overflow-x-auto rounded-md border border-ui-line">
      <table className="w-full text-sm">
        <caption className="sr-only">{text('manifest')}</caption>
        <thead className="bg-ui-surface-2">
          <tr>
            <th className={cell}>{text('path')}</th>
            <th className={cell}>{text('basis')}</th>
            <th className={cell}>{text('size')}</th>
            <th className={cell}>{text('hash')}</th>
          </tr>
        </thead>
        <tbody>
          {files.map((file, index) => (
            <tr key={`${file.path}:${index}`}>
              <td className={`${cell} max-w-96 break-all font-mono text-xs`}>{file.path}</td>
              <td className={cell}>
                <Basis value={file.basis} />
              </td>
              <td className={`${cell} whitespace-nowrap`}>{formatBytes(file.size, lang)}</td>
              <td className={`${cell} min-w-32`}>
                <code className="block max-w-64 break-all text-xs">{file.sha256 || '—'}</code>
                {file.sha256 && (
                  <Button size="sm" variant="ghost" onClick={() => copyHash(file)}>
                    <OutcomeIcon
                      an="kopya"
                      signal={copy?.path === file.path ? copied : null}
                      size={14}
                    />
                    {text('copy')}
                  </Button>
                )}
                {copy?.path === file.path && (
                  <span role="status" className="block text-xs">
                    {text(copy.ok ? 'copied' : 'copyFailed')}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
