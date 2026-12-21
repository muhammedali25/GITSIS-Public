import HeadingHelp from '../../components/common/HeadingHelp.jsx'
// ============================================================================
//  LinkMatrixPage.jsx — Çıktılar › "Bağ matrisi" (V6 plan 2.1, sayfa anahtarı `link-matrix`).
//  Belge sayfasının Tablo kipindeki <LinkMatrix> ile AYNI bileşen; burada birden çok belgeyi kapsar.
//  Aynı işi gören iki denetim yoktur (sahip, 25.11.2026):
//    * Hazır görünüm (teslim edilen üç matris dahil) ve kayıtlı görünümler yalnız matrisin "Görünüm"
//      seçicisindedir; Çıktılar sayfasının hazır görünüm düğmeleri buraya adresle gelir.
//    * Kapsam TEK denetimdir: matrisin araç çubuğunda, matrisin kendi kapsam seçicisinin yerinde
//      duran belge seçici (`docs`; boşsa "Görünümün kendi kapsamı", seçiliyse isteğe bağlı
//      "Alt belgeleri de kat" = `scope=descendants`).
//    * Sütunlar, eksik süzgeçleri, kayıtlı görünümler ve dışa aktarma <LinkMatrix> içindedir.
//  Durum adrestedir (utils/matrixUrl): `link-matrix?preset=tidm&docs=a,b&gap=noTest&cols=…`; her
//  değişiklik geçmişe yeni kayıt eklemeden (`replace`) yazılır, matris dışı anahtarlar (`?item=`) korunur.
//  Hücre değerleri, izinler ve gizlilik sunucudadır; liste yalnız okuyucunun gördüğü belgelerdir.
// ============================================================================
import { useCallback, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import LinkMatrix from '../../components/matrix/LinkMatrix.jsx'
import NoReadAccess from '../../components/common/NoReadAccess.jsx'
import { useSpecDocuments } from '../../components/spec/useSpecResources.js'
import { isListedType } from '../../utils/docTypeFeatures.js'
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
  if (docs.length && next === 'project') next = null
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

function DocumentScopePicker({ documents, loading, value, scope, ownScope, onChange, t }) {
  const chosen = new Set(value)
  const descendants = value.length > 0 && scope === 'descendants'
  const own = ownScope && !DOC_SCOPES.has(ownScope) ? t(`matrix.scope.${ownScope}`) : ''
  const summary = value.length
    ? t(descendants ? 'lmp.docs.withDescendants' : 'lmp.docs.some', { count: value.length })
    : t('lmp.docs.all')
  const toggle = (id) => {
    const next = chosen.has(id) ? value.filter((x) => x !== id) : [...value, id]
    onChange(next, scope)
  }
  return (
    <div className="text-[12px] font-semibold text-ui-text-2">
      <span>{t('matrix.scope')}</span>
      <details className="group relative mt-0.5" data-testid="lmp-docs">
        <summary
          aria-label={`${t('matrix.scope')}: ${summary}${!value.length && own ? ` · ${own}` : ''}`}
          className="ui-focus flex h-8 max-w-[min(92vw,480px)] cursor-pointer list-none items-center gap-1.5 rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] font-normal text-ui-text"
          data-testid="lmp-docs-summary"
        >
          <span className="truncate">{summary}</span>
          {!value.length && own && (
            <span className="truncate text-ui-text-3" data-testid="lmp-docs-own">
              · {own}
            </span>
          )}
          <span aria-hidden="true" className="ml-auto text-ui-text-3 group-open:rotate-180">
            ▾
          </span>
        </summary>
        <div className="absolute left-0 z-30 mt-1 w-[min(92vw,360px)] rounded-lg border border-ui-line bg-ui-surface p-2 font-normal shadow-e2">
          <p className="mb-1.5 text-[12px] text-ui-text-3">{t('lmp.docs.hint')}</p>
          {loading ? (
            <p role="status" className="py-2 text-[12px] text-ui-text-3">
              {t('lmp.docs.loading')}
            </p>
          ) : documents.length === 0 ? (
            <p className="py-2 text-[12px] text-ui-text-3">{t('lmp.docs.empty')}</p>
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
                      <span className="font-mono text-xs font-bold text-ui-accent-soft-fg">
                        {d.code}
                      </span>{' '}
                      <span className="text-ui-text">{d.title}</span>
                      {d.type?.name && (
                        <span className="block text-[11px] text-ui-text-3">{d.type.name}</span>
                      )}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          {value.length > 0 && (
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-ui-line pt-1.5">
              <label className="flex items-center gap-1.5 text-[12px] text-ui-text-2">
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
                className="ui-focus text-[12px] font-semibold text-ui-accent-soft-fg hover:underline"
                onClick={() => onChange([], null)}
                data-testid="lmp-docs-clear"
              >
                {t('lmp.docs.clear')}
              </button>
            </div>
          )}
        </div>
      </details>
    </div>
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
  const { documents, loading } = useSpecDocuments(projectId, canRead)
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
      <div className="gx-page-bar mb-2 shrink-0">
        <HeadingHelp title={t('matrix.title')} help={t('lmp.sub')}>
          <h1 className="text-base font-bold leading-tight text-ui-text">{t('matrix.title')}</h1>
        </HeadingHelp>
      </div>
      <LinkMatrix
        embedded
        projectId={projectId}
        state={state}
        onStateChange={write}
        defaultPreset="dm"
        scopeControl={({ scope }) => (
          <DocumentScopePicker
            documents={listed}
            loading={loading}
            value={state.docs}
            scope={state.scope}
            ownScope={scope}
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
