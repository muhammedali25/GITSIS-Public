// ============================================================================
//  CrTabGeneral.jsx — "Genel": alanlar (açıklama, gerekçe, köken, sorumlu), ekler (Belge Kütüphanesi
//  başvurusu) ve değişikliğin girdiği baseline. Talebin karşı açıldığı baseline ile efor / risk
//  notları doluysa "Ayrıntı" altındadır. Düzenleme `PATCH /change-requests/:id` ile; kod değişmez.
// ============================================================================
import { useEffect, useState } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, Button, Field, Input, Select } from '../ui/index.js'
import { CR_CATEGORIES, CR_PRIORITIES, updateChangeRequest } from '../../services/changeService.js'
import { listDocuments } from '../../services/dataService.js'
import { formatDateTime } from '../../utils/format.js'
import { libraryFile } from '../../utils/libraryFile.js'
import { crErrorText } from './crUtils.js'

function Row({ label, children, testId }) {
  return (
    <div
      className="grid gap-x-4 gap-y-1 py-3 leading-5 sm:grid-cols-[10rem_1fr]"
      data-testid={testId}
    >
      <dt className="text-[13px] text-ui-text-2">{label}</dt>
      <dd className="min-w-0 whitespace-pre-line break-words text-[13px] text-ui-text">
        {children || <span className="text-ui-text-3">—</span>}
      </dd>
    </div>
  )
}

const baselineText = (b, t) =>
  !b ? '' : b.hidden ? t('cr.hidden') : `${b.name}${b.versionLabel ? ` · ${b.versionLabel}` : ''}`

export default function CrTabGeneral({ projectId, cr, editing, onEditDone, onApply }) {
  const { t } = useLang()
  const { personnel } = useApp()
  const names = new Map((personnel || []).map((p) => [p.id, p.name]))
  const [form, setForm] = useState(null)
  const [notes, setNotes] = useState({ effortNotes: '', riskNotes: '' })
  const [docs, setDocs] = useState([])
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    setForm({
      title: cr.title || '',
      description: cr.description || '',
      justification: cr.justification || '',
      category: cr.category,
      priority: cr.priority,
      ownerId: cr.ownerId || '',
      attachmentIds: (cr.attachments || []).filter((a) => !a.hidden).map((a) => a.id),
    })
    setNotes({ effortNotes: cr.effortNotes || '', riskNotes: cr.riskNotes || '' })
  }, [cr])
  useEffect(() => {
    if (!editing) return
    listDocuments(projectId)
      .then((r) => setDocs(Array.isArray(r) ? r : r?.data || []))
      .catch(() => setDocs([]))
  }, [editing, projectId])
  const canNotes = cr.roles?.owner || cr.roles?.manager
  const patch = async (body, key) => {
    setBusy(key)
    setError('')
    try {
      const view = await updateChangeRequest(projectId, cr.id, {
        ...body,
        expectedVersion: cr.version,
      })
      onApply(view)
      return true
    } catch (err) {
      setError(crErrorText(err, t))
      return false
    } finally {
      setBusy('')
    }
  }
  const save = async () => {
    const ok = await patch(
      {
        title: form.title.trim(),
        description: form.description,
        justification: form.justification,
        category: form.category,
        priority: form.priority,
        ownerId: form.ownerId || null,
        attachmentIds: form.attachmentIds,
      },
      'save',
    )
    if (ok) onEditDone()
  }
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  if (!form) return null

  if (editing)
    return (
      <form
        className="space-y-3 rounded-xl border border-ui-line bg-ui-surface shadow-e1 p-4"
        data-testid="cr-edit-form"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <Field label={t('cr.field.title')}>
          <Input value={form.title} onChange={set('title')} data-testid="cr-edit-title" />
        </Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t('cr.field.category')}>
            <Select value={form.category} onChange={set('category')}>
              {CR_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t(`cr.category.${c}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('cr.field.priority')}>
            <Select value={form.priority} onChange={set('priority')}>
              {CR_PRIORITIES.map((c) => (
                <option key={c} value={c}>
                  {t(`cr.priority.${c}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('cr.field.owner')}>
            <Select value={form.ownerId} onChange={set('ownerId')} data-testid="cr-edit-owner">
              <option value="">—</option>
              {(personnel || []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-ui-text-2" htmlFor="cr-e-desc">
            {t('cr.field.description')}
          </label>
          <textarea
            id="cr-e-desc"
            rows={4}
            className="input"
            value={form.description}
            onChange={set('description')}
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-ui-text-2" htmlFor="cr-e-just">
            {t('cr.field.justification')}
          </label>
          <textarea
            id="cr-e-just"
            rows={3}
            className="input"
            value={form.justification}
            onChange={set('justification')}
          />
        </div>
        <fieldset>
          <legend className="mb-1 text-xs font-semibold text-ui-text-2">
            {t('cr.field.attachments')}
          </legend>
          {docs.length === 0 ? (
            <p className="text-[12px] text-ui-text-3">{t('cr.attachments.none')}</p>
          ) : (
            <ul className="max-h-40 space-y-1 overflow-auto rounded-lg border border-ui-line p-2">
              {docs.map((d) => (
                <li key={d.id}>
                  <label className="flex items-center gap-2 text-[13px] text-ui-text">
                    <input
                      type="checkbox"
                      checked={form.attachmentIds.includes(d.id)}
                      onChange={() =>
                        setForm((f) => ({
                          ...f,
                          attachmentIds: f.attachmentIds.includes(d.id)
                            ? f.attachmentIds.filter((x) => x !== d.id)
                            : [...f.attachmentIds, d.id],
                        }))
                      }
                    />
                    {libraryFile(d, t).fileName}
                  </label>
                </li>
              ))}
            </ul>
          )}
        </fieldset>
        {error && (
          <p
            role="alert"
            data-testid="cr-edit-error"
            className="text-[13px] font-medium text-ui-err"
          >
            {error}
          </p>
        )}
        <div className="flex gap-2">
          <Button
            variant="soft"
            onClick={save}
            loading={busy === 'save'}
            data-testid="cr-edit-save"
          >
            {t('form.saveChanges')}
          </Button>
          <Button onClick={onEditDone}>{t('form.cancel')}</Button>
        </div>
      </form>
    )

  const owner = cr.ownerName || names.get(cr.ownerId)
  // Boş not okuyana çizilmez. Not yazabilen kişi boşken de "Ayrıntı" altında alanı bulur.
  const noteKeys = ['effortNotes', 'riskNotes'].filter((k) => canNotes || cr[k]?.trim())
  return (
    <div
      className="grid gap-x-8 gap-y-3 rounded-xl border border-ui-line bg-ui-surface shadow-e1 px-4 py-2 lg:grid-cols-2"
      data-testid="cr-general"
    >
      <dl className="divide-y divide-ui-line">
        <Row label={t('cr.field.description')}>{cr.description}</Row>
        <Row label={t('cr.field.justification')}>{cr.justification}</Row>
        <Row label={t('cr.field.category')}>{t(`cr.category.${cr.category}`)}</Row>
        <Row label={t('cr.field.origin')}>
          {t(`cr.origin.${cr.originKind}`)}
          {cr.originRef ? ` · ${cr.originRef}` : ''}
        </Row>
        <Row label={t('cr.field.requester')}>{cr.requesterName}</Row>
        {owner && <Row label={t('cr.field.owner')}>{owner}</Row>}
        <Row label={t('cr.field.createdAt')}>{formatDateTime(cr.createdAt)}</Row>
      </dl>
      <div className="space-y-3">
        <dl className="divide-y divide-ui-line">
          {cr.incorporatedInBaseline && (
            <Row label={t('cr.field.incorporated')} testId="cr-incorporated">
              {baselineText(cr.incorporatedInBaseline, t)}
            </Row>
          )}
          <Row label={t('cr.field.attachments')} testId="cr-attachments">
            {(cr.attachments || []).length > 0 && (
              <ul className="flex flex-wrap gap-1.5">
                {cr.attachments.map((a) => (
                  <li key={a.id}>
                    <Badge tone="neutral" glyph="▤">
                      {a.hidden ? t('cr.hidden') : a.name}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </Row>
          {cr.closeReason && <Row label={t('cr.field.closeReason')}>{cr.closeReason}</Row>}
          {(cr.waivers || []).length > 0 && (
            <Row label={t('cr.field.waivers')} testId="cr-waivers">
              <ul className="space-y-1">
                {cr.waivers.map((w, i) => (
                  <li key={i} className="text-[12px]">
                    <span className="font-semibold">{t(`cr.blocker.${w.code}`)}</span> ({w.count}) ·{' '}
                    {w.byName} · {w.reason}
                  </li>
                ))}
              </ul>
            </Row>
          )}
        </dl>
        {(cr.raisedAgainstBaseline || noteKeys.length > 0) && (
          <details data-testid="cr-general-more">
            <summary className="ui-focus w-fit cursor-pointer rounded text-xs font-semibold text-ui-text-2">
              {t('cr.wizard.more')}
            </summary>
            <div className="mt-2 space-y-3">
              {cr.raisedAgainstBaseline && (
                <dl>
                  <Row label={t('cr.field.raisedAgainst')} testId="cr-raised-against">
                    {baselineText(cr.raisedAgainstBaseline, t)}
                  </Row>
                </dl>
              )}
              {noteKeys.length > 0 && (
                <div data-testid="cr-notes" className="space-y-2">
                  {canNotes ? (
                    noteKeys.map((k) => (
                      <div key={k}>
                        <label
                          htmlFor={`cr-n-${k}`}
                          className="mb-1 block text-xs font-semibold text-ui-text-2"
                        >
                          {t(`cr.field.${k}`)}
                        </label>
                        <textarea
                          id={`cr-n-${k}`}
                          rows={2}
                          className="input"
                          value={notes[k]}
                          onChange={(e) => setNotes((n) => ({ ...n, [k]: e.target.value }))}
                        />
                      </div>
                    ))
                  ) : (
                    <dl className="divide-y divide-ui-line">
                      {noteKeys.map((k) => (
                        <Row key={k} label={t(`cr.field.${k}`)}>
                          {cr[k]}
                        </Row>
                      ))}
                    </dl>
                  )}
                  {canNotes && (
                    <Button
                      size="sm"
                      loading={busy === 'notes'}
                      onClick={() => patch(notes, 'notes')}
                      data-testid="cr-notes-save"
                    >
                      {t('cr.notes.save')}
                    </Button>
                  )}
                  {error && (
                    <p role="alert" className="text-[13px] font-medium text-ui-err">
                      {error}
                    </p>
                  )}
                </div>
              )}
            </div>
          </details>
        )}
      </div>
    </div>
  )
}
