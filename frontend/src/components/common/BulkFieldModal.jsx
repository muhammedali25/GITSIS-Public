// ============================================================================
//  BulkFieldModal.jsx — 2b-2 (K-3): seçili satırlarda TEK alanı toplu değiştir.
//
//  Akış: alanı ve değeri seç → "Önizle" (sunucu, dryRun: hiçbir şey yazılmaz) → satır satır
//  "değişecek / değişmeyecek / atlanacak (neden)" → "Uygula". Uygulama, tek tek düzenlemeyle AYNI
//  yoldan geçer (onay kilidi, düzenleme kilidi, izin, gizlilik, sürüm çakışması sunucuda denetlenir);
//  biri atlanırsa öbürleri uygulanır. Önizlemede görülen satır sürümleri uygulamada gönderilir:
//  önizlemeden sonra değişen satır "başkası değiştirdi" diye atlanır.
//  Kapsam: planlanan doğrulama yöntemi (gereksinim) / doğrulama yöntemi (test), konu alanı, bileşen,
//  öznitelikler (veri türüne göre), sorumlular (ekle / değiştir / kaldır), gizlilik seviyesi (yalnız
//  yükseltme, yalnız proje lideri).
//  Değişiklik Talebi (13 §14.1): onaylı / uygulamadaki bir talep seçilirse `changeRequestId` (+ kapsam dışı
//  maddeler için `extendScope`) hem önizlemede hem uygulamada gönderilir; sunucu talep kapısını uygular.
// ============================================================================
import { useEffect, useMemo, useRef, useState } from 'react'
import Modal from './Modal.jsx'
import AssigneePicker from './AssigneePicker.jsx'
import ChangeNoteField from './ChangeNoteField.jsx'
import ChangeLinkField, { NO_CR, withCrBody } from '../changes/ChangeLinkField.jsx'
import { Button, Select, Input } from '../ui/index.js'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { usePlannedMethods } from '../spec/useSpecResources.js'
import PlannedMethodsField from '../spec/PlannedMethodsField.jsx'
import { bulkUpdate } from '../../services/tableService.js'
import { entityAttrDefs } from '../../utils/viewConfig.js'
import { VERIFICATION_METHODS, verificationMethodLabel } from '../../utils/testVerification.js'
import { errorText } from '../../utils/errors.js'
import { skipReasonText } from '../../utils/bulkReasons.js'
import { CLEARANCE_LEVELS, clearanceDisplay } from '../../utils/clearance.js'
import { commonComponentOf } from '../../utils/permissions.js'

const UNDO_SECONDS = 10

/** Alan seçenekleri: [{ key, label, kind }] — kind değer girişinin türünü belirler. */
export function bulkFieldOptions({ t, entityType, attrDefs, isLead }) {
  const out = []
  if (entityType === 'requirement')
    out.push({ key: 'plannedVerificationMethod', label: t('tbl2.f.plannedMethod'), kind: 'method' })
  else
    out.push({
      key: 'verificationMethod',
      label: t('tbl2.f.verificationMethod'),
      kind: 'testMethod',
    })
  out.push({ key: 'field', label: t('tbl2.f.field'), kind: 'field' })
  if (entityType === 'requirement')
    out.push({ key: 'componentId', label: t('tbl2.f.component'), kind: 'component' })
  for (const d of attrDefs)
    out.push({ key: `attribute:${d.key}`, label: d.label, kind: 'attr', def: d })
  out.push({ key: 'assignees', label: t('tbl2.f.assignees'), kind: 'assignees' })
  if (isLead) out.push({ key: 'clearanceLevel', label: t('tbl2.f.clearance'), kind: 'clearance' })
  return out
}

export default function BulkFieldModal({
  open,
  onClose,
  entityType = 'requirement',
  rows = [],
  onDone,
  // Adım 12 (A1) "Aşağı doldur": { fieldKey, value, people, mode } — pencere alan ve değer seçili açılır.
  preset = null,
  // Gözden geçirmeye gönderilmiş dokümanda gerekçe zorunludur ve bütün maddelere aynı metin yazılır.
  noteRequired = false,
}) {
  const { t, lang } = useLang()
  const { attributeDefs, fields, components, personnel, projectId, refresh } = useApp()
  const { isProjectLead } = useAuth()
  const { methods } = usePlannedMethods()
  const attrDefs = useMemo(
    () => entityAttrDefs(attributeDefs, entityType),
    [attributeDefs, entityType],
  )
  const options = useMemo(
    () => bulkFieldOptions({ t, entityType, attrDefs, isLead: isProjectLead }),
    [t, entityType, attrDefs, isProjectLead],
  )
  const [fieldKey, setFieldKey] = useState('')
  const [value, setValue] = useState('')
  const [mode, setMode] = useState('add')
  const [people, setPeople] = useState([])
  const [note, setNote] = useState('')
  const [cr, setCr] = useState(NO_CR)
  const [phase, setPhase] = useState('choose') // choose | preview | done
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState(null)
  const [result, setResult] = useState(null)
  // 10 sn geri alma (sonuç özetinde): sunucu her değişen satır için eski ham değerleri ve yeni sürümü verir.
  const [undoLeft, setUndoLeft] = useState(0)
  const [undone, setUndone] = useState(null)
  const presetRef = useRef(null)

  useEffect(() => {
    if (undoLeft <= 0) return undefined
    const id = setTimeout(() => setUndoLeft((n) => n - 1), 1000)
    return () => clearTimeout(id)
  }, [undoLeft])

  useEffect(() => {
    if (open) {
      setUndoLeft(0)
      setUndone(null)
      const pk = preset && options.some((o) => o.key === preset.fieldKey) ? preset.fieldKey : null
      const nextKey = pk || options[0]?.key || ''
      // Alan değişince değer sıfırlanır; "aşağı doldur" değeri bu sıfırlamadan sonra yeniden uygulanır.
      presetRef.current = pk && nextKey !== fieldKey ? preset : null
      setFieldKey(nextKey)
      setValue(pk ? (preset.value ?? '') : '')
      setMode(pk ? preset.mode || 'add' : 'add')
      setPeople(pk ? preset.people || [] : [])
      setNote('')
      setCr(NO_CR)
      setPhase('choose')
      setError('')
      setPreview(null)
      setResult(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  // Alan değişince değer sıfırlanır (türler farklı).
  useEffect(() => {
    const p = presetRef.current
    if (p && p.fieldKey === fieldKey) {
      presetRef.current = null
      setValue(p.value ?? '')
      setPeople(p.people || [])
    } else if (!p) {
      setValue('')
      setPeople([])
    } // else: önayar sonraki alan anahtarını bekliyor (ilk çalıştırma); açılışta verilen değerler korunur
    setPreview(null)
    setPhase('choose')
  }, [fieldKey])

  if (!open) return null
  const opt = options.find((o) => o.key === fieldKey) || options[0]
  const ids = rows.map((r) => r.id)
  const versions = Object.fromEntries(
    rows.map((r) => [r.id, r.version]).filter(([, v]) => v != null),
  )

  const change = () => {
    if (opt.kind === 'assignees') return { field: 'assignees', mode, ids: people }
    if (opt.kind === 'clearance') return { field: 'clearanceLevel', value: Number(value) }
    if (opt.kind === 'attr') {
      const d = opt.def
      let v = value === '' ? null : value
      if (v !== null && d.dataType === 'boolean') v = value === 'true'
      if (v !== null && d.dataType === 'number') v = Number(value)
      if (d.dataType === 'select' && d.multiple) v = value ? [value] : null
      return { field: opt.key, value: v }
    }
    return { field: opt.key, value: value === '' ? null : value }
  }
  // Boş değer yalnız "temizle" anlamlı alanlarda geçerli.
  const canPreview =
    (!noteRequired || note.trim().length >= 3) &&
    (opt.kind === 'assignees'
      ? mode === 'replace' || people.length > 0
      : opt.kind === 'clearance'
        ? value !== ''
        : true)

  const run = async (dryRun) => {
    setBusy(true)
    setError('')
    try {
      const body = withCrBody(
        {
          entityType,
          ids,
          change: change(),
          dryRun,
          ...(dryRun ? {} : { versions: preview?.versions || versions }),
          ...(note.trim() ? { changeNote: note.trim() } : {}),
        },
        cr,
      )
      const out = await bulkUpdate(projectId, body)
      if (dryRun) {
        setPreview({
          ...out,
          selectedIds: new Set(ids),
          projectId,
          entityType,
          versions: Object.fromEntries(out.results.map((r) => [r.id, r.version])),
        })
        setPhase('preview')
      } else {
        setResult(out)
        setPhase('done')
        if (out.results.some((r) => r.undo)) setUndoLeft(UNDO_SECONDS)
        await refresh?.()
        onDone?.(out)
      }
    } catch (e) {
      setError(errorText(e, t, t('form.saveError')))
    } finally {
      setBusy(false)
    }
  }

  const undo = async () => {
    setBusy(true)
    setError('')
    try {
      const items = result.results
        .filter((r) => r.undo)
        .map((r) => {
          const { assignees, ...set } = r.undo
          return { id: r.id, version: r.newVersion, set, ...(assignees ? { assignees } : {}) }
        })
      const out = await bulkUpdate(
        projectId,
        withCrBody(
          {
            entityType,
            label: 'undo',
            items,
            ...(noteRequired ? { changeNote: note.trim() } : {}),
          },
          cr,
        ),
      )
      setUndone(out)
      setUndoLeft(0)
      await refresh?.()
    } catch (e) {
      setError(errorText(e, t, t('form.saveError')))
    } finally {
      setBusy(false)
    }
  }

  const input = (() => {
    const common = { 'aria-labelledby': 'bulk-field-value-label', 'data-testid': 'bulk-value' }
    switch (opt.kind) {
      case 'method':
        return (
          // Çoklu seçim; hiçbiri seçili değilse alan temizlenir (değer kanonik virgüllü metin).
          <PlannedMethodsField
            value={value}
            onChange={setValue}
            methods={methods}
            labelledBy="bulk-field-value-label"
            testId="bulk-value"
          />
        )
      case 'testMethod':
        return (
          <Select value={value} onChange={(e) => setValue(e.target.value)} {...common}>
            <option value="" disabled>
              {t('tbl2.value.choose')}
            </option>
            {VERIFICATION_METHODS.map((m) => (
              <option key={m} value={m}>
                {verificationMethodLabel(m, t)}
              </option>
            ))}
          </Select>
        )
      case 'field':
        return (
          <Select value={value} onChange={(e) => setValue(e.target.value)} {...common}>
            <option value="">{t('tbl2.value.clear')}</option>
            {(fields || []).map((f) => (
              <option key={f.id || f.name} value={f.name}>
                {f.name}
              </option>
            ))}
          </Select>
        )
      case 'component':
        return (
          <Select value={value} onChange={(e) => setValue(e.target.value)} {...common}>
            <option value="">{t('tbl2.value.clear')}</option>
            {(components || []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        )
      case 'clearance':
        return (
          <Select value={value} onChange={(e) => setValue(e.target.value)} {...common}>
            <option value="" disabled>
              {t('tbl2.value.choose')}
            </option>
            {CLEARANCE_LEVELS.map((l) => (
              <option key={l} value={l}>
                {clearanceDisplay(l, t)}
              </option>
            ))}
          </Select>
        )
      case 'attr': {
        const d = opt.def
        if (d.dataType === 'select')
          return (
            <Select value={value} onChange={(e) => setValue(e.target.value)} {...common}>
              <option value="">{t('tbl2.value.clear')}</option>
              {(d.options || []).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          )
        if (d.dataType === 'boolean')
          return (
            <Select value={value} onChange={(e) => setValue(e.target.value)} {...common}>
              <option value="">{t('tbl2.value.clear')}</option>
              <option value="true">{t('tbl2.value.yes')}</option>
              <option value="false">{t('tbl2.value.no')}</option>
            </Select>
          )
        return (
          <Input
            type={d.dataType === 'number' ? 'number' : d.dataType === 'date' ? 'date' : 'text'}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={t('tbl2.value.emptyClears')}
            {...common}
          />
        )
      }
      default:
        return null
    }
  })()

  const counts = preview?.counts
  const appliable = counts?.willChange || 0
  const list = (phase === 'done' ? result : preview)?.results || []
  const selectionChanged =
    phase === 'preview' &&
    (projectId !== preview.projectId ||
      entityType !== preview.entityType ||
      ids.length !== preview.selectedIds.size ||
      ids.some((id) => !preview.selectedIds.has(id)))
  const undoCount = result?.results?.filter((row) => row.undo).length || 0
  const en = lang === 'en'

  return (
    <Modal
      persistent
      open={open}
      onClose={onClose}
      title={t('tbl2.bulk.title')}
      subtitle={t('tbl2.bulk.subtitle', {
        count: phase === 'done' ? result.counts.total : rows.length,
      })}
      maxWidth="max-w-3xl"
      footer={
        <div className="ui-dialog-actions">
          {phase === 'choose' && (
            <Button
              variant="primary"
              onClick={() => run(true)}
              loading={busy}
              disabled={!canPreview}
              data-testid="bulk-preview"
            >
              {t('tbl2.bulk.preview')}
            </Button>
          )}
          {phase === 'preview' && (
            <>
              <Button
                variant="primary"
                onClick={() => run(false)}
                loading={busy}
                disabled={appliable === 0 || selectionChanged}
                data-testid="bulk-apply"
              >
                {t('tbl2.bulk.apply', { n: appliable })}
              </Button>
              <Button onClick={() => setPhase('choose')} data-testid="bulk-back">
                {t('tbl2.back')}
              </Button>
            </>
          )}
          {phase === 'done' && undoLeft > 0 && !undone && (
            <Button onClick={undo} loading={busy} data-testid="bulk-undo">
              {t('tbl2.bulk.undo', { n: undoLeft })}
            </Button>
          )}
          <Button onClick={onClose} data-testid="bulk-close">
            {phase === 'done' ? t('tbl2.close') : t('tbl2.cancel')}
          </Button>
        </div>
      }
    >
      <div className="space-y-3" data-testid="bulk-field-modal">
        {error && (
          <div
            role="alert"
            className="rounded-md border border-ui-err/40 bg-ui-err-bg px-3 py-2 text-sm text-ui-err"
          >
            {error}
          </div>
        )}
        {phase === 'choose' && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="bulk-field-select"
                  className="mb-1 block text-xs font-semibold text-ui-text-2"
                >
                  {t('tbl2.bulk.field')}
                </label>
                <Select
                  id="bulk-field-select"
                  value={opt.key}
                  onChange={(e) => setFieldKey(e.target.value)}
                  data-testid="bulk-field"
                >
                  {options.map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              </div>
              {opt.kind !== 'assignees' && (
                <div>
                  <span
                    id="bulk-field-value-label"
                    className="mb-1 block text-xs font-semibold text-ui-text-2"
                  >
                    {t('tbl2.bulk.value')}
                  </span>
                  {input}
                </div>
              )}
            </div>
            {opt.kind === 'clearance' && (
              <p className="text-xs text-ui-text-3">{t('tbl2.bulk.clearanceHint')}</p>
            )}
            {opt.kind === 'assignees' && (
              <div className="space-y-2">
                <div role="group" aria-label={t('tbl2.bulk.assignMode')} className="flex gap-2">
                  {['add', 'replace', 'remove'].map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={mode === m}
                      onClick={() => setMode(m)}
                      data-testid={`bulk-mode-${m}`}
                      className={`ui-focus rounded-md border px-3 py-1.5 text-sm font-semibold ${
                        mode === m
                          ? 'border-ui-accent bg-ui-accent-soft text-ui-accent-soft-fg'
                          : 'border-ui-field text-ui-text-2 hover:bg-ui-surface-2'
                      }`}
                    >
                      {t(`tbl2.bulk.mode.${m}`)}
                    </button>
                  ))}
                </div>
                <AssigneePicker
                  personnel={personnel}
                  value={people}
                  onChange={setPeople}
                  component={commonComponentOf(entityType, rows)}
                  anyone={mode === 'remove'}
                />
              </div>
            )}
            <ChangeLinkField
              projectId={projectId}
              entityType={entityType}
              value={cr}
              onChange={(v) => {
                setCr(v)
                setPreview(null)
              }}
              bulk
              hideWhenNone
            />
            <ChangeNoteField value={note} onChange={setNote} variant="ui" required={noteRequired} />
          </>
        )}
        {(phase === 'preview' || phase === 'done') && (
          <>
            <p
              role="status"
              className="text-sm font-semibold text-ui-text"
              data-testid="bulk-summary"
            >
              {phase === 'preview'
                ? t('tbl2.bulk.summary.preview', {
                    change: counts.willChange,
                    same: counts.unchanged,
                    skip: counts.skipped,
                  })
                : t('tbl2.bulk.summary.done', {
                    change: result.counts.changed,
                    same: result.counts.unchanged,
                    skip: result.counts.skipped,
                  })}
            </p>
            {selectionChanged && (
              <p role="alert" className="text-sm text-ui-warn">
                {en
                  ? 'The selection changed. Go back and preview the current selection.'
                  : 'Seçim değişti. Geri dönüp güncel seçimi önizleyin.'}
              </p>
            )}
            {phase === 'preview' && !selectionChanged && appliable > 0 && (
              <p className="text-sm text-ui-text-2">
                {opt.kind === 'clearance'
                  ? en
                    ? 'Raising the classification cannot be undone.'
                    : 'Gizlilik derecesini yükseltme işlemi geri alınamaz.'
                  : en
                    ? `After applying, you have ${UNDO_SECONDS} seconds in this window to undo changes to this field.`
                    : `Uyguladıktan sonra bu alandaki değişiklikleri bu pencerede ${UNDO_SECONDS} saniye içinde geri alabilirsiniz.`}
              </p>
            )}
            {phase === 'done' && !undone && undoCount > 0 && (
              <p className="text-sm text-ui-text-2" data-testid="bulk-undo-scope">
                {undoLeft > 0
                  ? en
                    ? `Undo only changes “${opt.label}” for ${undoCount} eligible item(s).`
                    : `Geri alma yalnızca ${undoCount} maddenin “${opt.label}” alanını kapsar.`
                  : en
                    ? 'The undo period has ended.'
                    : 'Geri alma süresi doldu.'}
              </p>
            )}
            {undone && (
              <div
                role="status"
                className={`rounded-md px-3 py-2 text-sm font-semibold ${undone.counts.skipped ? 'bg-ui-warn-bg text-ui-warn' : 'bg-ui-ok-bg text-ui-ok'}`}
                data-testid="bulk-undone"
              >
                {en
                  ? `Restored · ${undone.counts.changed} · Unchanged · ${undone.counts.unchanged ?? 0} · Skipped · ${undone.counts.skipped}`
                  : `${undone.counts.changed} madde eski değerine döndü · ${undone.counts.unchanged ?? 0} değişmedi · ${undone.counts.skipped} atlandı`}
                {undone.results
                  ?.filter((row) => row.status === 'skipped')
                  .map((row) => (
                    <p key={row.id} className="font-normal">
                      {[row.textId, skipReasonText(row, t)].filter(Boolean).join(' · ')}
                    </p>
                  ))}
              </div>
            )}
            <div className="max-h-[46vh] overflow-auto rounded-md border border-ui-line">
              <table className="w-full text-[13px]" data-testid="bulk-result-table">
                <thead className="sticky top-0 bg-ui-surface-2 text-left text-xs font-semibold text-ui-text-2">
                  <tr>
                    <th scope="col" className="px-3 py-1.5">
                      {t('tbl.th.code')}
                    </th>
                    <th scope="col" className="px-3 py-1.5">
                      {t('tbl2.bulk.col.state')}
                    </th>
                    <th scope="col" className="px-3 py-1.5">
                      {t('tbl2.bulk.col.change')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ui-line">
                  {list.map((r) => (
                    <tr key={r.id} data-testid="bulk-row" data-status={r.status}>
                      <td className="px-3 py-1.5 align-top">
                        <span className="whitespace-nowrap font-mono text-xs font-bold text-ui-accent-soft-fg">
                          {r.textId}
                        </span>
                        <div
                          className="max-w-[18rem] truncate text-xs text-ui-text-3"
                          title={r.title}
                        >
                          {r.title}
                        </div>
                      </td>
                      <td className="px-3 py-1.5 align-top">
                        <StatusPill status={r.status} t={t} done={phase === 'done'} />
                      </td>
                      <td className="px-3 py-1.5 align-top text-xs text-ui-text-2">
                        {r.status === 'skipped'
                          ? skipReasonText(r, t)
                          : (r.changes || []).map((c) => (
                              <div key={c.field}>
                                <span className="text-ui-text-3">{c.oldValue ?? '—'}</span>
                                <span aria-hidden="true"> → </span>
                                <span className="sr-only">{t('tbl2.bulk.to')}</span>
                                <span className="font-semibold text-ui-text">
                                  {c.newValue ?? '—'}
                                </span>
                              </div>
                            ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}

export function StatusPill({ status, t, done = false }) {
  const key =
    status === 'will_change' || status === 'changed'
      ? 'change'
      : status === 'unchanged'
        ? 'same'
        : 'skip'
  const tone =
    key === 'change'
      ? 'bg-ui-ok-bg text-ui-ok'
      : key === 'same'
        ? 'bg-ui-surface-2 text-ui-text-2'
        : 'bg-ui-warn-bg text-ui-warn'
  const glyph = key === 'change' ? '✓' : key === 'same' ? '=' : '!'
  return (
    <span
      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-bold ${tone}`}
    >
      <span aria-hidden="true">{glyph}</span>
      {t(`tbl2.state.${key}${done ? '.done' : ''}`)}
    </span>
  )
}
