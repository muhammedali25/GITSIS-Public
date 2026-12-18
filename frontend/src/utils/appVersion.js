// Uygulama surumu: vite.config.js `define` ile package.json'dan enjekte edilir.
// Tanimsizsa (ornegin arac dışı calistirma) '—' doner.
export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '—'
