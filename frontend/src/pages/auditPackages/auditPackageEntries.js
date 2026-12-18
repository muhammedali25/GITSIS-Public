import { lazy } from 'react'

export const AUDIT_PACKAGE_ENTRIES = [
  {
    key: 'audit-packages',
    // V3: uzman modül (varsayılan kapalı); açıkken "Uzman ekranlar" altında.
    workspace: 'expert',
    feature: 'auditPackage',
    labelKey: 'auditPackage.title',
    Component: lazy(() => import('./AuditPackagesPage.jsx')),
    ownTitle: true,
    permission: { key: 'read' },
  },
]

export function auditPackageCreateSearch(docId, baselineId) {
  const params = new URLSearchParams({ mode: 'create', doc: docId })
  if (baselineId) params.set('baselineId', baselineId)
  return params.toString()
}

export function auditBaselinesForDocument(baselines, docId) {
  return baselines.filter(
    (baseline) =>
      baseline.isBaseline &&
      baseline.scope === 'document' &&
      (baseline.documentId === docId || baseline.documentIds?.includes(docId)),
  )
}
