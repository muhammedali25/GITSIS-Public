// ============================================================================
//  QueryBar.jsx — her tablonun üstündeki tek satırlık SORGU SATIRI (Adım 12, A2; sözleşme 19 §14.1).
//  Yazarken (≈250 ms gecikmeli, yarış korumalı) `POST …/query/validate`: sözdizimi renklendirme (ağaç düğümlerinin
//  position / end bilgisiyle), hata altı çizgisi + konumlu ileti + "bunu mu demek istediniz"; otomatik tamamlama
//  (şema bir kez, değer için `suggest`); Enter çalıştırır. Tablo besleme `useQueryTable` ile sayfada yapılır; bu bileşen
//  yalnız yazma / gösterim yüzeyidir. Klavye: ↑ ↓ öneri, Enter / Tab uygular, Esc kapatır; combobox / listbox aria.
// ============================================================================
import { BAR_ICONS } from '../common/actionIcons.js'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import useViewportPopup from '../../hooks/useViewportPopup.js'
import { useUiPref } from '../../utils/uiPrefs.js'
import { Menu } from '../ui/index.js'
import { IconSearch, IconClose, IconHistory } from '../common/Icons.jsx'
import useQuerySchema from '../../hooks/useQuerySchema.js'
import useQueryValidate from '../../hooks/useQueryValidate.js'
import useImeKeyDown from '../../hooks/useImeKeyDown.js'
import { suggestQuery } from '../../services/queryService.js'
import {
  applySuggestion,
  buildSuggestions,
  classifyQuery,
  completionContext,
  keywordGroup,
  lexLoose,
  pushHistory,
  remoteToItems,
} from '../../utils/queryLang.js'
import { isIncomplete, queryErrorText, queryWarningText } from './queryText.js'
import QueryHelp from './QueryHelp.jsx'
import QueryQuestion from './QueryQuestion.jsx'
import SaveGeneratedQuery from './SaveGeneratedQuery.jsx'
import { useExpertModule } from '../../hooks/useExpertModules.js'
import OutcomeIcon from '../ui/OutcomeIcon.jsx'
import { useSettledSignal } from '../ui/useOutcomeSignal.js'

const EMPTY_LIST = []

const CLS = {
  field: 'font-semibold text-ui-accent-soft-fg',
  op: 'text-ui-text-3',
  value: 'text-ui-ok',
  pred: 'italic text-ui-violet',
  kw: 'font-bold text-ui-warn',
  text: 'text-ui-text',
  punct: 'text-ui-text-3',
  plain: 'text-ui-text',
}
const ERR_CLS =
  'underline decoration-ui-err decoration-wavy decoration-2 underline-offset-4 bg-ui-err-bg/60'
const MONO = 'font-mono text-[13px] leading-5 tracking-normal [font-variant-ligatures:none]'

/** Süzgeç çipleri alanını sorgu etkinken devre dışı bırakır (görünür; yalnız renk değil — QueryBar etiketi de var). */
export function ChipsGuard({ active, children }) {
  const { t } = useLang()
  if (!active) return children
  return (
    <div
      data-testid="chips-disabled"
      aria-disabled="true"
      title={t('qry.chips.disabled')}
      className="pointer-events-none select-none opacity-50"
      {...{ inert: '' }}
    >
      {children}
    </div>
  )
}

/**
 * Sorgu satırı bir uzman modüldür ("query", varsayılan kapalı): kapalıyken çizilmez. Tek istisna
 * ETKİN bir sorgudur (paylaşılan `?query=` bağı ya da kayıtlı görünüm): satırlar süzülüyorken
 * kullanıcı bunu görebilmeli ve temizleyebilmelidir — görünmez süzgeç bırakılmaz.
 */
export default function QueryBar(props) {
  const on = useExpertModule('query', props.projectId)
  if (!on && !String(props.value || '').trim()) return null
  return <QueryBarInner {...props} />
}

function QueryBarInner({
  projectId,
  entity,
  navKey,
  value,
  onCommit,
  qb,
  chips = null, // { activeCount, convert(): { text, untranslated[] }, onClear() }
  note = null, // sayfaya özgü açıklama (ör. alan süzgeci)
}) {
  const { t, lang } = useLang()
  const { currentUser } = useAuth()
  const aiOn = useExpertModule('ai', projectId)
  const viewerId = currentUser?.id
  const uid = useId()
  const inputId = `${uid}-q`
  const listId = `${uid}-list`
  const statusId = `${uid}-status`
  const helpId = `${uid}-help`
  const inputRef = useRef(null)
  const hlRef = useRef(null)
  const boxRef = useRef(null)
  const listRef = useRef(null)
  const blurTimer = useRef(null)
  const [refreshed, armRefresh] = useSettledSignal(
    qb?.status === 'ready' ? true : qb?.status === 'error' ? false : null,
  )
  const [draft, setDraft] = useState(value || '')
  const [caret, setCaret] = useState((value || '').length)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [helpOpen, setHelpOpen] = useState(false)
  const [remote, setRemote] = useState({ key: '', items: [] })
  const [convertNote, setConvertNote] = useState('')
  const [generatedScope, setGeneratedScope] = useState('')
  const [history, setHistory] = useUiPref(`qhist:${navKey}`, EMPTY_LIST)
  const scope = JSON.stringify([projectId, entity, navKey, viewerId])
  const { schema } = useQuerySchema(projectId, entity)
  const { result: validated, pending } = useQueryValidate({ projectId, entity, text: draft })

  // Dışarıdan değişen sorgu (kayıtlı görünüm, URL, geçmiş) taslağı günceller.
  useEffect(() => {
    setDraft(value || '')
    setCaret((value || '').length)
  }, [scope, value])
  useEffect(() => setGeneratedScope(''), [scope])

  // Başarıyla çalışan sorgu geçmişe yazılır (kullanıcı + tablo başına son 10).
  const lastPushed = useRef('')
  useEffect(() => {
    const q = (value || '').trim()
    if (qb?.status === 'ready' && q && lastPushed.current !== q) {
      lastPushed.current = q
      setHistory(pushHistory(history, q))
    }
    // history'yi bağımlılığa koymak her yazımda yeniden tetikler
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qb?.status, value])

  const syncScroll = useCallback(() => {
    const el = inputRef.current
    if (el && hlRef.current) hlRef.current.style.transform = `translateX(${-el.scrollLeft}px)`
  }, [])
  useEffect(() => {
    const id = requestAnimationFrame(syncScroll)
    return () => cancelAnimationFrame(id)
  }, [draft, caret, syncScroll])

  const fresh = validated && validated.text === draft ? validated : null
  const runError = draft.trim() === (value || '').trim() && qb?.error ? qb.error : null
  const shownError = fresh?.error || runError || null
  // Yazım sürerken sonda biten hata kırmızı alarm değildir: "henüz tamamlanmadı" (nötr ton, alt çizgi yok).
  const incomplete = Boolean(fresh?.error) && !runError && isIncomplete(fresh.error, draft)
  const parts = useMemo(
    () =>
      classifyQuery(draft, {
        tree: fresh?.tree || null,
        error: incomplete ? null : shownError,
        schema,
      }),
    [draft, fresh, shownError, incomplete, schema],
  )

  // --- Öneriler ----------------------------------------------------------------
  const cancelBlur = useCallback(() => {
    clearTimeout(blurTimer.current)
    blurTimer.current = null
  }, [])
  useEffect(() => cancelBlur, [cancelBlur])

  const ctx = useMemo(
    () => (schema ? completionContext(draft, caret, schema) : null),
    [draft, caret, schema],
  )
  const built = useMemo(
    () =>
      ctx && schema ? buildSuggestions(ctx, schema, { lang }) : { items: [], needsRemote: null },
    [ctx, schema, lang],
  )
  const remoteNeed = built.needsRemote
  const remoteKey = remoteNeed ? `${remoteNeed.field}\u0001${remoteNeed.prefix}` : ''
  useEffect(() => {
    if (!remoteNeed || !projectId) return undefined
    let alive = true
    const timer = setTimeout(async () => {
      try {
        const r = await suggestQuery(projectId, entity, remoteNeed.field, remoteNeed.prefix)
        if (alive)
          setRemote({ key: remoteKey, items: remoteToItems(r?.values, remoteNeed.ctx, lang) })
      } catch {
        if (alive) setRemote({ key: remoteKey, items: [] })
      }
    }, 150)
    return () => {
      alive = false
      clearTimeout(timer)
    }
    // remoteKey kimliği alan + önek için yeterli
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remoteKey, projectId, entity, lang])
  const items = useMemo(() => {
    const extra = remoteKey && remote.key === remoteKey ? remote.items : EMPTY_LIST
    const seen = new Set(built.items.map((i) => i.insert))
    return [...built.items, ...extra.filter((i) => !seen.has(i.insert))].slice(0, 40)
  }, [built, remote, remoteKey])
  const popupOpen = open && items.length > 0
  useViewportPopup(popupOpen, boxRef, listRef, { align: 'start' })
  useEffect(() => setActive(-1), [items.length, draft, caret])

  const commit = (text) => {
    const q = String(text ?? draft).trim()
    setOpen(false)
    setConvertNote('')
    if (q === (value || '').trim()) {
      // Aynı sorgu: yeniden çalıştır (veri tazelensin).
      if (q) qb?.refetch?.()
      return
    }
    onCommit(q)
  }
  const accept = (item) => {
    const next = applySuggestion(draft, item)
    setDraft(next.text)
    setCaret(next.caret)
    setOpen(true)
    requestAnimationFrame(() => {
      const el = inputRef.current
      if (!el) return
      el.focus()
      el.setSelectionRange(next.caret, next.caret)
      syncScroll()
    })
  }
  const queryKeys = useImeKeyDown((e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!items.length) return
      e.preventDefault()
      if (!popupOpen) {
        setOpen(true)
        setActive(e.key === 'ArrowDown' ? 0 : items.length - 1)
        return
      }
      setActive((a) =>
        e.key === 'ArrowDown' ? (a + 1) % items.length : (a - 1 + items.length) % items.length,
      )
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (popupOpen && active >= 0) accept(items[active])
      else commit(draft)
    } else if (e.key === 'Tab') {
      if (popupOpen && !e.shiftKey) {
        e.preventDefault()
        accept(items[active >= 0 ? active : 0])
      }
    } else if (e.key === 'Escape') {
      if (popupOpen) {
        e.preventDefault()
        e.stopPropagation()
        setOpen(false)
      }
    } else if (e.key === ' ' && e.ctrlKey) {
      e.preventDefault()
      setOpen(true)
    }
  })
  const track = (e) => {
    setCaret(e.target.selectionStart ?? e.target.value.length)
    syncScroll()
  }
  const clear = () => {
    setDraft('')
    setCaret(0)
    setConvertNote('')
    setGeneratedScope('')
    onCommit('')
    inputRef.current?.focus()
  }

  const acceptGenerated = (query) => {
    setDraft(query)
    setCaret(query.length)
    setGeneratedScope(scope)
    setOpen(false)
    requestAnimationFrame(() => inputRef.current?.focus())
  }
  const fixWith = (sug) => {
    if (shownError?.position == null) return
    const from = shownError.position
    const to = from + Math.max(1, shownError.length || 1)
    const next = draft.slice(0, from) + sug + draft.slice(to)
    setDraft(next)
    setCaret(from + sug.length)
    inputRef.current?.focus()
  }
  const convertChips = () => {
    if (!chips) return
    const { text, untranslated } = chips.convert()
    if (text) {
      const cur = draft.trim()
      const hasOr = lexLoose(cur).some(
        (tk) => tk.type === 'word' && keywordGroup(tk.value) === 'or',
      )
      const next = cur ? `${hasOr ? `(${cur})` : cur} AND ${text}` : text
      setDraft(next)
      setCaret(next.length)
      onCommit(next)
    }
    if (untranslated.length) {
      setConvertNote(
        t('qry.chips.partial', {
          list: untranslated.map((k) => t(`qry.chips.name.${k}`)).join(', '),
        }),
      )
    } else {
      setConvertNote('')
      chips.onClear?.()
    }
  }

  const errText = shownError ? queryErrorText(shownError, t, lang) : null
  const stats = qb?.stats
  const committedActive = Boolean(qb?.active)
  const normalizedText =
    (fresh && fresh.valid && fresh.normalized) || (committedActive && qb?.normalized) || ''
  const warnings = [
    ...(fresh?.warnings || []),
    ...(!fresh && committedActive ? qb?.warnings || [] : []),
  ]
  const placeholder = useMemo(() => {
    const ex = schema?.examples?.[0]
    const sample = ex ? ex[lang] || ex.tr : lang === 'tr' ? 'güncelleme >= -7d' : 'updated >= -7d'
    return t('qry.placeholder', { example: sample })
  }, [schema, lang, t])

  const historyItems = (history || EMPTY_LIST).map((q) => ({
    key: q,
    label: q.length > 80 ? `${q.slice(0, 77)}…` : q,
    onSelect: () => {
      setDraft(q)
      setCaret(q.length)
      onCommit(q)
    },
  }))

  return (
    <section aria-label={t('qry.label')} data-testid="query-bar" className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={inputId} className="sr-only">
          {t('qry.label')}
        </label>
        <div ref={boxRef} className="relative min-w-[260px] flex-1">
          <div
            className={`relative flex h-9 items-center overflow-hidden rounded-md border bg-ui-surface ${shownError && !incomplete ? 'border-ui-err' : 'border-ui-field'} focus-within:ring-2 focus-within:ring-ui-focus`}
          >
            <span aria-hidden="true" className="pl-2.5 pr-1 text-ui-text-3">
              <IconSearch size={15} />
            </span>
            <div className="relative h-full min-w-0 flex-1">
              <div
                aria-hidden="true"
                data-testid="query-highlight"
                className="pointer-events-none absolute inset-y-0 left-0 flex items-center overflow-hidden pr-2.5"
              >
                <span ref={hlRef} className={`whitespace-pre ${MONO}`}>
                  {parts.map((p, i) => (
                    <span
                      key={`${p.start}-${i}`}
                      data-cls={p.cls}
                      data-err={p.err ? '1' : undefined}
                      className={`${CLS[p.cls] || CLS.plain} ${p.err ? ERR_CLS : ''}`}
                    >
                      {p.text || (p.err ? ' ' : '')}
                    </span>
                  ))}
                </span>
              </div>
              <input
                ref={inputRef}
                id={inputId}
                type="text"
                spellCheck={false}
                autoComplete="off"
                autoCapitalize="off"
                role="combobox"
                aria-expanded={popupOpen}
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={
                  popupOpen && active >= 0 ? `${uid}-opt-${active}` : undefined
                }
                aria-describedby={statusId}
                aria-invalid={shownError && !incomplete ? 'true' : undefined}
                data-testid="query-input"
                value={draft}
                placeholder={placeholder}
                maxLength={2000}
                onChange={(e) => {
                  setDraft(e.target.value)
                  setCaret(e.target.selectionStart ?? e.target.value.length)
                  setOpen(true)
                }}
                {...queryKeys}
                onKeyUp={track}
                onClick={track}
                onSelect={track}
                onScroll={syncScroll}
                onFocus={() => {
                  cancelBlur()
                  setOpen(true)
                }}
                onBlur={() => {
                  cancelBlur()
                  blurTimer.current = setTimeout(() => {
                    blurTimer.current = null
                    setOpen(false)
                  }, 120)
                }}
                className={`${MONO} relative h-full w-full min-w-0 bg-transparent pr-2.5 text-transparent caret-ui-text outline-none selection:bg-ui-accent/30 placeholder:text-ui-text-3`}
              />
            </div>
          </div>
          {popupOpen && (
            <ul
              ref={listRef}
              id={listId}
              style={{ width: boxRef.current?.offsetWidth }}
              role="listbox"
              aria-label={t('qry.suggest.label')}
              data-testid="query-suggestions"
              className="fixed z-40 !max-h-64 overflow-auto rounded-md border border-ui-line bg-ui-surface py-1 shadow-e2"
            >
              {items.map((it, i) => (
                <li
                  key={it.id}
                  id={`${uid}-opt-${i}`}
                  role="option"
                  aria-selected={i === active}
                  data-testid="query-suggestion"
                  onMouseDown={(e) => {
                    e.preventDefault()
                    accept(it)
                  }}
                  onMouseEnter={() => setActive(i)}
                  className={`flex cursor-pointer items-baseline gap-2 px-2.5 py-1 text-[13px] ${i === active ? 'bg-ui-accent-soft text-ui-accent-soft-fg' : 'text-ui-text'}`}
                >
                  <span className="w-[4.5rem] shrink-0 text-[10px] font-bold uppercase tracking-wide text-ui-text-3">
                    {t(`qry.sug.${it.kind}`)}
                  </span>
                  <span className="truncate font-mono">{it.label}</span>
                  {it.detail && (
                    <span className="truncate text-xs text-ui-text-3">{it.detail}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
        <button
          type="button"
          onClick={() => commit(draft)}
          data-testid="query-run"
          className="ui-focus inline-flex h-9 items-center gap-1.5 rounded-md bg-ui-accent px-3 text-[13px] font-semibold text-ui-accent-fg hover:brightness-110"
        >
          {t('qry.run')}
        </button>
        {/* "Soru sor" yerel modelle çalışır: yapay zekâ uzman modülü açıkken sunulur. */}
        {aiOn && (
          <QueryQuestion
            key={scope}
            projectId={projectId}
            entity={entity}
            navKey={navKey}
            viewerId={viewerId}
            enabled={Boolean(schema && viewerId)}
            onUse={acceptGenerated}
          />
        )}
        {generatedScope === scope && navKey && draft.trim() && (
          <SaveGeneratedQuery
            key={JSON.stringify([scope, draft.trim()])}
            projectId={projectId}
            navKey={navKey}
            viewerId={viewerId}
            query={draft.trim()}
            valid={fresh?.valid === true}
          />
        )}
        {(value || draft) && (
          <button
            type="button"
            onClick={clear}
            data-testid="query-clear"
            aria-label={t('qry.clear')}
            title={t('qry.clear')}
            className="ui-focus inline-flex h-9 items-center gap-1 rounded-md border border-ui-field bg-ui-surface px-2.5 text-[13px] font-semibold text-ui-text hover:bg-ui-surface-2"
          >
            <IconClose size={14} /> <span className="hidden md:inline">{t('qry.clear')}</span>
          </button>
        )}
        {chips && chips.activeCount > 0 && (
          <button
            type="button"
            onClick={convertChips}
            data-testid="query-convert"
            className="ui-focus inline-flex h-9 items-center rounded-md border border-ui-field bg-ui-surface px-2.5 text-[13px] font-semibold text-ui-text hover:bg-ui-surface-2"
          >
            {t('qry.chips.convert')}
          </button>
        )}
        <Menu
          label={t('qry.history')}
          trigger={<IconHistory size={16} />}
          items={
            historyItems.length
              ? historyItems
              : [{ key: 'none', label: t('qry.history.empty'), disabled: true, onSelect: () => {} }]
          }
          align="end"
          buttonProps={{ 'data-testid': 'query-history' }}
        />
        <button
          type="button"
          aria-expanded={helpOpen}
          aria-controls={helpId}
          data-testid="query-help-toggle"
          data-icon-only=""
          onClick={() => setHelpOpen((v) => !v)}
          className="ui-focus inline-flex h-9 items-center rounded-md border border-ui-field bg-ui-surface px-2.5 text-[13px] font-semibold text-ui-text hover:bg-ui-surface-2"
        >
          <BAR_ICONS.help size={16} />
          {t('qry.help')}
        </button>
      </div>

      <div id={statusId} className="space-y-1 text-[12px]" aria-live="polite">
        {errText && incomplete && (
          <div
            role="status"
            data-testid="query-incomplete"
            className="rounded border border-ui-info/40 bg-ui-info-bg px-2 py-1 text-ui-info"
          >
            <span aria-hidden="true">… </span>
            <span className="font-bold">{t('qry.incomplete')}</span>
            {errText.expected.length > 0 && (
              <span className="ml-2">
                {t('qry.err.expected', { list: errText.expected.join(', ') })}
              </span>
            )}
          </div>
        )}
        {errText && !incomplete && (
          <div
            role="alert"
            data-testid="query-error"
            className="rounded border border-ui-err/50 bg-ui-err-bg px-2 py-1 text-ui-err"
          >
            <span aria-hidden="true">✖ </span>
            <span className="font-bold">{errText.heading}</span>
            {errText.where && <span className="font-semibold"> — {errText.where}</span>}
            {errText.detail && <span>: {errText.detail}</span>}
            {errText.suggestions.length > 0 && (
              <span className="ml-2">
                {t('qry.err.didYouMean')}{' '}
                {errText.suggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    data-testid="query-suggest-fix"
                    onClick={() => fixWith(s)}
                    className="ui-focus mx-0.5 rounded border border-ui-err/60 bg-ui-surface px-1.5 font-mono font-semibold hover:bg-ui-err-bg"
                  >
                    {s}
                  </button>
                ))}
              </span>
            )}
            {errText.expected.length > 0 && (
              <span className="ml-2 text-ui-text-2">
                {t('qry.err.expected', { list: errText.expected.join(', ') })}
              </span>
            )}
          </div>
        )}
        {warnings.map((w, i) => (
          <div
            key={i}
            role="status"
            data-testid="query-warning"
            className="rounded border border-ui-warn/50 bg-ui-warn-bg px-2 py-1 text-ui-warn"
          >
            <span aria-hidden="true">⚠ </span>
            {queryWarningText(w, t)}
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-ui-text-3">
          {committedActive && (
            <span
              data-testid="query-active"
              className="inline-flex items-center gap-1 rounded bg-ui-accent-soft px-1.5 py-0.5 font-semibold text-ui-accent-soft-fg"
            >
              <span aria-hidden="true">●</span> {t('qry.active')} — {t('qry.chips.disabled')}
            </span>
          )}
          {pending && <span>{t('qry.validating')}</span>}
          {committedActive && qb?.status === 'loading' && (
            <span role="status">{t('qry.loading')}</span>
          )}
          {committedActive && qb?.status === 'ready' && (
            <span data-testid="query-stats" role="status">
              {t('qry.count', { n: qb.total })}
              {stats?.ms != null && ` · ${t('qry.ms', { ms: stats.ms })}`}
              {qb.rows.length < qb.total &&
                ` · ${t('qry.shown', { shown: qb.rows.length, total: qb.total })}`}
            </span>
          )}
          {committedActive && qb?.status === 'ready' && (
            <button
              type="button"
              onClick={() => {
                armRefresh()
                qb.refetch()
              }}
              aria-label={t('qry.refresh')}
              title={t('qry.refresh')}
              className="ui-focus inline-flex items-center gap-1 rounded px-1 hover:bg-ui-surface-3"
            >
              <OutcomeIcon an="yenile" signal={refreshed} size={12} /> {t('qry.refresh')}
            </button>
          )}
          {normalizedText && (
            <span
              data-testid="query-normalized"
              className="flex min-w-0 max-w-full items-baseline gap-1"
            >
              <span>{t('qry.normalized')}:</span>
              <span
                role="region"
                tabIndex={0}
                aria-label={t('qry.normalized')}
                className="ui-focus min-w-0 select-all overflow-x-auto whitespace-pre rounded font-mono text-ui-text-2"
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
                    e.preventDefault()
                    e.stopPropagation()
                    window.getSelection()?.selectAllChildren(e.currentTarget)
                  }
                }}
              >
                <code>{normalizedText}</code>
              </span>
            </span>
          )}
          {committedActive && qb?.terms?.length > 0 && (
            <span data-testid="query-terms">
              {t('qry.terms')}{' '}
              {qb.terms.map((term) => (
                <mark
                  key={term}
                  className="mx-0.5 rounded bg-ui-warn-bg px-1 font-semibold text-ui-warn"
                >
                  {term}
                </mark>
              ))}
            </span>
          )}
        </div>
        {convertNote && (
          <div role="status" data-testid="query-convert-note" className="text-ui-warn">
            ⚠ {convertNote}
          </div>
        )}
        {note && <div className="text-ui-text-3">{note}</div>}
      </div>

      {helpOpen && (
        <QueryHelp
          id={helpId}
          schema={schema}
          onClose={() => setHelpOpen(false)}
          onUseExample={(text) => {
            setDraft(text)
            setCaret(text.length)
            setHelpOpen(false)
            inputRef.current?.focus()
          }}
        />
      )}
    </section>
  )
}
