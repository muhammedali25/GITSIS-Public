import { lazy, Suspense, useId, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { IconHistory, IconTarget } from '../common/Icons.jsx'
import './overview-explore.css'

const OverviewDateSlider = lazy(() => import('./OverviewDateSlider.jsx'))
const ProjectConstellation = lazy(() => import('./ProjectConstellation.jsx'))

export default function OverviewExplore({ data, onNavigate }) {
  const { lang, t } = useLang()
  const [view, setView] = useState(null)
  const region = useId()
  const modes = [
    ['history', lang === 'en' ? 'Date Slider' : 'Tarih Sürgüsü', IconHistory, OverviewDateSlider],
    [
      'stars',
      lang === 'en' ? 'Project Constellation' : 'Proje Takımyıldızı',
      IconTarget,
      ProjectConstellation,
    ],
  ]
  const selected = modes.find(([key]) => key === view)
  const Panel = selected?.[3]
  return (
    <div className="ov-explore mt-3" data-ov-export-exclude="">
      <div className="flex flex-wrap gap-2">
        {modes.map(([key, title, Icon]) => (
          <button
            type="button"
            key={key}
            className="ui-focus ov-explore-toggle"
            aria-expanded={view === key}
            aria-controls={region}
            onClick={() => setView(view === key ? null : key)}
          >
            <Icon size={15} /> {title}
          </button>
        ))}
      </div>
      <div id={region} hidden={!Panel}>
        {Panel && (
          <div className="mt-3" data-view={view}>
            <Suspense fallback={<p role="status">{t('ov50.workspace.loading')}</p>}>
              <Panel data={data} title={selected[1]} onNavigate={onNavigate} />
            </Suspense>
          </div>
        )}
      </div>
    </div>
  )
}
