// ============================================================================
//  accountEntries.js — Hesabım sayfasının kabuk kayıt defteri girdisi.
//  src/shell/chainPages.js bunu CHAIN_PAGES'e katar. Sayfa araçlar (utility) alanındadır;
//  gezinmede çıkmaz — kullanıcı menüsündeki "Hesabım" ve komut paletinden açılır.
// ============================================================================
import { lazy } from 'react'

export const ACCOUNT_ENTRIES = [
  {
    key: 'account',
    workspace: 'utility',
    labelKey: 'account.nav',
    Component: lazy(() => import('./AccountPage.jsx')),
    ownTitle: true,
  },
]
