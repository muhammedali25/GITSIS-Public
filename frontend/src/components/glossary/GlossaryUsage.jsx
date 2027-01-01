// ============================================================================
//  GlossaryUsage.jsx — Sözlük kullanım görünümleri (14 §8, §13.3 adım 3): kullanılmayan terimler,
//  tanımlanmamış adaylar ("Sözlüğe ekle"), belge kısaltma listesi ve bir terimin "kullanıldığı yerler".
//  Tümü `GET /glossary-usage/*`; yalnız okuma (ekleme mevcut sözlük formundan).
// ============================================================================
import { useEffect, useState } from 'react'
import { useInRouterContext, useNavigate } from 'react-router-dom'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, Button, EmptyState, Input, Select, SkeletonRows } from '../ui/index.js'
import LoadError from '../common/LoadError.jsx'
import Modal from '../common/Modal.jsx'
import { LIST_HEAD } from '../common/pageClasses.js'
import { useSpecDocuments } from '../spec/useSpecResources.js'
import { itemLocation } from '../impact/impactNav.js'
import { projectPath, specDocumentPath } from '../../utils/routes.js'
import {
  getAbbreviations,
  getTermCandidates,
  getTermUsage,
  getTermUsageCounts,
  getUnusedTerms,
} from '../../services/qualityService.js'

function useLoad(fn, deps) {
  const [state, setState] = useState({ data: null, error: null, loading: true })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let alive = true
    setState((s) => ({ ...s, loading: true, error: null }))
    Promise.resolve()
      .then(fn)
      .then((data) => alive && setState({ data, error: null, loading: false }))
      .catch((e) => alive && setState({ data: null, error: e, loading: false }))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, attempt])
  return { ...state, retry: () => setAttempt((n) => n + 1) }
}

function Status({ state }) {
  const { t } = useLang()
  if (state.loading) return <SkeletonRows rows={3} label={t('rte.loading')} />
  return <LoadError error={state.error} title={t('glx.error')} onRetry={state.retry} />
}

/** Terimlerin kaç öğede geçtiği (karttaki düğme). Terim eklenince ya da adı değişince yeniden sorulur. */
export function useTermUsageCounts(projectId, terms) {
  const names = terms.map((g) => `${g.id}:${g.term}`).join('|')
  return useLoad(
    () => (projectId && names ? getTermUsageCounts(projectId) : null),
    [projectId, names],
  )
}

/** Sekmelerin ortak çatısı: üst şeritte açıklama ve varsa tek denetim, altında satırlar. */
function Sheet({ testId, note, tool = null, children }) {
  return (
    <div className="card overflow-hidden" data-testid={testId}>
      <div className={LIST_HEAD}>
        <p className="min-w-0 flex-1 basis-60 text-[13px] text-ui-text-2">{note}</p>
        {tool}
      </div>
      {children}
    </div>
  )
}

const ROW =
  'flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 border-t border-ui-line px-4 py-2 text-[13px] first:border-t-0'

export function UnusedTerms() {
  const { projectId } = useApp()
  const { t } = useLang()
  const st = useLoad(() => getUnusedTerms(projectId), [projectId])
  if (st.loading || st.error)
    return (
      <div className="card">
        <Status state={st} />
      </div>
    )
  const rows = st.data?.unused || []
  return (
    <Sheet testId="glossary-unused" note={t('glx.unused.desc', { n: st.data?.scannedItems ?? 0 })}>
      {rows.length === 0 ? (
        <EmptyState title={t('glx.unused.empty')} />
      ) : (
        <ul>
          {rows.map((g) => (
            <li key={g.id} className={ROW} data-testid="unused-row">
              <p className="flex min-w-0 items-baseline gap-2 max-lg:basis-full lg:w-72">
                <span className="shrink-0 font-mono text-xs font-bold text-ui-accent-soft-fg">
                  {g.code || g.text_id}
                </span>
                <span className="min-w-0 break-words font-semibold text-ui-text">{g.term}</span>
              </p>
              <p className="min-w-0 flex-1 break-words text-ui-text-2">{g.definition}</p>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  )
}

export function UndefinedCandidates({ onAdd, canAdd }) {
  const { projectId } = useApp()
  const { t } = useLang()
  const [min, setMin] = useState(3)
  const st = useLoad(() => getTermCandidates(projectId, min), [projectId, min])
  return (
    <Sheet
      testId="glossary-candidates"
      note={t('glx.cand.desc')}
      tool={
        <label className="flex shrink-0 items-center gap-2 text-[13px] text-ui-text-2">
          {t('glx.cand.min')}
          <Input
            type="number"
            min={2}
            max={50}
            value={min}
            onChange={(e) => setMin(Math.max(2, Number(e.target.value) || 3))}
            data-testid="cand-min"
            className="!w-16"
          />
        </label>
      }
    >
      <Status state={st} />
      {!st.loading && !st.error && (st.data?.candidates || []).length === 0 && (
        <EmptyState title={t('glx.cand.empty')} />
      )}
      {(st.data?.candidates || []).length > 0 && (
        <ul>
          {st.data.candidates.map((c) => (
            <li key={c.candidate} className={ROW} data-testid="candidate-row">
              <span className="min-w-0 break-words font-semibold text-ui-text lg:w-72">
                {c.candidate}
              </span>
              <span className="lg:w-24">
                <Badge tone="neutral">{t(`glx.cand.kind.${c.kind}`)}</Badge>
              </span>
              <span className="text-xs text-ui-text-3 lg:w-16">
                {t('glx.cand.count', { n: c.count })}
              </span>
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere] font-mono text-xs text-ui-text-3">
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
    </Sheet>
  )
}

export function DocAbbreviations({ canAdd, onAdd, terms }) {
  const { projectId } = useApp()
  const { t, lang } = useLang()
  const { documents } = useSpecDocuments(projectId)
  const [docId, setDocId] = useState('')
  const st = useLoad(
    async () =>
      docId ? { ...(await getAbbreviations(projectId, docId)), projectId, docId } : null,
    [projectId, docId, terms],
  )
  const current =
    docId && !st.loading && st.data?.projectId === projectId && st.data?.docId === docId
  return (
    <Sheet
      testId="glossary-abbreviations"
      note={t('glx.abbr.desc')}
      tool={
        <Select
          aria-label={t('glx.abbr.pick')}
          value={docId}
          onChange={(e) => setDocId(e.target.value)}
          className="sm:!w-72"
          data-testid="abbr-doc"
        >
          <option value="">{t('glx.abbr.pick')}</option>
          {documents.map((d) => (
            <option key={d.id} value={d.id}>
              {d.code} — {d.title}
            </option>
          ))}
        </Select>
      }
    >
      {docId ? <Status state={st} /> : <EmptyState illustration="doc" title={t('glx.abbr.pick')} />}
      {current && st.data.reviewCandidates?.length > 0 && (
        <section data-testid="abbr-review" className="border-b border-ui-line p-4 text-[13px]">
          <h3 className="font-semibold text-ui-text">
            {lang === 'en' ? 'Review in this document' : 'Bu dokümanda inceleme adayları'}
          </h3>
          <p className="mt-1 text-ui-text-2">
            {lang === 'en'
              ? 'These abbreviations occur once here and are missing from the glossary. Project suggestions require at least two occurrences.'
              : 'Bu kısaltmalar dokümanda bir kez geçiyor ve sözlükte tanımlı değil. Proje genelindeki adaylar için en az iki kullanım gerekir.'}
          </p>
          <ul>
            {st.data.reviewCandidates.map((row) => (
              <li key={row.candidate} className="mt-2 flex items-center gap-2">
                <strong>{row.candidate}</strong>
                <span className="text-ui-text-3">{t('glx.cand.count', { n: row.count })}</span>
                {canAdd && (
                  <Button size="sm" onClick={() => onAdd(row)}>
                    {t('glx.cand.add')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {current && (
        <div className="grid divide-ui-line max-md:divide-y md:grid-cols-2 md:divide-x">
          <section className="p-4">
            <h3 className="mb-2 text-xs font-semibold text-ui-text-2">{t('glx.abbr.list')}</h3>
            {st.data.abbreviations.length === 0 ? (
              <p className="text-[13px] text-ui-text-3">{t('glx.abbr.empty')}</p>
            ) : (
              <table className="w-full text-[13px]" data-testid="abbr-table">
                <tbody>
                  {st.data.abbreviations.map((a) => (
                    <tr key={a.abbreviation} className="border-t border-ui-line first:border-0">
                      <td className="py-1.5 pr-4 font-mono font-bold">{a.abbreviation}</td>
                      <td className="w-full py-1.5 text-ui-text-2">{a.expansion}</td>
                      <td className="py-1.5 pl-4 text-right tabular-nums text-ui-text-3">
                        {a.count}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
          <section className="p-4">
            <h3 className="mb-2 text-xs font-semibold text-ui-text-2">{t('glx.abbr.terms')}</h3>
            {st.data.glossary.length === 0 ? (
              <p className="text-[13px] text-ui-text-3">{t('glx.abbr.noTerms')}</p>
            ) : (
              <ul className="text-[13px]" data-testid="abbr-terms">
                {st.data.glossary.map((g) => (
                  <li
                    key={g.id}
                    className="flex items-baseline gap-4 border-t border-ui-line py-1.5 first:border-0"
                  >
                    <span className="shrink-0 font-semibold">{g.term}</span>
                    <span className="min-w-0 flex-1 text-ui-text-2">{g.definition}</span>
                    <span className="tabular-nums text-ui-text-3">{g.count}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </Sheet>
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
    if (u.entityType === 'documentNode' && u.documentId) {
      navigate?.(specDocumentPath(projectId, u.documentId, { node: u.entityId }))
      return
    }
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
                  <li key={`${u.entityType}-${u.entityId}`} data-testid="usedin-row">
                    <button
                      type="button"
                      onClick={() => {
                        go(u)
                        onClose()
                      }}
                      className="ui-focus flex w-full items-baseline gap-2 px-3 py-1.5 text-left text-[13px] hover:bg-ui-surface-2"
                    >
                      <span className="font-mono text-xs font-bold text-ui-accent-soft-fg">
                        {u.code}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{u.title}</span>
                      <span className="tabular-nums text-ui-text-3">×{u.count}</span>
                    </button>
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
