// ============================================================================
//  searchEntries.js — "Ara" sayfasının kabuk kayıt defteri girdisi (src/shell/chainPages.js).
//  Araçlar (utility) alanındadır; sol raydaki "Ara" girişi ve komut paleti "tüm sonuçlar" buraya gelir.
// ============================================================================
import { lazy } from 'react'

export const SEARCH_ENTRIES = [
  {
    key: 'search',
    workspace: 'utility',
    labelKey: 'nav2.search.nav',
    Component: lazy(() => import('./SearchPage.jsx')),
    ownTitle: true,
    permission: { key: 'read' },
  },
]
