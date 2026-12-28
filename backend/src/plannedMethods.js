// Pure Word labels. The template worker must never start a database client.
export const PLANNED_METHODS = ['T', 'D', 'A', 'C', 'I', 'E'];
export const METHOD_LABELS = {
  T: { tr: 'Test', en: 'Test' },
  D: { tr: 'Gösterim', en: 'Demonstration' },
  A: { tr: 'Analiz', en: 'Analysis' },
  C: { tr: 'Uygunluk Belgesi', en: 'Certificate of Conformance' },
  I: { tr: 'Muayene', en: 'Inspection' },
  E: { tr: 'Çizimler, Bağlantılar, Ekipman', en: 'Drawings, Connections, Equipment' },
};
export const METHOD_CODES = {
  T: { tr: 'T', en: 'T' },
  D: { tr: 'G', en: 'D' },
  A: { tr: 'A', en: 'A' },
  C: { tr: 'UB', en: 'CoC' },
  I: { tr: 'M', en: 'I' },
  E: { tr: 'ÇBE', en: 'DCE' },
};

export const canonicalMethods = (keys) => PLANNED_METHODS.filter((k) => keys.includes(k));

/** Saklanan deger -> anahtar dizisi (kanonik sirada; bilinmeyen parca atilir). */
export function plannedMethodKeys(value) {
  if (!value || typeof value !== 'string') return [];
  return canonicalMethods(value.split(','));
}
/** Saklanan deger bu anahtari tasiyor mu? */
export const plannedMethodIncludes = (value, key) => plannedMethodKeys(value).includes(key);
/** Bu maddede test beklenir mi: planda yöntem yoktur ya da test vardır (ekrandaki expectsTest ile aynı). */
export function expectsTest(planned) {
  const methods = plannedMethodKeys(planned);
  return !methods.length || methods.includes('T');
}
/** Saklanan deger -> okunur metin: "Test, Analiz" (codes: "T – Test, A – Analiz"). */
export function plannedMethodsLabel(value, lang = 'tr', { codes = false } = {}) {
  const l = lang === 'en' ? 'en' : 'tr';
  return plannedMethodKeys(value)
    .map((k) => (codes ? `${METHOD_CODES[k][l]} – ${METHOD_LABELS[k][l]}` : METHOD_LABELS[k][l]))
    .join(', ');
}
