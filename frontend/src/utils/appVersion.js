// Uygulama surumu: vite.config.js `define` ile package.json'dan enjekte edilir.
// Tanimsizsa (ornegin arac dışı calistirma) '—' doner.
export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '—'
// Ekranda yazılan biçim: v4.1.7.
export const APP_VERSION_LABEL = APP_VERSION === '—' ? APP_VERSION : 'v' + APP_VERSION
