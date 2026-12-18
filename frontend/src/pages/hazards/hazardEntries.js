// ============================================================================
//  hazardEntries.js — Tehlike / risk (Adım 10, İP-9.7) sayfasının kabuk kayıt defteri girdileri.
//  `hazards` İzlenebilirlik çalışma alanında görünür ve YALNIZ modül açıkken (`feature: 'hazards'`);
//  `hazard` gizli bir takma addır: bildirim e-postasındaki bağlantı (/p/:pid/hazard?hazardId=) aynı
//  sayfayı açar. Sayfa kapalı modülde "modül kapalı — ayarlardan açın" boş durumunu gösterir.
// ============================================================================
import { lazy } from 'react'

const HazardsPage = lazy(() => import('./HazardsPage.jsx'))

export const HAZARD_ENTRIES = [
  {
    key: 'hazards',
    workspace: 'expert',
    labelKey: 'hz.nav',
    Component: HazardsPage,
    ownTitle: true,
    feature: 'hazards',
    permission: { key: 'read' },
  },
  {
    key: 'hazard',
    workspace: 'expert',
    labelKey: 'hz.nav',
    Component: HazardsPage,
    ownTitle: true,
    hidden: true,
    permission: { key: 'read' },
  },
]
