const rows = [
  ['INVALID_BASELINE_SCOPE', 'Baseline kapsamı geçersiz.', 'The baseline scope is invalid.'],
  [
    'BASELINE_MODULE_REQUIRED',
    'Baseline kapsamı için en az bir modül seçin.',
    'Select at least one module for the baseline scope.',
  ],
  [
    'INVALID_BASELINE_MODULE',
    'Baseline kapsamındaki modüllerden biri geçersiz.',
    'A module in the baseline scope is invalid.',
  ],
  [
    'REASON_TOO_LONG',
    'Gerekçe en fazla 500 karakter olabilir.',
    'The reason can have at most 500 characters.',
  ],
  [
    'INVALID_CHANGE_NOTE',
    'Değişiklik notu en fazla 500 karakter olmalı ve en az bir harf veya rakam içermelidir.',
    'The change note must contain at least one letter or digit and have at most 500 characters.',
  ],
]

export const DOCUMENT_BASELINE_SHARED_ERROR_KEYS = Object.fromEntries(
  rows.map(([code]) => [code, `err.${code}`]),
)

export const DOCUMENT_BASELINE_SHARED_ERROR_STRINGS = {
  tr: Object.fromEntries(rows.map(([code, tr]) => [DOCUMENT_BASELINE_SHARED_ERROR_KEYS[code], tr])),
  en: Object.fromEntries(
    rows.map(([code, , en]) => [DOCUMENT_BASELINE_SHARED_ERROR_KEYS[code], en]),
  ),
}
