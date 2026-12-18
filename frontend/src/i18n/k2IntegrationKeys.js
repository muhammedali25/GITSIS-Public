const ROWS = [
  ['int.doors.identity.title', 'DOORS kimliği', 'DOORS identity'],
  ['int.doors.identity.module', 'Modül', 'Module'],
  ['int.doors.identity.number', 'Mutlak numara', 'Absolute number'],
  ['int.doors.identity.object', 'ReqIF nesne kimliği', 'ReqIF object identifier'],
  ['int.doors.identity.error', 'DOORS kimliği yüklenemedi.', 'Could not load the DOORS identity.'],
  [
    'int.k2.priorityHint',
    'Sınamadan sonra dış sistemin önceliklerinden seçin; sınama yapılmadıysa kimliği yazabilirsiniz.',
    'Choose a remote priority after testing the binding, or enter its ID before testing.',
  ],
]
export const K2_INTEGRATION_STRINGS = {
  tr: Object.fromEntries(ROWS.map(([key, tr]) => [key, tr])),
  en: Object.fromEntries(ROWS.map(([key, , en]) => [key, en])),
}
