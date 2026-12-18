// ============================================================================
//  linkWorkbenchEntries.js — "Bağ kur" çalışma alanı (A4): iki panelli sürükle-bırak bağ kurma.
//  `src/shell/chainPages.js` CHAIN_PAGES'e katar; İzlenebilirlik çalışma alanının ikincil gezintisinde görünür.
// ============================================================================
import { lazy } from 'react'

export const LINK_WORKBENCH_ENTRIES = [
  {
    key: 'link-workbench',
    // Belgeler alt gezintisinde ve komut paletinde görünür (test <-> gereksinim bağı belge sayfasından
    // da kurulur; İşlerim'deki "Bağ kur" düğmesi aynı sayfayı açar).
    workspace: 'docs',
    labelKey: 'lw.nav',
    Component: lazy(() => import('./LinkWorkbenchPage.jsx')),
    fill: true,
    ownTitle: true,
    permission: { key: 'read' },
  },
]
