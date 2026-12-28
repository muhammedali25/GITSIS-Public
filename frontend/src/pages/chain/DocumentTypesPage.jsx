// ============================================================================
//  DocumentTypesPage.jsx — Belge tipleri ve proje profili (sayfa anahtarı: document-types).
//  Proje belge tiplerini listeler / düzenler (manage_documents), etkin profili gösterir ve
//  proje yürütücüsüne "profil uygula" sunar (yalnız eksik tip ve öznitelikleri ekler). 06 §1.
//
//  V6 (S13): tip farkları sade sözcüklerle düzenlenir — "V'deki yeri" (rol), "İçerebileceği
//  maddeler" (madde türleri / gereksinim / test tipleri) ve belgenin davranışı ("Uyum izlenir",
//  "Word dosyasından içe aktarılabilir", "Tablo görünümü: <hazır görünüm>", "Word çıktısında yöntem
//  tablosu", "Listelerde ve seçicilerde görünür"). Değerler DocumentType.features'tır
//  (utils/docTypeFeatures.js): gövdeye yalnız V'deki yerin varsayılanından FARKLI anahtarlar
//  yazılır; hiçbir şey değişmediyse PATCH features taşımaz.
//
//  Yeni tür yalnız adıyla kaydedilebilir: anahtar ve kısa kod addan üretilir, gerisi "Gelişmiş
//  ayarlar" altındadır. Seçilen Word şablonu tür oluştuktan sonra yüklenir.
// ============================================================================
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useProject } from '../../context/ProjectContext.jsx'
import { emitNotice } from '../../utils/notify.js'
import {
  Button,
  EmptyState,
  Field,
  Input,
  Select,
  SkeletonRows,
} from '../../components/ui/index.js'
import ContextActions, { actionTarget } from '../../components/ui/ContextActions.jsx'
import FileField from '../../components/common/FileField.jsx'
import FormCard from '../../components/common/FormCard.jsx'
import { IconDoc } from '../../components/common/Icons.jsx'
import ListCard from '../../components/common/ListCard.jsx'
import { FORM_GRID, TABLE, TD, TD_TOOL, TH } from '../../components/common/pageClasses.js'
import Modal from '../../components/common/Modal.jsx'
import { newImportTargets } from '../../components/importHub/importTargets.js'
import { SHORT_CODE_RE, suggestShortCode } from '../../components/spec/NewDocumentDialog.jsx'
import TypeTemplateModal from '../../components/templates/TypeTemplateModal.jsx'
import * as chain from '../../services/chainService.js'
import { uploadTemplate } from '../../services/templateService.js'
import { ErrorBanner } from '../../components/chain/ChainUi.jsx'
import { windowTitle } from '../../utils/uiHeading.js'
import {
  DOC_ROLES,
  NODE_KINDS,
  TYPE_KEY_RE,
  buildTypeBody,
  chainErrorText,
  emptyTypeForm,
  typeKeyFrom,
  typeToForm,
} from '../../components/chain/chainUtils.js'
import {
  FEATURE_KEYS,
  TABLE_PRESETS,
  TABLE_SCOPES,
  featureOverrides,
  featuresOf,
  isDedicatedType,
  isListedType,
  storedFeatures,
} from '../../utils/docTypeFeatures.js'

const FIELD_OF_CODE = { INVALID_KEY: 'key', DOCUMENT_TYPE_EXISTS: 'key' }
// İçe aktarma kutusu "Gelişmiş ayarlar"ın dışındadır, "Varsayılanlara dön" ona dokunmaz.
const SECTION_FEATURES = FEATURE_KEYS.filter((k) => k !== 'acceptsIngestion')

/** Formun etkin özellikleri: V'deki yerin (rol) varsayılanları + kullanıcının değişiklikleri. */
export const formFeatures = (f) =>
  featuresOf({ role: f.role, generated: Boolean(f.generated), features: f.featureEdits })

const sameValue = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const sameEffective = (a, b) => FEATURE_KEYS.every((k) => sameValue(a[k], b[k]))

/**
 * İstek gövdesine eklenecek `features` (yoksa `undefined` = gönderilmez).
 *  - yeni tip: yalnız varsayılandan farklı anahtarlar; hiç fark yoksa gönderilmez
 *  - düzenleme: V'deki yer ya da etkin özellikler değiştiyse varsayılandan farklı anahtarlar
 *    (sunucu features nesnesinin TAMAMINI değiştirir); değişmediyse gönderilmez
 */
export function featuresForSubmit(f, { create, initialRole, initialFeatures }) {
  const eff = formFeatures(f)
  const overrides = featureOverrides(f.role, eff, { generated: Boolean(f.generated) })
  if (create) return Object.keys(overrides).length ? overrides : undefined
  if (f.role === initialRole && initialFeatures && sameEffective(eff, initialFeatures))
    return undefined
  return overrides
}

/** Belge tipi satırından form: alanlar + kayıtlı özellik değişiklikleri. */
const formOfType = (ty) => ({ ...typeToForm(ty), featureEdits: storedFeatures(ty.features) })

function Hint({ children, id }) {
  return (
    <p id={id} className="mt-0.5 text-[11px] text-ui-text-3">
      {children}
    </p>
  )
}

function ChangedMark({ show, t }) {
  if (!show) return null
  return (
    <span className="ml-1.5 rounded bg-ui-info-bg px-1 text-[10px] font-semibold text-ui-info">
      {t('dtf.changed')}
    </span>
  )
}

function FeatureCheck({ k, eff, defaults, onChange, t }) {
  const id = `dtf-${k}`
  return (
    <div>
      <div className="flex items-center">
        <label htmlFor={id} className="flex items-center gap-1.5 text-[13px] text-ui-text">
          <input
            id={id}
            type="checkbox"
            checked={k === 'wordTable' ? eff.wordTable === 'methods' : Boolean(eff[k])}
            onChange={(e) =>
              onChange(
                k,
                k === 'wordTable' ? (e.target.checked ? 'methods' : null) : e.target.checked,
              )
            }
            aria-describedby={`${id}-hint`}
            data-testid={id}
          />
          <span className="font-semibold">{t(`dtf.f.${k}`)}</span>
        </label>
        <ChangedMark show={Boolean(defaults) && !sameValue(eff[k], defaults[k])} t={t} />
      </div>
      <Hint id={`${id}-hint`}>{t(`dtf.f.${k}.hint`)}</Hint>
    </div>
  )
}

/** Listede tipin özellikleri: bayraklar + etkin davranış (featuresOf), sade sözcüklerle. */
const hasProfile = (ty) => Object.keys(ty.exportProfile || {}).length > 0

/** Türün davranışı, virgülle ayrılan düz yazı. Yalnız kapalı tür renkle işaretlenir. */
function TypeTraits({ ty, t }) {
  const f = featuresOf(ty)
  const traits = [
    f.complianceTracked && t('dtf.badge.complianceTracked'),
    f.acceptsIngestion && t('dtf.badge.acceptsIngestion'),
    f.wordTable === 'methods' && t('dtf.badge.wordTable'),
    f.tableView.preset !== 'document' &&
      t('dtf.badge.tableView', { preset: t(`matrix.preset.${f.tableView.preset}`) }),
    !f.listed && t('dtf.badge.unlisted'),
    ty.repeatable && t('chain.dt.flag.repeatable'),
    ty.optional && t('chain.dt.flag.optional'),
    hasProfile(ty) && t('chain.dt.wordSaved'),
  ].filter(Boolean)
  return (
    <div data-testid="type-badges">
      {!ty.isActive && (
        <>
          <span className="font-semibold text-ui-warn">{t('chain.dt.flag.inactive')}</span>
          {traits.length > 0 && ', '}
        </>
      )}
      {traits.map((x, i) => (
        <Fragment key={x}>
          {i > 0 && ', '}
          <span>{x}</span>
        </Fragment>
      ))}
      {ty.isActive && !traits.length && '—'}
    </div>
  )
}

function CheckGroup({ legend, options, value, onChange, labelOf }) {
  return (
    <fieldset>
      <legend className="mb-1 text-xs font-semibold text-ui-text-2">{legend}</legend>
      <div className="flex flex-wrap gap-x-3 gap-y-1">
        {options.map((o) => (
          <label key={o} className="flex items-center gap-1 text-[13px] text-ui-text">
            <input
              type="checkbox"
              checked={value.includes(o)}
              onChange={(e) =>
                onChange(e.target.checked ? [...value, o] : value.filter((x) => x !== o))
              }
            />
            {labelOf(o)}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function TypeForm({ initial, isNew, existingKeys, canUpload, onClose, onSubmit, t }) {
  const [f, setF] = useState(initial)
  const [touched, setTouched] = useState({}) // elle yazılan anahtar ve kısa kod addan yeniden üretilmez
  const [file, setFile] = useState(null)
  const [fileError, setFileError] = useState('')
  const [advanced, setAdvanced] = useState(false)
  const [asked, setAsked] = useState(false) // Kaydet'e basıldı: boş alan kendi yerinde söylenir
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)
  const unanswered = useRef('') // yanıtı gelmeyen kaydın anahtarı: tür açılmış olabilir
  const nameInput = useRef(null)
  const codeInput = useRef(null)
  const keyInput = useRef(null)
  const fileInput = useRef(null)
  const errorBox = useRef(null)
  useEffect(() => {
    if (FIELD_OF_CODE[error?.code]) keyInput.current?.focus()
    else if (error) errorBox.current?.scrollIntoView?.({ block: 'nearest' })
  }, [error])

  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))
  const eff = formFeatures(f)
  const defaults = featuresOf({ role: f.role, generated: Boolean(f.generated) })
  const anyChanged = SECTION_FEATURES.some((k) => !sameValue(eff[k], defaults[k]))
  const setFeature = (k, v) =>
    setF((x) => ({ ...x, featureEdits: { ...(x.featureEdits || {}), [k]: v } }))
  const rename = (name) => {
    setError(null)
    setF((x) => ({
      ...x,
      name,
      ...(isNew && !touched.key && { key: name.trim() && typeKeyFrom(name, existingKeys) }),
      ...(isNew && !touched.shortCode && { shortCode: suggestShortCode(name) }),
    }))
  }
  // V'deki yer değişince yalnız GERÇEK değişiklikler (eski yerin varsayılanından farklı olanlar)
  // korunur; kalanlar yeni yerin varsayılanlarına geçer (sunucudaki rol değişimi kuralıyla aynı).
  // Yeni türde içe aktarma kutusunu yalnız kullanıcı değiştirir.
  const setRole = (role) =>
    setF((x) => ({
      ...x,
      role,
      featureEdits: {
        ...featureOverrides(x.role, formFeatures(x), { generated: Boolean(x.generated) }),
        ...(isNew && { acceptsIngestion: formFeatures(x).acceptsIngestion }),
      },
    }))
  const pickFile = (e) => {
    const picked = e.target.files?.[0]
    e.target.value = ''
    if (!picked) return
    const word = /\.(docx|dotx)$/i.test(picked.name)
    setFile(word ? picked : null)
    setFileError(word ? '' : t('tpl.err.TEMPLATE_INVALID'))
  }

  const code = f.shortCode.trim()
  const nameError = asked && !f.name.trim() ? t('chain.dt.nameMissing') : ''
  const codeError =
    code && !SHORT_CODE_RE.test(code)
      ? t('spec.new.shortCode.invalid')
      : asked && !code
        ? t('creation.enterCode')
        : ''
  const keyError = FIELD_OF_CODE[error?.code]
    ? error.maybeSaved
      ? t('chain.dt.maybeSaved')
      : chainErrorText(error, t)
    : isNew && f.key && !TYPE_KEY_RE.test(f.key)
      ? t('chain.err.INVALID_KEY')
      : ''
  const errorText = (err) =>
    err?.code === 'INVALID_FEATURES' ? t('dtf.err.INVALID_FEATURES') : chainErrorText(err, t)

  const submit = async (e) => {
    e.preventDefault()
    if (sending.current) return
    setAsked(true)
    if (!f.name.trim()) return nameInput.current?.focus()
    if (!SHORT_CODE_RE.test(code)) return codeInput.current?.focus()
    // Yeni türde boş bırakılan anahtar addan üretilir, boş bırakılan sıra sona koyar.
    const draft = isNew
      ? {
          ...f,
          key: f.key.trim() || typeKeyFrom(f.name, existingKeys),
          sortIndex: f.sortIndex === '' ? initial.sortIndex : f.sortIndex,
        }
      : f
    if (isNew && !TYPE_KEY_RE.test(draft.key.trim())) {
      setAdvanced(true)
      return setError({ code: 'INVALID_KEY' })
    }
    sending.current = true
    setBusy(true)
    setError(null)
    const key = draft.key.trim()
    try {
      const body = buildTypeBody(draft, { create: isNew })
      const features = featuresForSubmit(draft, {
        create: isNew,
        initialRole: initial.role,
        initialFeatures: isNew ? null : formFeatures(initial),
      })
      if (features !== undefined) body.features = features
      await onSubmit(body, file)
    } catch (err) {
      if (FIELD_OF_CODE[err?.code]) setAdvanced(true)
      if (err?.code === 'DOCUMENT_TYPE_EXISTS' && unanswered.current === key)
        setError(Object.assign(err, { maybeSaved: true }))
      else setError(err)
      if (isNew && !err?.status) unanswered.current = key
    } finally {
      sending.current = false
      setBusy(false)
    }
  }
  const input =
    'ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2.5 text-[13px] text-ui-text'
  return (
    <Modal
      open
      onClose={busy ? () => {} : onClose}
      persistent
      dirty={f !== initial || Boolean(file)}
      title={
        isNew ? windowTitle(t('chain.dt.new')) : t('chain.dt.editTitle', { name: initial.name })
      }
      footer={
        <>
          <Button
            variant="primary"
            type="submit"
            form="dt-form"
            loading={busy}
            data-testid="dt-save"
          >
            {t('chain.cmp.save')}
          </Button>
          <Button onClick={onClose} disabled={busy}>
            {t('chain.cmp.cancel')}
          </Button>
        </>
      }
    >
      <form id="dt-form" onSubmit={submit} noValidate>
        <fieldset disabled={busy} className="min-w-0 space-y-3">
          {error && !FIELD_OF_CODE[error.code] && (
            <p
              ref={errorBox}
              role="alert"
              className="rounded-md bg-ui-err-bg px-3 py-2 text-[13px] font-medium text-ui-err"
            >
              {errorText(error)}
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
            <Field label={t('chain.dt.col.name')} error={nameError}>
              <Input
                ref={nameInput}
                required
                maxLength={200}
                value={f.name}
                onChange={(e) => rename(e.target.value)}
              />
            </Field>
            <Field
              label={t('chain.dt.col.shortCode')}
              help={t('chain.dt.shortCodeHint')}
              error={codeError}
            >
              <Input
                ref={codeInput}
                required
                maxLength={20}
                value={f.shortCode}
                onChange={(e) => {
                  setTouched({ ...touched, shortCode: true })
                  set('shortCode', e.target.value)
                }}
                className="font-mono"
              />
            </Field>
          </div>
          <Field label={t('chain.dt.col.description')} help={t('chain.dt.descriptionHint')}>
            <textarea
              rows={2}
              maxLength={2000}
              value={f.description}
              onChange={(e) => set('description', e.target.value)}
              className="ui-focus w-full rounded-md border border-ui-field bg-ui-surface px-2.5 py-1.5 text-[13px] text-ui-text"
            />
          </Field>
          {canUpload && (
            <div>
              <p className="mb-1 text-xs font-semibold text-ui-text-2">{t('chain.dt.template')}</p>
              <div className="flex flex-wrap items-center gap-2">
                <FileField
                  accept=".docx,.dotx"
                  ariaLabel={t('chain.dt.template')}
                  selectedFiles={file ? [file] : []}
                  onChange={pickFile}
                  inputRef={fileInput}
                  testId="dt-template"
                />
                {file && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setFile(null)
                      fileInput.current?.focus()
                    }}
                  >
                    {t('chain.dt.templateRemove')}
                  </Button>
                )}
              </div>
              {fileError && (
                <p role="alert" className="mt-1 text-xs font-medium text-ui-err">
                  {fileError}
                </p>
              )}
              <p className="mt-1 text-xs text-ui-text-3">{t('chain.dt.templateHint')}</p>
            </div>
          )}
          <FeatureCheck k="acceptsIngestion" eff={eff} onChange={setFeature} t={t} />
          <details
            open={advanced}
            onToggle={(e) => setAdvanced(e.currentTarget.open)}
            className="rounded-md border border-ui-line"
            data-testid="dt-advanced"
          >
            <summary className="ui-focus cursor-pointer rounded-md px-3 py-2 text-[13px] font-semibold text-ui-text">
              {t('chain.dt.advanced')}
            </summary>
            <div className="space-y-3 border-t border-ui-line p-3">
              <p className="text-xs text-ui-text-2">{t('chain.dt.advancedHint')}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  label={t('chain.dt.col.key')}
                  help={t('chain.dt.keyHint')}
                  error={keyError && <span data-testid="err-key">{keyError}</span>}
                >
                  <Input
                    ref={keyInput}
                    maxLength={48}
                    value={f.key}
                    disabled={!isNew}
                    onChange={(e) => {
                      setError(null)
                      setTouched({ ...touched, key: Boolean(e.target.value) })
                      set('key', e.target.value)
                    }}
                    className="font-mono"
                  />
                </Field>
                <Field label={t('dtf.place')} help={t('dtf.place.hint')}>
                  <Select value={f.role} onChange={(e) => setRole(e.target.value)}>
                    {DOC_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {t(`dtf.place.${r}`)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t('chain.dt.col.idPrefix')}>
                  <Input
                    maxLength={20}
                    value={f.idPrefix}
                    onChange={(e) => set('idPrefix', e.target.value)}
                    className="font-mono"
                  />
                </Field>
                <Field label={t('chain.dt.col.sortIndex')}>
                  <Input
                    type="number"
                    value={f.sortIndex}
                    onChange={(e) => set('sortIndex', e.target.value)}
                  />
                </Field>
              </div>
              <fieldset
                className="space-y-2 rounded-md border border-ui-line p-3"
                data-testid="dtf-contents"
              >
                <legend className="px-1 text-[13px] font-bold text-ui-text">
                  {t('dtf.contents')}
                </legend>
                <Hint>{t('dtf.contents.hint')}</Hint>
                <CheckGroup
                  legend={t('dtf.contents.kinds')}
                  options={NODE_KINDS}
                  value={f.nodeKinds}
                  onChange={(v) => set('nodeKinds', v)}
                  labelOf={(o) => t(`chain.nodekind.${o}`)}
                />
              </fieldset>
              <fieldset
                className="space-y-2.5 rounded-md border border-ui-line p-3"
                data-testid="dtf-behaviour"
              >
                <legend className="px-1 text-[13px] font-bold text-ui-text">
                  {t('dtf.behaviour')}
                </legend>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <Hint>{t('dtf.behaviour.hint')}</Hint>
                  {anyChanged && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        set('featureEdits', { acceptsIngestion: eff.acceptsIngestion })
                      }
                      data-testid="dtf-reset"
                    >
                      {t('dtf.reset')}
                    </Button>
                  )}
                </div>
                <div className="grid gap-2.5 md:grid-cols-2">
                  {['complianceTracked', 'wordTable', 'listed'].map((k) => (
                    <FeatureCheck
                      key={k}
                      k={k}
                      eff={eff}
                      defaults={defaults}
                      onChange={setFeature}
                      t={t}
                    />
                  ))}
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <div>
                    <div className="mb-1 flex items-center">
                      <label
                        htmlFor="dtf-tableView"
                        className="text-xs font-semibold text-ui-text-2"
                      >
                        {t('dtf.f.tableView')}
                      </label>
                      <ChangedMark show={!sameValue(eff.tableView, defaults.tableView)} t={t} />
                    </div>
                    <select
                      id="dtf-tableView"
                      value={eff.tableView.preset}
                      onChange={(e) =>
                        setFeature('tableView', { ...eff.tableView, preset: e.target.value })
                      }
                      aria-describedby="dtf-tableView-hint"
                      data-testid="dtf-tableView"
                      className={input}
                    >
                      {TABLE_PRESETS.map((p) => (
                        <option key={p} value={p}>
                          {t(`matrix.preset.${p}`)}
                        </option>
                      ))}
                    </select>
                    <Hint id="dtf-tableView-hint">{t('dtf.f.tableView.hint')}</Hint>
                  </div>
                  <div>
                    <label
                      htmlFor="dtf-tableScope"
                      className="mb-1 block text-xs font-semibold text-ui-text-2"
                    >
                      {t('dtf.f.tableScope')}
                    </label>
                    <select
                      id="dtf-tableScope"
                      value={eff.tableView.scope}
                      onChange={(e) =>
                        setFeature('tableView', { ...eff.tableView, scope: e.target.value })
                      }
                      data-testid="dtf-tableScope"
                      className={input}
                    >
                      {TABLE_SCOPES.map((s) => (
                        <option key={s} value={s}>
                          {t(`dtf.scope.${s}`)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </fieldset>
              <fieldset>
                <legend className="mb-1 text-xs font-semibold text-ui-text-2">
                  {t('dtf.flags')}
                </legend>
                <div className="flex flex-wrap gap-4">
                  {['repeatable', 'optional', 'isActive'].map((k) => (
                    <label key={k} className="flex items-center gap-1.5 text-[13px] text-ui-text">
                      <input
                        type="checkbox"
                        checked={Boolean(f[k])}
                        onChange={(e) => set(k, e.target.checked)}
                      />
                      {t(`chain.dt.flag.${k}`)}
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>
          </details>
        </fieldset>
      </form>
    </Modal>
  )
}

/**
 * Yeni tür listenin sonuna eklenir. Sunucu verilmeyen sırayı 0 sayar, içe aktarma da sıradaki ilk uygun
 * türü seçer: tür başa geçseydi müşteri türünün yerini alırdı. Alt sınır, profil türlerinin (10, 20, …)
 * sonradan eklendiği projede de sırayı korur.
 */
function lastOrder(types) {
  return Math.max(990, ...(types || []).map((ty) => Number(ty.sortIndex) || 0)) + 10
}

/** Kaydedilen türün nerede seçilebileceğini söyler. Tekrarlanamayan eski tür kullanılmış olabilir. */
function savedNotice(type, isNew) {
  const usable =
    type.isActive && !type.generated && isListedType(type) && (isNew || type.repeatable)
  if (!usable) return 'chain.dt.saved'
  return newImportTargets([type]).types.length ? 'chain.dt.savedUseImport' : 'chain.dt.savedUse'
}

export default function DocumentTypesPage({ embedded = false }) {
  const SectionHeading = embedded ? 'h3' : 'h2'
  const { t } = useLang()
  const { can, isProjectLead } = useAuth()
  const { activeProjectId: projectId } = useProject()
  const canManage = can('manage_documents')
  const [allTypes, setAllTypes] = useState(null)
  const [profile, setProfile] = useState('')
  const [catalog, setCatalog] = useState([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [form, setForm] = useState(null) // { isNew, initial, type }
  const [del, setDel] = useState(null)
  const [tplType, setTplType] = useState(null)
  const [delError, setDelError] = useState('')
  const [applyPick, setApplyPick] = useState('')
  const [applyBusy, setApplyBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const r = await chain.listDocumentTypes(projectId)
      setAllTypes(r?.types || [])
      setProfile(r?.profile || '')
    } catch (e) {
      setAllTypes([])
      setError(chainErrorText(e, t))
    }
  }, [projectId, t])
  useEffect(() => {
    load()
  }, [load])
  useEffect(() => {
    chain
      .listDocumentProfiles()
      .then((c) => setCatalog(Array.isArray(c) ? c : c?.data || []))
      .catch(() => {})
  }, [])

  // Belgeye özel tipler (şablonsuz belgenin kendi tipi) bir uygulama ayrıntısıdır: listede yok.
  const types = allTypes && allTypes.filter((ty) => !isDedicatedType(ty))
  const active = catalog.find((p) => p.key === profile)
  const picked = catalog.find((p) => p.key === applyPick)

  const submit = async (body, file) => {
    const { isNew, type } = form
    const saved = isNew
      ? await chain.createDocumentType(projectId, body)
      : await chain.updateDocumentType(projectId, type.key, body)
    // Tür artık var. Şablon yüklenemezse tür kalır, şablon türün satırından yüklenir.
    const templateFailed =
      file &&
      (await uploadTemplate(projectId, body.key, file, { clearanceLevel: '1' }).then(
        () => false,
        () => true,
      ))
    setForm(null)
    setNotice('')
    setError(templateFailed ? t('chain.dt.templateFailed') : '')
    if (!templateFailed) {
      const key = savedNotice({ ...type, ...body, ...saved }, isNew)
      emitNotice(key, 'success', undefined, { check: true })
    }
    await load()
  }

  const doDelete = async () => {
    setDelError('')
    try {
      await chain.deleteDocumentType(projectId, del.key)
      setDel(null)
      await load()
    } catch (e) {
      setDelError(chainErrorText(e, t))
    }
  }

  const doApply = async () => {
    if (!isProjectLead || !picked || applyBusy) return
    setApplyBusy(true)
    setError('')
    try {
      const r = await chain.applyProfile(projectId, applyPick)
      setApplyPick('')
      setNotice(
        t('chain.dt.applied', {
          types: r?.added?.types?.length ?? 0,
          attrs: r?.added?.attributes?.length ?? 0,
        }),
      )
      await load()
    } catch (e) {
      setError(chainErrorText(e, t))
    } finally {
      setApplyBusy(false)
    }
  }

  return (
    <div className="space-y-3" data-testid="document-types-page">
      <ErrorBanner onDismiss={() => setError('')} className="">
        {error}
      </ErrorBanner>
      <ListCard
        id="document-types-h"
        as={embedded ? 'h2' : 'h1'}
        title={t('chain.dt.title')}
        help={t('chain.dt.sub')}
        count={types?.length || null}
        tools={
          canManage && (
            <Button
              variant="soft"
              onClick={() =>
                setForm({
                  isNew: true,
                  initial: {
                    ...emptyTypeForm(),
                    sortIndex: lastOrder(allTypes),
                    featureEdits: { acceptsIngestion: true },
                  },
                })
              }
              data-testid="new-type"
            >
              {t('chain.dt.new')}
            </Button>
          )
        }
      >
        {types === null ? (
          <SkeletonRows label={t('chain.loading')} />
        ) : types.length === 0 ? (
          <EmptyState
            icon={<IconDoc size={32} />}
            title={t('chain.dt.empty')}
            hint={t('chain.dt.emptyHint')}
          />
        ) : (
          <div className="relative overflow-x-auto">
            <table className={`min-w-[900px] ${TABLE}`} aria-label={t('chain.dt.title')}>
              <thead className="border-b border-ui-line text-xs">
                <tr className="h-9">
                  {[
                    ['chain.dt.col.name', 'w-[32%]'],
                    ['chain.dt.col.shortCode'],
                    ['dtf.place'],
                    ['dtf.contents', 'w-[18%]'],
                    ['chain.dt.col.flags', 'w-[26%]'],
                  ].map(([key, width = '']) => (
                    <th key={key} scope="col" className={`${TH} ${width}`}>
                      {t(key)}
                    </th>
                  ))}
                  <td />
                </tr>
              </thead>
              <tbody className="divide-y divide-ui-line">
                {types.map((ty) => {
                  const label = `${ty.name} (${ty.key})`
                  return (
                    <tr
                      key={ty.key}
                      data-testid="type-row"
                      data-key={ty.key}
                      className={ty.isActive ? '' : 'opacity-60'}
                      {...actionTarget}
                    >
                      <td className={TD}>
                        <span className="font-semibold text-ui-text" title={ty.key}>
                          {ty.name}
                        </span>
                        {ty.description && <p className="text-xs">{ty.description}</p>}
                      </td>
                      <td className={`whitespace-nowrap ${TD}`}>
                        <span className="font-mono">{ty.shortCode}</span>
                      </td>
                      <td className={`whitespace-nowrap ${TD}`}>{t(`chain.role.${ty.role}`)}</td>
                      <td className={TD}>
                        {(ty.nodeKinds || []).map((x) => t(`chain.nodekind.${x}`)).join(', ') ||
                          '—'}
                      </td>
                      <td className={TD}>
                        <TypeTraits ty={ty} t={t} />
                      </td>
                      <td className={`whitespace-nowrap text-right ${TD_TOOL}`}>
                        {canManage && (
                          <span className="inline-flex items-center gap-1">
                            <Button
                              variant="ghost"
                              onClick={() =>
                                setForm({ isNew: false, initial: formOfType(ty), type: ty })
                              }
                              data-testid="edit-type"
                              aria-label={`${t('chain.cmp.edit')} · ${label}`}
                            >
                              {t('chain.cmp.edit')}
                            </Button>
                            <ContextActions
                              label={label}
                              header={ty.name}
                              testId="type-actions"
                              className="-mr-[9px]"
                              items={[
                                !ty.generated && {
                                  key: 'template',
                                  label: t('tpl.modal.tab.template'),
                                  onSelect: () => setTplType({ type: ty, tab: 'template' }),
                                },
                                !ty.generated && {
                                  key: 'profile',
                                  label: t('tpl.modal.tab.profile'),
                                  description: t(
                                    hasProfile(ty) ? 'chain.dt.wordSaved' : 'chain.dt.wordDefault',
                                  ),
                                  onSelect: () => setTplType({ type: ty, tab: 'profile' }),
                                },
                                {
                                  key: 'delete',
                                  label: t('chain.dt.delete'),
                                  danger: true,
                                  separatorBefore: !ty.generated,
                                  onSelect: () => {
                                    setDel(ty)
                                    setDelError('')
                                  },
                                },
                              ]}
                            />
                          </span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </ListCard>

      <div className={canManage && types !== null ? FORM_GRID : undefined}>
        <FormCard
          id="profile-h"
          as={SectionHeading}
          title={t('chain.dt.profile')}
          help={[t('chain.dt.profileScope'), active?.description].filter(Boolean).join(' ')}
          action={
            <span data-testid="active-profile" className="text-[13px] font-semibold text-ui-text">
              {active?.name ||
                profile ||
                (types === null ? t('chain.loading') : t('chain.dt.noProfile'))}
            </span>
          }
        >
          {isProjectLead && catalog.length > 0 && (
            <>
              <div className="flex flex-wrap items-end gap-3">
                <Field label={t('chain.dt.applyProfile')} className="min-w-0 flex-1 basis-40">
                  <Select
                    value={applyPick}
                    disabled={applyBusy}
                    onChange={(e) => {
                      setNotice('')
                      setApplyPick(e.target.value)
                    }}
                    aria-describedby={picked && !applyBusy ? 'apply-pending' : undefined}
                    data-testid="apply-select"
                  >
                    <option value="">{t('chain.dt.applyPick')}</option>
                    {catalog.map((p) => (
                      <option key={p.key} value={p.key}>
                        {p.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Button
                  variant="soft"
                  disabled={!picked || applyBusy}
                  loading={applyBusy}
                  onClick={doApply}
                  data-testid="apply-btn"
                >
                  {t('chain.dt.apply')}
                </Button>
              </div>
              <div className="space-y-1 text-[13px] text-ui-text-2">
                {picked && !applyBusy ? (
                  <p id="apply-pending" role="status" className="text-ui-warn">
                    {t('chain.dt.notApplied', { name: picked.name })}
                  </p>
                ) : profile && types?.length === 0 && !error && !notice && !applyBusy ? (
                  <p role="status" className="text-ui-warn">
                    {t('chain.dt.noProfileTypes')}
                  </p>
                ) : null}
                {notice && (
                  <p role="status" data-testid="apply-notice" className="text-ui-ok">
                    {notice}
                  </p>
                )}
                <p>{t('chain.dt.applyExplain')}</p>
                {picked && (
                  <p data-testid="apply-preview">
                    {picked.documentTypes?.map((x) => x.name).join(' → ')}
                  </p>
                )}
              </div>
            </>
          )}
        </FormCard>
        {canManage && types !== null && (
          <FormCard id="word-setup-title" as={SectionHeading} title={t('chain.dt.wordSetup')}>
            <div className="space-y-2 text-[13px] text-ui-text-2">
              <p>{t('tpl.modal.templateGuide')}</p>
              <p>{t('tpl.modal.profileGuide')}</p>
              <p>{t('chain.dt.wordAuto')}</p>
            </div>
          </FormCard>
        )}
      </div>

      {form && (
        <TypeForm
          initial={form.initial}
          isNew={form.isNew}
          existingKeys={(allTypes || []).map((ty) => ty.key)}
          canUpload={form.isNew && Boolean(isProjectLead)}
          onClose={() => setForm(null)}
          onSubmit={submit}
          t={t}
        />
      )}
      {tplType && canManage && (
        <TypeTemplateModal
          open
          onClose={() => setTplType(null)}
          projectId={projectId}
          type={tplType.type}
          initialTab={tplType.tab}
          onProfileSaved={load}
          canManage={canManage}
          isProjectLead={Boolean(isProjectLead)}
        />
      )}
      <Modal
        open={Boolean(del)}
        onClose={() => setDel(null)}
        title={t('chain.dt.deleteTitle')}
        footer={
          <>
            <Button variant="danger" onClick={doDelete} data-testid="confirm-delete">
              {t('chain.dt.delete')}
            </Button>
            <Button onClick={() => setDel(null)}>{t('chain.cmp.cancel')}</Button>
          </>
        }
      >
        <p className="text-[13px] text-ui-text">
          {t('chain.dt.deleteBody', { name: del?.name || '' })}
        </p>
        {delError && (
          <p
            role="alert"
            data-testid="delete-error"
            className="mt-2 text-[13px] font-medium text-ui-err"
          >
            {delError}
          </p>
        )}
      </Modal>
    </div>
  )
}
