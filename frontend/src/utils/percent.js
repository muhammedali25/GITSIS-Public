// Yüzde yazımı dile göre: Türkçe "%41", İngilizce "41%". Değer çağırandan
// yuvarlanmış gelir (sayı ya da toFixed metni); burada biçim değiştirilmez.
import { getUiLang } from './uiLang.js'

export const formatPercent = (value, lang = getUiLang()) =>
  lang === 'en' ? `${value}%` : `%${value}`
