// ============================================================================
//  settingsEntries.js — Proje ayarları sayfasının kabuk kayıt defteri girdisi
//  (src/shell/chainPages.js CHAIN_PAGES'e katar). Araçlar (utility) alanındadır; sol raydaki
//  "Proje ayarları" girişi yalnız ayar yetkisi olanlara görünür (ShellRail `showSettings`).
// ============================================================================
import { lazy } from 'react'

export const SETTINGS_ENTRIES = [
  {
    key: 'project-settings',
    workspace: 'utility',
    labelKey: 'settings.nav',
    Component: lazy(() => import('./ProjectSettingsPage.jsx')),
    ownTitle: true,
  },
]
