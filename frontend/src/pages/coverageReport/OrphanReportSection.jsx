import HeadingHelp from '../../components/common/HeadingHelp.jsx'
// ============================================================================
//  OrphanReportSection.jsx — 50 madde (34): Bağsız maddeler (Test Kapsamı Raporu sayfasının bölümü).
//  Beklenti belge haritasındaki belge bağlarından gelir (GET /reports/orphans): FROM belgesindeki
//  madde TO belgesindeki bir maddeye bağlanmalıdır. Belge bağı olmayan belge işaretlenmez.
//    Üst bağı yok     FROM belgesindeki madde, beklenen belgedeki hiçbir maddeye bağlı değil
//    Alt bağı yok     karşılanan (TO) belgedeki gereksinimi karşılayan alt madde yok
//    Doğrulayan yok   doğrulanan (TO) belgedeki gereksinimi doğrulayan test maddesi yok
//  `?orphans=<belge>` (belge haritası durum satırı, utils/docLinkTargets.js orphanReportTarget):
//  bölüm o belgeye süzülü açılır ve görünüme kaydırılır. Dışa aktarma ortak XLSX yolundan.
//  Satırlar eyleme dönüktür: kod maddeyi belgesinde açar; "Bağ kur" bağ tezgâhını madde kaynak, eksik
//  türüne uygun bağ tipi / yönü ve (tek beklenen belge varsa) o belge sağda olacak biçimde açar
//  (utils/linkWorkbench gapWorkbenchTarget); "Daha fazla göster" sonraki sayfayı (`cursor`) ekler.
// ============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useInRouterContext, useNavigate, useSearchParams } from 'react-router-dom'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button } from '../../components/ui/index.js'
import * as chain from '../../services/chainService.js'
import { getOrphanReport, orphanExportPath } from '../../services/approvalTraceService.js'
import { saveBlob } from '../../utils/download.js'
import { errorText } from '../../utils/errors.js'
import { gapWorkbenchTarget } from '../../utils/linkWorkbench.js'
import { projectPath, specDocumentPath } from '../../utils/routes.js'
import '../../styles/approval-trace.css'

export const ORPHAN_CATEGORIES = ['noUpstream', 'noDownstream', 'unverified']
/** Rapor türü -> bağ tezgâhının eksik türü. */
export const ORPHAN_GAP = { noUpstream: 'noParent', noDownstream: 'noChild', unverified: 'noTest' }
const FIELD =
  'ui-focus h-8 rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] text-ui-text'
const ROW_LINK = 'ui-focus rounded font-semibold text-ui-accent-soft-fg hover:underline'

/** `?orphans=` yalnız yönlendirici içinde okunur (sayfa tek başına da çizilebilir). */
function Linked() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  return <OrphanReport linked={params.get('orphans') || ''} navigate={navigate} />
}

export default function OrphanReportSection() {
  return useInRouterContext() ? <Linked /> : <OrphanReport linked="" />
}

/** Satırın "Bağ kur" hedef adresi (proje yolu + arama). */
export function orphanLinkHref(projectId, row, { docId = '', docIdByCode = new Map() } = {}) {
  const expected = row.expectedDocuments || []
  const target = gapWorkbenchTarget({
    itemId: row.id,
    gap: ORPHAN_GAP[row.category] || '',
    kind: row.entityType === 'testcase' ? 'test' : 'requirement',
    rightDoc: expected.length === 1 ? docIdByCode.get(expected[0]) || '' : '',
    back: docId ? `coverage?${new URLSearchParams({ orphans: docId })}` : 'coverage',
  })
  return target ? `${projectPath(projectId, target.page)}${target.search}` : ''
}

function OrphanReport({ linked, navigate = null }) {
  const { t, lang } = useLang()
  const { projectId } = useApp()
  const [docId, setDocId] = useState(linked)
  const [category, setCategory] = useState('')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [moreBusy, setMoreBusy] = useState(false)
  const ref = useRef(null)
  // Yönlendirici içinde tek sayfa gezintisi; dışında düz bağlantı.
  const follow = (href) => (e) => {
    if (!navigate || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return
    e.preventDefault()
    navigate(href)
  }

  useEffect(() => {
    if (linked) setDocId(linked)
  }, [linked])

  // K1-F4: istek dönemi. Her yeni yükleme dönemi artırır; eski yüklemenin ya da süren "Daha fazla"
  // isteğinin geç yanıtı yeni süzgecin verisinin üstüne yazmaz / ona eklenmez.
  const epoch = useRef(0)
  const load = useCallback(async () => {
    if (!projectId) return
    const mine = ++epoch.current
    setError('')
    setMoreBusy(false)
    // K2-F5: yeni rapor gelene dek eski raporun imleci kullanılamaz ("Daha fazla" gizlenir); aksi
    // halde eski süzgecin sonraki sayfası yeni verinin üstüne eklenirdi.
    setData((d) => (d?.nextCursor ? { ...d, nextCursor: null } : d))
    try {
      const next = await getOrphanReport(projectId, docId ? { documentId: docId } : {})
      if (mine === epoch.current) setData(next)
    } catch (e) {
      if (mine !== epoch.current) return
      setData(null)
      setError(errorText(e, t, String(e)))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, docId])
  useEffect(() => {
    load()
  }, [load])

  // Derin bağlantıyla gelindiyse bölüm görünüme alınır (bir kez).
  const scrolled = useRef('')
  useEffect(() => {
    if (!linked || !data || scrolled.current === linked) return
    scrolled.current = linked
    ref.current?.scrollIntoView?.({ block: 'start' })
    ref.current?.focus?.()
  }, [linked, data])

  const rows = useMemo(
    () => (data?.data || []).filter((r) => !category || r.category === category),
    [data, category],
  )
  // Belge seçicisi: raporun kendi belge listesi (bağı olan, okunabilen belgeler) + seçili belge.
  const [docs, setDocs] = useState([])
  useEffect(() => {
    if (!docId && data?.byDocument) setDocs(data.byDocument)
  }, [data, docId])
  // Beklenen belge kodu -> kimlik ("Bağ kur" sağ paneli için).
  const docIdByCode = useMemo(
    () =>
      new Map([...docs, ...(data?.byDocument || [])].map((d) => [d.documentCode, d.documentId])),
    [docs, data],
  )

  // Sonraki sayfa (sunucu `cursor` ile sayfalar): satırlar eklenir, özet aynı kalır.
  const loadMore = async () => {
    if (!data?.nextCursor || moreBusy) return
    const mine = epoch.current
    setMoreBusy(true)
    setError('')
    try {
      const next = await getOrphanReport(projectId, {
        ...(docId ? { documentId: docId } : {}),
        cursor: data.nextCursor,
      })
      if (mine !== epoch.current) return
      setData((d) => ({
        ...d,
        data: [...(d?.data || []), ...(next?.data || [])],
        nextCursor: next?.nextCursor || null,
      }))
    } catch (e) {
      if (mine === epoch.current) setError(errorText(e, t, String(e)))
    } finally {
      if (mine === epoch.current) setMoreBusy(false)
    }
  }

  const exportXlsx = async () => {
    setBusy(true)
    setError('')
    try {
      const { blob, filename } = await chain.downloadExport(
        projectId,
        orphanExportPath,
        { format: 'xlsx', lang, ...(docId ? { documentId: docId } : {}) },
        'bagsiz-maddeler.xlsx',
      )
      saveBlob(blob, filename)
    } catch (e) {
      setError(errorText(e, t, String(e)))
    } finally {
      setBusy(false)
    }
  }

  const s = data?.summary
  return (
    <section
      ref={ref}
      tabIndex={-1}
      className={`card p-5 outline-none ${linked && docId === linked ? 'at-focus' : ''}`}
      aria-labelledby="orphan-report-title"
      data-testid="orphan-report"
    >
      <div className="flex flex-wrap items-end gap-3">
        <div className="mr-auto min-w-0">
          <HeadingHelp title={t('at.orph.title')} help={t('at.orph.desc')}>
            <h3
              id="orphan-report-title"
              className="text-sm font-bold text-slate-700 dark:text-slate-200"
            >
              {t('at.orph.title')}
            </h3>
          </HeadingHelp>
        </div>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('at.orph.document')}
          </span>
          <select
            className={`${FIELD} w-48`}
            value={docId}
            onChange={(e) => setDocId(e.target.value)}
            data-testid="orphan-doc"
          >
            <option value="">{t('at.orph.allDocs')}</option>
            {docId && !docs.some((d) => d.documentId === docId) && (
              <option value={docId}>{data?.byDocument?.[0]?.documentCode || docId}</option>
            )}
            {docs.map((d) => (
              <option key={d.documentId} value={d.documentId}>
                {d.documentCode} — {d.documentTitle}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('at.orph.kind')}
          </span>
          <select
            className={`${FIELD} w-44`}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            data-testid="orphan-category"
          >
            <option value="">{t('at.orph.allKinds')}</option>
            {ORPHAN_CATEGORIES.map((k) => (
              <option key={k} value={k}>
                {t(`at.orph.cat.${k}`)}
              </option>
            ))}
          </select>
        </label>
        <Button
          size="sm"
          disabled={busy || !data}
          loading={busy}
          onClick={exportXlsx}
          data-testid="orphan-xlsx"
        >
          XLSX
        </Button>
      </div>

      {error && (
        <p role="alert" className="mt-3 text-[13px] text-ui-err" data-testid="orphan-error">
          {error}
        </p>
      )}
      {s && (
        <p className="mt-3 flex flex-wrap gap-2 text-xs" data-testid="orphan-summary">
          {ORPHAN_CATEGORIES.map((k) => (
            <span key={k} className={`at-chip at-chip--${k}`} data-testid={`orphan-count-${k}`}>
              {t(`at.orph.cat.${k}`)}: {s[k]}
            </span>
          ))}
        </p>
      )}
      {data && s.documents === 0 && (
        <p className="mt-3 text-[13px] text-ui-text-3" data-testid="orphan-nolinks">
          {t('at.orph.noLinks')}
        </p>
      )}
      {data && s.documents > 0 && rows.length === 0 && (
        <p className="mt-3 text-[13px] text-ui-ok" data-testid="orphan-none">
          {t('at.orph.none')}
        </p>
      )}
      {rows.length > 0 && (
        <div className="mt-3 max-h-[28rem] overflow-auto">
          <table className="w-full text-sm" data-testid="orphan-table">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                <th className="px-3 py-2">{t('at.orph.th.document')}</th>
                <th className="px-3 py-2">{t('at.orph.th.item')}</th>
                <th className="px-3 py-2">{t('at.orph.th.title')}</th>
                <th className="px-3 py-2">{t('at.orph.th.missing')}</th>
                <th className="px-3 py-2">{t('at.orph.th.expected')}</th>
                <th className="px-3 py-2">
                  <span className="sr-only">{t('ec.orph.th.action')}</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((r) => {
                const openHref = r.documentId
                  ? specDocumentPath(projectId, r.documentId, { item: r.id })
                  : ''
                const linkHref = orphanLinkHref(projectId, r, { docId, docIdByCode })
                return (
                  <tr
                    key={`${r.category}:${r.id}`}
                    data-testid={`orphan-row-${r.category}-${r.id}`}
                  >
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">
                      {r.documentCode}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-xs font-bold">
                      {openHref ? (
                        <a
                          href={openHref}
                          onClick={follow(openHref)}
                          className={ROW_LINK}
                          aria-label={t('ec.orph.open', { code: r.text_id })}
                          data-testid={`orphan-open-${r.id}`}
                        >
                          {r.text_id}
                        </a>
                      ) : (
                        r.text_id
                      )}
                    </td>
                    <td className="px-3 py-2">{r.title}</td>
                    <td className="px-3 py-2">
                      <span className={`at-chip at-chip--${r.category}`}>
                        {t(`at.orph.cat.${r.category}`)}
                      </span>
                    </td>
                    <td className="px-3 py-2 font-mono text-xs">
                      {r.expectedDocuments.join(', ')}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs">
                      {linkHref && (
                        <a
                          href={linkHref}
                          onClick={follow(linkHref)}
                          className={ROW_LINK}
                          aria-label={t('ec.orph.linkHint', { code: r.text_id })}
                          data-testid={`orphan-link-${r.category}-${r.id}`}
                        >
                          {t('ec.orph.link')}
                        </a>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {data.nextCursor && (
            <div className="mt-2 flex flex-wrap items-center gap-3" data-testid="orphan-more">
              <span className="text-xs text-ui-text-3" role="status">
                {t('ec.orph.shown', { n: data.data.length, total: data.total })}
              </span>
              <Button
                size="sm"
                loading={moreBusy}
                disabled={moreBusy}
                onClick={loadMore}
                data-testid="orphan-more-btn"
              >
                {t('ec.orph.more')}
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
