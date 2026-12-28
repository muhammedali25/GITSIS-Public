import { lazy, Suspense, useId, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { IconChevron, IconHistory } from '../common/Icons.jsx'
import { IconButton } from '../ui/Button.jsx'
import { CARD_LINE, foldArrow } from './overviewClasses.js'
import './overview-explore.css'

const OverviewDateSlider = lazy(() => import('./OverviewDateSlider.jsx'))
const ProjectConstellation = lazy(() => import('./ProjectConstellation.jsx'))

// Tarih sürgüsü Genel Bakış'ta kart başlığındaki simgeden, bütün bağlantılar ayrıntılı analizde
// kendi kartından açılır. `heading` ve `action` simgenin satırını paylaşır.
export default function OverviewExplore({
  data,
  onNavigate,
  analysis = false,
  heading,
  action,
  children,
}) {
  const { lang, t } = useLang()
  const [open, setOpen] = useState(false)
  const region = useId()
  const [key, title, Content] = analysis
    ? ['stars', t('ov50.explore.links'), ProjectConstellation]
    : ['history', lang === 'en' ? 'Date slider' : 'Tarih sürgüsü', OverviewDateSlider]
  const toggle = {
    'aria-expanded': open,
    'aria-controls': region,
    'data-ov-export-exclude': '',
    onClick: () => setOpen(!open),
  }
  return (
    <div className={`ov-explore ${analysis ? 'card' : ''}`}>
      {analysis ? (
        <button type="button" className={`${CARD_LINE} rounded-xl`} {...toggle}>
          {title}
          <IconChevron size={14} className={foldArrow(open)} aria-hidden="true" />
        </button>
      ) : (
        <div className="flex min-h-5 items-center gap-1">
          {heading}
          <IconButton
            label={title}
            size="sm"
            className="-my-1 ml-auto aria-expanded:text-ui-accent-soft-fg"
            {...toggle}
          >
            <IconHistory size={16} />
          </IconButton>
          {action}
        </div>
      )}
      {children}
      <div id={region} hidden={!open} data-ov-export-exclude="">
        {open && (
          <div
            className={
              analysis
                ? 'px-[var(--ov-pad)] pb-[var(--ov-pad)] pt-1'
                : 'mt-3 border-t border-ui-line pt-2'
            }
            data-view={key}
          >
            <Suspense
              fallback={
                <p role="status" className="gx-wait text-[13px] text-ui-text-2">
                  {t('ov50.workspace.loading')}
                </p>
              }
            >
              <Content data={data} title={title} onNavigate={onNavigate} />
            </Suspense>
          </div>
        )}
      </div>
    </div>
  )
}
