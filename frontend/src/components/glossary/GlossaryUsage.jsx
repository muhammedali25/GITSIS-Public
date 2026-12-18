// ============================================================================
//  GlossaryUsage.jsx — Sözlük kullanım görünümleri (14 §8, §13.3 adım 3): kullanılmayan terimler,
//  tanımlanmamış adaylar ("Sözlüğe ekle"), belge kısaltma listesi ve bir terimin "kullanıldığı yerler".
//  Tümü `GET /glossary-usage/*`; yalnız okuma (ekleme mevcut sözlük formundan).
// ============================================================================
import { useEffect, useState } from 'react'
import { useInRouterContext, useNavigate } from 'react-router-dom'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, Button, EmptyState, Select } from '../ui/index.js'
import Modal from '../common/Modal.jsx'
import { useSpecDocuments } from '../spec/useSpecResources.js'
import { itemLocation } from '../impact/impactNav.js'
import { projectPath } from '../../utils/routes.js'
import {
  getAbbreviations,
  getTermCandidates,
  getTermUsage,
  getUnusedTerms,
} from '../../services/qualityService.js'
import { errorText } from '../../utils/errors.js'

function useLoad(fn, deps) {
  const { t } = useLang()
  const [state, setState] = useState({ data: null, error: '', loading: true })
  useEffect(() => {
    let alive = true
    setState((s) => ({ ...s, loading: true, error: '' }))
    Promise.resolve()
      .then(fn)
      .then((data) => alive && setState({ data, error: '', loading: false }))
      .catch(
        (e) =>
          alive && setState({ data: null, error: errorText(e, t, t('glx.error')), loading: false }),
      )
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return state
}

function Status({ state }) {
  const { t } = useLang()
  if (state.loading) return <p className="text-sm text-ui-text-3">{t('rte.loading')}</p>
  if (state.error)
    return (
      <p role="alert" className="rounded-md bg-ui-err-bg px-3 py-2 text-[13px] text-ui-err">
        {state.error}
      </p>
    )
  return null
}

export function UnusedTerms() {
  const { projectId } = useApp()
  const { t } = useLang()
  const st = useLoad(() => getUnusedTerms(projectId), [projectId])
  if (st.loading || st.error) return <Status state={st} />
  const rows = st.data?.unused || []
  return (
    <div data-testid="glossary-unused" className="space-y-2">
      <p className="text-[13px] text-ui-text-3">
        {t('glx.unused.desc', { n: st.data?.scannedItems ?? 0 })}
      </p>
      {rows.length === 0 ? (
        <EmptyState title={t('glx.unused.empty')} />
      ) : (
        <ul className="divide-y divide-ui-line rounded-lg border border-ui-line bg-ui-surface">
          {rows.map((g) => (
            <li
              key={g.id}
              className="flex flex-wrap items-baseline gap-2 px-3 py-1.5 text-[13px]"
              data-testid="unused-row"
            >
              <span className="font-mono text-xs font-bold text-ui-accent-soft-fg">
                {g.code || g.text_id}
              </span>
              <span className="font-semibold text-ui-text">{g.term}</span>
              <span className="min-w-0 truncate text-ui-text-3">{g.definition}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function UndefinedCandidates({ onAdd, canAdd }) {
  const { projectId } = useApp()
  const { t } = useLang()
  const [min, setMin] = useState(3)
  const st = useLoad(() => getTermCandidates(projectId, min), [projectId, min])
  return (
    <div data-testid="glossary-candidates" className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-[13px] text-ui-text-3">{t('glx.cand.desc')}</p>
        <label className="ml-auto flex items-center gap-1 text-xs text-ui-text-2">
          {t('glx.cand.min')}
          <input
            type="number"
            min={2}
            max={50}
            value={min}
            onChange={(e) => setMin(Math.max(2, Number(e.target.value) || 3))}
            data-testid="cand-min"
            className="h-7 w-16 rounded border border-ui-field bg-ui-surface px-1.5 text-xs"
          />
        </label>
      </div>
      <Status state={st} />
      {!st.loading && !st.error && (st.data?.candidates || []).length === 0 && (
        <EmptyState title={t('glx.cand.empty')} />
      )}
      {(st.data?.candidates || []).length > 0 && (
        <ul className="divide-y divide-ui-line rounded-lg border border-ui-line bg-ui-surface">
          {st.data.candidates.map((c) => (
            <li
              key={c.candidate}
              className="flex flex-wrap items-center gap-2 px-3 py-1.5 text-[13px]"
              data-testid="candidate-row"
            >
              <span className="font-semibold text-ui-text">{c.candidate}</span>
              <Badge tone="neutral">{t(`glx.cand.kind.${c.kind}`)}</Badge>
              <span className="text-xs text-ui-text-3">{t('glx.cand.count', { n: c.count })}</span>
              <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-ui-text-3">
                {c.items
                  .slice(0, 4)
                  .map((i) => i.code)
                  .join(', ')}
                {c.items.length > 4 ? ' …' : ''}
              </span>
              {canAdd && (
                <Button size="sm" onClick={() => onAdd(c)} data-testid="candidate-add">
                  {t('glx.cand.add')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function DocAbbreviations() {
  const { projectId } = useApp()
  const { t } = useLang()
  const { documents } = useSpecDocuments(projectId)
  const [docId, setDocId] = useState('')
  const st = useLoad(
    () => (docId ? getAbbreviations(projectId, docId) : Promise.resolve(null)),
    [projectId, docId],
  )
  return (
    <div data-testid="glossary-abbreviations" className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-[13px] text-ui-text-3">{t('glx.abbr.desc')}</p>
        <Select
          aria-label={t('glx.abbr.pick')}
          value={docId}
          onChange={(e) => setDocId(e.target.value)}
          className="!w-auto min-w-[240px]"
          data-testid="abbr-doc"
        >
          <option value="">{t('glx.abbr.pick')}</option>
          {documents.map((d) => (
            <option key={d.id} value={d.id}>
              {d.code} — {d.title}
            </option>
          ))}
        </Select>
      </div>
      {docId && <Status state={st} />}
      {docId && st.data && (
        <div className="grid gap-3 md:grid-cols-2">
          <section className="rounded-lg border border-ui-line bg-ui-surface p-3">
            <h3 className="mb-1 text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
              {t('glx.abbr.list')}
            </h3>
            {st.data.abbreviations.length === 0 ? (
              <p className="text-[13px] text-ui-text-3">{t('glx.abbr.empty')}</p>
            ) : (
              <table className="w-full text-[13px]" data-testid="abbr-table">
                <tbody>
                  {st.data.abbreviations.map((a) => (
                    <tr key={a.abbreviation} className="border-t border-ui-line first:border-0">
                      <td className="py-1 font-mono font-bold">{a.abbreviation}</td>
                      <td className="py-1 text-ui-text-2">{a.expansion}</td>
                      <td className="py-1 text-right tabular-nums text-ui-text-3">{a.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
          <section className="rounded-lg border border-ui-line bg-ui-surface p-3">
            <h3 className="mb-1 text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
              {t('glx.abbr.terms')}
            </h3>
            {st.data.glossary.length === 0 ? (
              <p className="text-[13px] text-ui-text-3">{t('glx.abbr.noTerms')}</p>
            ) : (
              <ul className="space-y-0.5 text-[13px]" data-testid="abbr-terms">
                {st.data.glossary.map((g) => (
                  <li key={g.id} className="flex items-baseline gap-2">
                    <span className="font-semibold">{g.term}</span>
                    <span className="text-ui-text-3">{g.definition}</span>
                    <span className="ml-auto tabular-nums text-ui-text-3">{g.count}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  )
}

/** Bir terimin kullanıldığı yerler (kart eylemi). */
export function TermUsageModal({ term, onClose }) {
  const { projectId } = useApp()
  const app = useApp()
  const { t } = useLang()
  const inRouter = useInRouterContext()
  const navigate = inRouter ? useNavigate() : null // eslint-disable-line react-hooks/rules-of-hooks
  const st = useLoad(() => (term ? getTermUsage(projectId, term.id) : null), [projectId, term?.id])
  if (!term) return null
  const go = (u) => {
    const loc = itemLocation({ id: u.entityId, entityType: u.entityType }, app)
    if (loc && navigate) navigate(`${projectPath(projectId, loc.page)}?${loc.search}`)
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={t('glx.usedIn.title')}
      subtitle={`${term.text_id} — ${term.term}`}
      maxWidth="max-w-lg"
    >
      <div data-testid="term-usage">
        <Status state={st} />
        {st.data && (
          <>
            <p className="mb-2 text-[13px] text-ui-text-3">
              {t('glx.usedIn.total', { n: st.data.total })}
            </p>
            {st.data.usedIn.length === 0 ? (
              <p className="text-[13px] text-ui-text-3">{t('glx.usedIn.empty')}</p>
            ) : (
              <ul className="max-h-80 divide-y divide-ui-line overflow-auto rounded-md border border-ui-line">
                {st.data.usedIn.map((u) => (
                  <li
                    key={`${u.entityType}-${u.entityId}`}
                    className="flex items-baseline gap-2 px-3 py-1.5 text-[13px]"
                    data-testid="usedin-row"
                  >
                    <button
                      type="button"
                      onClick={() => go(u)}
                      className="ui-focus font-mono text-xs font-bold text-ui-accent-soft-fg hover:underline"
                    >
                      {u.code}
                    </button>
                    <span className="min-w-0 flex-1 truncate">{u.title}</span>
                    <span className="tabular-nums text-ui-text-3">×{u.count}</span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}
