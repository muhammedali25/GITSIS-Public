// ============================================================================
//  MatrixView.jsx  —  "Dışa Aktarım" sayfasinin matris tablosu (sunucudan gelen
//  gereksinim -> bagli testler ozeti). Metinler i18n, koyu tema destekli,
//  aciklama onizlemesi HTML etiketlerinden arindirilir, satirlar parca parca
//  cizilir (3000+ gereksinimde DOM'u sismemesi icin).
// ============================================================================
import { useState, useEffect, useCallback, useMemo } from 'react'
import { IconDownload, IconRefresh, IconSearch } from '../common/Icons.jsx'
import { ExportModal } from './ExportModal'
import { get } from '../../services/apiClient'
import { getDisplayLabel, stripHtml } from '../../utils/format'
import { searchMatches } from '../../utils/search.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { typeLabel, statusLabel } from '../../utils/valueLabels.js'
import { formatPercent } from '../../utils/percent.js'

export const MATRIX_PAGE = 200

const TH = 'px-4 py-3 text-left text-sm font-semibold text-slate-700 dark:text-slate-200'

export function MatrixView({ projectId }) {
  const { t } = useLang()
  const [matrixData, setMatrixData] = useState([])
  // Sunucu ozeti (summary): varsa istemci kendi sayilarini HESAPLAMAZ (TRC-20).
  const [summary, setSummary] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState(null)
  const [searchTerm, setSearchTerm] = useState('')
  const [isExportModalOpen, setIsExportModalOpen] = useState(false)
  const [shown, setShown] = useState(MATRIX_PAGE)

  // Matris verilerini yükle
  const loadMatrixData = useCallback(async () => {
    if (!projectId || projectId === 'undefined') {
      setIsLoading(false)
      setError(t('mx.noProject'))
      return
    }

    setIsLoading(true)
    setError(null)

    try {
      const result = await get(`/projects/${projectId}/traceability/matrix`)

      const rows = result.data || result
      setMatrixData(Array.isArray(rows) ? rows : [])
      setSummary(result?.summary && typeof result.summary === 'object' ? result.summary : null)
    } catch (err) {
      console.error('Matris yükleme hatası:', err)
      setError(err.message || t('mx.loadError'))
    } finally {
      setIsLoading(false)
    }
  }, [projectId, t])

  useEffect(() => {
    // projectId değiştiğinde veya yüklendiğinde çalışır
    if (projectId) {
      loadMatrixData()
    } else {
      // projectId henüz gelmediyse yüklemeyi kapat
      setIsLoading(false)
    }
  }, [projectId, loadMatrixData])

  // Arama filtresi
  const filteredData = useMemo(
    () =>
      matrixData.filter((req) =>
        searchMatches(searchTerm, req.title, req.description, req.text_id),
      ),
    [matrixData, searchTerm],
  )
  const visibleData = filteredData.length > shown ? filteredData.slice(0, shown) : filteredData

  if (isLoading) {
    return (
      <div role="status" className="flex h-96 items-center justify-center">
        <div className="text-center">
          <div className="mx-auto mb-4 h-12 w-12 animate-spin rounded-full border-b-2 border-blue-600"></div>
          <p className="text-slate-600 dark:text-slate-300">{t('mx.loading')}</p>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div
        role="alert"
        className="rounded-lg border border-red-200 bg-red-50 p-4 dark:border-rose-900/50 dark:bg-rose-950/30"
      >
        <p className="text-red-800 dark:text-rose-200">{t('mx.error', { msg: error })}</p>
        <button
          onClick={loadMatrixData}
          className="mt-4 rounded bg-red-600 px-4 py-2 text-white hover:bg-red-700"
        >
          {t('mx.retry')}
        </button>
      </div>
    )
  }

  // İstatistik hesapla (matris satırlarından; sunucudaki "coverage" metni
  // satır başına bağlı test / TÜM test oranıdır, burada ortalaması alınmaz).
  //  Sunucu `summary` (totalRequirements/linkedRequirements/totalLinks/
  //  coveragePercent) ve satir basina `linkedTestCount` TEK kaynaktir; eski
  //  sunucuda (alan yok) matris satirlarindan hesaplanir.
  const rowTestCount = (r) => r.linkedTestCount ?? (r.linkedTests || []).length
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  const totalRequirements = num(summary?.totalRequirements) ?? matrixData.length
  const linkedRequirements =
    num(summary?.linkedRequirements) ?? matrixData.filter((r) => rowTestCount(r) > 0).length
  const totalLinks =
    num(summary?.totalLinks) ?? matrixData.reduce((acc, r) => acc + rowTestCount(r), 0)
  const tracedRatio =
    num(summary?.coveragePercent) ??
    (totalRequirements > 0 ? Math.round((linkedRequirements / totalRequirements) * 100) : 0)

  const card = 'rounded-lg bg-white p-4 text-center shadow dark:bg-slate-900'

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex items-center justify-between gap-3 rounded-lg bg-white p-4 shadow dark:bg-slate-900">
        <div className="relative flex-1">
          <IconSearch
            className="pointer-events-none absolute left-3 top-3 text-slate-400"
            size={18}
          />
          <input
            type="text"
            aria-label={t('mx.search')}
            data-ot-arama=""
            placeholder={t('mx.search')}
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value)
              setShown(MATRIX_PAGE)
            }}
            className="input w-full !pl-10"
          />
        </div>

        <button
          onClick={loadMatrixData}
          className="rounded-lg p-2 transition hover:bg-slate-100 dark:hover:bg-slate-800"
          title={t('mx.refresh')}
          aria-label={t('mx.refresh')}
        >
          <IconRefresh size={20} className="text-slate-600 dark:text-slate-300" />
        </button>

        <button
          onClick={() => setIsExportModalOpen(true)}
          className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-white transition hover:bg-blue-700"
        >
          <IconDownload size={18} />
          {t('mx.export')}
        </button>
      </div>

      {/* Matris Tablosu */}
      <div className="overflow-hidden rounded-lg bg-white shadow dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b-2 border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800/60">
                <th scope="col" className={TH}>
                  {t('mx.th.id')}
                </th>
                <th scope="col" className={TH}>
                  {t('mx.th.title')}
                </th>
                <th scope="col" className={TH}>
                  {t('mx.th.type')}
                </th>
                <th scope="col" className={TH}>
                  {t('mx.th.status')}
                </th>
                <th scope="col" className={TH}>
                  {t('mx.th.tests')}
                </th>
                <th scope="col" className={TH.replace('text-left', 'text-center')}>
                  {t('mx.th.coverage')}
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredData.length === 0 ? (
                <tr>
                  <td colSpan="6" className="px-4 py-8 text-center text-slate-500">
                    {searchTerm ? t('mx.noResult') : t('mx.noData')}
                  </td>
                </tr>
              ) : (
                visibleData.map((req, idx) => {
                  const tests = req.linkedTests || []
                  const { text: displayTitle, isFallback } = getDisplayLabel(req)
                  const plainDesc = stripHtml(req.description || '')
                  return (
                    <tr
                      key={req.id ?? idx}
                      className="border-b border-slate-100 transition hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40"
                    >
                      <td className="whitespace-nowrap px-4 py-3 text-sm font-medium text-slate-900 dark:text-slate-100">
                        {req.text_id}
                      </td>
                      <td className="px-4 py-3 text-sm text-slate-800 dark:text-slate-200">
                        {isFallback ? (
                          <div className="font-normal">{displayTitle}</div>
                        ) : (
                          <>
                            <div className="font-medium">{displayTitle}</div>
                            {plainDesc && (
                              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                {plainDesc.substring(0, 90)}
                                {plainDesc.length > 90 ? '...' : ''}
                              </div>
                            )}
                          </>
                        )}
                      </td>
                      <td className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300">
                        {typeLabel(req.type, t)}
                      </td>
                      <td className="px-4 py-3 text-sm">
                        <span
                          className={`rounded-full px-2 py-1 text-xs font-medium ${
                            req.status === 'Approved'
                              ? 'bg-green-100 text-green-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                              : req.status === 'Rejected'
                                ? 'bg-red-100 text-red-800 dark:bg-rose-950/40 dark:text-rose-300'
                                : 'bg-yellow-100 text-yellow-800 dark:bg-amber-950/40 dark:text-amber-300'
                          }`}
                        >
                          {statusLabel(req.status, t)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-sm">
                        {tests.length === 0 ? (
                          <span className="text-xs font-medium text-red-600 dark:text-rose-400">
                            {t('mx.noLink')}
                          </span>
                        ) : (
                          <div className="space-y-1">
                            {tests.slice(0, 2).map((test, lidx) => (
                              <div
                                key={lidx}
                                className="rounded border border-blue-200 bg-blue-50 px-2 py-1 text-xs dark:border-blue-900/50 dark:bg-blue-950/30"
                              >
                                <span className="whitespace-nowrap font-medium">
                                  {test.text_id}
                                </span>
                                {' → '}
                                {getDisplayLabel(test).text}
                              </div>
                            ))}
                            {tests.length > 2 && (
                              <div className="px-2 py-1 text-xs text-slate-500 dark:text-slate-400">
                                {t('mx.moreTests', { n: tests.length - 2 })}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-center text-sm">
                        <div
                          className={`inline-block rounded-full px-3 py-1 text-xs font-semibold ${
                            req.coverage === '100%'
                              ? 'bg-green-100 text-green-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                              : req.coverage === '0%'
                                ? 'bg-red-100 text-red-800 dark:bg-rose-950/40 dark:text-rose-300'
                                : 'bg-yellow-100 text-yellow-800 dark:bg-amber-950/40 dark:text-amber-300'
                          }`}
                        >
                          {req.coverage}
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
        {filteredData.length > visibleData.length && (
          <div className="border-t border-slate-200 p-3 text-center dark:border-slate-800">
            <button
              type="button"
              className="btn-secondary btn-sm"
              data-testid="matrix-view-more"
              onClick={() => setShown((n) => n + MATRIX_PAGE)}
            >
              {t('mx.showMore', {
                n: Math.min(MATRIX_PAGE, filteredData.length - visibleData.length),
                total: filteredData.length,
              })}
            </button>
          </div>
        )}
      </div>

      {/* İstatistikler */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className={card}>
          <p className="text-2xl font-bold text-blue-600 dark:text-blue-400">{totalRequirements}</p>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{t('mx.stat.total')}</p>
        </div>
        <div className={card}>
          <p className="text-2xl font-bold text-green-600 dark:text-emerald-400">
            {linkedRequirements}
          </p>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{t('mx.stat.traced')}</p>
        </div>
        <div className={card}>
          <p className="text-2xl font-bold text-purple-600 dark:text-purple-400">{totalLinks}</p>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{t('mx.stat.links')}</p>
        </div>
        <div className={card}>
          <p className="text-2xl font-bold text-indigo-600 dark:text-indigo-400">
            {formatPercent(tracedRatio)}
          </p>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{t('mx.stat.ratio')}</p>
        </div>
      </div>

      {/* Export Modal */}
      <ExportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        projectId={projectId}
      />
    </div>
  )
}
