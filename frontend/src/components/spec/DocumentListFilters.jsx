import { useLayoutEffect, useRef } from 'react'
import { motionDuration } from '../../utils/motionTempo.js'
import { prefersReducedMotion } from '../../utils/motion.js'
// ============================================================================
//  DocumentListFilters.jsx — Dokümanlar listesinin tek süzgeç satırı: arama, durum, tür, sahip ve
//  gruplama. Seçim sayfanındır ve kayıtlı görünümle saklanır ({ q, status, type, assignee });
//  gruplama kişinin tercihidir. Saf yardımcılar (süzme, seçenekler, çerçeve grupları) da buradadır.
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import '../../styles/interactionDetails.css'
import { Button, SearchInput, Select } from '../ui/index.js'
import FilterFoldButton, { useFilterFold } from '../common/FilterFold.jsx'
import { frameMembers } from '../docmap/mapTools.js'
import { foldLoose } from '../../utils/search.js'
import { isDedicatedType } from '../../utils/docTypeFeatures.js'
import { stageOf, stages, stageText } from './docStage.js'

export const NO_LIST_FILTER = { q: '', status: '', type: '', assignee: '' }
export const LIST_GROUPS = ['type', 'frame', 'none']
/** "Bana ait": görünüm paylaşılınca her kişi kendi dokümanlarını görür. */
export const MINE = 'me'

export const activeFilterCount = (filter) =>
  Object.keys(NO_LIST_FILTER).filter((key) => String(filter[key] || '').trim()).length

/** Tür grubu ve süzgeç anahtarı: dokümana özel türler tek, bilinmeyen türler tek anahtarda. */
export function typeGroupOf(doc, byType) {
  const type = byType.get(doc.typeKey)
  if (isDedicatedType(type || doc.type)) return '_dedicated'
  return type ? type.key : '_other'
}

/** Seçeneklerde yalnız listede bulunan değerler vardır: [{ value, label }]. */
export function listFilterOptions(docs, { types, ownerOf, filter, t }) {
  const byType = new Map(types.map((type) => [type.key, type]))
  const used = new Set(docs.map((d) => typeGroupOf(d, byType)))
  const onList = new Set(docs.filter((d) => !d.cloudUrl).map(stageOf))
  // Kayıtlı görünümün durumu bugün boş olabilir: seçim kaybolmaz, liste boş kalır.
  if (stages.includes(filter.status)) onList.add(filter.status)
  const owners = new Map()
  for (const d of docs) if (d.ownerId && ownerOf(d)) owners.set(d.ownerId, ownerOf(d))
  return {
    status: stages
      .filter((stage) => onList.has(stage))
      .map((value) => ({ value, label: stageText(value, t) })),
    type: [
      ...[...byType.values()]
        .filter((type) => used.has(type.key))
        .sort((a, b) => (a.sortIndex ?? 0) - (b.sortIndex ?? 0))
        .map((type) => ({ value: type.key, label: type.name })),
      ...(used.has('_dedicated')
        ? [{ value: '_dedicated', label: t('spec.list.customTypes') }]
        : []),
      ...(used.has('_other') ? [{ value: '_other', label: t('spec.group.other') }] : []),
    ],
    assignee: [
      { value: MINE, label: t('spec.list.owner.me') },
      ...[...owners]
        .map(([value, label]) => ({ value, label }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    ],
  }
}

/** Listede karşılığı kalmamış seçim (ör. ayrılan sahip) süzmez; kutu da "Tümü" gösterir. */
export function usableFilter(filter, options) {
  const next = { ...NO_LIST_FILTER, q: filter.q || '' }
  for (const key of ['status', 'type', 'assignee'])
    if (options[key].some((o) => o.value === filter[key])) next[key] = filter[key]
  return next
}

export function filterDocuments(docs, filter, { types, ownerOf, userId }) {
  if (!activeFilterCount(filter)) return docs
  const byType = new Map(types.map((type) => [type.key, type]))
  const needle = foldLoose(filter.q.trim())
  const owner = filter.assignee === MINE ? userId : filter.assignee
  return docs.filter(
    (d) =>
      (!needle ||
        foldLoose(
          [d.code, d.title, d.documentNumber, ownerOf(d)].filter(Boolean).join(' '),
        ).includes(needle)) &&
      (!filter.status || (!d.cloudUrl && stageOf(d) === filter.status)) &&
      (!filter.type || typeGroupOf(d, byType) === filter.type) &&
      (!filter.assignee || Boolean(owner && d.ownerId === owner)),
  )
}

/** Harita yanıtından çerçeveler ve üyeleri. İç içe çerçevede doküman en küçüğüne yazılır. */
export function mapFrames(map) {
  const at = (p) => Number.isFinite(p.x) && Number.isFinite(p.y)
  const positions = new Map(
    (map?.documents || [])
      .filter(at)
      .map((d) => [d.id, { x: d.x, y: d.y, outsideFrames: d.outsideFrames }]),
  )
  const frames = (map?.annotations || []).filter((a) => a.kind === 'frame' && at(a))
  const frameOf = new Map()
  for (const frame of [...frames].sort((a, b) => a.w * a.h - b.w * b.h))
    for (const id of frameMembers(frame, positions).keys())
      if (!frameOf.has(id)) frameOf.set(id, frame.id)
  return { frames: [...frames].sort((a, b) => a.y - b.y || a.x - b.x), frameOf }
}

/** Dokümanları haritadaki çerçevelere göre gruplar; çerçevesizler sonda. */
export function groupByFrame(docs, { frames, frameOf }) {
  return [
    ...frames.map((frame) => ({
      key: `frame-${frame.id}`,
      name: (frame.text || '').trim(),
      docs: docs.filter((d) => frameOf.get(d.id) === frame.id),
    })),
    { key: '_outside', docs: docs.filter((d) => !frameOf.has(d.id)) },
  ].filter((group) => group.docs.length)
}

export default function DocumentListFilters({
  filter,
  options,
  onChange,
  group,
  onGroup,
  searchRef,
  rows = [],
  total = rows.length,
}) {
  const { t, lang } = useLang()
  const totals = new Map()
  for (const row of rows) {
    const key = row.cloudUrl ? 'cloud' : stageOf(row)
    totals.set(key, (totals.get(key) || 0) + 1)
  }
  const fold = useFilterFold('md')
  const foldHost = useRef(null)
  const flight = useRef(null)
  // Measure before hiding the controls. In the reverse direction the controls
  // need to be visible first, so read their new positions in the layout effect.
  const selectedBoxes = () =>
    Array.from(foldHost.current.querySelectorAll('.gx-filter-unfold [data-filtered]'), (el) =>
      el.getBoundingClientRect(),
    )
  const toggle = () => {
    flight.current = fold.open ? selectedBoxes() : []
    fold.toggle()
  }
  useLayoutEffect(() => {
    const boxes = flight.current
    flight.current = null
    if (!boxes || prefersReducedMotion()) return
    const pill = foldHost.current.querySelector('.gx-filter-pill')
    if (!pill?.offsetWidth) return
    const controls = fold.open ? selectedBoxes() : boxes
    const bits = Array.from(pill.querySelectorAll('.gx-filter-chip'))
    const ends = bits.map((bit) => bit.getBoundingClientRect())
    const players = bits.map((bit, i) => {
      const start = controls[i]
      const end = ends[i]
      if (!start?.width || !end.width) return
      const x = start.left + start.width / 2 - end.left - end.width / 2
      const y = start.top + start.height / 2 - end.top - end.height / 2
      return bit.animate?.(
        [
          { transform: 'translate(' + x + 'px,' + y + 'px)', opacity: 0 },
          {
            transform: 'translate(' + x * 0.88 + 'px,' + y * 0.88 + 'px)',
            opacity: 1,
            offset: 0.18,
          },
          { transform: 'translate(0,0) scale(.75,1.12)', opacity: 1, offset: 0.72 },
          { transform: 'scale(.24)', opacity: 0 },
        ],
        {
          duration: motionDuration(260),
          delay: motionDuration(38 * i),
          direction: fold.open ? 'reverse' : 'normal',
          easing: 'cubic-bezier(.3,.04,.26,1)',
        },
      )
    })
    return () => players.forEach((player) => player?.cancel())
  }, [fold.open])
  const set = (key) => (e) => onChange({ ...filter, [key]: e.target.value })
  const picked = activeFilterCount({ ...filter, q: '' })
  const selections = ['status', 'type', 'assignee']
    .map((key) => filter[key] && options[key].find((o) => o.value === filter[key])?.label)
    .filter(Boolean)
  const chosen = selections.join(' · ')
  const box = (key, label, all, testId) => (
    <Select
      className="sm:w-[9.75rem]"
      aria-label={t(label)}
      title={
        t(label) + ' · ' + (options[key].find((o) => o.value === filter[key])?.label || t(all))
      }
      data-filtered={!!filter[key] || undefined}
      value={filter[key]}
      onChange={set(key)}
      data-testid={testId}
    >
      <option value="">{t(all)}</option>
      {options[key].map((o) => (
        <option key={o.value} value={o.value}>
          {o.value === filter[key] ? t(label) + ' · ' + o.label : o.label}
        </option>
      ))}
    </Select>
  )
  const boxes = (
    <>
      {box('status', 'spec.list.status', 'spec.list.allStatuses', 'doc-list-status')}
      {box('type', 'spec.list.type', 'spec.list.allTypes', 'doc-list-type')}
      {box('assignee', 'spec.list.owner', 'spec.list.allOwners', 'doc-list-owner')}
    </>
  )
  const active = activeFilterCount(filter)
  const clear = active > 0 && (
    <Button
      size="sm"
      variant="ghost"
      onClick={() => {
        onChange(NO_LIST_FILTER)
        // Düğme kaybolur, odak süzgeçlerin başına döner.
        searchRef?.current?.focus()
      }}
      data-testid="doc-list-clear"
    >
      {t('spec.list.clear')} <span className="gx-filter-count">{active}</span>
    </Button>
  )
  return (
    <div
      ref={foldHost}
      role="search"
      aria-label={t('spec.nav.documents')}
      className="gx-view-filters flex min-w-0 flex-1 flex-wrap items-center gap-2"
      data-testid="doc-list-filters"
    >
      <SearchInput
        ref={searchRef}
        className="min-w-[10rem] max-w-md flex-1"
        value={filter.q}
        onChange={set('q')}
        placeholder={t('spec.list.search')}
        aria-label={t('spec.list.search')}
        data-testid="doc-list-search"
      />
      <FilterFoldButton
        fold={{ ...fold, toggle }}
        count={picked}
        testId="doc-list-fold"
        className="gx-filter-pill"
        hint={chosen || undefined}
        summary={
          picked > 0 ? (
            <>
              {selections.map((label, i) => (
                <span aria-hidden="true" key={i} className="gx-filter-chip">
                  {label}
                </span>
              ))}
              <span key={chosen + fold.open + rows.length} className="gx-filter-result">
                {rows.length} {lang === 'en' ? 'results' : 'sonuç'}
                <span className="sr-only">{' · ' + chosen}</span>
              </span>
            </>
          ) : null
        }
      />
      <div
        id={fold.id}
        className={`gx-filter-unfold grid w-full gap-2 sm:grid-cols-3 md:contents ${fold.className}`}
      >
        {boxes}
      </div>
      {clear}
      <div className="gx-doc-summary" role="group" aria-label={t('spec.list.group')}>
        <div role="status" className="gx-doc-totals">
          <strong>
            {rows.length} / {total} {lang === 'en' ? 'documents' : 'doküman'}
          </strong>
          {[...stages, 'cloud']
            .filter((key) => totals.has(key))
            .map((key) => (
              <span key={key} data-stage={key}>
                {key === 'cloud' ? t('spec.new.content.cloud') : stageText(key, t)}
                <b>{totals.get(key)}</b>
              </span>
            ))}
        </div>
        <Select
          className="gx-doc-group"
          aria-label={t('spec.list.group')}
          value={group}
          onChange={(e) => onGroup(e.target.value)}
          data-testid="doc-list-group"
        >
          {LIST_GROUPS.map((key) => (
            <option key={key} value={key}>
              {t('spec.list.group.' + key)}
            </option>
          ))}
        </Select>
      </div>
    </div>
  )
}
