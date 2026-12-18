// ============================================================================
//  metricsEntries.js — Ölçümler, Panolar ve Raporlar (Adım 10, Aşama 8) sayfalarının kabuk kayıt defteri
//  girdileri. `src/shell/chainPages.js` CHAIN_PAGES'e katar; Çıktılar çalışma alanında görünürler.
// ============================================================================
import { lazy } from 'react'

export const METRICS_ENTRIES = [
  {
    key: 'dashboards',
    workspace: 'outputs',
    feature: 'metrics',
    labelKey: 's10.dash.nav',
    Component: lazy(() => import('./DashboardsPage.jsx')),
    ownTitle: true,
    permission: { key: 'read' },
  },
  {
    key: 'metrics',
    workspace: 'outputs',
    feature: 'metrics',
    labelKey: 's10.met.nav',
    Component: lazy(() => import('./MetricsPage.jsx')),
    ownTitle: true,
    permission: { key: 'read' },
  },
  {
    key: 'scheduled-reports',
    workspace: 'outputs',
    feature: 'metrics',
    labelKey: 's10.rep.nav',
    Component: lazy(() => import('./ScheduledReportsPage.jsx')),
    ownTitle: true,
    permission: { key: 'read' },
  },
]
