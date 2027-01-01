import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useReducedMotion } from '../../hooks/useMotionValue.js'
import { formatNumber } from '../../utils/format.js'
import HeadingHelp from '../common/HeadingHelp.jsx'
import { IconChevron } from '../common/Icons.jsx'
import { isCount } from './overviewIssues.js'
import { shortDay } from './overviewCharts.js'
import { overviewDays } from './overviewDays.js'

const label = (doc) => doc?.code || doc?.title || '—'
const number = (n) => (isCount(n) ? formatNumber(n) : '—')

export default function OverviewDateSlider({ data, title }) {
  const { t, lang } = useLang()
  const en = lang === 'en'
  const hint = useId()
  const slider = useRef(null)
  const reduced = useReducedMotion(slider)
  const { days, byId, partial } = useMemo(() => overviewDays(data), [data])
  const [selection, setSelection] = useState(null)
  useLayoutEffect(() => {
    // Wait for the new date to be exposed before leaving the newly disabled arrow.
    if (selection?.atEnd) slider.current?.focus({ preventScroll: true })
  }, [selection])
  const index = days.findIndex((record) => record.day === selection?.day)
  const pos = index === -1 ? days.length - 1 : index
  if (!days.length)
    return (
      <p className="text-sm text-ui-text-2" role="status">
        {en ? 'No dated records in this range.' : 'Bu aralıkta tarihli kayıt yok.'}
      </p>
    )
  const row = days[pos]
  const { snapshot, previous } = row
  const action = row.activity[0]
  const actionKey = 'audit.action.' + action?.action
  const actionName = action && t(actionKey) !== actionKey ? t(actionKey) : t('ovi.documentActivity')
  const activity = action ? label(byId.get(action.documentId)) + ' · ' + actionName : ''
  const currentDate = shortDay(row.day)
  const previousDate = previous && shortDay(previous.day)
  const step = (i) => setSelection({ day: days[i].day, atEnd: i === 0 || i === days.length - 1 })
  const showTotal = data.availability?.aggregates !== false
  const creationCount = (rows) =>
    !showTotal || (partial && !rows.length) ? '—' : number(rows.length) + (partial ? '+' : '')
  const metrics = [
    ['tests', en ? 'Test cases' : 'Test senaryoları'],
    ['requirements', en ? 'Requirements' : 'Gereksinimler'],
    ['verified', en ? 'Verified requirements' : 'Doğrulanan gereksinimler'],
    ['covered', en ? 'Upstream coverage' : 'Üst bağ kapsamı'],
  ]
  const help =
    (en
      ? 'Only days with records. Creations refer to documents and links still visible. Test counts and metrics come from that day’s snapshot. Changes compare counts with the date shown. — means unavailable.'
      : 'Yalnızca kayıtlı günler gösterilir. Oluşturma sayıları bugün görünen doküman ve bağlarla sınırlıdır. Test sayısı ve metrikler o günün ölçümüdür. Farklar altta yazan tarihteki sayıya göredir. — veri olmadığını gösterir.') +
    (partial ? (en ? ' Records may be incomplete.' : ' Kayıtlar eksik olabilir.') : '')
  return (
    <section aria-label={title} className="ov-day space-y-3 text-xs">
      <div className="flex min-h-7 items-start justify-between gap-4 text-ui-text-2">
        <HeadingHelp title={title} help={help}>
          <h4 className="font-semibold">{title}</h4>
        </HeadingHelp>
        <p key={activity} className="min-w-0 truncate leading-7" title={activity}>
          {activity}
        </p>
      </div>
      <div className="ov-day-controls tabular-nums">
        <button
          type="button"
          className="ui-focus ov-step"
          aria-label={en ? 'Previous record' : 'Önceki kayıt'}
          disabled={!pos}
          onClick={() => step(pos - 1)}
        >
          <IconChevron size={16} className="rotate-180" />
        </button>
        <input
          ref={slider}
          type="range"
          min="0"
          max={days.length - 1}
          value={pos}
          disabled={days.length === 1}
          onChange={(e) => setSelection({ day: days[Number(e.target.value)].day })}
          aria-label={title}
          aria-valuetext={currentDate}
          aria-describedby={hint}
          className="ui-focus min-w-0 accent-ui-accent"
        />
        <button
          type="button"
          className="ui-focus ov-step"
          aria-label={en ? 'Next record' : 'Sonraki kayıt'}
          disabled={pos === days.length - 1}
          onClick={() => step(pos + 1)}
        >
          <IconChevron size={16} />
        </button>
        <time key={row.day} dateTime={row.day} className="font-semibold">
          {currentDate}
        </time>
        {/* The native range already announces its date. Only announce separate button steps. */}
        <span role="status" className="sr-only">
          {selection?.atEnd === false && currentDate}
        </span>
      </div>
      <div className="ov-day-values" data-motion-enabled={Boolean(selection && !reduced)}>
        <dl className="grid">
          {[
            [en ? 'New documents' : 'Yeni dokümanlar', row.documents, label],
            [
              en ? 'New document links' : 'Yeni doküman bağları',
              row.links,
              (link) =>
                label(byId.get(link.fromDocumentId)) + ' → ' + label(byId.get(link.toDocumentId)),
            ],
          ].map(([name, items, describe]) => {
            const sample = items.slice(0, 2).map(describe).join(' · ')
            const count = creationCount(items)
            return (
              <div key={name}>
                <dt>{name}</dt>
                <dd key={count} data-missing={count === '—'}>
                  {count}
                </dd>
                <dd key={'sample-' + sample} className="truncate" title={sample}>
                  {sample}
                </dd>
              </div>
            )
          })}
          {metrics.map(([key, name]) => {
            const value = snapshot?.[key]
            const prev = previous?.[key]
            const delta = isCount(value) && isCount(prev) ? value - prev : null
            const change =
              delta === null
                ? ''
                : `${delta > 0 ? '+' : ''}${formatNumber(delta)} · ${previousDate}`
            const coverage = key === 'covered'
            const shown =
              coverage && isCount(value) && isCount(snapshot?.coverageExpected)
                ? number(value) + ' / ' + number(snapshot.coverageExpected)
                : number(value)
            return (
              <div key={key}>
                <dt>{name}</dt>
                <dd key={shown} data-missing={shown === '—'}>
                  {shown}
                </dd>
                <dd key={'change-' + change} title={change}>
                  {change}
                </dd>
              </div>
            )
          })}
        </dl>
        <p id={hint} hidden>
          {help}
        </p>
      </div>
    </section>
  )
}
