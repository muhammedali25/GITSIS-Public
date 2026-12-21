// ============================================================================
//  importHubEntries.js — "İçe aktar" merkezinin kabuk kayıt defteri girdisi (src/shell/chainPages.js).
//  Aktarım Ve Kayıtlar çalışma alanındadır; dağınık eski girişler (müşteri isterleri sihirbazı, yapay
//  zekâ belge analizi, izlenebilirlik içe aktarımı) gezintiden kalkar ama adresleri çalışmaya devam eder.
// ============================================================================
import { lazy } from 'react'

export const IMPORT_HUB_ENTRIES = [
  {
    key: 'import',
    navAfter: 'outputs',
    workspace: 'outputs',
    labelKey: 'nav2.imp.nav',
    Component: lazy(() => import('./ImportHubPage.jsx')),
    ownTitle: true,
    permission: { key: 'read' },
  },
  // 7a: içe aktar merkezinden açılan akışlar (gezintide ayrı giriş yok).
  {
    key: 'reimport',
    workspace: 'outputs',
    hidden: true,
    labelKey: 'tpl.reimp.nav',
    Component: lazy(() => import('./ReimportPage.jsx')),
    fill: true,
    ownTitle: true,
    permission: { key: 'read' },
  },
  // Adım 11: klasik DOORS dosya alışverişi (eşleme profili, içe / dışa aktarma, kılavuz).
  {
    key: 'doors-import',
    workspace: 'outputs',
    hidden: true,
    labelKey: 'int.doors.nav',
    Component: lazy(() => import('./DoorsImportPage.jsx')),
    fill: true,
    ownTitle: true,
    permission: { key: 'read' },
  },
  {
    key: 'roundtrip',
    workspace: 'outputs',
    hidden: true,
    labelKey: 'tpl.rt.nav',
    Component: lazy(() => import('./RoundTripPage.jsx')),
    fill: true,
    ownTitle: true,
    permission: { key: 'read' },
  },
]
