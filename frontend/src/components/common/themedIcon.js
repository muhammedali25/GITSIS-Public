import { createElement } from 'react'
import { useThemeTraits } from '../../utils/themeTraits.js'

/** Temaya göre simge: `modern` yalnız `glyphs` özelliği açık temada çizilir. */
export function themed(plain, modern) {
  function ThemedIcon(props) {
    const Icon = useThemeTraits().glyphs ? modern : plain
    return Icon ? createElement(Icon, props) : null
  }
  ThemedIcon.modern = modern
  return ThemedIcon
}
