// ============================================================================
//  CellEditor.jsx — 2b-2: tablo hücresinin YERİNDE düzenleyicisi (metin / seçim / sayı / tarih / evet-hayır).
//  Enter kaydeder, Esc vazgeçer (EntityTable üst düzeyde Tab / Shift+Tab'ı yönetir). Odak açılışta
//  girişe gider. `onKeyDown` olayları EntityTable'a kabarır; burada yalnız giriş durumu tutulur.
// ============================================================================
import { useEffect, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { parsePlannedMethods } from '../../utils/plannedMethods.js'

const CONTROL =
  'ui-focus h-7 w-full min-w-[9.5rem] rounded border border-ui-accent bg-ui-surface px-1.5 text-[13px] text-ui-text'

/** options: [{ value, label }] (seçim türleri). initial: ham değer. onChange(raw) her tuşta çağrılır. */
export default function CellEditor({
  field,
  initial,
  options = [],
  onChange,
  label,
  seeded = false,
}) {
  const { t } = useLang()
  const ref = useRef(null)
  const [v, setV] = useState(() => {
    if (field.kind === 'assignees')
      return Array.isArray(initial) ? initial.map(String) : initial ? [String(initial)] : []
    if (field.kind === 'methods') return parsePlannedMethods(initial)
    if (initial == null) return ''
    if (Array.isArray(initial)) return String(initial[0] ?? '')
    if (field.kind === 'attr' && field.def.dataType === 'date') return String(initial).slice(0, 10)
    return String(initial)
  })
  useEffect(() => {
    const el = ref.current
    el?.focus?.()
    if (seeded) {
      // Yazarak başlama: karakter içeriğin yerine geçti; imleç sonda (sonraki karakter eklenir, seçili metni ezmez).
      try {
        const n = el?.value?.length ?? 0
        el?.setSelectionRange?.(n, n)
      } catch {
        /* sayı girişi seçim aralığı desteklemez */
      }
    } else if (el?.select) el.select()
    // yalnız açılışta
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const set = (next) => {
    setV(next)
    onChange(next)
  }
  const common = {
    ref,
    value: v,
    'aria-label': label,
    'data-testid': 'cell-editor',
    className: CONTROL,
  }
  const onSelectMouseDown = (e) => {
    // Hücre ilk tıkta açıldıysa çift tıkın ikinci basışı yeni listenin
    // altındaki seçeneği (ör. temizle) yanlışlıkla seçmesin.
    if (e.detail > 1) e.preventDefault()
  }
  if (field.kind === 'assignees') {
    // Silinen/eski kişiler de ilk değerde korunur; yalnız açık seçim değişikliği listeyi değiştirir.
    const missing = (Array.isArray(initial) ? initial : []).filter(
      (id) => !options.some((o) => o.value === String(id)),
    )
    return (
      <select
        {...common}
        multiple
        size={Math.min(5, Math.max(2, options.length + missing.length + 1))}
        className={`${CONTROL} h-auto`}
        onMouseDown={onSelectMouseDown}
        onChange={(e) => {
          const selected = Array.from(e.target.selectedOptions, (o) => o.value)
          set(selected.includes('') ? [] : selected)
        }}
      >
        <option value="">{t('tbl2.value.clear')}</option>
        {[...options, ...missing.map((id) => ({ value: String(id), label: String(id) }))].map(
          (o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ),
        )}
      </select>
    )
  }
  if (field.kind === 'methods') {
    // Planlanan doğrulama yöntemi: bir ya da birkaç yöntem (sorumlularla aynı çoklu seçim denetimi).
    return (
      <select
        {...common}
        multiple
        size={Math.min(6, Math.max(2, options.length + 1))}
        className={`${CONTROL} h-auto`}
        onMouseDown={onSelectMouseDown}
        onChange={(e) => {
          const selected = Array.from(e.target.selectedOptions, (o) => o.value)
          set(selected.includes('') ? [] : parsePlannedMethods(selected))
        }}
      >
        <option value="">{t('tbl2.value.clear')}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    )
  }
  const dt = field.kind === 'attr' ? field.def.dataType : null
  if (
    field.kind === 'method' ||
    field.kind === 'field' ||
    field.kind === 'component' ||
    dt === 'select' ||
    dt === 'boolean'
  ) {
    const opts =
      dt === 'boolean'
        ? [
            { value: 'true', label: t('tbl2.value.yes') },
            { value: 'false', label: t('tbl2.value.no') },
          ]
        : options
    // Geçerli değer seçenekler arasında yoksa (eski / silinmiş alan) kaybolmasın diye eklenir.
    const cur = Array.isArray(initial) ? initial[0] : initial
    const all =
      cur != null && cur !== '' && !opts.some((o) => o.value === String(cur))
        ? [...opts, { value: String(cur), label: String(cur) }]
        : opts
    return (
      <select {...common} onMouseDown={onSelectMouseDown} onChange={(e) => set(e.target.value)}>
        <option value="">{t('tbl2.value.clear')}</option>
        {all.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    )
  }
  return (
    <input
      {...common}
      type={dt === 'number' ? 'number' : dt === 'date' ? 'date' : 'text'}
      maxLength={field.max}
      onChange={(e) => {
        // Sayı girişi geçersiz metni DOM'da boş gösterir; boş değer alanı sildirmesin diye geçersizlik iletilir.
        if (dt === 'number' && e.target.validity?.badInput) {
          setV(e.target.value)
          onChange('NaN')
        } else set(e.target.value)
      }}
    />
  )
}
