// ============================================================================
//  LinkMatrixPage.jsx — Çıktılar › "Bağ matrisi" (V6 plan 2.1, sayfa anahtarı `link-matrix`).
//  Belge sayfasının Tablo kipindeki <LinkMatrix> ile AYNI bileşen; burada birden çok belgeyi kapsar.
//  Aynı işi gören iki denetim yoktur (sahip, 25.11.2026):
//    * Hazır görünüm (teslim edilen üç matris dahil) ve kayıtlı görünümler yalnız matrisin "Görünüm"
//      seçicisindedir; Çıktılar sayfasının hazır görünüm düğmeleri buraya adresle gelir.
//    * Kapsam TEK denetimdir: matrisin araç çubuğunda, matrisin kendi kapsam seçicisinin yerinde
//      duran belge seçici (`docs`; boşsa "Görünümün kendi kapsamı", seçiliyse isteğe bağlı
//      "Alt belgeleri de kat" = `scope=descendants`). Görünüm doküman istiyorsa seçici açık gelir.
//    * Sütunlar, eksik süzgeçleri, kayıtlı görünümler ve dışa aktarma <LinkMatrix> içindedir.
//  Durum adrestedir (utils/matrixUrl): `link-matrix?preset=tidm&docs=a,b&gap=noTest&cols=…`; her
//  değişiklik geçmişe yeni kayıt eklemeden (`replace`) yazılır, matris dışı anahtarlar (`?item=`) korunur.
//  Hücre değerleri, izinler ve gizlilik sunucudadır; liste yalnız okuyucunun gördüğü belgelerdir.
// ============================================================================
import HeadingHelp from '../../components/common/HeadingHelp.jsx'
import { IconChevron } from '../../components/common/Icons.jsx'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import LinkMatrix from '../../components/matrix/LinkMatrix.jsx'
import NoReadAccess from '../../components/common/NoReadAccess.jsx'
import { useSpecDocuments } from '../../components/spec/useSpecResources.js'
import usePopupDismiss from '../../hooks/usePopupDismiss.js'
import useViewportPopup from '../../hooks/useViewportPopup.js'
import { isListedType } from '../../utils/docTypeFeatures.js'
import { documentTypeName } from '../../utils/documentView.js'
import { confirmLeave, hasUnsavedChanges } from '../../utils/unsavedChanges.js'
import { matrixSearch, parseMatrixSearch } from '../../utils/matrixUrl.js'

// Belge seçimiyle anlamı kalmayan kapsamlar.
const DOC_SCOPES = new Set(['document', 'descendants'])

/**
 * Belge seçimi (ve "Alt belgeleri de kat") -> durum yaması. Kapsam tutarlı kalır: belgesiz
 * "bu belge / alt belgeleri" ya da belgeli "proje" olmaz.
 */
export function docsPatch(docs, scope = null) {
  let next = scope || null
  if (docs.length && (next === 'project' || next === 'mine')) next = null
  if (!docs.length && DOC_SCOPES.has(next)) next = null
  return { docs, scope: next }
}

/** Satır ya da hücredeki kod tıklanınca: maddenin belgesi (yoksa kaydın kendi sayfası). */
export function itemTarget(item) {
  if (!item?.itemId) return null
  if (item.documentId) {
    const p = new URLSearchParams({ doc: item.documentId })
    if (item.nodeId) p.set('node', item.nodeId)
    p.set('item', item.itemId)
    return { page: 'spec-document', search: p.toString() }
  }
  // Belgeye yerleşmemiş madde (müşteri kapsamındaki yerleşmemiş kullanıcı gereksinimi): kayıt bağlantısı;
  // kabuk onu (varsa) kaydın belgesine çevirir.
  const page = item.kind === 'testItem' ? 'test-system' : 'req-system'
  return { page, search: new URLSearchParams({ item: item.itemId }).toString() }
}

function DocumentScopePicker({
  documents,
  loading,
  value,
  scope,
  ownScope,
  required, // görünümün kendi kapsamı yok, doküman seçilmesi gerekiyor
  pending, // görünümün kapsamı daha okunmadı
  onChange,
  t,
}) {
  const box = useRef(null)
  const trigger = useRef(null)
  const panel = useRef(null)
  const [open, setOpen] = useState(false)
  useViewportPopup(open, trigger, panel, { align: 'start' })
  useEffect(() => {
    if (required) box.current.open = true
  }, [required])
  // Doküman seçilmeden tablo gelmiyorsa liste açık kalır; öbür hâllerde dışarı basınca kapanır.
  usePopupDismiss(open && !required, trigger, panel, (restore) => {
    if (box.current) box.current.open = false
    if (restore) trigger.current?.focus()
  })
  const chosen = new Set(value)
  const descendants = value.length > 0 && scope === 'descendants'
  const own =
    !required && ownScope && ownScope !== 'mine' && !DOC_SCOPES.has(ownScope)
      ? t(`matrix.scope.${ownScope}`)
      : ''
  const summary = value.length
    ? t(descendants ? 'lmp.docs.withDescendants' : 'lmp.docs.some', { count: value.length })
    : required
      ? t('lmp.docs.choose')
      : scope === 'mine'
        ? t('matrix.scope.mine')
        : t('lmp.docs.all')
  // Alan dar: içinde kapsamın kendisi yazar, tam metin ipucunda ve adındadır.
  const showOwn = !value.length && Boolean(own)
  const full = showOwn ? `${summary} · ${own}` : summary
  const toggle = (id) => {
    const next = chosen.has(id) ? value.filter((x) => x !== id) : [...value, id]
    onChange(next, scope)
  }
  return (
    <details
      ref={box}
      onToggle={(e) => setOpen(e.currentTarget.open)}
      className="group relative h-full"
      data-testid="lmp-docs"
      data-scope-picker=""
    >
      <summary
        ref={trigger}
        aria-label={`${t('matrix.scope')}: ${full}`}
        title={full}
        // Yanındaki seçim kutusuyla aynı zemin, aynı ok.
        className="ui-focus flex h-full min-h-8 cursor-pointer list-none items-center rounded-md border border-ui-field bg-[rgb(var(--ui-well,var(--ui-surface)))] pl-3 pr-[5.5px] text-[13px] font-normal leading-5 text-ui-text"
        data-testid="lmp-docs-summary"
      >
        <span className="truncate" data-testid={showOwn ? 'lmp-docs-own' : undefined}>
          {showOwn ? own : pending ? '\u00a0' : summary}
        </span>
        <IconChevron size={17} className="ml-auto shrink-0 rotate-90 group-open:-rotate-90" />
      </summary>
      <div
        ref={panel}
        className="fixed z-30 w-[min(92vw,360px)] overflow-y-auto rounded-lg border border-ui-line bg-ui-surface p-2 font-normal shadow-e2"
      >
        {!required && <p className="mb-1.5 px-1.5 text-xs text-ui-text-3">{t('lmp.docs.hint')}</p>}
        {loading ? (
          <p role="status" className="px-1.5 py-2 text-xs text-ui-text-3">
            {t('lmp.docs.loading')}
          </p>
        ) : documents.length === 0 ? (
          <p className="px-1.5 py-2 text-xs text-ui-text-3">{t('lmp.docs.empty')}</p>
        ) : (
          <ul className="max-h-72 space-y-0.5 overflow-auto" data-testid="lmp-docs-list">
            {documents.map((d) => (
              <li key={d.id}>
                <label className="flex cursor-pointer items-start gap-2 rounded px-1.5 py-1 text-[13px] hover:bg-ui-surface-2">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={chosen.has(d.id)}
                    onChange={() => toggle(d.id)}
                    aria-label={t('lmp.docs.pick', { code: d.code })}
                    data-testid={`lmp-doc-${d.code}`}
                  />
                  <span className="min-w-0">
                    <span className="font-mono text-xs font-semibold text-ui-accent-soft-fg">
                      {d.code}
                    </span>{' '}
                    <span className="text-ui-text">{d.title}</span>
                    {documentTypeName(d) && (
                      <span className="block text-xs text-ui-text-3">{documentTypeName(d)}</span>
                    )}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
        {value.length > 0 && (
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-ui-line px-1.5 pt-1.5">
            <label className="flex items-center gap-2 text-xs text-ui-text-2">
              <input
                type="checkbox"
                checked={descendants}
                onChange={(e) => onChange(value, e.target.checked ? 'descendants' : null)}
                data-testid="lmp-docs-descendants"
              />
              {t('lmp.docs.descendants')}
            </label>
            <button
              type="button"
              className="ui-focus rounded text-xs font-semibold text-ui-accent-soft-fg hover:underline"
              onClick={() => onChange([], null)}
              data-testid="lmp-docs-clear"
            >
              {t('lmp.docs.clear')}
            </button>
          </div>
        )}
      </div>
    </details>
  )
}

/** Kirli taslak yoksa eşzamanlı gider; varsa önce "değişiklikler kaybolacak" onayı sorulur. */
function leaveThen(go) {
  if (!hasUnsavedChanges()) go()
  else confirmLeave().then((ok) => ok && go())
}

export default function LinkMatrixPage({ onNavigate }) {
  const { projectId } = useApp()
  const { can } = useAuth()
  const { t } = useLang()
  const canRead = Boolean(can('read'))
  const [params, setParams] = useSearchParams()
  const state = useMemo(() => parseMatrixSearch(params), [params])
  const { documents, loading, truncated, error } = useSpecDocuments(projectId, canRead)
  const listed = useMemo(() => documents.filter((d) => isListedType(d.type)), [documents])

  const write = useCallback(
    (next) => setParams(matrixSearch(next, params), { replace: true }),
    [params, setParams],
  )
  const patch = useCallback((p) => write({ ...state, ...p }), [state, write])

  const openItem = useCallback(
    (item) => {
      const target = itemTarget(item)
      if (target) leaveThen(() => onNavigate?.(target.page, target.search))
    },
    [onNavigate],
  )
  // Eksik satırı eylemleri (`?…` ile gelir) kabuğun gezinmesine verilir.
  const go = useCallback(
    (page, search = '') =>
      leaveThen(() => onNavigate?.(page, String(search || '').replace(/^\?/, ''))),
    [onNavigate],
  )

  if (!canRead) return <NoReadAccess />

  return (
    <div className="flex min-h-0 min-w-0 max-w-full flex-1 flex-col" data-testid="link-matrix-page">
      {/* Tam yükseklik sayfasında kenar boşluğu sayfanındır; üst boşluğu Modern kabuk kendisi verir. */}
      <div className="gx-page-bar mx-3 mb-3 mt-[max(0px,calc(0.5rem-var(--gx-gap,0px)))]">
        <HeadingHelp title={t('matrix.title')} help={t('lmp.sub')}>
          <h1 className="text-base font-bold tracking-tight text-ui-text">{t('matrix.title')}</h1>
        </HeadingHelp>
      </div>
      <LinkMatrix
        embedded
        projectId={projectId}
        documents={documents}
        documentsComplete={!loading && !truncated && !error}
        state={state}
        onStateChange={write}
        defaultPreset="dm"
        scopeControl={({ scope, required, pending }) => (
          <DocumentScopePicker
            documents={listed}
            loading={loading}
            value={state.docs}
            scope={state.scope}
            ownScope={scope}
            required={required}
            pending={pending}
            onChange={(docs, nextScope) => patch(docsPatch(docs, nextScope))}
            t={t}
          />
        )}
        onOpenItem={openItem}
        openOnEditableClick={false}
        onNavigate={go}
      />
    </div>
  )
}
