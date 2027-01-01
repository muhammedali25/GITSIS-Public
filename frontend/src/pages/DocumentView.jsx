// ============================================================================
//  DocumentView.jsx — Belge Görünümü.
//  Gereksinim hiyerarşisini okunabilir bir şartname olarak gösterir:
//    - numaralı başlıklar (1, 1.1, 1.1.1 …) ağaç sırasında
//    - her gereksinim bir blok: kod, başlık, açıklama (ayrıntı modalıyla AYNI
//      salt-okunur render: RichTextEditor readOnly), rozetler, doğrulayan testler
//    - solda içindekiler + kaydırma takibi (scroll-spy)
//    - tip ve alt ağaç filtresi; blok tıklanınca ?item= ile ayrıntı modalı
//    - 3000+ gereksinimde akıcılık: bloklar PARÇA PARÇA (CHUNK) çizilir,
//      ekran dışı bloklar content-visibility ile atlanır
//    - yazdırma stili (bkz. index.css .doc-printing) ve dışa aktarma menüsü. Yazdırmadan önce
//      sunucudan basılacak derece alınır, alınamazsa yazdırılmaz. Ctrl+P aynı yolu açar.
//  Veri AppContext'ten gelir (yeni liste ucu yok).
// ============================================================================
import { BAR_ICONS } from '../components/common/actionIcons.js'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../context/AppContext.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { useProject } from '../context/ProjectContext.jsx'
import { useLang } from '../context/LanguageContext.jsx'
import ViewModal from '../components/common/ViewModal.jsx'
import RichTextEditor from '../components/common/RichTextEditor.jsx'
import DocumentExportMenu from '../components/documents/DocumentExportMenu.jsx'
import {
  ClearanceBadge,
  TestVerificationBadge,
  TypeBadge,
  VerificationBadge,
} from '../components/common/Badge.jsx'
import { componentKeyOf } from '../utils/permissions.js'
import { buildVerificationIndex, verificationOf } from '../utils/verification.js'
import { buildDocumentOutline, subtreeRootOptions } from '../utils/documentView.js'
import { clearanceDisplay, isValidClearanceLevel } from '../utils/clearance.js'
import { post } from '../services/apiClient.js'
import { emitNotice } from '../utils/notify.js'
import { useExportAccess } from '../components/templates/ExportChoices.jsx'
import '../styles/print-guard.css'
import { getDisplayLabel } from '../utils/format.js'
import { foldLoose } from '../utils/search.js'
import { useItemDeepLink } from '../hooks/useItemDeepLink.js'
import useWorkflowStates, { workflowRev } from '../hooks/useWorkflowStates.js'
import WorkflowBadge from '../components/workflow/WorkflowBadge.jsx'

// Bir seferde çizilen blok sayısı.
export const CHUNK = 60

const blockId = (id) => `doc-${id}`

// ---- Tek gereksinim bloğu ---------------------------------------------------
const DocBlock = memo(function DocBlock({ entry, info, testById, onOpen, t, wfState = null }) {
  const r = entry.req
  const Heading = `h${Math.min(entry.depth + 2, 6)}`
  const label = getDisplayLabel(r).text
  const tests = info?.tests || []
  const approved = r.approvalStatus === 'Approved'
  return (
    <article
      id={blockId(r.id)}
      data-doc-id={r.id}
      data-testid="doc-block"
      className="doc-block scroll-mt-4 border-b border-slate-200 py-4 dark:border-slate-800"
      // Ekran dışı blokların yerleşim/boyama maliyetini atlar (3000+ kayıt).
      style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 160px' }}
    >
      <Heading className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-base font-bold text-slate-900 dark:text-white">
        <span data-testid="doc-number" className="tabular-nums text-brand-700 dark:text-brand-300">
          {entry.number}
        </span>
        <button
          type="button"
          onClick={() => onOpen(r)}
          title={t('docView.open')}
          className="text-left hover:underline print:no-underline"
        >
          {label}
        </button>
        <span className="font-mono text-xs font-semibold text-slate-500 dark:text-slate-400">
          {r.text_id}
        </span>
      </Heading>

      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <TypeBadge value={r.type} />
        {/* 5b: yaşam döngüsü durumu (okunabilir etkin durum varsa; yerleşik / özel ayrımı yok, toplu okunur). */}
        {wfState && <WorkflowBadge state={wfState} />}
        <VerificationBadge info={info} t={t} />
        <span
          className={
            'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold ' +
            (approved
              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
              : 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300')
          }
        >
          {t(approved ? 'docView.approval.Approved' : 'docView.approval.Pending')}
          {r.locked ? ` · ${t('docView.locked')}` : ''}
        </span>
        <ClearanceBadge level={r.clearanceLevel} t={t} />
      </div>

      <div className="mt-2">
        {r.description ? (
          // Ayrıntı modalıyla aynı sanitize edilmiş içerik yolu (yeni HTML yolu yok).
          <RichTextEditor value={r.description} readOnly minHeight={0} />
        ) : (
          <p className="text-sm italic text-slate-400">{t('docView.noDescription')}</p>
        )}
      </div>

      <div className="mt-2 text-xs text-slate-600 dark:text-slate-300">
        <span className="font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          {t('docView.verifiedBy')}:
        </span>{' '}
        {tests.length === 0 ? (
          <span className="text-slate-400">{t('docView.noTests')}</span>
        ) : (
          <ul className="mt-1 space-y-1">
            {tests.map((tt) => (
              <li key={tt.id} className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-semibold">{tt.text_id || tt.id}</span>
                <span className="min-w-0 [overflow-wrap:anywhere]">{tt.title}</span>
                {testById.get(tt.id) && <TestVerificationBadge tc={testById.get(tt.id)} t={t} />}
              </li>
            ))}
          </ul>
        )}
      </div>
    </article>
  )
})

// ---- Sayfa ------------------------------------------------------------------
export default function DocumentView() {
  const {
    requirements,
    testCases,
    links,
    projectId,
    editRequirement,
    loading,
    loadedProjectId,
    loadError,
    refresh,
  } = useApp()
  const { activeProject } = useProject()
  const { can } = useAuth()
  const { t, lang } = useLang()

  const [rootId, setRootId] = useState('')
  const [outlineQuery, setOutlineQuery] = useState('')
  const [viewRow, setViewRow] = useState(null)
  // lg altinda kenar cubugu gizli oldugu icin icindekiler acilir panel olarak sunulur.
  const [outlineOpen, setOutlineOpen] = useState(false)
  useItemDeepLink(requirements, viewRow, setViewRow, {
    ready: !loading && loadedProjectId === projectId,
  })

  // Okuma izni olmayan tipler belgede hiç yer almaz (sunucu zaten süzer).
  const readable = useMemo(
    () => (requirements || []).filter((r) => can('read', componentKeyOf('requirement', r.type))),
    [requirements, can],
  )
  const entries = useMemo(
    () => buildDocumentOutline(readable, { rootId: rootId || null }),
    [readable, rootId],
  )
  const indexById = useMemo(() => new Map(entries.map((e, i) => [e.id, i])), [entries])
  const verificationIndex = useMemo(
    () => buildVerificationIndex(links, testCases, requirements),
    [links, testCases, requirements],
  )
  const testById = useMemo(() => new Map((testCases || []).map((tc) => [tc.id, tc])), [testCases])
  const rootOptions = useMemo(() => subtreeRootOptions(readable), [readable])
  const rootRow = rootId ? readable.find((r) => r.id === rootId) : null
  // Ekranda yazılan en yüksek derece. Bloklar doğrulayan testlerin kodunu ve adını da taşır.
  const maxClearance = useMemo(() => {
    let max = 1
    const raise = (row) => (max = Math.max(max, Number(row?.clearanceLevel) || 1))
    for (const e of entries) {
      raise(e.req)
      for (const tt of verificationOf(verificationIndex, e.id).tests) raise(testById.get(tt.id))
    }
    return max
  }, [entries, verificationIndex, testById])

  const [activeId, setActiveId] = useState(null)
  // 5b: yaşam döngüsü durumu — tek toplu çağrı (proje geneli); blok başına istek YOK.
  const wfStates = useWorkflowStates('requirement', { rev: workflowRev(requirements) })

  // --- Parça parça çizim ----------------------------------------------------
  const [shown, setShown] = useState(CHUNK)
  // null: yazdırma yok, 0: derece soruluyor, 1 ve üstü: sunucunun verdiği derece.
  const [printLevel, setPrintLevel] = useState(null)
  const printing = printLevel > 0
  useEffect(() => {
    setShown(CHUNK)
  }, [rootId])
  const limit = printing ? entries.length : Math.min(shown, entries.length)
  const visible = useMemo(() => entries.slice(0, limit), [entries, limit])
  const remaining = entries.length - visible.length

  const sentinelRef = useRef(null)
  useEffect(() => {
    const el = sentinelRef.current
    if (!el || remaining <= 0 || typeof IntersectionObserver === 'undefined') return undefined
    const io = new IntersectionObserver(
      (list) => {
        if (list.some((e) => e.isIntersecting)) setShown((n) => n + CHUNK)
      },
      { rootMargin: '600px 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [remaining, limit])

  // --- İçindekiler -> blok ---------------------------------------------------
  const [scrollTarget, setScrollTarget] = useState(null)
  const goTo = useCallback(
    (id) => {
      const idx = indexById.get(id)
      if (idx === undefined) return
      // Henüz çizilmemiş bloğa atlanıyorsa önce o noktaya kadar çiz.
      setShown((n) => Math.max(n, idx + CHUNK))
      setScrollTarget({ id, nonce: Date.now() })
    },
    [indexById],
  )
  useEffect(() => {
    if (!scrollTarget) return
    const el = document.getElementById(blockId(scrollTarget.id))
    if (el) {
      el.scrollIntoView?.({ block: 'start' })
      setActiveId(scrollTarget.id)
      setScrollTarget(null)
    }
  }, [scrollTarget, limit])

  // --- Kaydırma takibi (scroll-spy) -----------------------------------------
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined
    const live = new Set()
    const io = new IntersectionObserver(
      (list) => {
        for (const e of list) {
          const id = e.target.getAttribute('data-doc-id')
          if (e.isIntersecting) live.add(id)
          else live.delete(id)
        }
        let best = null
        let bestIdx = Infinity
        for (const id of live) {
          const i = indexById.get(id)
          if (i !== undefined && i < bestIdx) {
            best = id
            bestIdx = i
          }
        }
        if (best) setActiveId(best)
      },
      // Görünümün üst ~%30'luk bandı: "şu an okunan" blok.
      { rootMargin: '0px 0px -70% 0px' },
    )
    document.querySelectorAll('[data-doc-id]').forEach((el) => io.observe(el))
    return () => io.disconnect()
  }, [visible, indexById])

  // Aktif başlık içindekilerde görünür kalsın.
  const outlineRef = useRef(null)
  useEffect(() => {
    if (!activeId) return
    outlineRef.current
      ?.querySelector(`[data-outline-id="${activeId}"]`)
      ?.scrollIntoView?.({ block: 'nearest' })
  }, [activeId])

  // --- Yazdırma -------------------------------------------------------------
  const { testsDenied } = useExportAccess()
  const askRef = useRef(null)
  const startPrint = useCallback(async () => {
    if (askRef.current || !projectId || !entries.length) return
    const ctl = new AbortController()
    askRef.current = ctl
    setPrintLevel(0)
    try {
      // Sunucu yetkiyi denetler, aynı kapsamın çıktısındaki dereceyi hesaplar ve kaydeder.
      const { marking } = await post(
        `/projects/${encodeURIComponent(projectId)}/export/document/print`,
        { rootId: rootId || null, include: testsDenied ? 'links' : 'tests,links', lang },
        // Bütün proje okunabilir. Süre, eski indirme yolundaki süredir.
        { signal: ctl.signal, timeout: 120000 },
      )
      if (ctl.signal.aborted) return
      if (!isValidClearanceLevel(marking)) throw new Error('marking')
      setPrintLevel(Number(marking))
    } catch (err) {
      if (ctl.signal.aborted) return
      askRef.current = null
      setPrintLevel(null)
      emitNotice(
        err?.status === 413 ? 'docView.export.tooLarge' : 'exportUx.markingFailed',
        'error',
      )
    }
  }, [projectId, entries.length, rootId, testsDenied, lang])
  // Kapsam ya da proje değişirse eski yanıtla yazdırılmaz.
  useEffect(
    () => () => {
      askRef.current?.abort()
      askRef.current = null
      setPrintLevel(null)
    },
    [projectId, rootId],
  )
  // Tarayıcının kendi yazdırması işaretsizdir. Kısayol sayfanın Yazdır düğmesiyle aynı işi yapar.
  useEffect(() => {
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key?.toLowerCase() !== 'p')
        return
      e.preventDefault()
      startPrint()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [startPrint])
  // Tüm bloklar çizildikten sonra (printing) yazdırılır; stil .doc-printing.
  useEffect(() => {
    if (!printing) return undefined
    const root = document.documentElement
    root.classList.add('doc-printing')
    const done = () => {
      root.classList.remove('doc-printing')
      askRef.current = null
      setPrintLevel(null)
    }
    window.addEventListener('afterprint', done)
    const id = setTimeout(() => window.print?.(), 50)
    return () => {
      clearTimeout(id)
      window.removeEventListener('afterprint', done)
      root.classList.remove('doc-printing')
    }
  }, [printing])

  const outlineEntries = useMemo(() => {
    const q = foldLoose(outlineQuery).trim()
    if (!q) return entries
    return entries.filter((e) =>
      foldLoose(`${e.number} ${e.req.text_id} ${getDisplayLabel(e.req).text}`).includes(q),
    )
  }, [entries, outlineQuery])

  // `extra`: değişiklik notu (CHANGE_NOTE_REQUIRED sonrası istenir) gibi ek alanlar.
  const saveDescription = (r, html, extra = {}) =>
    editRequirement(r.id, { description: html, expectedVersion: r.version, ...extra })

  const scopeLabel = rootRow ? rootRow.text_id : t('docView.wholeProject')
  const printMark = (
    <div className="doc-print-mark" data-testid="doc-print-mark">
      <div>
        {t('ep.print.banner', {
          level: clearanceDisplay(Math.max(maxClearance, printLevel || 0), t).toLocaleUpperCase(
            lang === 'en' ? 'en-US' : 'tr-TR',
          ),
        })}
      </div>
    </div>
  )

  return (
    <div
      className="doc-view"
      data-testid="document-view"
      data-print-guard={t('exportUx.printGuardPage')}
    >
      {/* Araç çubuğu */}
      <div className="no-print mb-4 flex flex-wrap items-end gap-3">
        <div className="min-w-[14rem]">
          <label className="label" htmlFor="doc-root">
            {t('docView.subtree')}
          </label>
          <select
            id="doc-root"
            className="input"
            value={rootId}
            onChange={(e) => setRootId(e.target.value)}
            data-testid="doc-root"
          >
            <option value="">{t('docView.wholeProject')}</option>
            {rootOptions.map((r) => (
              <option key={r.id} value={r.id}>
                {r.text_id} — {getDisplayLabel(r, { max: 50 }).text}
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          className="btn-secondary lg:hidden"
          aria-expanded={outlineOpen}
          aria-controls="doc-outline-mobile"
          onClick={() => setOutlineOpen((o) => !o)}
          data-testid="doc-outline-toggle"
        >
          {outlineOpen ? t('docView.outlineClose') : t('docView.outlineToggle')}
        </button>
        <div className="ml-auto flex items-center gap-2">
          <span className="text-sm text-slate-500 dark:text-slate-400" data-testid="doc-count">
            {t('docView.count', { n: entries.length })}
          </span>
          <button
            type="button"
            className="btn-secondary"
            onClick={startPrint}
            disabled={printLevel !== null || !entries.length}
            data-testid="doc-print"
            data-icon-only=""
          >
            <BAR_ICONS.print size={16} />
            {t(printLevel === 0 ? 'exportUx.markingAsk' : 'docView.print')}
          </button>
          <DocumentExportMenu
            documentName={
              rootRow
                ? `${rootRow.text_id} — ${getDisplayLabel(rootRow).text}`
                : t('docView.printHeader', { project: activeProject?.name || scopeLabel })
            }
            projectId={projectId}
            rootId={rootId || null}
            scopeLabel={scopeLabel}
          />
        </div>
      </div>

      {/* Yalnızca yazdırmada görünen belge başlığı. Derece her sayfanın üstünde ve altındadır. */}
      {printMark}
      <div className="print-only mb-4 hidden border-b border-slate-400 pb-2">
        <div className="text-lg font-bold">
          {t('docView.printHeader', { project: activeProject?.name || '' })}
        </div>
      </div>

      {outlineOpen && (
        <nav
          id="doc-outline-mobile"
          aria-label={t('docView.outline')}
          data-testid="doc-outline-mobile"
          className="no-print mb-4 flex max-h-[60vh] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white lg:hidden dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="border-b border-slate-200 p-2 dark:border-slate-800">
            <input
              className="input !py-1 text-xs"
              value={outlineQuery}
              onChange={(e) => setOutlineQuery(e.target.value)}
              placeholder={t('docView.outlineFilter')}
              aria-label={t('docView.outlineFilter')}
            />
          </div>
          <ol className="flex-1 overflow-y-auto p-1.5 text-sm">
            {outlineEntries.map((e) => (
              <li key={e.id}>
                <button
                  type="button"
                  data-testid="doc-outline-mobile-item"
                  aria-current={activeId === e.id ? 'true' : undefined}
                  onClick={() => {
                    goTo(e.id)
                    setOutlineOpen(false)
                  }}
                  style={{ paddingLeft: 8 + Math.min(e.depth, 8) * 10 }}
                  className={
                    'flex w-full items-baseline gap-1.5 rounded py-2 pr-2 text-left ' +
                    (activeId === e.id
                      ? 'bg-brand-50 font-semibold text-brand-700 dark:bg-brand-900/30 dark:text-brand-300'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800')
                  }
                >
                  <span className="shrink-0 tabular-nums text-slate-400">{e.number}</span>
                  <span className="truncate">{getDisplayLabel(e.req, { max: 60 }).text}</span>
                </button>
              </li>
            ))}
          </ol>
        </nav>
      )}

      <div className="flex items-start gap-6">
        <nav
          aria-label={t('docView.outline')}
          className="no-print sticky top-0 hidden max-h-[calc(100vh-9rem)] w-72 shrink-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white lg:flex dark:border-slate-800 dark:bg-slate-900"
          data-testid="doc-outline"
        >
          <div className="border-b border-slate-200 p-2 dark:border-slate-800">
            <div className="label !mb-1">{t('docView.outline')}</div>
            <input
              className="input !py-1 text-xs"
              value={outlineQuery}
              onChange={(e) => setOutlineQuery(e.target.value)}
              placeholder={t('docView.outlineFilter')}
              aria-label={t('docView.outlineFilter')}
            />
          </div>
          <ol ref={outlineRef} className="flex-1 overflow-y-auto p-1.5 text-xs">
            {outlineEntries.map((e) => (
              <li key={e.id}>
                <button
                  type="button"
                  data-outline-id={e.id}
                  data-testid="doc-outline-item"
                  aria-current={activeId === e.id ? 'true' : undefined}
                  onClick={() => goTo(e.id)}
                  style={{ paddingLeft: 8 + Math.min(e.depth, 8) * 10 }}
                  className={
                    'flex w-full items-baseline gap-1.5 truncate rounded py-1 pr-2 text-left ' +
                    (activeId === e.id
                      ? 'bg-brand-50 font-semibold text-brand-700 dark:bg-brand-900/30 dark:text-brand-300'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800')
                  }
                >
                  <span className="shrink-0 tabular-nums text-slate-400">{e.number}</span>
                  <span className="truncate">{getDisplayLabel(e.req, { max: 60 }).text}</span>
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <section className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-6 py-2 dark:border-slate-800 dark:bg-slate-900">
          {entries.length === 0 && loading ? (
            <p
              role="status"
              className="py-10 text-center text-sm text-slate-500"
              data-testid="doc-loading"
            >
              {t('docView.loading')}
            </p>
          ) : entries.length === 0 && loadError && (requirements || []).length === 0 ? (
            <div role="alert" className="py-10 text-center" data-testid="doc-load-error">
              <p className="text-sm text-rose-600 dark:text-rose-300">
                {t('docView.loadError')}
                {loadError.message ? ` (${loadError.message})` : ''}
              </p>
              <button
                type="button"
                className="btn-secondary mt-3"
                onClick={() => refresh?.()}
                data-testid="doc-retry"
              >
                {t('app.retry')}
              </button>
            </div>
          ) : entries.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500" data-testid="doc-empty">
              {t('docView.empty')}
            </p>
          ) : (
            visible.map((e) => (
              <DocBlock
                key={e.id}
                entry={e}
                info={verificationOf(verificationIndex, e.id)}
                testById={testById}
                onOpen={setViewRow}
                t={t}
                wfState={wfStates.stateOf(e.req)}
              />
            ))
          )}
          {remaining > 0 && (
            <div ref={sentinelRef} className="no-print py-4 text-center">
              <button
                type="button"
                className="btn-secondary"
                data-testid="doc-load-more"
                onClick={() => setShown((n) => n + CHUNK)}
              >
                {t('docView.loadMore', { n: remaining })}
              </button>
            </div>
          )}
        </section>
      </div>
      {printMark}

      <ViewModal
        open={Boolean(viewRow)}
        row={viewRow}
        canWrite={Boolean(viewRow) && can('write', componentKeyOf('requirement', viewRow?.type))}
        showStatus={false}
        showVerification
        showHistory
        onClose={() => setViewRow(null)}
        onSaveDescription={saveDescription}
        commentEntityType="requirement"
        baselineEntityType="requirement"
        approvalEntityType="requirement"
      />
    </div>
  )
}
