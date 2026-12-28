// ============================================================================
//  CaptureRuleTester.jsx — Canlı deneme bölmesi (13 §5.4 POST /ingestion/preview, yazmaz). Kütüphaneden
//  bir dosya seçilir; kurallar değiştikçe (geçerliyse) kısa gecikmeyle ya da düğmeyle yeniden denenir.
//  Gösterir: adaylar (sınıf, güven, eşleşen kural), kural başına isabet, yerleşik kural sayıları,
//  yok sayılan satırlar, eşleşmeyen metin ve vurgulu kaynak metin. Hatalar kodludur (RULES_TIMEOUT ...).
// ============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import WorkbookLossNotice from '../importHub/WorkbookLossNotice.jsx'
import { Badge, Button, Select } from '../ui/index.js'
import { buildSegments } from '../documents/DocumentTextView.jsx'
import { ruleLabel } from '../chain/chainUtils.js'
import { plannedMethodsLabel } from '../../utils/plannedMethods.js'
import { libraryFile } from '../../utils/libraryFile.js'
import { getDocumentText } from '../../services/dataService.js'
import * as svc from '../../services/templateService.js'
import {
  previewBody,
  previewRanges,
  rulesProblems,
  tplErrorText,
} from '../../utils/templateUtils.js'

const CLS_TONE = { requirement: 'accent', information: 'info', heading: 'violet' }
const TEXT_EXT = /\.(pdf|docx|xlsx|csv|txt|md|png|jpe?g|tiff?)$/i
const SHOW = 60

export default function CaptureRuleTester({
  projectId,
  rules,
  documents = [],
  sourceDocumentId = '',
  onSourceChange,
  previousDocumentId = '',
  onTextLoaded,
  auto = true,
}) {
  const { t, lang } = useLang()
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState('candidates')
  const [text, setText] = useState('')
  const [filter, setFilter] = useState('')
  const [more, setMore] = useState({})
  const seq = useRef(0)
  const problems = useMemo(() => rulesProblems(rules), [rules])
  const valid = problems.length === 0
  const files = useMemo(() => documents.filter((d) => TEXT_EXT.test(d.fileName || '')), [documents])

  const run = useCallback(async () => {
    if (!sourceDocumentId || !valid) return
    const my = ++seq.current
    setBusy(true)
    setError('')
    try {
      const r = await svc.previewIngestion(
        projectId,
        previewBody({ sourceDocumentId, rules, previousDocumentId }),
      )
      if (my === seq.current) setResult(r)
    } catch (e) {
      if (my === seq.current) {
        setResult(null)
        setError(tplErrorText(e, t))
      }
    } finally {
      if (my === seq.current) setBusy(false)
    }
  }, [projectId, sourceDocumentId, rules, previousDocumentId, valid, t])

  // Kural değişince (geçerliyse) kısa gecikmeyle yeniden dene.
  useEffect(() => {
    if (!auto || !sourceDocumentId || !valid) return undefined
    const h = setTimeout(run, 700)
    return () => clearTimeout(h)
  }, [auto, run, sourceDocumentId, valid])

  // Kaynak metni (tablo başlığı algılama ve vurgu için) bir kez yüklenir.
  useEffect(() => {
    let off = false
    setText('')
    if (!sourceDocumentId) return undefined
    Promise.resolve(getDocumentText(projectId, sourceDocumentId))
      .then((d) => {
        if (off) return
        setText(d?.text || '')
        onTextLoaded?.(d?.text || '')
      })
      .catch(() => {})
    return () => {
      off = true
    }
    // onTextLoaded çağıranın sorumluluğundadır
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, sourceDocumentId])

  const stats = result?.stats
  const summary = result?.summary || {}
  const candidates = useMemo(() => {
    const list = result?.candidates || []
    return filter ? list.filter((c) => c.classification === filter) : list
  }, [result, filter])
  const segments = useMemo(
    () => (tab === 'text' && text ? buildSegments(text, previewRanges(result)) : []),
    [tab, text, result],
  )
  const tabs = [
    ['candidates', t('tpl.cap.test.tab.candidates'), result?.candidates?.length ?? 0],
    ['hits', t('tpl.cap.test.tab.hits'), stats?.rules?.length ?? 0],
    ['ignored', t('tpl.cap.test.tab.ignored'), stats?.ignoredTotal ?? 0],
    ['unmatched', t('tpl.cap.test.tab.unmatched'), result?.unmatched?.length ?? 0],
    ['text', t('tpl.cap.test.tab.text'), null],
  ]
  const lim = (k, list) => list.slice(0, SHOW + (more[k] || 0))
  const moreBtn = (k, list) =>
    list.length > SHOW + (more[k] || 0) && (
      <Button
        size="sm"
        className="mt-2"
        onClick={() => setMore((m) => ({ ...m, [k]: (m[k] || 0) + 200 }))}
      >
        {t('tpl.cap.test.more', { n: list.length - SHOW - (more[k] || 0) })}
      </Button>
    )

  return (
    <section
      aria-labelledby="cap-test-h"
      data-testid="capture-tester"
      className="rounded-lg border border-ui-line bg-ui-surface"
    >
      <header className="flex flex-wrap items-end gap-3 border-b border-ui-line px-3 py-2">
        <h3 id="cap-test-h" className="text-[13px] font-bold text-ui-text">
          {t('tpl.cap.test.title')}
        </h3>
        <div className="min-w-[260px]">
          <label
            htmlFor="cap-test-file"
            className="mb-0.5 block text-[11px] font-semibold text-ui-text-3"
          >
            {t('tpl.cap.test.file')}
          </label>
          <Select
            id="cap-test-file"
            value={sourceDocumentId}
            onChange={(e) => onSourceChange?.(e.target.value)}
            data-testid="tester-file"
          >
            <option value="">{t('tpl.cap.test.pick')}</option>
            {files.map((d) => (
              <option key={d.id} value={d.id}>
                {libraryFile(d, t).fileName}
              </option>
            ))}
          </Select>
        </div>
        <Button
          variant="primary"
          disabled={!sourceDocumentId || !valid}
          loading={busy}
          onClick={run}
          data-testid="tester-run"
        >
          {t('tpl.cap.test.run')}
        </Button>
        {!valid && (
          <p
            role="alert"
            className="text-[12px] font-medium text-ui-err"
            data-testid="tester-invalid"
          >
            {t('tpl.cap.test.invalid', { n: problems.length })}
          </p>
        )}
      </header>

      <div role="status" aria-live="polite" className="px-3 pt-2">
        {busy && <p className="text-[12px] text-ui-text-3">{t('tpl.cap.test.running')}</p>}
        {!busy && result?.sourceDocumentId === sourceDocumentId && summary.sheetReview && (
          <WorkbookLossNotice
            structure={summary.sheetReview.structure}
            en={lang === 'en'}
            preview
          />
        )}
        {!busy && result && (
          <p className="text-[12px] text-ui-text-2" data-testid="tester-summary">
            {t('tpl.cap.test.summary', {
              n: result.candidates?.length ?? 0,
              r: summary.suggested?.requirement ?? 0,
              i: ignoredCount(result),
            })}
            {result.truncated && (
              <Badge tone="warn" className="ml-2">
                {t('tpl.cap.test.truncated')}
              </Badge>
            )}
          </p>
        )}
      </div>
      {error && (
        <p
          role="alert"
          data-testid="tester-error"
          className="mx-3 mt-2 rounded-md bg-ui-err-bg px-3 py-2 text-[13px] font-medium text-ui-err"
        >
          {error}
        </p>
      )}
      {!sourceDocumentId && (
        <p className="p-4 text-center text-[13px] text-ui-text-3">{t('tpl.cap.test.empty')}</p>
      )}

      {result && (
        <div className="p-3">
          <div
            role="tablist"
            aria-label={t('tpl.cap.test.title')}
            className="mb-2 flex flex-wrap gap-1"
          >
            {tabs.map(([k, label, n]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={tab === k}
                data-testid={`tester-tab-${k}`}
                onClick={() => setTab(k)}
                className={`ui-focus rounded-md px-2.5 py-1 text-[12px] font-semibold ${
                  tab === k
                    ? 'bg-ui-accent-soft text-ui-accent-soft-fg'
                    : 'text-ui-text-2 hover:bg-ui-surface-3'
                }`}
              >
                {label}
                {n != null && <span className="ml-1 tabular-nums text-ui-text-3">{n}</span>}
              </button>
            ))}
          </div>

          {tab === 'candidates' && (
            <div>
              <div className="mb-2 flex items-center gap-2">
                <label htmlFor="tester-cls" className="text-[12px] text-ui-text-3">
                  {t('tpl.cap.test.class')}
                </label>
                <Select
                  id="tester-cls"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  className="!h-7 !w-44 !text-xs"
                >
                  <option value="">{t('chain.ing.filter.clsAll')}</option>
                  {['requirement', 'information', 'heading'].map((c) => (
                    <option key={c} value={c}>
                      {t(`chain.ing.sug.${c}`)}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="max-h-[360px] overflow-auto rounded-md border border-ui-line">
                <table className="w-full text-left text-[12px]" data-testid="tester-candidates">
                  <caption className="sr-only">{t('tpl.cap.test.tab.candidates')}</caption>
                  <thead className="sticky top-0 bg-ui-surface-2 text-[11px] text-ui-text-3">
                    <tr>
                      <th scope="col" className="px-2 py-1">
                        {t('chain.ing.col.clause')}
                      </th>
                      <th scope="col" className="px-2 py-1">
                        {t('tpl.cap.test.class')}
                      </th>
                      <th scope="col" className="px-2 py-1 text-right">
                        %
                      </th>
                      <th scope="col" className="px-2 py-1">
                        {t('tpl.cap.test.rule')}
                      </th>
                      <th scope="col" className="px-2 py-1">
                        {t('chain.ing.col.text')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {lim('c', candidates).map((c) => (
                      <tr
                        key={c.id}
                        data-testid="tester-candidate"
                        className="border-t border-ui-line align-top"
                      >
                        <td className="whitespace-nowrap px-2 py-1 font-mono text-ui-text-2">
                          {c.fullClauseNo || c.clauseNo || '—'}
                        </td>
                        <td className="px-2 py-1">
                          <Badge tone={CLS_TONE[c.classification] || 'neutral'}>
                            {t(`chain.ing.sug.${c.classification}`)}
                          </Badge>
                        </td>
                        <td className="px-2 py-1 text-right tabular-nums">
                          {Math.round((c.confidence || 0) * 100)}
                        </td>
                        <td className="px-2 py-1">
                          <span
                            className={`font-mono text-[11px] ${String(c.rule).startsWith('user:') ? 'font-bold text-ui-accent-soft-fg' : 'text-ui-text-3'}`}
                            data-testid="tester-rule"
                          >
                            {ruleLabel(c.rule, t)}
                          </span>
                          {c.plannedVerificationMethod && (
                            <Badge tone="info" className="ml-1">
                              {plannedMethodsLabel(c.plannedVerificationMethod, lang, {
                                short: true,
                              })}
                            </Badge>
                          )}
                          {c.attributes &&
                            Object.entries(c.attributes).map(([k, v]) => (
                              <Badge key={k} tone="neutral" className="ml-1" title={k}>
                                {k}: {v}
                              </Badge>
                            ))}
                        </td>
                        <td className="max-w-[420px] px-2 py-1 text-ui-text">
                          {clip(c.text, 220)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {moreBtn('c', candidates)}
            </div>
          )}

          {tab === 'hits' && (
            <div className="grid gap-3 md:grid-cols-2" data-testid="tester-hits">
              <div className="overflow-auto rounded-md border border-ui-line">
                <table className="w-full text-left text-[12px]">
                  <caption className="px-2 py-1 text-left text-[11px] font-bold uppercase text-ui-text-3">
                    {t('tpl.cap.test.userRules')}
                  </caption>
                  <thead className="bg-ui-surface-2 text-[11px] text-ui-text-3">
                    <tr>
                      <th scope="col" className="px-2 py-1">
                        {t('tpl.cap.test.rule')}
                      </th>
                      <th scope="col" className="px-2 py-1">
                        {t('tpl.cap.test.kind')}
                      </th>
                      <th scope="col" className="px-2 py-1 text-right">
                        {t('tpl.cap.test.hits')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(stats?.rules || []).length === 0 && (
                      <tr>
                        <td colSpan={3} className="px-2 py-2 text-ui-text-3">
                          {t('tpl.cap.test.noUserRules')}
                        </td>
                      </tr>
                    )}
                    {(stats?.rules || []).map((x) => (
                      <tr
                        key={x.id}
                        data-testid="tester-hit-row"
                        data-hits={x.hits}
                        className="border-t border-ui-line"
                      >
                        <td className="px-2 py-1 font-mono">{x.id}</td>
                        <td className="px-2 py-1 text-ui-text-2">{t(`tpl.cap.kind.${x.kind}`)}</td>
                        <td className="px-2 py-1 text-right">
                          <Badge tone={x.hits ? 'ok' : 'warn'}>{x.hits}</Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="overflow-auto rounded-md border border-ui-line">
                <table className="w-full text-left text-[12px]">
                  <caption className="px-2 py-1 text-left text-[11px] font-bold uppercase text-ui-text-3">
                    {t('tpl.cap.test.builtinRules')}
                  </caption>
                  <tbody>
                    {Object.entries(stats?.builtinRules || {}).map(([k, v]) => (
                      <tr key={k} className="border-t border-ui-line">
                        <td className="px-2 py-1 text-ui-text-2">{ruleLabel(k, t)}</td>
                        <td className="px-2 py-1 text-right tabular-nums">{v}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'ignored' && (
            <div data-testid="tester-ignored">
              {(result.ignored || []).length === 0 ? (
                <p className="text-[13px] text-ui-text-3">{t('tpl.cap.test.noIgnored')}</p>
              ) : (
                <ul className="max-h-[320px] space-y-1 overflow-auto">
                  {lim('g', result.ignored).map((g, i) => (
                    <li
                      key={i}
                      className="flex gap-2 rounded border border-ui-line bg-ui-surface-2 px-2 py-1 text-[12px]"
                    >
                      <span className="w-12 shrink-0 text-right tabular-nums text-ui-text-3">
                        {g.line}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-ui-text-2 line-through decoration-ui-text-3">
                        {g.text}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-ui-text-3">
                        {g.rule}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {moreBtn('g', result.ignored || [])}
            </div>
          )}

          {tab === 'unmatched' && (
            <div data-testid="tester-unmatched">
              <p className="mb-1.5 text-[12px] text-ui-text-3">{t('tpl.cap.test.unmatchedHint')}</p>
              {(result.unmatched || []).length === 0 ? (
                <p className="text-[13px] text-ui-ok">{t('tpl.cap.test.noUnmatched')}</p>
              ) : (
                <ul className="max-h-[320px] space-y-1 overflow-auto">
                  {lim('u', result.unmatched).map((u) => (
                    <li
                      key={u.id}
                      className="rounded border border-ui-warn/40 bg-ui-warn-bg px-2 py-1 text-[12px]"
                    >
                      {u.page != null && (
                        <span className="mr-2 text-ui-text-3">
                          {t('tpl.cap.test.page', { n: u.page })}
                        </span>
                      )}
                      {clip(u.text, 260)}
                    </li>
                  ))}
                </ul>
              )}
              {moreBtn('u', result.unmatched || [])}
            </div>
          )}

          {tab === 'text' && (
            <div data-testid="tester-text">
              <p className="mb-1.5 flex flex-wrap items-center gap-2 text-[11px] text-ui-text-3">
                <span className="rounded bg-ui-accent-soft px-1 ring-1 ring-ui-accent/30">
                  {t('tpl.cap.test.legend.cand')}
                </span>
                <span className="rounded bg-ui-warn-bg px-1 text-ui-warn">
                  {t('tpl.cap.test.legend.unmatched')}
                </span>
                <span className="rounded bg-ui-surface-3 px-1 line-through">
                  {t('tpl.cap.test.legend.ignored')}
                </span>
              </p>
              <div className="max-h-[360px] overflow-auto whitespace-pre-wrap break-words rounded-md border border-ui-line bg-ui-surface p-2 font-serif text-[12.5px] leading-relaxed">
                {segments.slice(0, 1500).map((s) => {
                  const m = s.marks
                  const cls = m.includes('unmatched')
                    ? 'bg-ui-warn-bg text-ui-warn rounded-sm'
                    : m.includes('ignored')
                      ? 'bg-ui-surface-3 text-ui-text-3 line-through rounded-sm'
                      : m.length
                        ? 'bg-ui-accent-soft rounded-sm ring-1 ring-ui-accent/30'
                        : ''
                  return (
                    <span
                      key={s.start}
                      className={cls}
                      data-mark={
                        m.includes('unmatched')
                          ? 'unmatched'
                          : m.includes('ignored')
                            ? 'ignored'
                            : m[0] || undefined
                      }
                    >
                      {s.text}
                    </span>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

const clip = (s, n) => (String(s || '').length > n ? `${String(s).slice(0, n)}…` : String(s || ''))
const ignoredCount = (r) =>
  r?.stats?.ignoredTotal ?? r?.summary?.ignored ?? (r?.ignored || []).length
