// ============================================================================
//  DocumentItemsPanel.jsx  —  Belgeyi aday maddelere bolup COKLU secimle gereksinim olusturur.
//  * Madde cikarma: utils/documentItems.js (numarali maddeler, "-malidir/shall" cumleleri,
//    tablo satirlari; basliklar bolum baglami olur).
//  * Secim: madde basina kutu, tumunu/hicbirini, BOLUMe gore, shift-tikla aralik,
//    "gereksinim gibi gorunenler" suzgeci, arama.
//  * Toplu duzenleme: secilenlere alan atama; satirda baslik/metin duzeltme.
//  * Olusturma: TEK istek (POST /requirements/bulk) — tek transaction, ayni batchId altinda audit;
//    her madde kaynak izlenebilirligini (belge, alinti, konum) korur; mevcut gereksinimlerle
//    ayni metin uyarilir; sonucta satir bazli ozet gosterilir.
// ============================================================================
import { useMemo, useRef, useState } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { bulkCreateRequirements } from '../../services/dataService.js'
import { guessCategory } from '../../services/documentService.js'
import { getModel } from '../../utils/dataModelStore.js'
import useDataModel from '../../hooks/useDataModel.js'
import { deriveItemTitle, extractCandidates, findDuplicates } from '../../utils/documentItems.js'
import { normalizeField } from '../../utils/valueLabels.js'
import { foldLoose } from '../../utils/search.js'

const PAGE = 150
const newBatchId = () =>
  globalThis.crypto?.randomUUID?.() ||
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
  })

export const guessRequirementType = () => getModel().authoringType('requirement')

export default function DocumentItemsPanel({ doc, text, onCreated }) {
  const { model } = useDataModel()
  const { projectId, requirements, fields, refresh } = useApp()
  const { can } = useAuth()
  const { t } = useLang()
  const type = model.authoringType('requirement', can)
  const permitted = Boolean(type)
  const { items } = useMemo(() => extractCandidates(text), [text])
  const duplicates = useMemo(
    () => findDuplicates(items, requirements || [], doc?.id || null),
    [items, requirements, doc?.id],
  )
  const likelyCount = items.filter((i) => i.likely).length
  const [likelyOnly, setLikelyOnly] = useState(likelyCount > 0)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(
    () => new Set(items.filter((i) => i.likely && !duplicates[i.id]).map((i) => i.id)),
  )
  const [overrides, setOverrides] = useState({})
  const [shown, setShown] = useState(PAGE)
  const [editing, setEditing] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [outcome, setOutcome] = useState(null) // { batchId, created, failed, skipped, byRef }
  const [bulkField, setBulkField] = useState('')
  const last = useRef(null)

  const done = outcome?.byRef || {}
  const view = useMemo(() => {
    const q = foldLoose(query).trim()
    return items.filter(
      (i) =>
        (!likelyOnly || i.likely) &&
        (!q || foldLoose(`${i.number} ${i.text} ${i.section}`).includes(q)),
    )
  }, [items, likelyOnly, query])
  const pageItems = view.slice(0, shown)
  const selectable = (i) => !done[i.id]?.id
  const selectedCount = items.filter((i) => selected.has(i.id) && selectable(i)).length
  const setRows = (rows, on) =>
    setSelected((prev) => {
      const next = new Set(prev)
      for (const r of rows) {
        if (!selectable(r)) continue
        if (on) next.add(r.id)
        else next.delete(r.id)
      }
      return next
    })
  const onToggle = (item, index, event) => {
    const on = event.target.checked
    if (event.nativeEvent?.shiftKey && last.current !== null && last.current !== index) {
      const [a, b] = last.current < index ? [last.current, index] : [index, last.current]
      setRows(pageItems.slice(a, b + 1), on)
    } else setRows([item], on)
    last.current = index
  }
  const patch = (id, change) =>
    setOverrides((prev) => ({ ...prev, [id]: { ...prev[id], ...change } }))
  const applyBulk = () => {
    for (const item of items) {
      if (!selected.has(item.id) || !selectable(item)) continue
      const change = {}
      if (bulkField) change.field = bulkField === '__none' ? '' : bulkField
      patch(item.id, change)
    }
  }
  const sectionRows = (key) => pageItems.filter((i) => i.section === key)

  const create = async () => {
    const chosen = items.filter((i) => selected.has(i.id) && selectable(i))
    if (!type || !chosen.length) return
    setBusy(true)
    setError('')
    const batchId = newBatchId()
    const payload = chosen.map((item) => ({
      ref: item.id,
      type,
      title: overrides[item.id]?.title ?? deriveItemTitle(item.text, item.number),
      description: overrides[item.id]?.text ?? item.text,
      field: overrides[item.id]?.field || guessCategory(item.text),
      ...(doc?.id
        ? {
            sourceDocumentId: doc.id,
            sourceQuote: item.quote,
            sourceStart: item.start,
            sourceEnd: item.end,
          }
        : {}),
    }))
    try {
      // Cok buyuk secimler 500'luk parcalara bolunur; ayni batchId ile audit'te tek grup kalir.
      const merged = { batchId, created: 0, failed: 0, skipped: 0, byRef: { ...done } }
      for (let i = 0; i < payload.length; i += 500) {
        const res = await bulkCreateRequirements(projectId, {
          items: payload.slice(i, i + 500),
          batchId,
        })
        merged.created += res.created
        merged.failed += res.failed
        merged.skipped += res.skipped
        for (const r of res.results) merged.byRef[r.ref] = r
      }
      setOutcome(merged)
      setSelected((prev) => {
        const next = new Set(prev)
        for (const [ref, r] of Object.entries(merged.byRef)) if (r.id) next.delete(ref)
        return next
      })
      await refresh()
      onCreated?.(merged)
    } catch (e) {
      setError(e?.message || t('ditems.failed'))
    } finally {
      setBusy(false)
    }
  }

  if (!items.length)
    return (
      <p
        role="status"
        className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-ui-warn-bg dark:text-ui-warn"
      >
        {t('ditems.none')}
      </p>
    )
  return (
    <div className="space-y-3" data-testid="doc-items-panel">
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm dark:border-slate-700 dark:bg-slate-800/40">
        <span data-testid="ditems-summary">
          {t('ditems.summary', {
            total: items.length,
            likely: likelyCount,
            selected: selectedCount,
          })}
        </span>
        <input
          className="input !w-56 !py-1"
          aria-label={t('ditems.search')}
          data-ot-arama=""
          placeholder={t('ditems.search')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={likelyOnly}
            onChange={(e) => setLikelyOnly(e.target.checked)}
          />
          {t('ditems.likelyOnly')}
        </label>
        <button type="button" className="btn-secondary btn-sm" onClick={() => setRows(view, true)}>
          {t('ditems.selectAll', { n: view.length })}
        </button>
        <button
          type="button"
          className="btn-secondary btn-sm"
          onClick={() => setRows(items, false)}
        >
          {t('ditems.selectNone')}
        </button>
        <button
          type="button"
          className="btn-secondary btn-sm"
          onClick={() =>
            setRows(
              view.filter((i) => i.likely && !duplicates[i.id]),
              true,
            )
          }
        >
          {t('ditems.selectLikely')}
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="font-semibold">{t('ditems.bulkEdit', { n: selectedCount })}</span>
        {(fields || []).length > 0 && (
          <select
            className="input !w-auto !py-1"
            aria-label={t('ditems.bulkField')}
            value={bulkField}
            onChange={(e) => setBulkField(e.target.value)}
          >
            <option value="">{t('ditems.bulkField')}</option>
            {(fields || []).map((f) => (
              <option key={f.id || f.name} value={f.name}>
                {normalizeField(f.name)}
              </option>
            ))}
          </select>
        )}
        <button
          type="button"
          className="btn-secondary btn-sm"
          disabled={!selectedCount || !bulkField}
          onClick={applyBulk}
        >
          {t('ditems.apply')}
        </button>
        <button
          type="button"
          className="btn-primary ml-auto"
          disabled={busy || !selectedCount || !permitted}
          onClick={create}
        >
          {busy
            ? t('ditems.creating', { n: selectedCount })
            : t('ditems.create', { n: selectedCount })}
        </button>
      </div>
      {!permitted && (
        <p className="text-xs text-amber-700 dark:text-ui-warn">{t('ditems.noPermission')}</p>
      )}
      {error && (
        <p
          role="alert"
          className="rounded bg-rose-50 p-2 text-sm text-rose-700 dark:bg-ui-err-bg dark:text-ui-err"
        >
          {error}
        </p>
      )}
      {outcome && (
        <div
          role="status"
          data-testid="ditems-outcome"
          className="rounded border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200"
        >
          {t('ditems.outcome', outcome)}
          <span className="ml-2 text-xs opacity-70">
            {t('ditems.batch', { id: outcome.batchId.slice(0, 8) })}
          </span>
          {Object.values(outcome.byRef).filter((r) => r.status === 'error').length > 0 && (
            <ul className="mt-1 list-disc pl-5 text-rose-700 dark:text-ui-err">
              {Object.values(outcome.byRef)
                .filter((r) => r.status === 'error')
                .map((r) => (
                  <li key={r.ref}>
                    {items.find((i) => i.id === r.ref)?.text.slice(0, 60)}… — {r.error}
                  </li>
                ))}
            </ul>
          )}
        </div>
      )}

      <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
        {pageItems.map((item, index) => {
          const prevSection = index > 0 ? pageItems[index - 1].section : null
          const sec = item.section !== prevSection
          const res = done[item.id]
          const dup = res?.id ? null : duplicates[item.id]
          const rows = sec ? sectionRows(item.section) : []
          const allSec = rows.length > 0 && rows.every((r) => selected.has(r.id) || !selectable(r))
          return (
            <li key={item.id}>
              {sec && (
                <div className="flex items-center gap-2 bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  <label className="ui-check-hit">
                    <input
                      type="checkbox"
                      aria-label={t('ditems.selectSection', { name: item.section || '—' })}
                      checked={allSec}
                      onChange={(e) => setRows(rows, e.target.checked)}
                    />
                  </label>
                  § {item.section || t('ditems.noSection')}
                  <span className="font-normal text-slate-400">({rows.length})</span>
                </div>
              )}
              <div
                className={
                  'flex items-start gap-3 px-3 py-2 ' +
                  (res?.id ? 'bg-emerald-50/60 dark:bg-emerald-950/20' : '')
                }
              >
                <label className="ui-check-hit -mt-0.5">
                  <input
                    type="checkbox"
                    aria-label={t('ditems.selectItem', { n: index + 1 })}
                    disabled={!selectable(item) || busy}
                    checked={selected.has(item.id) && selectable(item)}
                    onChange={(e) => onToggle(item, index, e)}
                  />
                </label>
                <div className="min-w-0 flex-1">
                  {editing === item.id ? (
                    <div className="space-y-1">
                      <input
                        className="input !py-1"
                        aria-label={t('ditems.title')}
                        value={overrides[item.id]?.title ?? deriveItemTitle(item.text, item.number)}
                        onChange={(e) => patch(item.id, { title: e.target.value })}
                      />
                      <textarea
                        className="input"
                        rows={3}
                        aria-label={t('ditems.text')}
                        value={overrides[item.id]?.text ?? item.text}
                        onChange={(e) => patch(item.id, { text: e.target.value })}
                      />
                      <button
                        type="button"
                        className="btn-ghost text-xs"
                        onClick={() => setEditing(null)}
                      >
                        {t('ditems.editDone')}
                      </button>
                    </div>
                  ) : (
                    <>
                      <p className="text-sm text-slate-800 dark:text-slate-100">
                        {item.number && (
                          <span className="mr-2 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {item.number}
                          </span>
                        )}
                        {overrides[item.id]?.text ?? item.text}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                        <span>{t(`ditems.kind.${item.kind}`)}</span>
                        {!item.likely && (
                          <span className="text-slate-400">{t('ditems.unlikely')}</span>
                        )}
                        {dup && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                            {t('ditems.duplicate', { id: dup })}
                          </span>
                        )}
                        {res?.id && (
                          <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-semibold text-emerald-800 dark:bg-ui-ok-bg dark:text-ui-ok">
                            ✓ {res.text_id}
                          </span>
                        )}
                        {res?.status === 'error' && (
                          <span className="rounded bg-rose-100 px-1.5 py-0.5 font-semibold text-rose-700 dark:bg-ui-err-bg dark:text-ui-err">
                            ✗ {res.error}
                          </span>
                        )}
                        {selectable(item) && (
                          <button
                            type="button"
                            className="underline"
                            onClick={() => setEditing(item.id)}
                          >
                            {t('ditems.edit')}
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </li>
          )
        })}
        {!view.length && (
          <li className="p-6 text-center text-sm text-slate-500">{t('ditems.emptyFilter')}</li>
        )}
      </ul>
      {view.length > pageItems.length && (
        <button type="button" className="btn-secondary" onClick={() => setShown((n) => n + PAGE)}>
          {t('ditems.more', {
            n: Math.min(PAGE, view.length - pageItems.length),
            total: view.length,
          })}
        </button>
      )}
    </div>
  )
}
