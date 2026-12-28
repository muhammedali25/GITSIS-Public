// Belge zinciri (Asama 1) sayfalarinin kayit defteri.
// Kabuk bu listeyi okuyarak sayfalari calisma alanlarina ve yonlendirmeye ekler.
// Her girdi: { key, workspace, labelKey, Component, fill?, permission? }
//   key        : URL'deki sayfa anahtari (/p/:projectId/:key)
//   workspace  : shell/workspaces.js icindeki calisma alani anahtari
//   labelKey   : i18n anahtari
//   Component  : sayfa bileseni (React.lazy ile yuklenebilir)
//   fill       : true ise sayfa tum yuksekligi kullanir (bolunmus panel icin)
//   permission : { key, component? } — yoksa sayfa herkese gorunur
import { lazy } from 'react'
import { CHAIN_ENTRIES } from '../pages/chain/chainEntries.js'
import { REVIEW_ENTRIES } from '../pages/review/reviewEntries.js'
import { ACCOUNT_ENTRIES } from '../pages/account/accountEntries.js'
import { SETTINGS_ENTRIES } from '../pages/settings/settingsEntries.js'
import { SEARCH_ENTRIES } from '../pages/search/searchEntries.js'
import { IMPORT_HUB_ENTRIES } from '../pages/importHub/importHubEntries.js'
import { AUDIT_PACKAGE_ENTRIES } from '../pages/auditPackages/auditPackageEntries.js'
import { SPEC_BASELINE_ENTRIES } from '../pages/spec/specBaselineEntries.js'
import { IMPACT_ENTRIES } from '../pages/impact/impactEntries.js'
import { WHAT_IF_ENTRIES } from '../pages/whatIf/whatIfEntries.js'
import { CHANGE_ENTRIES } from '../pages/changes/changeEntries.js'
import { QUALITY_ENTRIES } from '../pages/quality/qualityEntries.js'
import { VERIFICATION_ENTRIES } from '../pages/verification/verificationEntries.js'
import { METRICS_ENTRIES } from '../pages/metrics/metricsEntries.js'
import { HAZARD_ENTRIES } from '../pages/hazards/hazardEntries.js'
import { LINK_WORKBENCH_ENTRIES } from '../pages/links/linkWorkbenchEntries.js'
import { PRODUCT_TREE_ENTRIES } from '../pages/productTree/productTreeEntries.js'

export const CHAIN_PAGES = [
  ...CHAIN_ENTRIES,
  ...REVIEW_ENTRIES,
  ...ACCOUNT_ENTRIES,
  ...SETTINGS_ENTRIES,
  ...SEARCH_ENTRIES,
  ...IMPORT_HUB_ENTRIES,
  ...SPEC_BASELINE_ENTRIES,
  ...AUDIT_PACKAGE_ENTRIES,
  ...IMPACT_ENTRIES,
  ...CHANGE_ENTRIES,
  ...WHAT_IF_ENTRIES,
  ...QUALITY_ENTRIES,
  ...VERIFICATION_ENTRIES,
  ...METRICS_ENTRIES,
  ...HAZARD_ENTRIES,
  ...LINK_WORKBENCH_ENTRIES,
  // Ürün ağacından önce durur: ikisi de Doküman haritasının ardına yerleşir, sonra gelen öne geçer.
  {
    key: 'document-compatibility',
    workspace: 'docs',
    labelKey: 'shell.nav.wordTemplates',
    Component: lazy(() => import('../pages/DocumentCompatibility.jsx')),
    permission: { key: 'read' },
    ownTitle: true,
    navAfter: 'spec-documents',
  },
  ...PRODUCT_TREE_ENTRIES,
  {
    key: 'interface-management',
    workspace: 'docs',
    labelKey: 'ifm.nav',
    subKey: 'ifm.help',
    Component: lazy(() => import('../pages/InterfaceManagement.jsx')),
    permission: { key: 'read' },
    feature: 'engineering',
    ownTitle: true,
    navAfter: 'product-tree',
  },
]
