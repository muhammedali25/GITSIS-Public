// ============================================================================
//  qualityEntries.js — Belge kalite raporu sayfasının kayıt defteri girdisi (Aşama 6).
//  src/shell/chainPages.js bunu CHAIN_PAGES'e katar. Gezintide görünmez; belge başlığındaki
//  "Kalite" düğmesinden açılır (?doc=<belge>).
// ============================================================================
import { lazy } from 'react'

export const QUALITY_ENTRIES = [
  {
    key: 'doc-quality',
    workspace: 'docs',
    hidden: true,
    labelKey: 'qa.page.title',
    Component: lazy(() => import('./DocQualityPage.jsx')),
    fill: false,
    ownTitle: true,
    permission: { key: 'read' },
  },
]
