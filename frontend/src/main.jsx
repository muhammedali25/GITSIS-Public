import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
// Animasyon hızı motoru ilk hareketten önce kurulur.
import './utils/ortakHiz.js'
import App from './App.jsx'

import AppProvider from './context/AccessScopedAppProvider.jsx'
import { AuthProvider } from './context/AuthContext.jsx'
import { LanguageSync } from './components/shell/ShellPlusHost.jsx'
import { ProjectProvider } from './context/ProjectContext.jsx'
import { LanguageProvider } from './context/LanguageContext.jsx'
import ErrorBoundary from './components/common/ErrorBoundary.jsx'
import ResetGate from './components/common/ResetGate.jsx'
// Offline fontlar (harici Google Fonts baglantisi kaldirildi)
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/inter/800.css'
import './assets/inter-variable/fonts.css'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/500.css'
import '@fontsource/jetbrains-mono/600.css'
import './index.css'
import './styles/motion-feedback.css'
import './styles/motion-rail.css'
import './styles/modern-glyphs.css'
import './styles/theme-modern.css'
import './styles/theme-modern-glass.css'
import './styles/theme-modern-patterns.css'
import './styles/appearance.css'
import './styles/interface-type.css'
import './styles/modern-workspace.css'
import './styles/modern-surfaces.css'
import './styles/eclipse.css'
import './styles/shell-chrome.css'
import './styles/modern-material.css'
import './styles/workspace-frame.css'
import './styles/toolbar.css'
import './styles/command-palette.css'
import './styles/shared-icons.css'
import './styles/presentation.css'
import './styles/preference-controls.css'
import './styles/button-motion.css'
import './styles/action-scenes.css'
import './styles/ortak-tema/olcu.css'
import './styles/ortak-esleme.css'
import ModernPreferences from './components/common/ModernPreferences.jsx'
import './components/common/ButtonMotion.js'
import './utils/formErrorFocus.js'
import { initMotion } from './utils/motion.js'
import { installShortcutHints } from './utils/shortcutHint.js'
import { installPopstateGuard } from './utils/unsavedChanges.js'
import { suppressBrowserMenu } from './components/ui/actionContext.js'

// Geri/ileri tusu kaydedilmemis degisiklik uyarisini atlamasin (router'dan ONCE kurulur).
installPopstateGuard()
const releaseMotion = initMotion()
const releaseHints = installShortcutHints()
const releaseMenu = suppressBrowserMenu(window)
if (import.meta.hot) {
  import.meta.hot.dispose(releaseMotion)
  import.meta.hot.dispose(releaseHints)
  import.meta.hot.dispose(releaseMenu)
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <LanguageProvider>
        <ErrorBoundary>
          <ResetGate>
            <AuthProvider>
              <LanguageSync />
              <ModernPreferences />
              <ProjectProvider>
                <AppProvider>
                  <App />
                </AppProvider>
              </ProjectProvider>
            </AuthProvider>
          </ResetGate>
        </ErrorBoundary>
      </LanguageProvider>
    </BrowserRouter>
  </React.StrictMode>,
)
