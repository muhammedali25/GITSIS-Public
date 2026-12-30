import tailwindcss from 'tailwindcss'
import autoprefixer from 'autoprefixer'
import { motionDuration } from './src/utils/motionTempo.js'

// Scale the UI styles and generated utilities once, after Tailwind. This also
// keeps staggered tracks in sync, without monitoring transitions at runtime.
const timeProperty =
  /^(?:(?:-webkit-)?(?:animation|transition)(?:-duration|-delay)?|--(?:ui-d-\d+|ov-duration|rg|rg-step|rail-press|mg-step|mg-delay|pt-delay|lw-lead|steam-delay))$/
const timeValue = /(?<![\w.-])(\d*\.?\d+)(ms|s)\b/g

const motionTempo = {
  postcssPlugin: 'gitsis-motion-tempo',
  OnceExit(root) {
    root.walkDecls(timeProperty, (declaration) => {
      // Preserve the near-zero values used to disable motion.
      declaration.value = declaration.value.replace(timeValue, (token, number, unit) => {
        if (Number(number) <= (unit === 's' ? 0.001 : 1)) return token
        return Number(motionDuration(Number(number)).toFixed(6)) + unit
      })
    })
  },
}

export default { plugins: [tailwindcss(), autoprefixer(), motionTempo] }
