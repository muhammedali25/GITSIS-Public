import { generateLinearEasing, spring } from 'motion'
import './ButtonMotion.css'

// Sample Motion once per curve. The browser can then play the same spring on
// native :active transitions, clipboard receipts and WAAPI row transforms.
export function springEasing(duration, bounce = 0) {
  const curve = spring({ keyframes: [0, 1], duration, bounce })
  return generateLinearEasing((progress) => curve.next(progress * duration).value, duration)
}

// Shared by every Button and IconButton, including those in portals. No
// component subscriptions, gesture handlers or scans of newly mounted rows.
if (typeof document !== 'undefined') {
  const style = document.documentElement.style
  style.setProperty('--gx-button-press', springEasing(150))
  style.setProperty('--gx-button-release', springEasing(350, 0.42))
  style.setProperty('--gx-copy-check', springEasing(400, 0.46))
}
