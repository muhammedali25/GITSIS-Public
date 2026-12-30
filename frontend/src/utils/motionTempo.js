// Shared by the CSS build and JS animations. Keep the caller's units (ms or s).
// Do not apply to input debouncing, network timers or time to read a notice.
export const motionScale = 1.5
export const motionDuration = (duration) => duration * motionScale
