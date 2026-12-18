// ============================================================================
//  changeEntries.js — Aşama 3: "Değişiklik Talepleri" sayfasının kayıt defteri girdisi
//  (Gözden geçirme çalışma alanı). Bildirim / görev kutusu derin bağı: ?cr=<talep>&tab=<sekme>.
// ============================================================================
import { lazy } from 'react'

export const CHANGE_ENTRIES = [
  {
    key: 'change-requests',
    workspace: 'work',
    labelKey: 'cr.nav',
    Component: lazy(() => import('./ChangeRequestsPage.jsx')),
    ownTitle: true,
    permission: { key: 'read' },
  },
]
