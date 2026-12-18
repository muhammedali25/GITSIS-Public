// ============================================================================
//  reviewEntries.js — İşlerim çalışma alanındaki kayıt defteri girdileri.
//  src/shell/chainPages.js bunları CHAIN_PAGES'e katar. "Benden bekleyenler" (review)
//  sabit sayfadır; burada bildirimler vardır. Eski gözden geçirme kampanyaları sayfası
//  (`review-campaigns`) kalktı: App.jsx takma adı Çıktılar'a (eski gözden geçirmeler listesi) götürür.
// ============================================================================
import { lazy } from 'react'

export const REVIEW_ENTRIES = [
  {
    key: 'notifications',
    workspace: 'work',
    labelKey: 'review.nav.notifications',
    Component: lazy(() => import('./NotificationsPage.jsx')),
    ownTitle: true,
  },
]
