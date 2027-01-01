import { useCallback, useEffect, useState } from 'react'
import Modal from '../../components/common/Modal.jsx'
import { IconCopy } from '../../components/common/Icons.jsx'
import { Badge, Button, Tabs, tabPanelProps } from '../../components/ui/index.js'
import {
  downloadAuditPackage,
  getAuditPackage,
  verifyAuditPackage,
} from '../../services/auditPackageService.js'
import { saveBlob } from '../../utils/download.js'
import { useAuditAction, useAuditRead, packageIsRunning } from './auditPackageResources.js'
import {
  AuditError,
  AuditReadState,
  BaselineCards,
  Classification,
  FileTable,
  Qualification,
  WarningList,
  auditError,
  cell,
  formatBytes,
  formatPackageDate,
  knownText,
  useAuditText,
} from './AuditPackageParts.jsx'
import { PackageObjectives } from './AuditObjectives.jsx'
import { formatPercent } from '../../utils/percent.js'

const statusTone = { queued: 'neutral', generating: 'info', ready: 'ok', failed: 'err' }

function percentOf(progress) {
  return progress?.total > 0 ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : 0
}

export function PackageStatus({ pkg }) {
  const { text } = useAuditText()
  const suffix = pkg.status === 'generating' ? ` ${formatPercent(percentOf(pkg.progress))}` : ''
  return (
    <div className="space-y-1">
      <Badge tone={statusTone[pkg.status]}>
        {text(`status.${pkg.status}`)}
        {suffix}
      </Badge>
      {pkg.status === 'failed' && (
        <p className="text-xs text-ui-err">
          {auditError(text, { code: pkg.errorCode || 'GENERATION_FAILED' })}
        </p>
      )}
    </div>
  )
}

function ResultBadge({ passed }) {
  const { text } = useAuditText()
  return (
    <Badge tone={passed ? 'ok' : 'err'} glyph={passed ? '✓' : '✕'}>
      {text(passed ? 'check.ok' : 'check.failed')}
    </Badge>
  )
}

function Digest({ value, source, kind }) {
  const { t } = useAuditText()
  const [status, setStatus] = useState('')
  useEffect(() => {
    if (status !== 'copied') return
    const timer = setTimeout(() => setStatus(''), 2000)
    return () => clearTimeout(timer)
  }, [status])

  if (!value) return '—'

  async function copy() {
    if (status === 'pending') return
    setStatus('pending')
    try {
      await navigator.clipboard.writeText(value)
      setStatus('copied')
    } catch {
      setStatus('failed')
    }
  }

  return (
    <>
      <code className="select-all">{value}</code>{' '}
      <Button
        size="sm"
        variant="ghost"
        aria-label={t(kind === 'expected' ? 'ux262.d.copyExpected' : 'ux262.d.copyActual', {
          source,
        })}
        loading={status === 'pending'}
        actionIcon={<IconCopy size={15} />}
        actionState={{ copied: 'success', failed: 'error' }[status]}
        onClick={copy}
      >
        {t('ux262.d.copy')}
      </Button>
      {status === 'copied' && <span role="status">{t('ux262.d.copied')}</span>}
      {status === 'failed' && (
        <span role="alert" className="block break-normal text-ui-err">
          {t('ux262.d.copyFailed')}
        </span>
      )}
    </>
  )
}

function VerificationResult({ result }) {
  const { text, lang, t } = useAuditText()
  const [differencesOnly, setDifferencesOnly] = useState(false)
  const files = result.files ?? []
  const failed = files.filter((file) => !file.ok)
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2" aria-live="polite">
        <ResultBadge passed={result.ok} />
        <span className="text-xs text-ui-text-3">{formatPackageDate(result.checkedAt, lang)}</span>
      </div>
      {result.error && <AuditError error={{}} />}
      <dl className="space-y-2">
        {['package', 'chunks', 'manifest', 'recordManifest'].map((name) => {
          const check = result[name]
          if (!check) return null
          return (
            <div key={name} className="rounded-md border border-ui-line p-2">
              <dt className="font-medium">{text(`check.${name}`)}</dt>
              <dd className="mt-1">
                <ResultBadge passed={check.ok} />
              </dd>
              {['expected', 'actual'].map((kind) =>
                check[kind] == null ? null : (
                  <dd key={kind} className="break-all text-xs">
                    {text(kind)}{' '}
                    {name === 'chunks' ? (
                      <code>{check[kind]}</code>
                    ) : (
                      <Digest value={check[kind]} source={text(`check.${name}`)} kind={kind} />
                    )}
                  </dd>
                ),
              )}
            </div>
          )
        })}
      </dl>
      {files.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span>{t('ux262.d.failedFiles', { count: failed.length })}</span>
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={differencesOnly}
                disabled={!failed.length}
                onChange={(event) => setDifferencesOnly(event.target.checked)}
              />
              {t('ux262.d.differencesOnly')}
            </label>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">{text('manifest')}</caption>
              <thead>
                <tr>
                  <th className={cell}>{text('path')}</th>
                  <th className={cell}>{text('status')}</th>
                  <th className={cell}>{text('expected')}</th>
                  <th className={cell}>{text('actual')}</th>
                </tr>
              </thead>
              <tbody>
                {(differencesOnly ? failed : files).map((file) => (
                  <tr key={file.path}>
                    <td className={`${cell} max-w-64 break-all font-mono text-xs`}>{file.path}</td>
                    <td className={cell}>
                      <ResultBadge passed={file.ok} />
                    </td>
                    {['expected', 'actual'].map((kind) => (
                      <td key={kind} className={`${cell} max-w-40 break-all text-xs`}>
                        <Digest value={file[kind]} source={file.path} kind={kind} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {[
        ['missingFiles', result.missing],
        ['unexpectedFiles', result.unexpected],
        ['mismatched', result.recordManifest?.mismatched],
      ].map(
        ([key, files]) =>
          files?.length > 0 && (
            <div key={key}>
              <h3 className="font-medium">{text(key)}</h3>
              <ul className="list-disc break-all pl-5 text-sm">
                {files.map((file, index) => (
                  <li key={`${file}:${index}`}>{file}</li>
                ))}
              </ul>
            </div>
          ),
      )}
    </div>
  )
}

export function PackageActions({ projectId, pkg }) {
  if (pkg.status !== 'ready') return null
  return <ReadyActions key={JSON.stringify([projectId, pkg.id])} projectId={projectId} pkg={pkg} />
}

function ReadyActions({ projectId, pkg }) {
  const { text } = useAuditText()
  const verify = useAuditAction()
  const download = useAuditAction()
  const [verifyOpen, setVerifyOpen] = useState(false)
  const [result, setResult] = useState(null)

  function startVerify() {
    setResult(null)
    setVerifyOpen(true)
    verify.run(() => verifyAuditPackage(projectId, pkg.id), setResult)
  }

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          loading={download.busy}
          onClick={() =>
            download.run(
              () => downloadAuditPackage(projectId, pkg.id, `${pkg.code}.zip`),
              ({ blob, filename }) => saveBlob(blob, filename),
            )
          }
        >
          {text('download')}
        </Button>
        <Button size="sm" onClick={startVerify}>
          {text('verify')}
        </Button>
      </div>
      <AuditError error={download.error} />
      {verifyOpen && (
        <Modal
          open
          onClose={() => setVerifyOpen(false)}
          title={text('verifyTitle')}
          subtitle={pkg.code}
          maxWidth="max-w-4xl"
        >
          {verify.busy && <p role="status">{text('loading')}</p>}
          <AuditError error={verify.error} />
          {verify.error && <Button onClick={startVerify}>{text('refresh')}</Button>}
          {result && <VerificationResult result={result} />}
        </Modal>
      )}
    </>
  )
}

function PackageProgress({ pkg }) {
  const { text, lang } = useAuditText()
  const progress = pkg.progress || {}
  const step = knownText(text, `progress.${progress.step}`, text('status.generating'))
  return (
    <div className="space-y-2 rounded-lg border border-ui-line p-3">
      <p className="font-medium" aria-live="polite">
        {step}
      </p>
      <progress
        className="ot-cubuk w-full"
        max={100}
        value={percentOf(progress)}
        aria-label={step}
      />
      <p className="text-sm text-ui-text-3">
        {text('progress.files', { n: progress.files || 0 })} ·{' '}
        {formatBytes(progress.bytes || 0, lang)}
      </p>
    </div>
  )
}

function Manifest({ manifest }) {
  const { text } = useAuditText()
  if (!manifest) return null
  return (
    <div className="space-y-3">
      <BaselineCards baselines={manifest.baselines} />
      <section className="space-y-2">
        <h2 className="font-semibold">{text('manifest')}</h2>
        <FileTable files={manifest.files} />
      </section>
      {manifest.skipped?.length > 0 && (
        <section>
          <h2 className="font-semibold">{text('skipped')}</h2>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {manifest.skipped.map((file, index) => (
              <li key={`${file.path}:${index}`} className="break-words">
                <code>{file.path}</code> ·{' '}
                {knownText(text, `error.${file.code}`, text('error.generic'))}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

export default function AuditPackageDetail({ projectId, packageId, app }) {
  const { text, lang } = useAuditText()
  const [tab, setTab] = useState('manifest')
  const load = useCallback(
    (signal) => getAuditPackage(projectId, packageId, signal),
    [projectId, packageId],
  )
  const resource = useAuditRead(load, packageIsRunning)
  const pkg = resource.data

  return (
    <>
      <AuditReadState resource={resource} />
      {pkg && (
        <>
          <section className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-ui-line p-4">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-ui-surface-2 px-1.5 text-sm font-mono">{pkg.code}</span>
                <Classification level={pkg.clearanceLevel} />
              </div>
              <h2 className="break-words text-lg font-semibold">{pkg.title || pkg.code}</h2>
              <p className="text-sm text-ui-text-3">
                {[
                  pkg.createdByName,
                  formatPackageDate(pkg.createdAt, lang),
                  pkg.status === 'ready' && formatBytes(pkg.size, lang),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
            <PackageStatus pkg={pkg} />
            <PackageActions projectId={projectId} pkg={pkg} />
          </section>
          <Qualification value={pkg.manifest?.tool?.qualification} />
          {packageIsRunning(pkg) && <PackageProgress pkg={pkg} />}
          {pkg.status === 'ready' && (
            <>
              <Tabs
                idPrefix="audit-package"
                value={tab}
                onChange={setTab}
                ariaLabel={text('title')}
                tabs={[
                  { key: 'manifest', label: text('manifest') },
                  { key: 'objectives', label: text('objectives') },
                ]}
              />
              <div {...tabPanelProps('audit-package', tab)} className="min-w-0">
                {tab === 'manifest' ? (
                  <Manifest manifest={pkg.manifest} />
                ) : (
                  <PackageObjectives
                    projectId={projectId}
                    packageId={pkg.id}
                    evidence={pkg.objectives}
                    baselines={pkg.manifest?.baselines}
                    app={app}
                  />
                )}
              </div>
            </>
          )}
          <WarningList warnings={pkg.manifest?.warnings || pkg.warnings} />
        </>
      )}
    </>
  )
}
