// ============================================================================
//  LanguageContext.jsx  —  Uygulama dili (TR / EN) yönetimi.
//  Seçim localStorage'da saklanır; t(key, vars) ile çeviri alınır.
//  vars verilirse dizedeki {x} yer tutucuları değiştirilir.
// ============================================================================
import { createContext, useContext, useState, useCallback, useEffect } from 'react'
import { STRINGS } from '../i18n/translations.js'
import { setUiLang } from '../utils/uiLang.js'

const LanguageContext = createContext(null)
const STORAGE_KEY = 'gitsis_lang'

export function LanguageProvider({ children }) {
  const [lang, setLangState] = useState(() => {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(STORAGE_KEY)
      if (saved === 'tr' || saved === 'en') return saved
    }
    return 'tr'
  })

  // Hook kullanmayan biçimleyiciler (tarih, yüzde) çocuklar çizilmeden önce dili okur.
  setUiLang(lang)

  useEffect(() => {
    if (typeof document === 'undefined') return
    document.documentElement.lang = lang
    // Keep user, project and document names out of shared browser surfaces.
    document.title =
      lang === 'en'
        ? 'GITSIS · Requirements Management & Traceability'
        : 'GİTSİS · Gereksinim Yönetimi ve İzlenebilirlik'
  }, [lang])

  // `remote: true` sunucudaki kullanici dilini uygular (madde 30); kullanici secimi olay yayar ve
  // ShellPlusHost (LanguageSync) bunu kullanici kaydina yazar. localStorage oturum oncesi yedektir.
  const setLang = useCallback((next, { remote = false } = {}) => {
    if (next !== 'tr' && next !== 'en') return
    setLangState(next)
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      /* yok say */
    }
    if (!remote && typeof window !== 'undefined')
      window.dispatchEvent(new CustomEvent('gitsis:lang-changed', { detail: { lang: next } }))
  }, [])

  const toggleLang = useCallback(() => {
    setLang(lang === 'tr' ? 'en' : 'tr')
  }, [lang, setLang])

  const t = useCallback(
    (key, vars) => {
      const table = STRINGS[lang] || STRINGS.tr
      // Sayı 1 ise tekil biçim: `<anahtar>.one` (yazılmışsa).
      const one = vars && Number(vars.n) === 1 ? table[`${key}.one`] : undefined
      let str = one ?? table[key] ?? STRINGS.tr[key] ?? key
      if (vars) {
        for (const k of Object.keys(vars)) {
          str = str.split(`{${k}}`).join(String(vars[k]))
        }
      }
      return str
    },
    [lang],
  )

  const value = { lang, setLang, toggleLang, t }
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
}

export function useLang() {
  const ctx = useContext(LanguageContext)
  if (!ctx) throw new Error('useLang yalnızca <LanguageProvider> içinde kullanılabilir.')
  return ctx
}

/** Provider disinda da cagrilabilen surum (null doner); ortak bilesenler icin. */
export function useLangOptional() {
  return useContext(LanguageContext)
}
