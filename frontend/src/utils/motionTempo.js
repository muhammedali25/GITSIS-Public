// Shared by the CSS build and JS animations. Keep the caller's units (ms or s).
// Do not apply to input debouncing, network timers or time to read a notice.
export const motionScale = 1.5
export const motionDuration = (duration) => duration * motionScale
// Animasyon hızı ayarı (utils/ortakHiz.js). CSS ve element.animate() motorda çarpılır; yalnız
// hareketin bitmesini setTimeout ile bekleyen ya da süreyi rAF ile kendisi sayan kod kullanır.
export const sure = (ms) => globalThis.window?.OrtakHiz?.sure(ms) ?? ms
