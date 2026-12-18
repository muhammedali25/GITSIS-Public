import { useCallback } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAppOptional } from '../../context/AppContext.jsx'
import { Button } from '../../components/ui/index.js'
import { listAuditPackages } from '../../services/auditPackageService.js'
import { projectPath } from '../../utils/routes.js'
import { packagesAreRunning, useAuditRead } from './auditPackageResources.js'
import {
  AuditError,
  AuditReadState,
  Classification,
  Qualification,
  cell,
  formatBytes,
  formatPackageDate,
  useAuditText,
} from './AuditPackageParts.jsx'
import AuditPackageDetail, { PackageActions, PackageStatus } from './AuditPackageDetail.jsx'
import AuditPackageWizard from './AuditPackageWizard.jsx'
import { ObjectiveCatalog } from './AuditObjectives.jsx'
import useAuditPackageAccess from './useAuditPackageAccess.js'

const actionLink =
  'ui-focus inline-flex min-h-8 items-center rounded-md border border-ui-field px-2.5 text-sm font-semibold hover:bg-ui-surface-2'
const codeLink = 'ui-focus rounded font-mono text-ui-accent-soft-fg underline underline-offset-2'

function PackageList({ projectId, base, canCreate = false }) {
  const { text, lang, t } = useAuditText()
  const load = useCallback(
    async (signal) => (await listAuditPackages(projectId, { limit: 200 }, signal)).data,
    [projectId],
  )
  const resource = useAuditRead(load, packagesAreRunning)
  const packages = resource.data || []
  return (
    <>
      <div className="flex justify-end">
        <Button size="sm" disabled={resource.loading} onClick={resource.reload}>
          {text('refresh')}
        </Button>
      </div>
      <AuditReadState resource={resource} />
      {resource.data && packages.length === 0 && (
        // U39: boş listede ilk eylem paket oluşturmaktır (yetkisi olmayana kimin oluşturduğu söylenir).
        <div
          className="flex flex-col items-start gap-2 rounded-lg border border-ui-line p-5 text-sm text-ui-text-3"
          data-testid="audit-packages-empty"
        >
          <p>{text('empty')}</p>
          {canCreate ? (
            <Link
              className={actionLink}
              to={`${base}?mode=create`}
              data-testid="audit-packages-empty-create"
            >
              {t('eksikD.audit.createFirst')}
            </Link>
          ) : (
            <p>{t('eksikD.audit.leadCreates')}</p>
          )}
        </div>
      )}
      {packages.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-ui-line">
          <table className="w-full text-sm">
            <caption className="sr-only">{text('title')}</caption>
            <thead className="bg-ui-surface-2">
              <tr>
                {[
                  'code',
                  'name',
                  'baselines',
                  'status',
                  'clearance',
                  'size',
                  'author',
                  'date',
                  'actions',
                ].map((column) => (
                  <th className={`${cell} whitespace-nowrap`} key={column}>
                    {text(column)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {packages.map((pkg) => (
                <tr key={pkg.id}>
                  <td className={`${cell} whitespace-nowrap`}>
                    <Link
                      className={codeLink}
                      to={`${base}?${new URLSearchParams({ packageId: pkg.id })}`}
                    >
                      {pkg.code}
                    </Link>
                  </td>
                  <td className={`${cell} min-w-28 max-w-xs break-words`}>{pkg.title || '—'}</td>
                  <td className={`${cell} whitespace-nowrap`}>
                    {text('baselineCount', { n: pkg.baselineIds.length })}
                  </td>
                  <td className={`${cell} min-w-28`}>
                    <PackageStatus pkg={pkg} />
                  </td>
                  <td className={cell}>
                    <Classification level={pkg.clearanceLevel} />
                  </td>
                  <td className={`${cell} whitespace-nowrap`}>
                    {pkg.status === 'ready' ? formatBytes(pkg.size, lang) : '—'}
                  </td>
                  <td className={`${cell} max-w-48 break-words`}>{pkg.createdByName || '—'}</td>
                  <td className={`${cell} whitespace-nowrap`}>
                    {formatPackageDate(pkg.createdAt, lang)}
                  </td>
                  <td className={cell}>
                    <PackageActions projectId={projectId} pkg={pkg} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

export default function AuditPackagesPage({
  projectId: projectOverride,
  canCreate: canCreateOverride,
}) {
  const app = useAppOptional()
  const projectId = projectOverride || app?.projectId
  const access = useAuditPackageAccess(projectId)
  // Both package write routes call preflightView, which enforces the lead role.
  const canCreate = access.canRead && (canCreateOverride ?? access.isProjectLead)
  const [query, setQuery] = useSearchParams()
  const { text } = useAuditText()

  if (!access.enabled) return null
  if (!access.canRead) return <AuditError error={{ code: 'PERMISSION_DENIED' }} />

  const packageId = query.get('packageId')
  const docId = query.get('doc')
  const baselineId = query.get('baselineId')
  const requestedMode = query.get('mode')
  const mode = packageId
    ? 'detail'
    : requestedMode === 'create' || requestedMode === 'catalog'
      ? requestedMode
      : 'list'
  const base = projectPath(projectId, 'audit-packages')
  const scopeKey = JSON.stringify([access.key, canCreate])

  return (
    <section
      className="mx-auto min-w-0 w-full max-w-7xl space-y-4 p-4 text-ui-text"
      data-testid="audit-packages-page"
    >
      <header className="gx-page-bar justify-between">
        <h1 className="text-base font-bold">
          {text(mode === 'create' ? 'new' : mode === 'catalog' ? 'catalog' : 'title')}
        </h1>
        {mode !== 'list' && (
          <Link className={codeLink} to={base}>
            {text('back')}
          </Link>
        )}
        {mode === 'list' && (
          <nav className="flex flex-wrap gap-2" aria-label={text('actions')}>
            <Link className={actionLink} to={`${base}?mode=catalog`}>
              {text('catalog')}
            </Link>
            {canCreate && (
              <Link className={actionLink} to={`${base}?mode=create`}>
                {text('new')}
              </Link>
            )}
          </nav>
        )}
      </header>
      {mode !== 'detail' && <Qualification />}
      {mode === 'list' && (
        <PackageList key={scopeKey} projectId={projectId} base={base} canCreate={canCreate} />
      )}
      {mode === 'detail' && (
        <AuditPackageDetail
          key={JSON.stringify([scopeKey, packageId])}
          projectId={projectId}
          packageId={packageId}
          app={app}
        />
      )}
      {mode === 'create' &&
        (canCreate ? (
          <AuditPackageWizard
            key={JSON.stringify([scopeKey, docId, baselineId])}
            projectId={projectId}
            initialDocId={docId}
            initialBaselineId={baselineId}
            onCreated={(pkg) => setQuery({ packageId: pkg.id }, { replace: true })}
            onCancel={() => setQuery({})}
          />
        ) : (
          <AuditError error={{ code: 'PROJECT_LEAD_REQUIRED' }} />
        ))}
      {mode === 'catalog' && <ObjectiveCatalog key={scopeKey} projectId={projectId} />}
    </section>
  )
}
