// ============================================================================
//  AttributeManager.jsx  —  Projeye ait modular oznitelik (Priority, DAL
//  Level, ve ozel alanlar) yonetimi. FieldManager.jsx ile ayni desen:
//  yeni oznitelik ekle / mevcut olani sil. Gomulu (system) oznitelikler
//  (Priority, DAL Level) silinemez ama listede gorunur.
//  Degerler backend'de tek bir JSONB kolonda (`attributes`) saklanir; yeni
//  bir oznitelik eklemek herhangi bir sema degisikligi gerektirmez.
// ============================================================================
import { useState } from 'react'
import Modal from '../common/Modal.jsx'
import ReasonModal from '../common/ReasonModal.jsx'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { errorText } from '../../utils/errors.js'
import { IconEdit, IconPlus, IconTrash } from '../common/Icons.jsx'

const DATA_TYPES = ['text', 'number', 'boolean', 'date', 'select']
const OPTION_MAX = 200

// K2-F2: değer çakışması büyük/küçük harf ve Türkçe İ/I/ı/i farkı gözetilmeden denetlenir.
export const foldOptionValue = (v) =>
  String(v ?? '')
    .replace(/[İIı]/g, 'i')
    .toLowerCase()

// K1-F2: yeni seçeneğe, var olan (kaldırılmışlar dahil) hiçbir değerle çakışmayan bir değer verilir;
// böylece eski kayıtlar yeni seçeneğe sessizce bağlanmaz. `taken` katlanmış (foldOptionValue) değerleri tutar.
export function freshOptionValue(label, taken) {
  const base = label.slice(0, OPTION_MAX)
  if (!taken.has(foldOptionValue(base))) return base
  for (let i = 2; ; i += 1) {
    const suffix = `-${i}`
    const v = `${base.slice(0, OPTION_MAX - suffix.length)}${suffix}`
    if (!taken.has(foldOptionValue(v))) return v
  }
}

// K2-F2: kayıtlarda bu öznitelik anahtarıyla saklanan bütün değerler (diziler açılır).
export function storedAttributeValues(records, key) {
  const out = []
  if (!key) return out
  for (const r of records || []) {
    const v = r?.attributes?.[key]
    if (v === null || v === undefined || v === '') continue
    if (Array.isArray(v)) out.push(...v.map(String))
    else out.push(String(v))
  }
  return out
}

// K2-F1: varsayılan değeri, kalan seçenek değerlerine göre süzer. Tek seçimde varsayılan bir
// değerdir; çoklu seçimde JSON dizisi metnidir (backend PATCH bunu String() ile saklar).
// Değişiklik yoksa undefined, varsayılan artık boşsa '' döner.
export function prunedDefault(a, keptValues) {
  const dv = a.defaultValue
  if (dv === null || dv === undefined || dv === '') return undefined
  const keep = new Set(keptValues)
  if (a.multiple) {
    let arr
    try {
      const parsed = JSON.parse(dv)
      arr = Array.isArray(parsed) ? parsed.map(String) : [String(parsed)]
    } catch {
      arr = [String(dv)]
    }
    const left = arr.filter((v) => keep.has(v))
    if (left.length === arr.length) return undefined
    return left.length ? JSON.stringify(left) : ''
  }
  return keep.has(String(dv)) ? undefined : ''
}
const ENTITY_TYPES = ['both', 'requirement', 'testcase']

export default function AttributeManager({ open, onClose, onAdded }) {
  const { attributeDefs, addAttribute, removeAttribute, editAttribute, requirements, testCases } =
    useApp()
  const { t } = useLang()
  const [label, setLabel] = useState('')
  const [entityType, setEntityType] = useState('both')
  const [dataType, setDataType] = useState('text')
  const [options, setOptions] = useState('')
  const [required, setRequired] = useState(false)
  const [multiple, setMultiple] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // Silme oncesi zorunlu gerekce (izlenebilirlik) — bkz. ReasonModal.
  const [deleteTarget, setDeleteTarget] = useState(null)

  // Satir ici duzenleme: etiket, secenekler, zorunlu. (Backend `multiple`,
  // veri tipi ve kayit turunun degistirilmesini kabul etmez.)
  const [editId, setEditId] = useState(null)
  // K1-F2: seçenekler değere bağlı satırlardır ({ key, value, label }; yeni satırda value null).
  // Ad değiştirmek yalnız etiketi değiştirir; kaldırılan var olan seçenekler `removed`da tutulur.
  const [draft, setDraft] = useState({ label: '', options: [], removed: [], required: false })
  const [rowSeq, setRowSeq] = useState(0)

  const startEdit = (a) => {
    setError('')
    setEditId(a.id)
    setDraft({
      label: a.label || '',
      options: (a.options || []).map((o) => ({
        key: `v:${o.value}`,
        value: o.value,
        label: o.label,
      })),
      removed: [],
      required: Boolean(a.required),
    })
  }

  const saveEdit = async (a) => {
    if (!draft.label.trim()) return
    const payload = { label: draft.label.trim(), required: draft.required }
    if (a.dataType === 'select') {
      const rows = draft.options
        .map((r) => ({ ...r, label: r.label.trim() }))
        .filter((r) => r.value !== null || r.label)
      if (rows.some((r) => !r.label)) {
        setError(t('k1f.attr.optionEmpty'))
        return
      }
      if (rows.length === 0) {
        setError(t('eke.attr.optionsRequired'))
        return
      }
      // Var olan secenegin degeri korunur (kayitlardaki veri bozulmasin); yeni satira taze deger.
      // K2-F2: daha once kaldirilmis ama kayitlarda duran degerler de dolu sayilir.
      const taken = new Set(
        [
          ...(a.options || []).map((o) => o.value),
          ...storedAttributeValues(requirements, a.key),
          ...storedAttributeValues(testCases, a.key),
        ].map(foldOptionValue),
      )
      payload.options = rows.map((r) => {
        if (r.value !== null) return { value: r.value, label: r.label }
        const value = freshOptionValue(r.label, taken)
        taken.add(foldOptionValue(value))
        return { value, label: r.label }
      })
      // K2-F1: kaldirilan secenek varsayilan degerse varsayilan da temizlenir/suzulur.
      const nextDefault = prunedDefault(
        a,
        payload.options.map((o) => o.value),
      )
      if (nextDefault !== undefined) payload.defaultValue = nextDefault
    }
    setBusy(true)
    setError('')
    try {
      await editAttribute(a.id, payload)
      setEditId(null)
    } catch (err) {
      setError(errorText(err, t, t('form.saveError')))
    } finally {
      setBusy(false)
    }
  }

  const resetForm = () => {
    setLabel('')
    setEntityType('both')
    setDataType('text')
    setOptions('')
    setRequired(false)
    setMultiple(false)
  }

  const handleAdd = async (e) => {
    e.preventDefault()
    if (!label.trim()) return
    setBusy(true)
    setError('')
    try {
      const payload = {
        label: label.trim(),
        entityType,
        dataType,
        required,
        multiple: dataType === 'select' && multiple,
      }
      if (dataType === 'select') {
        payload.options = options
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      }
      const created = await addAttribute(payload)
      resetForm()
      onAdded?.(created)
    } catch (err) {
      setError(errorText(err, t, t('form.saveError')))
    } finally {
      setBusy(false)
    }
  }

  const handleRemove = (a) => {
    if (a.system) {
      setError(t('attr.deleteSystemBlocked'))
      return
    }
    setDeleteTarget(a)
  }

  const confirmDelete = async (reason) => {
    await removeAttribute(deleteTarget.id, reason)
    setDeleteTarget(null)
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('attr.title')}
      subtitle={t('attr.subtitle')}
      footer={
        <button onClick={onClose} className="btn-secondary">
          {t('link.close')}
        </button>
      }
    >
      <div className="space-y-4">
        {error && (
          <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
            {error}
          </div>
        )}

        <form
          onSubmit={handleAdd}
          className="space-y-2.5 rounded-lg border border-slate-200 p-3 dark:border-slate-700"
        >
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label htmlFor="attrmgr-f1" className="label">
                {t('attr.newLabel')}
              </label>
              <input
                id="attrmgr-f1"
                className="input"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={t('attr.newPh')}
              />
            </div>
            <div>
              <label htmlFor="attrmgr-f2" className="label">
                {t('attr.entityType')}
              </label>
              <select
                id="attrmgr-f2"
                className="input"
                value={entityType}
                onChange={(e) => setEntityType(e.target.value)}
              >
                {ENTITY_TYPES.map((v) => (
                  <option key={v} value={v}>
                    {t(`attr.entityType.${v}`)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="attrmgr-f3" className="label">
                {t('attr.dataType')}
              </label>
              <select
                id="attrmgr-f3"
                className="input"
                value={dataType}
                onChange={(e) => setDataType(e.target.value)}
              >
                {DATA_TYPES.map((v) => (
                  <option key={v} value={v}>
                    {t(`attr.dataType.${v}`)}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end pb-1.5">
              <label className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={required}
                  onChange={(e) => setRequired(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                {t('attr.required')}
              </label>
            </div>
          </div>

          {dataType === 'select' && (
            <div>
              <label className="mb-2 flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={multiple}
                  onChange={(e) => setMultiple(e.target.checked)}
                />
                {t('attr.multiple')}
              </label>
              <label htmlFor="attrmgr-f4" className="label">
                {t('attr.options')}
              </label>
              <input
                id="attrmgr-f4"
                className="input"
                value={options}
                onChange={(e) => setOptions(e.target.value)}
                placeholder={t('attr.optionsPh')}
              />
            </div>
          )}

          <button
            type="submit"
            disabled={busy || !label.trim() || (dataType === 'select' && !options.trim())}
            className="btn-primary disabled:opacity-50"
          >
            <IconPlus size={16} /> {t('attr.add')}
          </button>
        </form>

        {attributeDefs.length === 0 ? (
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-400 dark:bg-slate-800/50">
            {t('attr.empty')}
          </p>
        ) : (
          <ul className="space-y-1.5">
            {attributeDefs.map((a) =>
              editId === a.id ? (
                <li
                  key={a.id}
                  className="space-y-2 rounded-lg border border-brand-300 bg-white px-3 py-2 dark:border-slate-600 dark:bg-slate-800/60"
                >
                  <div>
                    <label htmlFor={`attrmgr-e-label-${a.id}`} className="label">
                      {t('attr.newLabel')}
                    </label>
                    <input
                      id={`attrmgr-e-label-${a.id}`}
                      className="input"
                      value={draft.label}
                      onChange={(e) => setDraft({ ...draft, label: e.target.value })}
                    />
                  </div>
                  {a.dataType === 'select' && (
                    <div>
                      <span id={`attrmgr-e-opts-${a.id}`} className="label">
                        {t('attr.options')}
                      </span>
                      <ul className="space-y-1" aria-labelledby={`attrmgr-e-opts-${a.id}`}>
                        {draft.options.map((r, i) => (
                          <li key={r.key} className="flex items-center gap-1">
                            <input
                              className="input"
                              value={r.label}
                              maxLength={OPTION_MAX}
                              aria-label={t('k1f.attr.optionN', { n: i + 1 })}
                              onChange={(e) =>
                                setDraft({
                                  ...draft,
                                  options: draft.options.map((x) =>
                                    x.key === r.key ? { ...x, label: e.target.value } : x,
                                  ),
                                })
                              }
                            />
                            <button
                              type="button"
                              className="btn-ghost shrink-0 px-2 py-1 text-rose-500"
                              aria-label={t('k1f.attr.removeOption', {
                                name: r.label.trim() || t('k1f.attr.optionN', { n: i + 1 }),
                              })}
                              title={t('k1f.attr.removeOption', { name: r.label.trim() })}
                              onClick={() => {
                                const orig =
                                  r.value !== null
                                    ? (a.options || []).find((o) => o.value === r.value)
                                    : null
                                setDraft({
                                  ...draft,
                                  options: draft.options.filter((x) => x.key !== r.key),
                                  removed: orig ? [...draft.removed, orig] : draft.removed,
                                })
                              }}
                            >
                              <IconTrash size={15} />
                            </button>
                          </li>
                        ))}
                      </ul>
                      <button
                        type="button"
                        className="btn-secondary mt-1"
                        onClick={() => {
                          setRowSeq((n) => n + 1)
                          setDraft({
                            ...draft,
                            options: [
                              ...draft.options,
                              { key: `new:${rowSeq}`, value: null, label: '' },
                            ],
                          })
                        }}
                      >
                        <IconPlus size={16} /> {t('k1f.attr.addOption')}
                      </button>
                      <p className="mt-1 text-xs text-slate-500">{t('k1f.attr.renameHint')}</p>
                      {draft.removed.length > 0 && (
                        <p
                          role="status"
                          className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-300"
                          data-testid="attr-removed-warn"
                        >
                          {t('k1f.attr.removedWarn', {
                            names: draft.removed.map((o) => o.label).join(' · '),
                          })}
                          {prunedDefault(
                            a,
                            draft.options.filter((o) => o.value !== null).map((o) => o.value),
                          ) !== undefined && ` ${t('k2f.attr.defaultCleared')}`}
                        </p>
                      )}
                      {a.multiple && (
                        <p className="mt-1 text-xs text-slate-500">{t('eke.attr.multipleFixed')}</p>
                      )}
                    </div>
                  )}
                  <label className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={draft.required}
                      onChange={(e) => setDraft({ ...draft, required: e.target.checked })}
                      className="h-4 w-4 rounded border-slate-300"
                    />
                    {t('attr.required')}
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => saveEdit(a)}
                      disabled={busy || !draft.label.trim()}
                      className="btn-primary disabled:opacity-50"
                    >
                      {t('eke.save')}
                    </button>
                    <button type="button" onClick={() => setEditId(null)} className="btn-secondary">
                      {t('eke.cancel')}
                    </button>
                  </div>
                </li>
              ) : (
                <li
                  key={a.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800/60"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                        {a.label}
                      </span>
                      {a.system && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-700 dark:text-slate-300">
                          {t('attr.system')}
                        </span>
                      )}
                      {a.required && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">
                          {t('attr.required')}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-400">
                      {t(`attr.entityType.${a.entityType}`)} · {t(`attr.dataType.${a.dataType}`)}
                      {a.multiple ? ` · ${t('attr.multiple')}` : ''}
                      {a.dataType === 'select' && a.options?.length
                        ? ` · ${a.options.map((o) => o.label).join(', ')}`
                        : ''}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {!a.system && (
                      <button
                        type="button"
                        onClick={() => startEdit(a)}
                        disabled={busy}
                        className="btn-ghost !px-2 !py-1 disabled:opacity-30"
                        title={t('eke.attr.edit')}
                        aria-label={`${t('eke.attr.edit')}: ${a.label}`}
                      >
                        <IconEdit size={15} />
                      </button>
                    )}
                    <button
                      onClick={() => handleRemove(a)}
                      disabled={busy || a.system}
                      className="btn-ghost !px-2 !py-1 text-rose-500 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-30 dark:hover:bg-rose-950/40"
                      title={a.system ? t('attr.deleteSystemBlocked') : t('tbl.delete')}
                    >
                      <IconTrash size={15} />
                    </button>
                  </div>
                </li>
              ),
            )}
          </ul>
        )}
      </div>
      <ReasonModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        itemLabel={deleteTarget?.label}
      />
    </Modal>
  )
}
