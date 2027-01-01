// ============================================================================
//  DocumentAnalysis.jsx  —  AI Belge Analizi sayfasi.
//  IKI MOTOR:
//    (1) ONLINE  -> arkadasin LM Studio + Gemma motoru (Python api_server.py).
//                   Belge okunur, istenen sayida Kullanici/Sistem/Alt-Sistem
//                   gereksinimi URETILIR. Begenilmeyenler Sil / Yeniden Uret.
//    (2) OFFLINE -> mevcut yerel JS motoru (documentService.js). Internet
//                   gerektirmez; cumleleri ayiklar + DO-178C kalite puani verir.
//  Her iki motorda da secilen gereksinimler AYNI akisla (addRequirement ->
//  gercek backend) sisteme aktarilir. Boylece calisan duzen/veritabani bozulmaz;
//  bu sayfa yalnizca bir "kaynak"tir; test eslestirmesini kullanici kendi yapar.
// ============================================================================
import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useApp } from '../context/AppContext.jsx'
import { importSequentially } from '../utils/importBatch.js'
import { useLang } from '../context/LanguageContext.jsx'
import {
  analyzeDocument,
  extractTextFromFile,
  toRequirementInput,
} from '../services/documentService.js'
import {
  analyzeWithEngine,
  regenerateItem,
  pingEngine,
  aiErrorKey,
} from '../services/aiEngineService.js'
import { listDocuments, getDocumentText } from '../services/dataService.js'
import DocumentItemsPanel from '../components/documents/DocumentItemsPanel.jsx'
import { useProject } from '../context/ProjectContext.jsx'
import { StatCard, BreakdownBar } from '../components/common/StatCard.jsx'
import { CategoryBadge } from '../components/common/Badge.jsx'
import {
  IconUpload,
  IconSparkle,
  IconDoc,
  IconCheck,
  IconAlert,
  IconList,
  IconShield,
  IconReset,
  IconTrash,
} from '../components/common/Icons.jsx'
import { CATEGORIES, CATEGORY_BAR } from '../utils/constants.js'
import useDataModel from '../hooks/useDataModel.js'
import { useSafeAuth } from '../hooks/useSafeAuth.js'
import { takeHandedFile } from '../utils/importHandoff.js'
import { libraryFile } from '../utils/libraryFile.js'
import ImportFlowBar from '../components/importHub/ImportFlowBar.jsx'
import { formatPercent } from '../utils/percent.js'

const MEASURE_RE =
  /\d+\s*(ms|sn|s\b|saniye|dk|dakika|saat|mb|gb|kb|hz|mhz|ghz|%|db|volt|v\b|bar|°c|mm|cm|metre|m\b|w\b|rpm|pulse|step|kg|g\b)/i

// Kalite rozeti (yalniz OFFLINE motorda anlamli).
function QualityBadge({ quality }) {
  const { t } = useLang()
  const map = {
    ok: {
      cls: 'bg-emerald-100 text-emerald-800 ring-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-800/60',
      label: t('doc.quality.ok'),
    },
    warning: {
      cls: 'bg-amber-100 text-amber-800 ring-amber-300 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800/60',
      label: t('doc.quality.warning'),
    },
    error: {
      cls: 'bg-rose-100 text-rose-800 ring-rose-300 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-800/60',
      label: t('doc.quality.error'),
    },
  }
  const m = map[quality.status] || map.warning
  return (
    <span
      className={
        'inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-bold ring-1 ring-inset ' +
        m.cls
      }
      title={quality.messages.join('\n')}
    >
      {m.label} · {formatPercent(quality.score)}
    </span>
  )
}

const EXAMPLE = `Kütüphane Kataloğu — Örnek Gereksinim Dokümanı

REQ-SYS-001 Sistem, arama sonuçlarını en geç 2 saniye içinde göstermelidir.
Katalogda kitap başlığına ve yazara göre arama yapılabilmelidir.
Sistem aynı anda en az 50 kullanıcıya hizmet vermelidir.
Her sayfada en fazla 20 sonuç gösterilmelidir.
Arama ekranı kolay kullanılabilir olmalıdır.
Test: Yanıt süresi 100 örnek arama ile ölçülür ve doğrulanır.`

export default function DocumentAnalysis() {
  const { model } = useDataModel()
  const { can } = useSafeAuth()
  const requirementType = model.authoringType('requirement', can)
  const { addRequirement } = useApp()
  const { activeProjectId } = useProject()
  const { t } = useLang()
  // Backend hata kodunu (AI_DISABLED, AI_CLEARANCE, 413, 429, 502/504...) acik mesaja cevirir.
  const aiMessage = (err, fallback) => {
    const key = aiErrorKey(err)
    return key ? t(key) : err?.message || fallback
  }
  const fileRef = useRef(null)
  // Dokuman kitapligindan gelindiyse (?doc=<id>) kutuphane modu varsayilandir.
  const location = useLocation()
  const docParam = new URLSearchParams(location.search).get('doc') || ''

  // Kaynak: 'library' = proje dokuman kitapligindan (sunucu metni okur; gizlilik
  // sunucuda denetlenir) | 'paste' = tarayicida cikarilan/yapistirilan metin
  // (yalniz SINIFLANDIRILMAMIS icerik icin).
  const [sourceKind, setSourceKind] = useState(docParam ? 'library' : 'paste')
  const [libDocs, setLibDocs] = useState(null) // null = yukleniyor
  const [libError, setLibError] = useState('')
  const [documentId, setDocumentId] = useState(docParam)
  const [sourceDocumentId, setSourceDocumentId] = useState('') // regenerate icin

  const [engine, setEngine] = useState('online') // 'online' | 'offline'
  const [engineStatus, setEngineStatus] = useState({ state: 'checking' })
  const [count, setCount] = useState(21)

  const [text, setText] = useState('')
  const [sourceText, setSourceText] = useState('') // regenerate icin analizde kullanilan metin
  // Offline sonuc: maddelere bolunen metin + (kitaplik dokumaniysa) kaynak dokuman (izlenebilirlik).
  const [analysisText, setAnalysisText] = useState('')
  const [analysisDoc, setAnalysisDoc] = useState(null)
  const [fileName, setFileName] = useState('')
  const [result, setResult] = useState(null) // { mode, requirements, summary, totalSegments? }
  const [selected, setSelected] = useState(() => new Set())
  const [overrides, setOverrides] = useState({}) // id -> {category}
  const [busy, setBusy] = useState(false)
  const [rowBusy, setRowBusy] = useState(null) // regenerate edilen satir id
  const [error, setError] = useState('')
  const [imported, setImported] = useState(0)

  // --- Motor saglik kontrolu (online secildiginde) --------------------------
  useEffect(() => {
    let alive = true
    if (engine !== 'online') return
    setEngineStatus({ state: 'checking' })
    pingEngine(activeProjectId)
      .then((h) => {
        if (!alive) return
        setEngineStatus(
          h.lmstudio_reachable
            ? { state: 'ok', model: h.model }
            : { state: 'lmoff', model: h.model },
        )
      })
      .catch((e) => {
        if (!alive) return
        if (e?.code === 'AI_DISABLED') {
          // Normal durum (hata degil): AI bu kurulumda kapali -> kural tabanli motora gec.
          setEngineStatus({ state: 'disabled' })
          setEngine('offline')
        } else if (e?.code === 'PERMISSION_DENIED') setEngineStatus({ state: 'forbidden' })
        else setEngineStatus({ state: 'down' })
      })
    return () => {
      alive = false
    }
  }, [engine, activeProjectId])

  // --- Kitaplik dokumanlari (online + kutuphane modu) ------------------------
  useEffect(() => {
    if (sourceKind !== 'library' || !activeProjectId) return undefined
    let alive = true
    setLibDocs(null)
    setLibError('')
    listDocuments(activeProjectId).then(
      (rows) => alive && setLibDocs(Array.isArray(rows) ? rows : []),
      (e) => {
        if (!alive) return
        setLibDocs([])
        setLibError(e?.message || t('doc.lib.loadError'))
      },
    )
    return () => {
      alive = false
    }
  }, [sourceKind, activeProjectId, t])

  // --- Dosya secimi -> metin cikar (her iki motor icin de) ------------------
  const loadFile = async (file) => {
    if (!file) return
    setError('')
    setBusy(true)
    setFileName(file.name)
    try {
      const txt = await extractTextFromFile(file)
      setText(txt)
      if (engine === 'offline') runOffline(txt)
    } catch (err) {
      setError(err.message || t('doc.fileError'))
    } finally {
      setBusy(false)
    }
  }
  const onFile = (e) => loadFile(e.target.files?.[0])
  // İçe aktar merkezinden (2b-3) devredilen dosya: bir kez, sayfa açılınca okunur.
  useEffect(() => {
    const handed = takeHandedFile('ai')
    if (handed) loadFile(handed)
    // yalnız ilk açılışta
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // --- OFFLINE analiz -------------------------------------------------------
  const runOffline = async (raw) => {
    const fromLibrary = sourceKind === 'library' && raw === undefined
    let src = raw ?? text
    let doc = null
    if (fromLibrary) {
      if (!documentId) {
        setError(t('doc.lib.pick'))
        return
      }
      setBusy(true)
      try {
        const data = await getDocumentText(activeProjectId, documentId)
        src = data?.text || ''
        doc = (libDocs || []).find((d) => d.id === documentId) || { id: documentId }
      } catch (err) {
        setError(err?.message || t('doc.lib.loadError'))
        setBusy(false)
        return
      }
      setBusy(false)
    }
    if (!src.trim()) {
      setError(t('doc.emptyError'))
      return
    }
    setError('')
    setImported(0)
    const res = analyzeDocument(src)
    setAnalysisText(src)
    setAnalysisDoc(doc)
    setResult({ mode: 'offline', ...res })
    const next = new Set(
      res.requirements.filter((r) => r.quality.status !== 'error').map((r) => r.id),
    )
    setSelected(next)
    setOverrides({})
  }

  // --- ONLINE uretim (Gemma) ------------------------------------------------
  const runOnline = async () => {
    const fromLibrary = sourceKind === 'library'
    const src = text.trim()
    if (fromLibrary ? !documentId : !src) {
      setError(fromLibrary ? t('doc.lib.pick') : t('doc.needDocFirst'))
      return
    }
    if (count <= 0) return
    setError('')
    setImported('')
    setBusy(true)
    try {
      const { requirements, summary } = await analyzeWithEngine({
        projectId: activeProjectId,
        // Kitaplik dokumani: metni SUNUCU okur (tarayicida cikarilmaz).
        ...(fromLibrary ? { documentId } : { text: src }),
        // Köprü API’sinin sayısal alanları içindir. Üretilen tüm kayıtlar gereksinimdir.
        counts: { user: 0, system: count, subsystem: 0 },
      })
      setSourceText(fromLibrary ? '' : src)
      setSourceDocumentId(fromLibrary ? documentId : '')
      setResult({
        mode: 'online',
        requirements,
        summary: buildOnlineSummary(requirements, summary),
      })
      setSelected(new Set(requirements.map((r) => r.id)))
      setOverrides({})
      setImported(0)
    } catch (err) {
      setError(aiMessage(err, 'AI motoru hatasi.'))
    } finally {
      setBusy(false)
    }
  }

  const buildOnlineSummary = (reqs, meta) => {
    const countBy = (key) =>
      reqs.reduce((a, r) => {
        a[r[key]] = (a[r[key]] || 0) + 1
        return a
      }, {})
    const measurable = reqs.filter((r) => MEASURE_RE.test(r.raw)).length
    const n = reqs.length
    return {
      extracted: n,
      measurable,
      measurablePct: n ? Math.round((measurable / n) * 100) : 0,
      byCategory: countBy('category'),
      model: meta?.model || engineStatus.model,
      // Kopru belgenin yalniz ilk used_chars karakterini modele verir: kullanici bilgilendirilir.
      truncated: meta?.truncated === true,
      usedChars: meta?.used_chars ?? 0,
      recommendations: [t('doc.aiReviewNote')],
    }
  }

  const primaryAction = () => (engine === 'online' ? runOnline() : runOffline())

  const toggle = (id) => {
    setSelected((prev) => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  const allSelected =
    result && selected.size === result.requirements.length && result.requirements.length > 0
  const toggleAll = () => {
    if (!result) return
    setSelected(allSelected ? new Set() : new Set(result.requirements.map((r) => r.id)))
  }

  const setOverride = (id, field, value) =>
    setOverrides((prev) => ({ ...prev, [id]: { ...prev[id], [field]: value } }))

  const effective = (item) => ({
    ...item,
    type: requirementType,
    category: overrides[item.id]?.category ?? item.category,
  })

  // --- Satir: Sil -----------------------------------------------------------
  const deleteRow = (id) => {
    setResult(
      (prev) => prev && { ...prev, requirements: prev.requirements.filter((r) => r.id !== id) },
    )
    setSelected((prev) => {
      const n = new Set(prev)
      n.delete(id)
      return n
    })
    setOverrides((prev) => {
      const n = { ...prev }
      delete n[id]
      return n
    })
  }

  // --- Satir: Yeniden Uret (yalniz online) ----------------------------------
  const regenRow = async (row) => {
    if (!row.level) return
    setRowBusy(row.id)
    setError('')
    try {
      const avoid = result.requirements.map((r) => r.description)
      const fresh = await regenerateItem({
        projectId: activeProjectId,
        level: row.level,
        sourceText,
        documentId: sourceDocumentId || undefined,
        avoid,
      })
      setResult(
        (prev) =>
          prev && {
            ...prev,
            requirements: prev.requirements.map((r) =>
              r.id === row.id ? { ...fresh, id: row.id, level: row.level } : r,
            ),
          },
      )
      setOverrides((prev) => {
        const n = { ...prev }
        delete n[row.id]
        return n
      })
    } catch (err) {
      setError(aiMessage(err, t('doc.regenerating')))
    } finally {
      setRowBusy(null)
    }
  }

  // --- Secilenleri sisteme aktar (her iki motor icin ayni) ------------------
  const importSelected = async () => {
    if (!requirementType || !result || selected.size === 0) return
    setBusy(true)
    setError('')
    // Basariyla aktarilan maddeler KAYDEDILIR; hata ortasinda olsa bile listeden
    // dusurulur — aksi halde yeniden aktarma ayni maddeleri cift kaydederdi (FE-22).
    const items = result.requirements.filter((r) => selected.has(r.id))
    const { doneIds, error: failure } = await importSequentially(items, (item) =>
      addRequirement(toRequirementInput(effective(item))),
    )
    if (failure) {
      setError(
        t('doc.importPartial', {
          done: doneIds.size,
          total: items.length,
          msg: failure.message || t('doc.importError'),
        }),
      )
    }
    if (doneIds.size > 0) {
      setImported(doneIds.size)
      setResult((prev) =>
        prev
          ? { ...prev, requirements: prev.requirements.filter((r) => !doneIds.has(r.id)) }
          : prev,
      )
      setSelected((prev) => new Set([...prev].filter((id) => !doneIds.has(id))))
    }
    setBusy(false)
  }

  const clearAll = () => {
    setText('')
    setSourceText('')
    setSourceDocumentId('')
    setResult(null)
    setFileName('')
    setError('')
    setImported(0)
  }

  const summary = result?.summary
  const rows = result?.requirements || []
  const isOnline = engine === 'online'

  const byCatData = useMemo(() => summary?.byCategory || {}, [summary])

  return (
    <div className="space-y-3">
      <ImportFlowBar flow="ai" />
      {/* Giris: baslik + motor secici + dosya/metin */}
      <div className="gx-page-bar">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600 dark:bg-brand-900/30 dark:text-brand-300">
          <IconSparkle size={20} />
        </span>
        <h2 className="text-base font-bold text-slate-800 dark:text-slate-100">
          {t('doc.title')}
          {isOnline ? (
            <span className="ml-2 rounded bg-brand-100 px-1.5 py-0.5 text-[10px] font-bold text-brand-700 dark:bg-brand-900/40 dark:text-brand-300">
              {t('doc.engine.online.badge')}
            </span>
          ) : (
            <span className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
              OFFLINE
            </span>
          )}
        </h2>
      </div>
      <div className="card p-6">
        <p className="mb-4 max-w-2xl text-sm text-slate-500 dark:text-slate-400">
          {isOnline ? (
            t('doc.engine.hint')
          ) : (
            <>
              {t('doc.intro1')}
              <code className="rounded bg-slate-100 px-1 text-xs dark:bg-slate-800">
                .txt .md .csv .json .pdf
              </code>
              {t('doc.intro2')}
            </>
          )}
        </p>

        {/* Motor secici + durum */}
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-800/30">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            {t('doc.engine.label')}
          </span>
          <div className="inline-flex overflow-hidden rounded-lg border border-slate-300 dark:border-slate-700">
            <button
              onClick={() => setEngine('online')}
              aria-pressed={isOnline}
              className={
                'px-3 py-1.5 text-xs font-semibold transition-colors ' +
                (isOnline
                  ? 'bg-brand-600 text-white'
                  : 'bg-white text-slate-600 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300')
              }
            >
              {t('doc.engine.online')}
            </button>
            <button
              onClick={() => setEngine('offline')}
              aria-pressed={!isOnline}
              className={
                'px-3 py-1.5 text-xs font-semibold transition-colors ' +
                (!isOnline
                  ? 'bg-emerald-600 text-white'
                  : 'bg-white text-slate-600 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300')
              }
            >
              {t('doc.engine.offline')}
            </button>
          </div>

          {engineStatus.state === 'disabled' && (
            <p
              role="note"
              data-testid="ai-disabled-note"
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300"
            >
              <span aria-hidden="true">ⓘ</span> {t('doc.ai.disabledNote')}
            </p>
          )}

          {isOnline && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium">
              {engineStatus.state === 'checking' && (
                <span className="text-slate-400">● {t('doc.engine.checking')}</span>
              )}
              {engineStatus.state === 'ok' && (
                <span className="text-emerald-600 dark:text-emerald-400">
                  ● {t('doc.engine.connected', { model: engineStatus.model })}
                </span>
              )}
              {engineStatus.state === 'lmoff' && (
                <span className="text-amber-600 dark:text-amber-400">
                  ● {t('doc.engine.lmOffline')}
                </span>
              )}
              {engineStatus.state === 'down' && (
                <span className="text-rose-600 dark:text-rose-400">
                  ● {t('doc.engine.disconnected')}
                </span>
              )}
              {engineStatus.state === 'forbidden' && (
                <span className="text-amber-600 dark:text-amber-400">
                  ● {t('doc.ai.err.forbidden')}
                </span>
              )}
            </span>
          )}
        </div>

        {/* Adet girisleri (yalniz online) */}
        {isOnline && (
          <div className="mb-4 flex flex-wrap items-end gap-3">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-500">
              {t('doc.counts.title')}
              <input
                type="number"
                min={1}
                max={40}
                value={count}
                onChange={(e) => setCount(Math.max(0, Math.min(40, Number(e.target.value) || 0)))}
                className="input w-20 !py-1 text-sm"
              />
            </label>
          </div>
        )}

        {/* Kaynak secici: kitaplik dokumani | yapistir / yukle */}
        {
          <div
            role="radiogroup"
            aria-label={t('doc.source.label')}
            className="mb-3 inline-flex overflow-hidden rounded-lg border border-slate-300 dark:border-slate-700"
          >
            {['library', 'paste'].map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={sourceKind === k}
                data-testid={`doc-source-${k}`}
                onClick={() => setSourceKind(k)}
                className={
                  'px-3 py-1.5 text-xs font-semibold transition-colors ' +
                  (sourceKind === k
                    ? 'bg-brand-600 text-white'
                    : 'bg-white text-slate-600 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300')
                }
              >
                {t(`doc.source.${k}`)}
              </button>
            ))}
          </div>
        }

        {sourceKind === 'library' && (
          <div className="space-y-2" data-testid="doc-library-source">
            <label className="label" htmlFor="doc-library-select">
              {t('doc.lib.select')}
            </label>
            <select
              id="doc-library-select"
              className="input w-full max-w-xl"
              value={documentId}
              onChange={(e) => setDocumentId(e.target.value)}
              disabled={libDocs === null}
            >
              <option value="">
                {libDocs === null ? t('admin.loading') : t('doc.lib.choose')}
              </option>
              {(libDocs || []).map((d) => (
                <option key={d.id} value={d.id} disabled={d.textStatus && d.textStatus !== 'ready'}>
                  {libraryFile(d, t).fileName}
                  {d.textStatus && d.textStatus !== 'ready' ? ` — ${t('doc.lib.noText')}` : ''}
                </option>
              ))}
            </select>
            {libError && <p className="text-xs text-rose-600">{libError}</p>}
            {libDocs && libDocs.length === 0 && !libError && (
              <p className="text-xs text-slate-500">{t('doc.lib.empty')}</p>
            )}
            <p className="text-xs text-slate-500 dark:text-slate-400">{t('doc.lib.hint')}</p>
          </div>
        )}

        {isOnline && sourceKind === 'paste' && (
          <p
            data-testid="doc-paste-warning"
            className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 dark:bg-amber-950/30 dark:text-amber-300"
          >
            {t('doc.paste.unclassifiedOnly')}
          </p>
        )}

        <div
          className={
            'grid grid-cols-1 gap-4 lg:grid-cols-3' + (sourceKind === 'library' ? ' hidden' : '')
          }
        >
          {/* Dosya yukle */}
          <div className="flex flex-col gap-2">
            <input
              ref={fileRef}
              type="file"
              accept=".txt,.md,.csv,.json,.log,.pdf,text/plain,application/pdf"
              onChange={onFile}
              className="hidden"
            />
            <button
              onClick={() => fileRef.current?.click()}
              className="flex h-full min-h-[120px] flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center transition-colors hover:border-brand-400 hover:bg-brand-50/50 dark:border-slate-700 dark:bg-slate-800/40 dark:hover:border-brand-500"
            >
              <IconUpload size={26} className="text-brand-500" />
              <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                {t('doc.uploadBtn')}
              </span>
              <span className="text-xs text-slate-400">
                {fileName || 'txt · md · csv · json · pdf'}
              </span>
            </button>
          </div>

          {/* Metin yapistir */}
          <div className="lg:col-span-2">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t('doc.pastePh')}
              rows={6}
              className="input h-full w-full resize-none font-mono text-xs leading-relaxed"
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            onClick={primaryAction}
            disabled={
              busy || (isOnline && ['down', 'disabled', 'forbidden'].includes(engineStatus.state))
            }
            className="btn-primary disabled:opacity-40"
          >
            <IconSparkle size={18} />
            {busy
              ? isOnline
                ? t('doc.generating')
                : t('doc.analyzing')
              : isOnline
                ? t('doc.generate')
                : t('doc.analyze')}
          </button>
          {!isOnline && (
            <button
              onClick={() => {
                setText(EXAMPLE)
                runOffline(EXAMPLE)
              }}
              className="btn-secondary"
            >
              <IconDoc size={16} /> {t('doc.tryExample')}
            </button>
          )}
          {text && (
            <button onClick={clearAll} className="btn-ghost text-slate-500">
              {t('doc.clear')}
            </button>
          )}
        </div>

        {error && (
          <div className="mt-3 flex items-start gap-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">
            <IconAlert size={16} className="mt-0.5 shrink-0" /> {error}
          </div>
        )}
        {imported > 0 && (
          <div className="mt-3 flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">
            <IconCheck size={16} /> {t('doc.imported', { n: imported })}
          </div>
        )}
      </div>

      {/* Sonuc ozeti */}
      {summary && (
        <>
          {/* OFFLINE: DO-178C kalite kartlari */}
          {result.mode === 'offline' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard
                label={t('doc.stat.extracted')}
                value={summary.extracted}
                sub={t('doc.stat.scanned', { n: result.totalSegments })}
                icon={<IconList size={18} />}
                accent="brand"
              />
              <StatCard
                label={t('doc.stat.avgQuality')}
                value={formatPercent(summary.avgScore)}
                sub={t('doc.stat.qualityScore')}
                icon={<IconShield size={18} />}
                accent={
                  summary.avgScore >= 75
                    ? 'emerald'
                    : summary.avgScore >= 50
                      ? 'amber'
                      : summary.avgScore > 0
                        ? 'rose'
                        : 'neutral'
                }
              />
              <StatCard
                label={t('doc.stat.measurable')}
                value={formatPercent(summary.measurablePct)}
                sub={t('doc.stat.measurableSub', { m: summary.measurable, e: summary.extracted })}
                icon={<IconCheck size={18} />}
                accent={
                  summary.measurablePct >= 50
                    ? 'emerald'
                    : summary.measurablePct > 0
                      ? 'amber'
                      : 'neutral'
                }
              />
              <StatCard
                label={t('doc.stat.vague')}
                value={summary.vague + summary.weak}
                sub={t('doc.stat.vagueSub', { v: summary.vague, w: summary.weak })}
                icon={<IconAlert size={18} />}
                accent={summary.vague + summary.weak > 0 ? 'rose' : 'neutral'}
              />
            </div>
          )}

          {/* ONLINE: toplam */}
          {result.mode === 'online' && (
            <div>
              <StatCard
                label={t('doc.online.total')}
                value={summary.extracted}
                sub={summary.model}
                icon={<IconSparkle size={18} />}
                accent="brand"
              />
            </div>
          )}

          {/* Kopru belgeyi kirptiysa: yalniz ilk N karakter kullanildi */}
          {result.mode === 'online' && summary.truncated && (
            <div className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-700 dark:bg-amber-950/30 dark:text-amber-300">
              <IconAlert size={16} className="mt-0.5 shrink-0" />{' '}
              {t('doc.ai.truncated', { n: summary.usedChars })}
            </div>
          )}

          {/* Oneriler */}
          {summary.recommendations?.length > 0 && (
            <div className="card p-5">
              <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-200">
                <IconSparkle size={18} className="text-brand-500" /> {t('doc.recommendations')}
              </h3>
              <ul className="space-y-2">
                {summary.recommendations.map((rec, i) => (
                  <li
                    key={i}
                    className="flex items-start gap-2 text-sm text-slate-600 dark:text-slate-300"
                  >
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-500" />
                    {rec}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Kirilimlar */}
          {rows.length > 0 && (
            <BreakdownBar title={t('doc.byCat')} data={byCatData} colorMap={CATEGORY_BAR} />
          )}

          {/* Cikarilan gereksinim tablosu */}
          {result.mode === 'offline' ? (
            <div className="card p-5" data-testid="offline-items">
              <h3 className="mb-3 text-sm font-bold text-slate-700 dark:text-slate-200">
                {t('doc.extractedTitle')}
              </h3>
              <DocumentItemsPanel
                key={`${analysisDoc?.id || 'paste'}-${analysisText.length}`}
                doc={analysisDoc}
                text={analysisText}
                onCreated={(r) => setImported(r.created)}
              />
            </div>
          ) : (
            <div className="card overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
                <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200">
                  {t('doc.extractedTitle')} <span className="text-slate-400">({rows.length})</span>
                </h3>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {t('doc.selectedCount', { n: selected.size })}
                  </span>
                  <button
                    onClick={importSelected}
                    disabled={!requirementType || busy || selected.size === 0}
                    className="btn-primary !py-1.5 disabled:opacity-40"
                  >
                    <IconCheck size={16} /> {t('doc.importSelected')}
                  </button>
                </div>
              </div>

              {rows.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 py-14 text-center">
                  <IconDoc size={28} className="text-slate-300" />
                  <p className="text-sm font-semibold text-slate-500 dark:text-slate-300">
                    {summary.extracted === 0 ? t('doc.noneFound') : t('doc.allImported')}
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                        <th className="px-3 py-3">
                          <label className="ui-check-hit">
                            <input
                              type="checkbox"
                              checked={allSelected}
                              onChange={toggleAll}
                              className="h-4 w-4 rounded border-slate-300 accent-brand-600"
                            />
                          </label>
                        </th>
                        <th className="px-3 py-3">{t('doc.th.candidate')}</th>
                        <th className="px-3 py-3">{t('doc.th.domain')}</th>
                        {isOnline ? (
                          <th className="px-3 py-3">{t('doc.th.actions')}</th>
                        ) : (
                          <th className="px-3 py-3">{t('doc.th.quality')}</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {rows.map((r) => {
                        const eff = effective(r)
                        const isSel = selected.has(r.id)
                        const regenning = rowBusy === r.id
                        return (
                          <tr
                            key={r.id}
                            className={isSel ? 'bg-brand-50/30 dark:bg-brand-900/10' : ''}
                          >
                            <td className="px-3 py-3 align-top">
                              <label className="ui-check-hit">
                                <input
                                  type="checkbox"
                                  checked={isSel}
                                  onChange={() => toggle(r.id)}
                                  className="h-4 w-4 rounded border-slate-300 accent-brand-600"
                                />
                              </label>
                            </td>
                            <td className="px-3 py-3 align-top">
                              <div className="font-semibold text-slate-800 dark:text-slate-100">
                                {r.title}
                              </div>
                              <div className="mt-0.5 max-w-xl text-xs text-slate-500 dark:text-slate-400">
                                {r.description}
                              </div>
                              <div className="mt-1 flex flex-wrap gap-1">
                                <CategoryBadge value={eff.category} />
                              </div>
                            </td>
                            <td className="px-3 py-3 align-top">
                              <select
                                value={eff.category}
                                onChange={(e) => setOverride(r.id, 'category', e.target.value)}
                                className="input !py-1 !text-xs"
                              >
                                {CATEGORIES.map((c) => (
                                  <option key={c} value={c}>
                                    {c}
                                  </option>
                                ))}
                              </select>
                            </td>
                            {isOnline ? (
                              <td className="px-3 py-3 align-top">
                                <div className="flex flex-col gap-1.5">
                                  <button
                                    onClick={() => regenRow(r)}
                                    disabled={regenning}
                                    className="inline-flex items-center gap-1 rounded-md border border-brand-200 bg-brand-50 px-2 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-100 disabled:opacity-40 dark:border-brand-800/60 dark:bg-brand-900/30 dark:text-brand-300"
                                  >
                                    <IconReset size={13} />{' '}
                                    {regenning ? t('doc.regenerating') : t('doc.row.regenerate')}
                                  </button>
                                  <button
                                    onClick={() => deleteRow(r.id)}
                                    className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300"
                                  >
                                    <IconTrash size={13} /> {t('doc.row.delete')}
                                  </button>
                                </div>
                              </td>
                            ) : (
                              <td className="px-3 py-3 align-top">
                                <QualityBadge quality={r.quality} />
                              </td>
                            )}
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
