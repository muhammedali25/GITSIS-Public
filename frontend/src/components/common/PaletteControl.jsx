import { useLang } from '../../context/LanguageContext.jsx'
import { themeOf, useUiPref } from '../../utils/uiPrefs.js'
import { Select } from '../ui/index.js'

export default function PaletteControl() {
  const { lang } = useLang()
  const [palette, setPalette] = useUiPref('palette')
  return (
    <label className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-[13px] font-semibold text-ui-text">
        {lang === 'en' ? 'Color palette' : 'Renk paleti'}
      </span>
      <Select
        data-testid="account-palette"
        className="max-w-full"
        value={themeOf(palette)}
        onChange={(event) => setPalette(event.target.value)}
      >
        <option value="classic">
          {lang === 'en' ? 'Classic · Blue and violet' : 'Klasik · Mavi ve mor'}
        </option>
        <option value="modern">Modern</option>
      </Select>
    </label>
  )
}
