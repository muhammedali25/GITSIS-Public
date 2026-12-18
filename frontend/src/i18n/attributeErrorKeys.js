const rows = [
  [
    'INVALID_ATTRIBUTE_DEFINITION',
    'Öznitelik tanımı geçersiz.',
    'The attribute definition is invalid.',
  ],
  ['INVALID_ATTRIBUTE_VALUE', 'Öznitelik değeri geçersiz.', 'The attribute value is invalid.'],
  ['UNKNOWN_ATTRIBUTE', 'Öznitelik tanımlı değil.', 'The attribute is undefined.'],
  [
    'ATTRIBUTE_REQUIRED',
    'Zorunlu öznitelik için bir değer girin.',
    'Enter a value for the required attribute.',
  ],
  [
    'ATTRIBUTE_KEY_CONFLICT',
    'Öznitelik anahtarı zaten kullanılıyor.',
    'The attribute key is already in use.',
  ],
]

export const ATTRIBUTE_ERROR_KEYS = Object.fromEntries(rows.map(([code]) => [code, `err.${code}`]))

export const ATTRIBUTE_ERROR_STRINGS = {
  tr: Object.fromEntries(rows.map(([code, tr]) => [ATTRIBUTE_ERROR_KEYS[code], tr])),
  en: Object.fromEntries(rows.map(([code, , en]) => [ATTRIBUTE_ERROR_KEYS[code], en])),
}
