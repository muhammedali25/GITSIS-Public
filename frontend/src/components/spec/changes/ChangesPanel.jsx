// ============================================================================
//  ChangesPanel.jsx — Sağ panel "Değişiklikler (n)". Başlıkta yalnız karşılaştırma noktası,
//  "Tümü / Bekleyenler" ve kişi süzgeci; toplu kararlar tek "⋯" menüsünde. Liste zamana göre
//  (yeniden eskiye); her girdi en çok üç satır: blok yolu · durum, kısa kırmızı çizgi alıntısı,
//  kişi · zaman + eylemler. Tıklayınca bloğa gider. Klavye (odak listedeyken): J/K ya da ↑/↓,
//  A kabul et, R reddet, Enter bloğa git (kısayol penceresinde listelenir).
// ============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import { formatDateTime, localDay } from '../../../utils/format.js'
import { Menu, SidePanel, Tooltip } from '../../ui/index.js'
import InlineRedline from './InlineRedline.jsx'
import { PendingActions } from './BlockChangeStrip.jsx'
import { sinceOptions } from './ChangesControls.jsx'
import { groupEntries } from './changeModel.js'
import '../../../styles/motion-changes.css'
import SearchSelect from '../../common/SearchSelect.jsx'

const STATE_GLYPH = { pending: '◷', accepted: '✓', rejected: '✕', direct: '•' }
const STATE_TONE = {
  pending: 'text-ui-warn',
  accepted: 'text-ui-ok',
  rejected: 'text-ui-err',
  direct: 'text-ui-text-3',
}
const CHANGE_KEY = {
  added: 'bd.change.added',
  removed: 'bd.change.removed',
  moved: 'bd.change.moved',
  changed: 'bd.change.changed',
  pending: 'bd.change.pending',
}
const seg = (on) =>
  `ui-focus h-7 rounded px-2 text-xs font-semibold ${on ? 'bg-ui-surface text-ui-text shadow-e1' : 'text-ui-text-2'}`
const control = 'ui-focus h-7 rounded-md border border-ui-line bg-ui-surface px-1 text-xs'
const linkBtn =
  'ui-focus inline-flex h-6 min-w-[24px] items-center justify-center rounded-md px-1 text-[13px] text-ui-text-2 hover:bg-ui-surface-3'

export default function ChangesPanel({ api, doc, onJump, canRevert, onClose }) {
  const { t } = useLang()
  const [filter, setFilter] = useState('all')
  const [person, setPerson] = useState('')
  const [active, setActive] = useState(0)
  const listRef = useRef(null)
  const entries = api.entries
  const people = useMemo(() => {
    const m = new Map()
    for (const e of entries) for (const a of e.authors || []) if (a.userId) m.set(a.userId, a.name)
    return [...m].map(([id, name]) => ({ id, name: name || id }))
  }, [entries])
  const flat = useMemo(
    () =>
      groupEntries(
        entries.filter(
          (e) =>
            (filter !== 'pending' || e.state === 'pending') &&
            (!person || (e.authors || []).some((a) => a.userId === person)),
        ),
        'time',
      )[0].items,
    [entries, filter, person],
  )
  useEffect(() => {
    if (active >= flat.length) setActive(Math.max(0, flat.length - 1))
  }, [flat.length, active])

  const focusItem = useCallback((i) => {
    setActive(i)
    setTimeout(() => listRef.current?.querySelector(`[data-index="${i}"]`)?.focus(), 0)
  }, [])
  // Kenar çizgisinden açılış: o bloğun girdisine odaklanır (süzgeç onu gizliyorsa süzgeç kalkar).
  const focusReq = api.focusReq
  const [wanted, setWanted] = useState(null)
  useEffect(() => {
    if (focusReq?.nodeId) setWanted(focusReq)
  }, [focusReq])
  useEffect(() => {
    if (!wanted) return
    const i = flat.findIndex((e) => e.nodeId === wanted.nodeId)
    if (i >= 0) {
      setWanted(null)
      focusItem(i)
    } else if (filter !== 'all' || person) {
      setFilter('all')
      setPerson('')
    } else if (entries.length) setWanted(null)
  }, [wanted, flat, filter, person, entries.length, focusItem])

  const decidable = api.pending.filter((p) => (p.authors || []).every((a) => a.userId !== api.me))
  const personName = people.find((p) => p.id === person)?.name || ''
  const personDecidable =
    person && person !== api.me
      ? decidable.filter((p) => (p.authors || []).some((a) => a.userId === person)).length
      : 0
  const bulkItems = api.isManager
    ? [
        decidable.length > 0 && {
          key: 'accept',
          label: t('bd.act.acceptAll'),
          testId: 'changes-accept-all',
          onSelect: () => api.askBulk('accept', { all: true }),
        },
        decidable.length > 0 && {
          key: 'reject',
          label: t('bd.act.rejectAll'),
          testId: 'changes-reject-all',
          onSelect: () => api.askBulk('reject', { all: true }),
        },
        personDecidable > 0 && {
          key: 'accept-person',
          label: t('bd.act.acceptPerson', { name: personName }),
          testId: 'changes-accept-person',
          separatorBefore: true,
          onSelect: () => api.askBulk('accept', { userId: person, name: personName }),
        },
        personDecidable > 0 && {
          key: 'reject-person',
          label: t('bd.act.rejectPerson', { name: personName }),
          testId: 'changes-reject-person',
          onSelect: () => api.askBulk('reject', { userId: person, name: personName }),
        },
      ].filter(Boolean)
    : []

  const jump = (e) => e?.nodeId && onJump(e.nodeId)
  const onKeyDown = (ev) => {
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return
    if (ev.target.closest('input,select,textarea,button')) {
      if (ev.target.tagName !== 'BUTTON' || !/^[jkar]$|^Arrow(Up|Down)$/i.test(ev.key)) return
    }
    const key = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key
    const cur = flat[active]
    let handled = true
    if (key === 'j' || key === 'ArrowDown') focusItem(Math.min(flat.length - 1, active + 1))
    else if (key === 'k' || key === 'ArrowUp') focusItem(Math.max(0, active - 1))
    else if (key === 'Enter' && ev.target.tagName !== 'BUTTON') jump(cur)
    else if (key === 'a' || key === 'r') {
      const p = cur?.pending.find((x) => x.canDecide)
      if (p) api.act(key === 'a' ? 'accept' : 'reject', p, cur.nodeId)
    } else handled = false
    if (handled) {
      ev.preventDefault()
      ev.stopPropagation()
    }
  }

  const sel = api.sinceSel
  const sinceAt = api.data?.since?.at
  const sinceTip = sinceAt ? t('bd.since.at', { at: formatDateTime(sinceAt) }) : t('bd.since.label')
  return (
    <SidePanel
      title={t('bd.panel.open', { n: entries.length })}
      onClose={onClose}
      closeLabel={t('bd.panel.close')}
      testId="changes-panel"
      actions={
        bulkItems.length > 0 && (
          <Menu
            label={t('bd.bulk.menu')}
            items={bulkItems}
            buttonProps={{ 'data-testid': 'changes-bulk-menu' }}
            buttonClassName="h-7 w-7"
            trigger={<span aria-hidden="true">⋯</span>}
          />
        )
      }
    >
      <div className="flex flex-wrap items-center gap-1.5 border-b border-ui-line px-3 py-2">
        <Tooltip label={sinceTip}>
          <select
            className={`${control} min-w-0 max-w-full`}
            aria-label={`${t('bd.since.label')}${sinceAt ? ` (${sinceTip})` : ''}`}
            value={sel.value}
            onChange={(e) =>
              api.setSinceSel(
                e.target.value === 'date'
                  ? { value: 'date', date: localDay() }
                  : { value: e.target.value },
              )
            }
            data-testid="changes-since"
          >
            {sinceOptions(doc, sel, t).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </Tooltip>
        {sel.value === 'date' && (
          <input
            type="date"
            aria-label={t('bd.since.dateInput')}
            className={control}
            value={sel.date || ''}
            onChange={(e) => api.setSinceSel({ value: 'date', date: e.target.value })}
            data-testid="changes-since-date"
          />
        )}
        <span
          role="group"
          aria-label={t('bd.filter.label')}
          className="inline-flex rounded-md bg-ui-surface-3 p-0.5"
        >
          {['all', 'pending'].map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              className={seg(filter === f)}
              onClick={() => setFilter(f)}
              data-testid={`changes-filter-${f}`}
            >
              {t(`bd.filter.${f}`)}
            </button>
          ))}
        </span>
        {people.length > 0 && (
          <SearchSelect
            className={`${control} min-w-0 max-w-[10rem]`}
            aria-label={t('bd.filter.person')}
            value={person}
            onChange={(e) => setPerson(e.target.value)}
            data-testid="changes-person"
          >
            <option value="">{t('bd.filter.everyone')}</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </SearchSelect>
        )}
      </div>
      {api.needsDate && (
        <p className="px-3 py-4 text-sm text-ui-text-3" data-testid="changes-pick-date">
          {t('bd.panel.pickDate')}
        </p>
      )}
      {!api.needsDate && api.status === 'loading' && !api.data && (
        <p className="px-3 py-4 text-sm text-ui-text-3" role="status">
          {t('bd.loading')}
        </p>
      )}
      {api.status === 'error' && (
        <div
          className="flex flex-wrap items-center gap-2 px-3 py-4 text-sm text-ui-err"
          role="alert"
        >
          <span>{api.errorText || t('bd.error')}</span>
          <button type="button" className={`${linkBtn} underline`} onClick={api.retry}>
            {t('bd.retry')}
          </button>
        </div>
      )}
      {api.data && !flat.length && (
        <p className="px-3 py-4 text-sm text-ui-text-3" data-testid="changes-empty">
          {t(entries.length ? 'bd.panel.emptyFiltered' : 'bd.panel.empty')}
        </p>
      )}
      {flat.length > 0 && (
        <div ref={listRef} onKeyDown={onKeyDown} aria-label={t('bd.panel.list')} role="list">
          {flat.map((e, i) => {
            const label = [e.code, e.title || t(CHANGE_KEY[e.change] || 'bd.change.changed')]
              .filter(Boolean)
              .join(' ')
            const stateText = t(`bd.state.${e.state}`)
            const when = e.at ? formatDateTime(e.at) : ''
            const revertable = e.nodeId && e.change === 'changed' && canRevert?.(e.nodeId)
            return (
              <div
                key={e.key}
                role="listitem"
                tabIndex={i === active ? 0 : -1}
                data-index={i}
                data-active={i === active ? 'true' : undefined}
                aria-label={[label, stateText, e.authorName, when].filter(Boolean).join(', ')}
                onFocus={(ev) => ev.target === ev.currentTarget && setActive(i)}
                onClick={(ev) => {
                  if (ev.target.closest('button,a,select,input')) return
                  setActive(i)
                  jump(e)
                }}
                className={`ui-focus cursor-pointer border-b border-ui-line px-3 py-1.5 text-[13px] hover:bg-ui-surface-2 ${
                  i === active ? 'bg-ui-surface-2' : ''
                }`}
                data-testid={`changes-entry-${e.nodeId || e.key}`}
              >
                <div className="flex items-center gap-1.5">
                  <span className="min-w-0 flex-1 truncate text-ui-text">
                    {e.path && <span className="text-ui-text-3">{e.path} › </span>}
                    <span className="font-semibold">{label}</span>
                  </span>
                  <span
                    className={`shrink-0 text-xs font-semibold ${STATE_TONE[e.state]}`}
                    data-testid="changes-entry-state"
                  >
                    <span aria-hidden="true">{STATE_GLYPH[e.state]} </span>
                    {stateText}
                  </span>
                </div>
                <p className="mt-0.5 line-clamp-1 text-xs text-ui-text-2">
                  {e.excerpt.length > 0 ? (
                    <InlineRedline ops={e.excerpt} name={e.authorName} at={e.at} color={e.color} />
                  ) : (
                    <>
                      {t(CHANGE_KEY[e.change] || 'bd.change.changed')}
                      {e.fieldLabel ? ` · ${e.fieldLabel}` : ''}
                    </>
                  )}
                </p>
                <div className="mt-0.5 flex items-center gap-1 text-xs text-ui-text-3">
                  <span className="min-w-0 flex-1 truncate">
                    {e.authorName || '—'}
                    {when ? ` · ${when}` : ''}
                  </span>
                  {e.pending.map((p) => (
                    <PendingActions
                      key={p.id}
                      p={p}
                      nodeId={e.nodeId}
                      onAction={(action, pp, nodeId) => api.act(action, pp, nodeId)}
                    />
                  ))}
                  {revertable && (
                    <Tooltip label={t('bd.act.revert')}>
                      <button
                        type="button"
                        className={linkBtn}
                        aria-label={`${t('bd.act.revert')}: ${label}`}
                        onClick={() => api.askRevert(e)}
                        data-testid={`changes-revert-${e.nodeId}`}
                      >
                        <span aria-hidden="true">↺</span>
                      </button>
                    </Tooltip>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </SidePanel>
  )
}
