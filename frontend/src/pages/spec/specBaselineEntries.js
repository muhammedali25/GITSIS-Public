// ============================================================================
//  specBaselineEntries.js — Belge baseline'ı sayfasının kayıt defteri girdisi (Aşama 5a).
//  src/shell/chainPages.js bunu CHAIN_PAGES'e katar. Gezintide görünmez (belge başlığındaki
//  baseline çipinden ve bildirim / görev kutusu bağlarından açılır).
// ============================================================================
import { lazy } from 'react'

export const SPEC_BASELINE_ENTRIES = [
  {
    key: 'spec-baselines',
    workspace: 'outputs',
    hidden: true,
    labelKey: 'bl.page.title',
    Component: lazy(() => import('./SpecBaselinesPage.jsx')),
    fill: true,
    ownTitle: true,
    permission: { key: 'read' },
  },
]
