import { mapImpactMotionKeys } from '../../i18n/mapImpactMotionKeys.js'

export default function MapImpact({ lang, t, origin, trace, label, trigger, onToggle, onReview }) {
  const copy = mapImpactMotionKeys[lang] || mapImpactMotionKeys.tr
  const stop = trace?.stop
  const count = trace ? trace.docs.size - 1 : 0
  const warning = stop && t('dmap.edge.suspect', { n: stop.suspect })
  return (
    <div
      data-dm-overlay=""
      className="dm-impact absolute bottom-3 left-3 z-20 rounded-lg border border-ui-line bg-ui-surface text-xs text-ui-text shadow-e2"
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="flex flex-wrap items-center gap-1 p-1">
        <button
          type="button"
          ref={trigger}
          aria-expanded={Boolean(trace)}
          aria-keyshortcuts="I"
          className="ui-focus rounded-md bg-ui-accent-soft px-2 py-1.5 font-semibold text-ui-accent-soft-fg"
          onClick={onToggle}
        >
          {trace ? copy.close : copy.show}
          {!trace && (
            <kbd aria-hidden="true" className="ml-2 font-mono">
              I
            </kbd>
          )}
        </button>
        {stop && (
          <button
            type="button"
            className="ui-focus rounded-md bg-ui-accent px-2 py-1.5 font-semibold text-ui-accent-fg"
            onClick={() => onReview(stop)}
          >
            {copy.review}
          </button>
        )}
      </div>
      <div role="status" aria-atomic="true">
        {trace && (
          <div className="space-y-1 px-3 pb-2">
            <strong>
              {copy.title} · {origin}
            </strong>
            <p>
              {count ? copy.count(count) : copy.empty} {count > 0 && copy.hint}
            </p>
            {stop && (
              <p className="font-semibold text-ui-warn">
                {copy.stop} {label(stop)} · {warning}
              </p>
            )}
            {trace.references.length > 0 && <p>{copy.references}</p>}
          </div>
        )}
      </div>
      {trace && (count > 0 || trace.references.length > 0) && (
        <details className="px-3 pb-2">
          <summary className="ui-focus cursor-pointer text-ui-accent-soft-fg">
            {copy.details}
          </summary>
          <ul className="space-y-1 pt-1">
            {[...trace.steps.values()].map(({ link, depth }) => (
              <li key={link.id}>
                {copy.depth(depth)} · {label(link)}
                {link === stop && ` · ${warning}`}
              </li>
            ))}
            {trace.references.map((link) => (
              <li key={link.id}>{label(link)}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
