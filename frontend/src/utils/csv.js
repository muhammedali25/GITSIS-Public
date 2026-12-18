// ============================================================================
//  csv.js  —  Disa aktarimlarda ortak CSV hucre kacisi (FE-19).
//  * Formul enjeksiyonu: Excel/LibreOffice, `=`, `+`, `-`, `@`, TAB, CR ile
//    baslayan hucreyi FORMUL olarak calistirir (`=HYPERLINK(...)`, DDE). Kullanici
//    girdisi (baslik/aciklama/parca no) bu karakterlerle baslayabilir; basina
//    tek tirnak konarak duz metne cevrilir (OWASP "CSV Injection").
//  * Ayirici/tirnak/satir sonu iceren hucreler RFC 4180'e gore tirnaklanir.
// ============================================================================
const FORMULA_START = /^(?:[\t\r\n]|[\s\u200b]*[=+\-@＝＋－＠])/

export function spreadsheetText(value) {
  const text = String(value ?? '')
  return FORMULA_START.test(text) ? `'${text}` : text
}

export function csvCell(value) {
  const text = spreadsheetText(value)
  return /["\n\r,;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export const csvRow = (cells, separator = ',') => cells.map(csvCell).join(separator)
