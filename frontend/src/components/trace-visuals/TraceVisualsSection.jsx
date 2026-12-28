// ============================================================================
//  TraceVisualsSection.jsx — İzlenebilirlik sayfasında açılıp kapanan bölüm: bağ grafiği + Sankey.
//  Ağır parça (grafik) yalnız bölüm açılınca yüklenir ve çizilir (React.lazy + açılış koşulu).
// ============================================================================
import Mark from '../common/Mark.jsx'
import { Suspense, lazy, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useAppOptional } from '../../context/AppContext.jsx'

const Body = lazy(() => import('./TraceVisualsBody.jsx'))

export default function TraceVisualsSection() {
  const { t } = useLang()
  const app = useAppOptional()
  const [open, setOpen] = useState(false)
  if (!app) return null
  return (
    <section className="card mb-4 p-4" data-testid="trace-visuals">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="trace-visuals-body"
        onClick={() => setOpen((o) => !o)}
        className="ui-focus flex w-full items-center gap-2 text-left"
        data-testid="trace-visuals-toggle"
      >
        <span aria-hidden="true">
          <Mark>{open ? '▾' : '▸'}</Mark>
        </span>
        <span className="text-sm font-bold text-ui-text">{t('tm.trace.toggle')}</span>
        <span className="text-xs text-ui-text-3">{t('tm.trace.toggleHint')}</span>
      </button>
      {open && (
        <div id="trace-visuals-body" className="mt-3">
          <Suspense fallback={<p className="text-[13px] text-ui-text-3">{t('app.loading')}</p>}>
            <Body requirements={app.requirements} links={app.links} testCases={app.testCases} />
          </Suspense>
        </div>
      )}
    </section>
  )
}
