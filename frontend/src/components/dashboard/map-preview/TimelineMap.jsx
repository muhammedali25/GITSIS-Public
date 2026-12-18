import { useEffect, useMemo, useState } from 'react'
import { formatDateTime } from '../../../utils/format.js'
import { creationTimeline } from './previewModel.js'
import PreviewGraph from './PreviewGraph.jsx'

export default function TimelineMap({ documents, links, from, to, clearSelection, ...props }) {
  const { labels } = props
  const eligible = useMemo(() => {
    const ids = new Set(documents.map((d) => d.id))
    return links.filter((l) => ids.has(l.fromDocumentId) && ids.has(l.toDocumentId))
  }, [documents, links])
  const timeline = useMemo(
    () => creationTimeline(documents, eligible, from, to),
    [documents, eligible, from, to],
  )
  const { steps } = timeline
  const [time, setTime] = useState(null)
  const [playing, setPlaying] = useState(false)
  const index = steps.indexOf(time)
  const replay = index >= 0
  useEffect(() => {
    if (!playing) return
    if (index < 0 || index >= steps.length - 1) {
      setPlaying(false)
      return
    }
    const timer = setTimeout(() => setTime(steps[index + 1]), 1100)
    return () => clearTimeout(timer)
  }, [index, steps, playing])
  const docs = useMemo(
    () => (replay ? documents.filter((d) => timeline.docTimes.get(d.id) <= time) : documents),
    [replay, documents, timeline, time],
  )
  const edges = useMemo(
    () => (replay ? eligible.filter((l) => timeline.linkTimes.get(l.id) <= time) : eligible),
    [replay, eligible, timeline, time],
  )
  function seek(value) {
    clearSelection()
    setPlaying(false)
    setTime(value)
  }
  const date = replay ? formatDateTime(new Date(time), { timeZone: 'UTC' }) + ' UTC' : ''
  return (
    <>
      <PreviewGraph
        {...props}
        documents={docs}
        links={edges}
        historical={replay}
        onSelect={(id) => {
          setPlaying(false)
          setTime(null)
          props.onSelect(id)
        }}
      />
      <fieldset className="min-w-0 rounded border border-ui-line px-3 py-2 text-xs">
        <legend>{labels.timeline}</legend>
        {steps.length ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  if (playing) setPlaying(false)
                  else {
                    clearSelection()
                    if (!replay || index === steps.length - 1) setTime(steps[0])
                    setPlaying(true)
                  }
                }}
              >
                {playing ? labels.pause : labels.play}
              </button>
              <input
                type="range"
                aria-label={labels.timeline}
                min="0"
                max={steps.length}
                value={replay ? index : steps.length}
                aria-valuetext={replay ? date : labels.current}
                onChange={(e) => seek(steps[Number(e.target.value)] ?? null)}
                className="min-w-20 flex-1"
              />
              {replay && (
                <>
                  <output>
                    {labels.step} {index + 1}/{steps.length} · {date}
                  </output>
                  <button type="button" className="btn-ghost" onClick={() => seek(null)}>
                    {labels.now}
                  </button>
                </>
              )}
            </div>
            <p className="mt-1 text-ui-text-2">
              {labels.historyHint} {timeline.partial && labels.partial}
            </p>
          </>
        ) : (
          <span>{labels.noDates}</span>
        )}
      </fieldset>
    </>
  )
}
