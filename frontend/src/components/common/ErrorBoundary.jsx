// ============================================================================
//  ErrorBoundary.jsx — Kok hata siniri. Tek bir bilesen hatasi tum uygulamayi
//  beyaz ekrana dusurmesin: basit, iki dilli bir hata ekrani + "Yeniden yukle".
//  LanguageProvider'in ICINDE kullanilir (metinler t() ile gelir).
// ============================================================================
import { Component, useLayoutEffect } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { readPref, themeOf } from '../../utils/uiPrefs.js'
import EmptyState from '../ui/EmptyState.jsx'
import { IconAlert } from './Icons.jsx'

function Fallback() {
  const { t } = useLang()
  // Uygulama kaldırılınca tema da silinir; hata ekranı son oturumun temasıyla çizilir.
  useLayoutEffect(() => {
    document.documentElement.dataset.palette ||= themeOf(readPref(null, 'palette'))
  }, [])
  return (
    <div
      role="alert"
      className="flex h-screen items-center justify-center bg-slate-100 p-6 dark:bg-slate-950"
    >
      <div className="card max-w-md">
        <EmptyState
          titleAs="h1"
          icon={<IconAlert size={32} />}
          title={t('error.title')}
          hint={t('error.message')}
          action={
            <button type="button" className="btn-primary" onClick={() => window.location.reload()}>
              {t('error.reload')}
            </button>
          }
        />
      </div>
    </div>
  )
}

export default class ErrorBoundary extends Component {
  state = { hasError: false }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  componentDidCatch(error, info) {
    console.error('ErrorBoundary:', error, info?.componentStack)
  }

  render() {
    return this.state.hasError ? <Fallback /> : this.props.children
  }
}
