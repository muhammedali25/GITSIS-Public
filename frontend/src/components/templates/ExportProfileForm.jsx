// ============================================================================
//  ExportProfileForm.jsx — Belge tipinin çıktı profili (13 §4). Yerleşim (ayrıntılı / paragraf / tablo,
//  şematik önizlemeli), kod yeri, sütun seçici (özel öznitelikler dahil), eklenecekler, dil,
//  gizlilik bandı metni (seviye başına) ve yeri, TASLAK filigranı, içindekiler derinliği, logo.
//  Seçenekler sunucudan (`options`) gelir. Kaydetme manage_documents ister.
//  `ProfileFields` dışa aktarma penceresinde de (kayıtsız ezme için) kullanılır.
// ============================================================================
import Mark from '../common/Mark.jsx'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import ExportPageFields from './ExportPageFields.jsx'
import { Badge, Button, Select } from '../ui/index.js'
import { CLEARANCE_LEVELS, clearanceDisplay } from '../../utils/clearance.js'
import { emitNotice } from '../../utils/notify.js'
import { libraryFile } from '../../utils/libraryFile.js'
import * as svc from '../../services/templateService.js'
import { listAttributes } from '../../services/dataService.js'
import {
  BANNER_MAX,
  BANNER_POSITIONS,
  BUILTIN_COLUMNS,
  HEADING_NUMBERS,
  ID_PLACEMENTS,
  INCLUDE_KEYS,
  LAYOUTS,
  WATERMARK_MAX,
  WATERMARK_MODES,
  isAttrColumn,
  moveItem,
  profileDirty,
  profileToBody,
  profileToForm,
  tplErrorText,
  validateProfileForm,
} from '../../utils/templateUtils.js'
import LayoutSchematic from './LayoutSchematic.jsx'

const inputCls =
  'ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2.5 text-[13px] text-ui-text disabled:opacity-60'

const IMAGE_EXT = /\.(png|jpe?g)$/i

// Scope navigation to the open form. Never change a selection on the user's behalf.
export function focusExportField(root, key) {
  const field = root?.querySelector(`[data-export-field="${key}"]:enabled`)
  if (!field) return
  field.focus({ preventScroll: true })
  field.scrollIntoView?.({ block: 'center' })
}

/**
 * Alanlar (kontrollü). `form` profileToForm biçimindedir; `options` sunucudan; `attrs` özel öznitelikler
 * [{ key, label }]; `logos` kütüphane görselleri; `scope` 'profile' | 'export' (dışa aktarmada logo/bant
 * metinleri gizlenir: yalnız bu dışa aktarmayı etkileyen alanlar).
 */
export function ProfileFields({
  form,
  setForm,
  options,
  attrs = [],
  logos = [],
  disabled,
  errors = {},
  scope = 'profile',
  idp = 'pf',
}) {
  const { t } = useLang()
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))
  const layouts = options?.layouts || LAYOUTS
  const placements = options?.idPlacements || ID_PLACEMENTS
  const includes = options?.include || INCLUDE_KEYS
  const positions = (options?.bannerPositions || BANNER_POSITIONS).filter((p) => p !== 'none')
  const wmModes = options?.watermarkModes || WATERMARK_MODES
  const headNums = options?.headingNumbers || HEADING_NUMBERS
  const builtin = options?.columns?.length
    ? options.columns.filter((c) => !isAttrColumn(c))
    : BUILTIN_COLUMNS
  const attrCols = attrs.map((a) => ({ key: `attr:${a.key}`, label: a.label || a.key }))
  const labelOfCol = (c) =>
    isAttrColumn(c) ? attrCols.find((a) => a.key === c)?.label || c.slice(5) : t(`tpl.col.${c}`)
  const available = [...builtin, ...attrCols.map((a) => a.key)]
  const unselected = available.filter((c) => !form.columns.includes(c))
  const missingColumn =
    unselected.find((col) => ['code', 'title', 'text'].includes(col)) ?? unselected[0]
  const toggleInclude = (k) =>
    set(
      'include',
      form.include.includes(k) ? form.include.filter((x) => x !== k) : [...form.include, k],
    )

  return (
    <div className="space-y-5">
      <fieldset>
        <legend className="mb-1.5 text-xs font-semibold text-ui-text-2">
          {t('tpl.prof.layout')}
        </legend>
        <div className="grid gap-2 md:grid-cols-3" role="radiogroup">
          {layouts.map((l) => (
            <label
              key={l}
              className={`flex cursor-pointer gap-3 rounded-lg border p-2.5 ${
                form.layout === l
                  ? 'border-ui-accent bg-ui-accent-soft ring-1 ring-ui-accent'
                  : 'border-ui-line bg-ui-surface hover:bg-ui-surface-2'
              }`}
            >
              <input
                type="radio"
                name={`${idp}-layout`}
                data-export-field={form.layout === l ? 'layout' : undefined}
                checked={form.layout === l}
                disabled={disabled}
                onChange={() => set('layout', l)}
                data-testid={`layout-${l}`}
                className="mt-0.5"
              />
              <span className="min-w-0">
                <span className="block text-[13px] font-bold text-ui-text">
                  {t(`tpl.layout.${l}`)}
                </span>
                <span className="mb-1.5 block text-[11px] text-ui-text-3">
                  {t(`tpl.layout.${l}.hint`)}
                </span>
                <LayoutSchematic layout={l} idPlacement={form.idPlacement} />
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-4 md:grid-cols-3">
        <div>
          <label htmlFor={`${idp}-idp`} className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('tpl.prof.idPlacement')}
          </label>
          <Select
            id={`${idp}-idp`}
            value={form.idPlacement}
            disabled={disabled || form.layout !== 'paragraph'}
            onChange={(e) => set('idPlacement', e.target.value)}
            data-testid="profile-idplacement"
          >
            {placements.map((p) => (
              <option key={p} value={p}>
                {t(`tpl.idp.${p}`)}
              </option>
            ))}
          </Select>
          <p className="mt-1 text-[11px] text-ui-text-3">{t('tpl.prof.idPlacementHint')}</p>
        </div>
        <fieldset>
          <legend className="mb-1 text-xs font-semibold text-ui-text-2">
            {t('tpl.prof.lang')}
          </legend>
          <div className="flex gap-3 pt-1">
            {['tr', 'en'].map((l) => (
              <label key={l} className="flex items-center gap-1.5 text-[13px]">
                <input
                  type="radio"
                  name={`${idp}-lang`}
                  checked={form.lang === l}
                  disabled={disabled}
                  onChange={() => set('lang', l)}
                  data-testid={`profile-lang-${l}`}
                />
                {l === 'tr' ? 'Türkçe' : 'English'}
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <label htmlFor={`${idp}-toc`} className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('tpl.prof.tocDepth')}
          </label>
          <input
            id={`${idp}-toc`}
            data-export-field="tocDepth"
            type="number"
            min={1}
            max={9}
            value={form.tocDepth}
            disabled={disabled}
            onChange={(e) => set('tocDepth', e.target.value)}
            aria-invalid={errors.tocDepth ? true : undefined}
            data-testid="profile-toc"
            className={inputCls}
          />
          {errors.tocDepth && (
            <p role="alert" className="mt-1 text-xs font-medium text-ui-err">
              {t(errors.tocDepth)}
            </p>
          )}
        </div>
      </div>

      <fieldset data-testid="profile-columns">
        <legend className="mb-1 text-xs font-semibold text-ui-text-2">
          {t('tpl.prof.columns')}
        </legend>
        <p className="mb-1.5 text-[11px] text-ui-text-3">
          {form.layout === 'table' ? t('tpl.prof.columnsTable') : t('tpl.prof.columnsOther')}
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
              {t('tpl.prof.columnsChosen')}
            </p>
            {form.columns.length === 0 ? (
              <p className="text-[12px] text-ui-text-3">{t('tpl.prof.columnsEmpty')}</p>
            ) : (
              <ol className="space-y-1" aria-label={t('tpl.prof.columnsChosen')}>
                {form.columns.map((c, i) => (
                  <li
                    key={c}
                    data-testid="column-chosen"
                    data-column={c}
                    className="flex items-center gap-1.5 rounded-md border border-ui-line bg-ui-surface px-2 py-1 text-[13px]"
                  >
                    <span className="w-5 text-right text-[11px] text-ui-text-3">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate font-semibold">{labelOfCol(c)}</span>
                    {isAttrColumn(c) && <Badge tone="info">{t('tpl.prof.attrBadge')}</Badge>}
                    <button
                      type="button"
                      className="min-w-6 ui-focus rounded px-1 text-ui-text-2 disabled:opacity-30"
                      disabled={disabled || i === 0}
                      aria-label={t('tpl.prof.colUp', { name: labelOfCol(c) })}
                      onClick={() => set('columns', moveItem(form.columns, i, -1))}
                    >
                      <Mark>↑</Mark>
                    </button>
                    <button
                      type="button"
                      className="min-w-6 ui-focus rounded px-1 text-ui-text-2 disabled:opacity-30"
                      disabled={disabled || i === form.columns.length - 1}
                      aria-label={t('tpl.prof.colDown', { name: labelOfCol(c) })}
                      onClick={() => set('columns', moveItem(form.columns, i, 1))}
                    >
                      <Mark>↓</Mark>
                    </button>
                    <button
                      type="button"
                      className="min-w-6 ui-focus rounded px-1 text-ui-err disabled:opacity-30"
                      disabled={disabled}
                      aria-label={t('tpl.prof.colRemove', { name: labelOfCol(c) })}
                      onClick={() =>
                        set(
                          'columns',
                          form.columns.filter((x) => x !== c),
                        )
                      }
                    >
                      <Mark>×</Mark>
                    </button>
                  </li>
                ))}
              </ol>
            )}
            {errors.columns && (
              <p
                role="alert"
                className="mt-1 text-xs font-medium text-ui-err"
                data-testid="err-columns"
              >
                {t(errors.columns)}
              </p>
            )}
          </div>
          <div>
            <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
              {t('tpl.prof.columnsAvailable')}
            </p>
            <div className="flex flex-wrap gap-1.5" data-testid="column-available">
              {unselected.length === 0 && (
                <span className="text-[12px] text-ui-text-3">{t('tpl.prof.columnsAllUsed')}</span>
              )}
              {unselected.map((c) => (
                <button
                  key={c}
                  type="button"
                  disabled={disabled}
                  data-column={c}
                  data-export-field={c === missingColumn ? 'columns' : undefined}
                  onClick={() => set('columns', [...form.columns, c])}
                  className="ui-focus rounded-full border border-ui-field bg-ui-surface px-2.5 py-0.5 text-[12px] font-semibold text-ui-text-2 hover:bg-ui-surface-2 disabled:opacity-50"
                >
                  + {labelOfCol(c)}
                </button>
              ))}
            </div>
            {attrCols.length === 0 && (
              <p className="mt-2 text-[11px] text-ui-text-3">{t('tpl.prof.noAttrs')}</p>
            )}
          </div>
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-1 text-xs font-semibold text-ui-text-2">
          {t('tpl.prof.include')}
        </legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {includes.map((k) => (
            <label key={k} className="flex items-center gap-1.5 text-[13px]">
              <input
                type="checkbox"
                checked={form.include.includes(k)}
                disabled={disabled}
                onChange={() => toggleInclude(k)}
                data-testid={`profile-include-${k}`}
              />
              {t(`tpl.include.${k}`)}
            </label>
          ))}
        </div>
        <p className="mt-1 text-[11px] text-ui-text-3">{t('tpl.prof.includeHint')}</p>
      </fieldset>

      <div className="grid gap-4 md:grid-cols-4">
        <div>
          <label
            htmlFor={`${idp}-bpos`}
            className="mb-1 block text-xs font-semibold text-ui-text-2"
          >
            {t('tpl.prof.bannerPosition')}
          </label>
          <Select
            id={`${idp}-bpos`}
            value={form.bannerPosition}
            disabled={disabled}
            onChange={(e) => set('bannerPosition', e.target.value)}
            data-testid="profile-banner-position"
          >
            {positions.map((p) => (
              <option key={p} value={p}>
                {t(`tpl.bpos.${p}`)}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <label htmlFor={`${idp}-wm`} className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('tpl.prof.watermark')}
          </label>
          <Select
            id={`${idp}-wm`}
            data-export-field={form.watermark === 'never' ? 'watermarkText' : undefined}
            value={form.watermark}
            disabled={disabled}
            onChange={(e) => set('watermark', e.target.value)}
            data-testid="profile-watermark"
          >
            {wmModes.map((m) => (
              <option key={m} value={m}>
                {t(`tpl.wm.${m}`)}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <label htmlFor={`${idp}-wmt`} className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('tpl.prof.watermarkText')}
          </label>
          <input
            id={`${idp}-wmt`}
            data-export-field="watermarkText"
            value={form.watermarkText}
            disabled={disabled || form.watermark === 'never'}
            maxLength={WATERMARK_MAX + 10}
            placeholder={form.lang === 'en' ? 'DRAFT' : 'TASLAK'}
            onChange={(e) => set('watermarkText', e.target.value)}
            aria-invalid={errors.watermarkText ? true : undefined}
            data-testid="profile-watermark-text"
            className={inputCls}
          />
          {errors.watermarkText && (
            <p role="alert" className="mt-1 text-xs font-medium text-ui-err">
              {t(errors.watermarkText)}
            </p>
          )}
        </div>
        <div>
          <label htmlFor={`${idp}-hn`} className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('tpl.prof.headingNumbers')}
          </label>
          <Select
            id={`${idp}-hn`}
            value={form.headingNumbers}
            disabled={disabled}
            onChange={(e) => set('headingNumbers', e.target.value)}
            data-testid="profile-heading-numbers"
          >
            {headNums.map((m) => (
              <option key={m} value={m}>
                {t(`tpl.hn.${m}`)}
              </option>
            ))}
          </Select>
        </div>
      </div>
      <p className="-mt-3 text-[11px] text-ui-text-3">{t('tpl.prof.watermarkHint')}</p>

      {scope === 'profile' && (
        <>
          <fieldset data-testid="profile-banners">
            <legend className="mb-1 text-xs font-semibold text-ui-text-2">
              {t('tpl.prof.banners')}
            </legend>
            <p className="mb-1.5 text-[11px] text-ui-text-3">{t('tpl.prof.bannersHint')}</p>
            <div className="grid gap-x-4 gap-y-2 md:grid-cols-2">
              {CLEARANCE_LEVELS.map((lv) => {
                const key = String(lv)
                const err = errors[`banner.${key}`]
                return (
                  <div key={lv}>
                    <label
                      htmlFor={`${idp}-banner-${lv}`}
                      className="mb-0.5 block text-[11px] font-semibold text-ui-text-3"
                    >
                      {clearanceDisplay(lv, t)}
                    </label>
                    <input
                      id={`${idp}-banner-${lv}`}
                      data-export-field={`banner.${key}`}
                      value={form.classificationBanners[key] || ''}
                      disabled={disabled}
                      maxLength={BANNER_MAX + 20}
                      placeholder={t('tpl.prof.bannerPlaceholder', { level: lv })}
                      aria-invalid={err ? true : undefined}
                      onChange={(e) =>
                        set('classificationBanners', {
                          ...form.classificationBanners,
                          [key]: e.target.value,
                        })
                      }
                      data-testid={`banner-${lv}`}
                      className={inputCls}
                    />
                    {err && (
                      <p role="alert" className="mt-0.5 text-xs font-medium text-ui-err">
                        {t(err)}
                      </p>
                    )}
                  </div>
                )
              })}
            </div>
          </fieldset>
          <div className="max-w-md">
            <label
              htmlFor={`${idp}-logo`}
              className="mb-1 block text-xs font-semibold text-ui-text-2"
            >
              {t('tpl.prof.logo')}
            </label>
            <Select
              id={`${idp}-logo`}
              value={form.logoFileId || ''}
              disabled={disabled}
              onChange={(e) => set('logoFileId', e.target.value || null)}
              data-testid="profile-logo"
            >
              <option value="">{t('tpl.prof.logoNone')}</option>
              {logos.map((d) => (
                <option key={d.id} value={d.id}>
                  {libraryFile(d, t).fileName}
                </option>
              ))}
            </Select>
            <p className="mt-1 text-[11px] text-ui-text-3">
              {logos.length === 0 ? t('tpl.prof.logoEmpty') : t('tpl.prof.logoHint')}
            </p>
          </div>
        </>
      )}
    </div>
  )
}

export default function ExportProfileForm({ projectId, typeKey, canManage = false, onSaved }) {
  const { t, lang } = useLang()
  const fields = useRef(null)
  const reasonId = useId()
  const [state, setState] = useState(null) // { profile, defaults, options }
  const [form, setForm] = useState(null)
  const [attrs, setAttrs] = useState([])
  const [logos, setLogos] = useState([])
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [showErrors, setShowErrors] = useState(false)

  const load = useCallback(async () => {
    try {
      const r = await svc.getExportProfile(projectId, typeKey)
      setState(r)
      setForm(profileToForm(r.profile, r.defaults))
      setError('')
    } catch (e) {
      setError(tplErrorText(e, t))
    }
  }, [projectId, typeKey, t])
  useEffect(() => {
    load()
  }, [load])
  useEffect(() => {
    let off = false
    Promise.resolve(listAttributes(projectId, 'requirement'))
      .then((r) => {
        const rows = Array.isArray(r) ? r : r?.data || []
        if (!off) setAttrs(rows.map((a) => ({ key: a.key, label: a.label })))
      })
      .catch(() => {})
    Promise.resolve(svc.listDocuments(projectId))
      .then((r) => {
        const rows = Array.isArray(r) ? r : r?.data || []
        if (!off) setLogos(rows.filter((d) => IMAGE_EXT.test(d.fileName || '')))
      })
      .catch(() => {})
    return () => {
      off = true
    }
  }, [projectId])

  const errors = useMemo(() => (form ? validateProfileForm(form) : {}), [form])
  const dirty = form && state ? profileDirty(form, state.profile) : false

  const save = async () => {
    setShowErrors(true)
    const first = Object.keys(errors)[0]
    if (first) return focusExportField(fields.current, first)
    setBusy(true)
    setError('')
    try {
      const r = await svc.putExportProfile(projectId, typeKey, profileToBody(form), note.trim())
      setState(r)
      setForm(profileToForm(r.profile, r.defaults))
      setNote('')
      setShowErrors(false)
      emitNotice('tpl.prof.saved', 'success')
      onSaved?.(r)
    } catch (e) {
      setError(tplErrorText(e, t))
    } finally {
      setBusy(false)
    }
  }

  if (!form)
    return (
      <div data-testid="export-profile-form">
        {error ? (
          <p role="alert" className="text-[13px] font-medium text-ui-err">
            {error}
          </p>
        ) : (
          <p className="text-[13px] text-ui-text-3">{t('chain.loading')}</p>
        )}
      </div>
    )

  return (
    <div ref={fields} data-testid="export-profile-form" className="space-y-4">
      {error && (
        <p
          role="alert"
          data-testid="profile-error"
          className="rounded-md bg-ui-err-bg px-3 py-2 text-[13px] font-medium text-ui-err"
        >
          {error}
        </p>
      )}
      <p className="text-[12px] text-ui-text-3">{t('tpl.prof.intro')}</p>
      {canManage && dirty && !busy && (
        <p
          role="status"
          className="rounded-md bg-ui-warn-bg p-2 text-xs font-semibold text-ui-warn"
          data-testid="profile-pending"
        >
          {t('tpl.prof.pending')}
        </p>
      )}
      <ProfileFields
        form={form}
        setForm={setForm}
        options={state.options}
        attrs={attrs}
        logos={logos}
        disabled={!canManage}
        errors={showErrors ? errors : {}}
        idp="ep"
      />
      {state.options?.pageSizes && state.options?.orientations && (
        <fieldset disabled={!canManage || busy}>
          <legend className="mb-1 text-xs font-semibold">{t('transfer.pageDefaults')}</legend>
          <ExportPageFields
            options={state.options}
            form={state.defaults || {}}
            page={form}
            setPage={(next) =>
              setForm({
                ...form,
                ...Object.fromEntries(
                  ['marginMm', 'orientation', 'pageSize', 'sections'].map((key) => [
                    key,
                    key in next ? next[key] : state.defaults?.[key],
                  ]),
                ),
              })
            }
          />
        </fieldset>
      )}
      <div className="flex flex-wrap items-end gap-3 border-t border-ui-line pt-3">
        <div className="min-w-[min(260px,100%)] flex-1">
          <label htmlFor="ep-note" className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('tpl.prof.note')}
          </label>
          <input
            id="ep-note"
            value={note}
            disabled={!canManage}
            maxLength={300}
            onChange={(e) => setNote(e.target.value)}
            className={inputCls}
          />
        </div>
        <Button
          size="md"
          disabled={!canManage || busy}
          onClick={() => {
            setForm(profileToForm(state.defaults))
          }}
          data-testid="profile-defaults"
        >
          {t('tpl.prof.useDefaults')}
        </Button>
        <Button
          variant="primary"
          disabled={!canManage || !dirty}
          aria-describedby={!canManage || !dirty ? reasonId : undefined}
          loading={busy}
          onClick={save}
          data-testid="profile-save"
        >
          {t('tpl.prof.save')}
        </Button>
      </div>
      {(!canManage || !dirty) && (
        <p id={reasonId} className="text-[12px] text-ui-text-3">
          {!canManage
            ? t('tpl.prof.readOnly')
            : lang === 'en'
              ? 'No changes to save.'
              : 'Kaydedilecek değişiklik yok.'}
        </p>
      )}
    </div>
  )
}
