// Sağlayıcısız (yalıtılmış) bileşenlerde de çalışan çeviri kancası.
import { useLangOptional } from '../../context/LanguageContext.jsx'
import { translate } from '../../i18n/translate.js'

export function useT() {
  return useLangOptional()?.t || translate
}
