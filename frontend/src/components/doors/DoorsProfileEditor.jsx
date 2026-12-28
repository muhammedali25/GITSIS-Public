// ============================================================================
//  DoorsProfileEditor.jsx — Klasik DOORS eşleme profili oluştur / düzenle (18 §7.1, §11): modül → madde tipi /
//  belge, DOORS özniteliği → hedef alan (yerleşik eşlemeler hazır gelir; hedef seçicide `attribute:<anahtar>`
//  için proje öznitelik tanımları), bağ tipi eşlemesi + üst uç (bağ tipleri VERİ MODELİNDEN), CSV kimlik
//  sütunu, geri aktarma metin biçimi. Kayıt GEREKÇELİdir ve `version` ile gider (409 VERSION_CONFLICT).
// ============================================================================
import Mark from '../common/Mark.jsx'
import { useEffect, useMemo, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import useDataModel from '../../hooks/useDataModel.js'
import { Button, Field, Input, Select } from '../ui/index.js'
import Modal from '../common/Modal.jsx'
import { createDoorsProfile, updateDoorsProfile } from '../../services/integrationService.js'
import { listSpecDocuments } from '../../services/specDocumentsService.js'
import { listAttributes } from '../../services/dataService.js'
import {
  PLAIN_TARGETS,
  blankProfileForm,
  formToContent,
  profileProblem,
  profileToForm,
  suggestKey,
} from '../../utils/doorsUtils.js'
import { integrationErrorText } from '../../utils/integrationUtils.js'

const TEXTAREA =
  'ui-focus w-full rounded-md border border-ui-field bg-ui-surface px-2.5 py-1.5 text-[13px] text-ui-text'

function RowList({ title, hint, children, onAdd, addLabel, testId }) {
  return (
    <fieldset className="rounded-lg border border-ui-line p-3" data-testid={testId}>
      <legend className="px-1 text-xs font-bold text-ui-text-2">{title}</legend>
      {hint && <p className="mb-2 text-[12px] text-ui-text-3">{hint}</p>}
      <div className="space-y-1.5">{children}</div>
      <Button size="sm" className="mt-2" onClick={onAdd} data-testid={`${testId}-add`}>
        {addLabel}
      </Button>
    </fieldset>
  )
}

export default function DoorsProfileEditor({
  projectId,
  profile = null,
  builtinAttributes = [],
  initial = null,
  onClose,
  onSaved,
}) {
  const { t, lang } = useLang()
  const { model } = useDataModel()
  const creating = !profile
  const [form, setForm] = useState(() =>
    profile ? profileToForm(profile) : initial ? profileToForm(initial) : blankProfileForm(),
  )
  const [docs, setDocs] = useState([])
  const [attrDefs, setAttrDefs] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [shown, setShown] = useState(false)
  const [keyTouched, setKeyTouched] = useState(Boolean(initial?.key))
  const linkTypes = (model.linkTypes || []).filter((l) => l.isActive !== false)
  const linkLabel = (l) => model.linkName?.(l.key, 'forward', lang) || l.key

  useEffect(() => {
    let off = false
    Promise.resolve(listSpecDocuments(projectId))
      .then((r) => !off && setDocs(Array.isArray(r) ? r : r?.data || []))
      .catch(() => {})
    Promise.resolve(listAttributes(projectId, 'requirement'))
      .then((r) => !off && setAttrDefs(Array.isArray(r) ? r : r?.data || []))
      .catch(() => {})
    return () => {
      off = true
    }
  }, [projectId])

  const problem = useMemo(() => profileProblem(form, { creating }), [form, creating])
  const set = (patch) => {
    setError('')
    setForm((f) => ({ ...f, ...patch }))
  }
  const setRow = (listKey, i, patch) =>
    set({ [listKey]: form[listKey].map((r, j) => (j === i ? { ...r, ...patch } : r)) })
  const delRow = (listKey, i) => set({ [listKey]: form[listKey].filter((_, j) => j !== i) })
  const bad = (field, index) =>
    shown && problem?.field === field && (index === undefined || problem.index === index)
      ? t(`int.doors.problem.${field}`)
      : null

  const submit = async () => {
    setShown(true)
    if (problem) return
    setBusy(true)
    setError('')
    try {
      const content = formToContent({
        ...form,
        defaultItemType: model.authoringType('requirement'),
        modules: form.modules.map((m) => ({ ...m, itemType: '' })),
      })
      const saved = creating
        ? await createDoorsProfile(projectId, {
            key: form.key,
            name: form.name.trim(),
            content,
            reason: form.reason.trim(),
          })
        : await updateDoorsProfile(projectId, profile.id, {
            version: profile.version,
            name: form.name.trim(),
            content,
            reason: form.reason.trim(),
          })
      onSaved?.(saved)
    } catch (e) {
      setError(integrationErrorText(e, t, t('form.saveError')))
      if (e?.code === 'VERSION_CONFLICT') onSaved?.(null, { conflict: true })
      setBusy(false)
    }
  }

  return (
    <Modal
      persistent
      open
      onClose={busy ? () => {} : onClose}
      title={creating ? t('int.doors.profile.newTitle') : t('int.doors.profile.editTitle')}
      subtitle={creating ? t('int.doors.profile.newSub') : `${profile.name} (${profile.key})`}
      maxWidth="max-w-5xl"
      footer={
        <>
          <Button
            variant="primary"
            onClick={submit}
            loading={busy}
            aria-disabled={Boolean(problem) || undefined}
            data-testid="doors-profile-save"
          >
            {t('int.doors.profile.save')}
          </Button>
          <Button onClick={onClose} disabled={busy}>
            {t('form.cancel')}
          </Button>
        </>
      }
    >
      <form
        className="space-y-4"
        data-testid="doors-profile-form"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t('int.doors.profile.name')} error={bad('name')}>
            <Input
              value={form.name}
              maxLength={200}
              onChange={(e) =>
                set({
                  name: e.target.value,
                  ...(creating && !keyTouched ? { key: suggestKey(e.target.value) } : {}),
                })
              }
              data-testid="doors-name"
            />
          </Field>
          <Field
            label={t('int.doors.profile.key')}
            help={t('int.doors.profile.keyHint')}
            error={bad('key')}
          >
            <Input
              value={form.key}
              disabled={!creating}
              maxLength={64}
              onChange={(e) => {
                setKeyTouched(true)
                set({ key: e.target.value })
              }}
              data-testid="doors-key"
            />
          </Field>
        </div>

        <RowList
          testId="doors-modules"
          title={t('int.doors.modules.title')}
          hint={t('int.doors.modules.hint')}
          addLabel={t('int.doors.modules.add')}
          onAdd={() =>
            set({ modules: [...form.modules, { match: '', itemType: '', documentId: '' }] })
          }
        >
          {form.modules.map((m, i) => (
            <div
              key={i}
              className="flex flex-wrap items-center gap-2"
              data-testid="doors-module-row"
            >
              <Input
                className="!w-64"
                aria-label={t('int.doors.modules.match')}
                placeholder="/Example/SRS"
                value={m.match}
                onChange={(e) => setRow('modules', i, { match: e.target.value })}
                data-testid={`doors-module-match-${i}`}
              />
              <Select
                className="!w-56"
                aria-label={t('int.doors.modules.document')}
                value={m.documentId}
                onChange={(e) => setRow('modules', i, { documentId: e.target.value })}
                data-testid={`doors-module-doc-${i}`}
              >
                <option value="">{t('int.doors.modules.noDocument')}</option>
                {docs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.title}
                  </option>
                ))}
              </Select>
              <Button
                size="sm"
                variant="ghost"
                aria-label={t('int.doors.removeRow')}
                onClick={() => delRow('modules', i)}
              >
                <Mark>✕</Mark>
              </Button>
            </div>
          ))}
        </RowList>

        <RowList
          testId="doors-attrs"
          title={t('int.doors.attrs.title')}
          hint={t('int.doors.attrs.hint')}
          addLabel={t('int.doors.attrs.add')}
          onAdd={() => set({ attributes: [...form.attributes, { doors: '', target: 'ignore' }] })}
        >
          <details
            className="rounded-md bg-ui-surface-2 px-2 py-1 text-[12px]"
            data-testid="doors-builtin"
          >
            <summary className="cursor-pointer font-semibold text-ui-text-2">
              {t('int.doors.attrs.builtin', { n: builtinAttributes.length })}
            </summary>
            <ul className="mt-1 grid gap-x-4 sm:grid-cols-2">
              {builtinAttributes.map((a) => (
                <li key={a.doors}>
                  <span className="font-mono">{a.doors}</span> → {t(`int.doors.target.${a.target}`)}
                </li>
              ))}
            </ul>
          </details>
          {form.attributes.map((a, i) => (
            <div key={i} className="flex flex-wrap items-start gap-2" data-testid="doors-attr-row">
              <div>
                <Input
                  className="!w-64"
                  aria-label={t('int.doors.attrs.doors')}
                  placeholder="Priority"
                  value={a.doors}
                  onChange={(e) => setRow('attributes', i, { doors: e.target.value })}
                  data-testid={`doors-attr-name-${i}`}
                />
                {bad('attrDuplicate', i) && (
                  <p role="alert" className="text-xs font-medium text-ui-err">
                    {bad('attrDuplicate', i)}
                  </p>
                )}
              </div>
              <span aria-hidden="true" className="pt-1.5">
                →
              </span>
              <Select
                className="!w-64"
                aria-label={t('int.doors.attrs.target')}
                value={a.target}
                onChange={(e) => setRow('attributes', i, { target: e.target.value })}
                data-testid={`doors-attr-target-${i}`}
              >
                {PLAIN_TARGETS.map((x) => (
                  <option key={x} value={x}>
                    {t(`int.doors.target.${x}`)}
                  </option>
                ))}
                {attrDefs.map((d) => (
                  <option key={d.key} value={`attribute:${d.key}`}>
                    {t('int.doors.target.attribute', { name: d.label || d.key })}
                  </option>
                ))}
                {a.target.startsWith('attribute:') &&
                  !attrDefs.some((d) => `attribute:${d.key}` === a.target) && (
                    <option value={a.target}>{a.target}</option>
                  )}
              </Select>
              <Button
                size="sm"
                variant="ghost"
                aria-label={t('int.doors.removeRow')}
                onClick={() => delRow('attributes', i)}
              >
                <Mark>✕</Mark>
              </Button>
            </div>
          ))}
        </RowList>

        <RowList
          testId="doors-rels"
          title={t('int.doors.rels.title')}
          hint={t('int.doors.rels.hint')}
          addLabel={t('int.doors.rels.add')}
          onAdd={() =>
            set({
              relations: [
                ...form.relations,
                {
                  doors: '',
                  linkType: model.treeLinkType || linkTypes[0]?.key || '',
                  upper: 'target',
                },
              ],
            })
          }
        >
          {form.relations.map((r, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2" data-testid="doors-rel-row">
              <Input
                className="!w-52"
                aria-label={t('int.doors.rels.doors')}
                placeholder="satisfies"
                value={r.doors}
                onChange={(e) => setRow('relations', i, { doors: e.target.value })}
                data-testid={`doors-rel-name-${i}`}
              />
              <span aria-hidden="true">→</span>
              <Select
                className="!w-52"
                aria-label={t('int.doors.rels.linkType')}
                value={r.linkType}
                onChange={(e) => setRow('relations', i, { linkType: e.target.value })}
                data-testid={`doors-rel-type-${i}`}
              >
                <option value="">{t('int.doors.rels.pick')}</option>
                {linkTypes.map((l) => (
                  <option key={l.key} value={l.key}>
                    {linkLabel(l)}
                  </option>
                ))}
              </Select>
              <Select
                className="!w-64"
                aria-label={t('int.doors.rels.upper')}
                value={r.upper}
                onChange={(e) => setRow('relations', i, { upper: e.target.value })}
                data-testid={`doors-rel-upper-${i}`}
              >
                <option value="target">{t('int.doors.rels.upper.target')}</option>
                <option value="source">{t('int.doors.rels.upper.source')}</option>
              </Select>
              <Button
                size="sm"
                variant="ghost"
                aria-label={t('int.doors.removeRow')}
                onClick={() => delRow('relations', i)}
              >
                <Mark>✕</Mark>
              </Button>
            </div>
          ))}
        </RowList>

        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t('int.doors.csv.identity')} help={t('int.doors.csv.identityHint')}>
            <Input
              value={form.identityColumn}
              onChange={(e) => set({ identityColumn: e.target.value })}
              data-testid="doors-csv-identity"
            />
          </Field>
          <Field label={t('int.doors.csv.module')} help={t('int.doors.csv.moduleHint')}>
            <Input
              value={form.moduleName}
              onChange={(e) => set({ moduleName: e.target.value })}
              data-testid="doors-csv-module"
            />
          </Field>
          <Field
            label={t('int.doors.export.textFormat')}
            help={t('int.doors.export.textFormatHint')}
          >
            <Select
              value={form.textFormat}
              onChange={(e) => set({ textFormat: e.target.value })}
              data-testid="doors-textFormat"
            >
              <option value="xhtml">XHTML</option>
              <option value="string">{t('int.doors.export.plain')}</option>
            </Select>
          </Field>
        </div>

        <Field
          label={t('int.doors.profile.reason')}
          help={t('int.doors.profile.reasonHint')}
          error={bad('reason')}
        >
          <textarea
            rows={2}
            maxLength={500}
            className={TEXTAREA}
            value={form.reason}
            onChange={(e) => set({ reason: e.target.value })}
            data-testid="doors-reason"
          />
        </Field>
        {error && (
          <p
            role="alert"
            className="text-[13px] font-medium text-ui-err"
            data-testid="doors-profile-error"
          >
            {error}
          </p>
        )}
      </form>
    </Modal>
  )
}
