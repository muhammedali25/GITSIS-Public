// ============================================================================
//  impactEntries.js — Aşama 3: "Etki analizi" sayfasının kayıt defteri girdisi. İzlenebilirlik
//  çalışma alanında görünür; kayıt panelinden, tablo / blok menüsünden ve aramadan derin bağla açılır.
// ============================================================================
import { lazy } from 'react'

export const IMPACT_ENTRIES = [
  {
    key: 'impact',
    workspace: 'expert',
    feature: 'impact',
    labelKey: 'ie.nav',
    Component: lazy(() => import('./ImpactPage.jsx')),
    ownTitle: true,
    permission: { key: 'read' },
  },
]
