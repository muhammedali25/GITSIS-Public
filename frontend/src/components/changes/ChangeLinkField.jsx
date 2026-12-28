// ============================================================================
//  ChangeLinkField.jsx — Düzenleme formlarında isteğe bağlı "Değişiklik talebi" seçici (12 §5.7).
//  Öğeyi kapsayan ve uygulanabilir durumdaki (onaylandı / uygulamada) talepleri sunar; kapsam dışı
//  uygulanabilir talepler için (yalnız yetkili) "kapsama ekle" seçeneği `extendScope` gönderir.
//  Değer: { changeRequestId: string, extendScope: boolean }.
// ============================================================================
import { useEffect, useId, useState } from 'react'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { Select } from '../ui/index.js'
import {
  IMPLEMENTABLE_STATUSES,
  getItemChangeRequests,
  listChangeRequests,
} from '../../services/changeService.js'

export const NO_CR = { changeRequestId: '', extendScope: false }

/** Güncelleme gövdesine talep bağını ekler (seçim yoksa gövde aynen döner). */
export const withCrBody = (body, cr) =>
  cr?.changeRequestId
    ? {
        ...body,
        changeRequestId: cr.changeRequestId,
        ...(cr.extendScope ? { extendScope: true } : {}),
      }
    : body

/** Seçenek kümesi: kapsayan uygulanabilir talepler + (izinliyse) kapsama eklenebilirler. */
export function buildCrOptions({ covering, implementable, canExtend }) {
  const implementableCovering = (covering || []).filter((c) =>
    IMPLEMENTABLE_STATUSES.includes(c.status),
  )
  const coveringIds = new Set(implementableCovering.map((c) => c.id))
  const extendable = canExtend ? (implementable || []).filter((c) => !coveringIds.has(c.id)) : []
  return { covering: implementableCovering, extendable }
}

export default function ChangeLinkField({
  projectId,
  entityType,
  entityId,
  value,
  onChange,
  required = false,
  // Toplu islem (birden cok madde): tek bir kapsayan talep yoktur; secilebilir tum talepler listelenir,
  // kapsam disi maddelerin eklenmesi ayri bir onay kutusuyla (extendScope) istenir.
  bulk = false,
  // Secenek yoksa hicbir sey cizme (zorunlu olmayan, sik acilan yuzeylerde gurultu olmasin).
  hideWhenNone = false,
  // Seçim yoksa sunucu, öğeyi kapsayan tek talebi kendisi bağlar. Geri almada ve talep zorunluyken bağlamaz.
  autoLink = !required,
}) {
  const { t } = useLang()
  const { can, currentUser } = useSafeAuth()
  const uid = useId()
  const [opts, setOpts] = useState({ covering: [], extendable: [] })
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    let alive = true
    if (!projectId || (!entityId && !bulk)) return
    Promise.all([
      bulk
        ? Promise.resolve({ changeRequests: [] })
        : getItemChangeRequests(projectId, entityType, entityId).catch(() => ({
            changeRequests: [],
          })),
      listChangeRequests(projectId, { status: IMPLEMENTABLE_STATUSES.join(','), limit: 100 }).catch(
        () => ({ data: [] }),
      ),
    ]).then(([item, list]) => {
      if (!alive) return
      const manager = Boolean(can?.('manage_change_requests'))
      const mine = (list.data || []).filter((c) => manager || c.ownerId === currentUser?.id)
      setOpts(
        buildCrOptions({
          covering: item.changeRequests || [],
          implementable: mine,
          canExtend: true,
        }),
      )
      setLoaded(true)
    })
    return () => {
      alive = false
    }
  }, [projectId, entityType, entityId, bulk, can, currentUser?.id])

  const none = loaded && opts.covering.length + opts.extendable.length === 0
  const pick = (id) => {
    if (!id) return onChange(NO_CR)
    onChange({
      changeRequestId: id,
      extendScope: bulk ? false : opts.extendable.some((c) => c.id === id),
    })
  }
  if (hideWhenNone && (!loaded || none)) return null
  return (
    <div data-testid="change-link-field">
      <label htmlFor={uid} className="mb-1 block text-xs font-semibold text-ui-text-2">
        {t('ct.field.label')}
        {required && <span className="ml-1 text-ui-err">*</span>}
      </label>
      <Select
        id={uid}
        value={value.changeRequestId}
        onChange={(e) => pick(e.target.value)}
        data-testid="change-link-select"
        disabled={none}
      >
        <option value="">
          {t(none ? 'ct.field.none' : autoLink ? 'ct.field.autoLink' : 'ct.field.noneSelected')}
        </option>
        {opts.covering.length > 0 && (
          <optgroup label={t('ct.field.covering')}>
            {opts.covering.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} · {c.title}
              </option>
            ))}
          </optgroup>
        )}
        {opts.extendable.length > 0 && (
          <optgroup label={bulk ? t('ct.field.bulkList') : t('ct.field.extend')}>
            {opts.extendable.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} · {c.title}
                {bulk ? '' : ` (${t('ct.field.extendSuffix')})`}
              </option>
            ))}
          </optgroup>
        )}
      </Select>
      {(bulk || opts.extendable.some((c) => c.id === value.changeRequestId)) &&
        value.changeRequestId && (
          <label className="mt-1.5 flex items-start gap-2 text-[13px]">
            <input
              type="checkbox"
              checked={Boolean(value.extendScope)}
              onChange={(e) => onChange({ ...value, extendScope: e.target.checked })}
              data-testid={bulk ? 'change-link-extend-all' : 'change-link-extend-single'}
              className="mt-0.5"
            />
            <span>{t(bulk ? 'ct.field.extendAll' : 'ct.field.extend')}</span>
          </label>
        )}
      {value.extendScope && (
        <p className="mt-1 text-[11px] text-ui-warn" data-testid="change-link-extend-note">
          {t('ct.field.extendNote')}
        </p>
      )}
    </div>
  )
}
