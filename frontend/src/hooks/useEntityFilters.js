// ============================================================================
//  useEntityFilters.js  —  Gereksinim / test listelerinin ortak filtre durumu.
//  Arama (q) + Tip + Alan + Durum + Atanan Kisi + projede tanimli TUM modular
//  ozniteliklerden olusur; tum olculer AND ile birlesir. (Oznitelikler artik
//  yalnizca 'select' tipiyle sinirli degil — bkz. attrMatches.)
//
//  Kalicilik: durum sayfa/nav-item bazli bir anahtarla sessionStorage'a yazilir
//  — kullanici baska bir sayfaya gecip geri donunce filtreler kaybolmaz, ama
//  sekme kapaninca temizlenir (tema/dil gibi kalici bir tercih degildir).
//  URL SENKRONU (FE-08): filtreler adres cubugundaki sorgu parametrelerine
//  yazilir (?q=&type=&status=&attr.<anahtar>=, bkz. utils/filterParams.js) —
//  baglanti paylasilabilir, yenilemede korunur ve AI asistan hedef sayfayi
//  parametrelerle acabilir. URL'de filtre varsa sessionStorage'a ONCELIKLIDIR.
//
//  KALICI GORUNUMLER: Issue #105 ile ayni olcut kumesi isimlendirilip
//  BACKEND'de (kullanici bazli) saklanabilir — bkz. hooks/useEntityViews.js.
//  Buradaki sessionStorage davranisi DEGISMEDI: bir gorunum secilmedigi
//  surece sayfa eskisi gibi calisir; gorunum secilince olcutler `replace`
//  ile bir kerede yuklenir.
// ============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useInRouterContext, useSearchParams } from 'react-router-dom'
import { applyFiltersToParams, paramsToFilters, serializeFilters } from '../utils/filterParams.js'
import { assigneeIdsOf } from '../utils/assignees.js'
import { foldLoose, rowSearchFields, searchMatches } from '../utils/search.js'
import { NEEDS_REVIEW_STATUS, needsReview } from '../utils/reviewState.js'

const STORAGE_PREFIX = 'gitsis_filters:'

// `workflow` (5b): yaşam döngüsü durumu anahtarı; URL'ye ve kayıtlı görünüme YAZILMAZ (oturum süzgeci).
// `query` (Adım 12, A2): sorgu satırının metni (`?query=`, kayıtlı görünümde `filters.query`); doluyken çipler uygulanmaz.
export const EMPTY_FILTERS = {
  q: '',
  query: '',
  type: '',
  field: '',
  status: '',
  assignee: '',
  workflow: '',
  attrs: {},
}

// Atanan Kisi filtresinin "kimseye atanmamis" secenegi. Bos dize zaten
// "filtre yok" anlamina geldigi icin ayri bir sentinel gerekir.
export const UNASSIGNED = '__unassigned__'

// Durum filtresi gereksinim sayfalarinda DOGRULAMA durumudur: gereksinimler
// KENDI baslarina onaylanmaz, sutun onlari DOGRULAYAN test senaryolarindan
// turetilir (Issue #105, bkz. utils/verification.js). Degerler oradan gelir;
// burada yalnizca eski cagiranlar icin yeniden disa aktarilir.
export { VERIFICATION as VERIFICATION_STATES } from '../utils/verification.js'

function read(storageKey) {
  try {
    const raw = sessionStorage.getItem(STORAGE_PREFIX + storageKey)
    if (!raw) return EMPTY_FILTERS
    const saved = JSON.parse(raw)
    return { ...EMPTY_FILTERS, ...saved, attrs: { ...(saved.attrs || {}) } }
  } catch {
    return EMPTY_FILTERS
  }
}

/** Doldurulmus olcut sayisi — "N filtre aktif" rozeti ve Temizle butonu icin. */
const selected = (value) =>
  Array.isArray(value)
    ? value.filter((v) => v !== '' && v != null)
    : value === '' || value == null
      ? []
      : [value]

export function countActive(filters) {
  let n = 0
  if (filters.q.trim()) n += 1
  if (selected(filters.type).length) n += 1
  if (selected(filters.field).length) n += 1
  if (selected(filters.status).length) n += 1
  if (selected(filters.assignee).length) n += 1
  if (selected(filters.workflow).length) n += 1
  for (const v of Object.values(filters.attrs || {})) if (selected(v).length) n += 1
  return n
}

/**
 * Bir oznitelik degerinin filtre girdisiyle eslesmesi. Karsilastirma
 * oznitelik TIPINE gore degisir; tanim bulunamazsa (silinmis oznitelik)
 * metin gibi davranilir.
 *   select / boolean -> tam eslesme
 *   number           -> sayisal esitlik ("8" ile 8 eslesir)
 *   date             -> GUN eslesmesi (saat/dilim yok sayilir)
 *   text             -> icinde gecen (buyuk/kucuk harf ve Turkce harf duyarsiz)
 */
export function attrMatches(def, cellValue, filterValue) {
  if (Array.isArray(filterValue))
    return filterValue.some((value) => attrMatches(def, cellValue, value))
  if (Array.isArray(cellValue))
    return cellValue.some((value) => attrMatches(def, value, filterValue))
  if (cellValue === null || cellValue === undefined || cellValue === '') return false
  switch (def?.dataType) {
    case 'number': {
      const a = Number(cellValue)
      const b = Number(filterValue)
      return Number.isFinite(a) && Number.isFinite(b) && a === b
    }
    case 'date':
      return String(cellValue).slice(0, 10) === String(filterValue).slice(0, 10)
    case 'select':
    case 'boolean':
      return String(cellValue) === String(filterValue)
    default:
      return foldLoose(cellValue).includes(foldLoose(filterValue).trim())
  }
}

/**
 * Bir satirin TUM olcutlere uyup uymadigi (AND).
 * `statusOf` durumu sayfaya gore cozer: test sayfalarinda dogrudan r.status,
 * gereksinim sayfalarinda dogrulama durumu (bkz. utils/verification.js); birden
 * cok deger dizi olarak donebilir.
 * `attrDefs` oznitelik karsilastirmasinin tipini belirler (bkz. attrMatches);
 * verilmezse tum oznitelikler metin gibi eslestirilir.
 */
export function matchesFilters(row, filters, statusOf, attrDefs = [], workflowOf = null) {
  if (!searchMatches(filters.q, ...rowSearchFields(row))) return false
  if (selected(filters.type).length && !selected(filters.type).includes(row.type)) return false
  if (selected(filters.field).length && !selected(filters.field).includes(row.field)) return false
  if (selected(filters.status).length) {
    // "Gözden geçirme gerekli" (Faz 0 üst/alt şüpheli) ayrı bir eksendir: durum değerleriyle
    // VEYA'lanır. Kayıtlı görünümler status dizisini aynen sakladığı için ek şema gerekmez.
    const sel = selected(filters.status)
    const ok =
      [statusOf(row)].flat().some((s) => sel.includes(s)) ||
      (sel.includes(NEEDS_REVIEW_STATUS) && needsReview(row))
    if (!ok) return false
  }
  if (selected(filters.workflow).length) {
    // 5b: yaşam döngüsü durumu (toplu item-states); durumu bilinmeyen satır süzgeçte görünmez.
    const key = workflowOf ? workflowOf(row)?.key : null
    if (!key || !selected(filters.workflow).includes(key)) return false
  }
  if (selected(filters.assignee).length) {
    // Coklu atama: kayit ATANANLARDAN BIRI bu kisiyse eslesir.
    const ids = assigneeIdsOf(row)
    if (
      !selected(filters.assignee).some((id) =>
        id === UNASSIGNED ? ids.length === 0 : ids.includes(id),
      )
    )
      return false
  }
  for (const [key, value] of Object.entries(filters.attrs || {})) {
    if (!selected(value).length) continue
    const def = attrDefs.find((d) => d.key === key)
    if (!attrMatches(def, (row.attributes || {})[key], value)) return false
  }
  return true
}

const NO_PARAMS = new URLSearchParams()
const noopSet = () => {}

// Router disinda (bilesen testleri / izole kullanim) URL senkronu devre disi kalir.
// Router baglami bir bilesenin omru boyunca degismez; hook sirasi kararlidir.
function useMaybeSearchParams() {
  const inRouter = useInRouterContext()
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return inRouter ? useSearchParams() : [NO_PARAMS, noopSet]
}

export function useEntityFilters(storageKey) {
  const [searchParams, setSearchParams] = useMaybeSearchParams()
  // Sayfa nav-item bazli remount edildigi icin (App.jsx `key={page}`) baslangic
  // okumasi yeterlidir; URL'de filtre varsa o, yoksa sessionStorage kullanilir.
  const [filters, setFilters] = useState(() => {
    const fromUrl = paramsToFilters(searchParams)
    return fromUrl ? { ...EMPTY_FILTERS, ...fromUrl } : read(storageKey)
  })

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_PREFIX + storageKey, JSON.stringify(filters))
    } catch {
      /* yok say — kalicilik olmasa da filtreleme calisir */
    }
  }, [storageKey, filters])

  // durum -> URL (replace: geri dugmesi her tusa basista gecmis biriktirmesin)
  const filtersKey = serializeFilters(filters)
  const urlKey = serializeFilters(paramsToFilters(searchParams) || EMPTY_FILTERS)
  const prevUrlKey = useRef(urlKey)
  const filtersKeyRef = useRef(filtersKey)
  filtersKeyRef.current = filtersKey
  useEffect(() => {
    if (filtersKey === urlKey) return
    // URL disaridan degistiyse (asistan / geri-ileri) bu etki durumu EZMEMELI;
    // o durumda asagidaki URL -> durum etkisi calisir.
    if (urlKey !== prevUrlKey.current) return
    setSearchParams((p) => applyFiltersToParams(p, filters), { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtersKey])

  // URL -> durum (ayni sayfadayken disaridan gelen yeni filtre parametreleri)
  useEffect(() => {
    if (prevUrlKey.current === urlKey) return
    prevUrlKey.current = urlKey
    if (urlKey === filtersKeyRef.current) return
    const fromUrl = paramsToFilters(searchParams)
    setFilters(fromUrl ? { ...EMPTY_FILTERS, ...fromUrl } : { ...EMPTY_FILTERS, attrs: {} })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlKey])

  const set = useCallback((key, value) => {
    setFilters((prev) => ({ ...prev, [key]: value }))
  }, [])

  const setAttr = useCallback((key, value) => {
    setFilters((prev) => ({ ...prev, attrs: { ...prev.attrs, [key]: value } }))
  }, [])

  const clear = useCallback(() => setFilters({ ...EMPTY_FILTERS, attrs: {} }), [])
  // Adım 12 (A2): yalnız çipleri temizler, sorgu satırının metni kalır ("çipleri sorguya çevir").
  const clearChips = useCallback(
    () => setFilters((prev) => ({ ...EMPTY_FILTERS, query: prev.query || '', attrs: {} })),
    [],
  )

  // Kayitli Gorunum (Saved View) uygulanirken TUM olcut kumesi bir kerede
  // degistirilir — tek tek `set` cagirmak hem ara render'lar uretir hem de
  // gorunumde OLMAYAN bir olcutun eski degerini geride birakirdi.
  // Bkz. hooks/useEntityViews.js.
  const replace = useCallback(
    (next) => setFilters({ ...EMPTY_FILTERS, ...(next || {}), attrs: { ...(next?.attrs || {}) } }),
    [],
  )

  const activeCount = useMemo(() => countActive(filters), [filters])

  return { filters, set, setAttr, clear, clearChips, replace, activeCount }
}
