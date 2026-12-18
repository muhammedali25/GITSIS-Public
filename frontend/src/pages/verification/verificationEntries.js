// ============================================================================
//  verificationEntries.js — Doğrulama yönetimi (Adım 10) sayfalarının kabuk kayıt defteri girdileri:
//  Test planları (ortamlar + döngüler) ve Kusurlar. `src/shell/chainPages.js` CHAIN_PAGES'e katar;
//  Doğrulama çalışma alanının ikincil gezintisinde görünürler.
// ============================================================================
import { lazy } from 'react'

export const VERIFICATION_ENTRIES = [
  {
    key: 'test-plans',
    workspace: 'expert',
    feature: 'testPlans',
    labelKey: 's10.plan.nav',
    Component: lazy(() => import('./TestPlansPage.jsx')),
    ownTitle: true,
    permission: { key: 'read' },
  },
  {
    key: 'defects',
    workspace: 'expert',
    feature: 'testPlans',
    labelKey: 's10.def.nav',
    Component: lazy(() => import('./DefectsPage.jsx')),
    ownTitle: true,
    permission: { key: 'read' },
  },
]
