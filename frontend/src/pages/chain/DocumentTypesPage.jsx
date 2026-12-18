// ============================================================================
//  DocumentTypesPage.jsx — Belge tipleri ve proje profili (sayfa anahtarı: document-types).
//  Proje belge tiplerini listeler / düzenler (manage_documents), etkin profili gösterir ve
//  proje yürütücüsüne "profil uygula" sunar (yalnız eksik tip ve öznitelikleri ekler). 06 §1.
//
//  V6 (S13): tip farkları sade sözcüklerle düzenlenir — "V'deki yeri" (rol), "İçerebileceği
//  maddeler" (madde türleri / gereksinim / test tipleri) ve belgenin davranışı ("Uyum izlenir",
//  "Kaynak belge içe alınır", "Tablo görünümü: <hazır görünüm>", "Word çıktısında yöntem
//  tablosu", "Listelerde ve seçicilerde görünür"). Değerler DocumentType.features'tır
//  (utils/docTypeFeatures.js): gövdeye yalnız V'deki yerin varsayılanından FARKLI anahtarlar
//  yazılır; hiçbir şey değişmediyse PATCH features taşımaz.
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useProject } from '../../context/ProjectContext.jsx'
import { Badge, Button, EmptyState } from '../../components/ui/index.js'
import Modal from '../../components/common/Modal.jsx'
import TypeTemplateModal from '../../components/templates/TypeTemplateModal.jsx'
import * as chain from '../../services/chainService.js'
import { ChainPageHeader, ErrorBanner } from '../../components/chain/ChainUi.jsx'
import {
  DOC_ROLES,
  NODE_KINDS,
  TYPE_KEY_RE,
  buildTypeBody,
  chainErrorText,
  emptyTypeForm,
  typeToForm,
} from '../../components/chain/chainUtils.js'
import {
  FEATURE_KEYS,
  TABLE_PRESETS,
  TABLE_SCOPES,
  featureOverrides,
  featuresOf,
  isDedicatedType,
  storedFeatures,
} from '../../utils/docTypeFeatures.js'

const FIELD_OF_CODE = { INVALID_KEY: 'key', DOCUMENT_TYPE_EXISTS: 'key' }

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
        <ChangedMark show={!sameValue(eff[k], defaults[k])} t={t} />
      </div>
      <Hint id={`${id}-hint`}>{t(`dtf.f.${k}.hint`)}</Hint>
    </div>
  )
}

/** Listede tipin özellikleri: bayraklar + etkin davranış (featuresOf), sade sözcüklerle. */
function TypeBadges({ ty, t }) {
  const f = featuresOf(ty)
  return (
    <div className="flex flex-wrap gap-1" data-testid="type-badges">
      {f.complianceTracked && <Badge tone="ok">{t('dtf.badge.complianceTracked')}</Badge>}
      {f.acceptsIngestion && <Badge tone="info">{t('dtf.badge.acceptsIngestion')}</Badge>}
      {f.wordTable === 'methods' && <Badge tone="neutral">{t('dtf.badge.wordTable')}</Badge>}
      {f.tableView.preset !== 'document' && (
        <Badge tone="neutral">
          {t('dtf.badge.tableView', { preset: t(`matrix.preset.${f.tableView.preset}`) })}
        </Badge>
      )}
      {!f.listed && <Badge tone="violet">{t('dtf.badge.unlisted')}</Badge>}
      {ty.repeatable && <Badge tone="info">{t('chain.dt.flag.repeatable')}</Badge>}
      {ty.optional && <Badge tone="neutral">{t('chain.dt.flag.optional')}</Badge>}
      {!ty.isActive && <Badge tone="warn">{t('chain.dt.flag.inactive')}</Badge>}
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

function TypeForm({ open, initial, isNew, onClose, onSubmit, t }) {
  const [f, setF] = useState(initial)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    setF(initial)
    setError(null)
  }, [initial, open])
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))
  const eff = formFeatures(f)
  const defaults = featuresOf({ role: f.role, generated: Boolean(f.generated) })
  const anyChanged = FEATURE_KEYS.some((k) => !sameValue(eff[k], defaults[k]))
  const setFeature = (k, v) =>
    setF((x) => ({ ...x, featureEdits: { ...(x.featureEdits || {}), [k]: v } }))
  // V'deki yer değişince yalnız GERÇEK değişiklikler (eski yerin varsayılanından farklı olanlar)
  // korunur; kalanlar yeni yerin varsayılanlarına geçer (sunucudaki rol değişimi kuralıyla aynı).
  const setRole = (role) =>
    setF((x) => ({
      ...x,
      role,
      featureEdits: featureOverrides(x.role, formFeatures(x), { generated: Boolean(x.generated) }),
    }))
  const keyError = error && FIELD_OF_CODE[error.code] ? chainErrorText(error, t) : ''
  const clientKeyError =
    isNew && f.key && !TYPE_KEY_RE.test(f.key) ? t('chain.err.INVALID_KEY') : ''
  const errorText = (err) =>
    err?.code === 'INVALID_FEATURES' ? t('dtf.err.INVALID_FEATURES') : chainErrorText(err, t)

  const submit = async (e) => {
    e.preventDefault()
    if (isNew && !TYPE_KEY_RE.test(f.key.trim())) return setError({ code: 'INVALID_KEY' })
    setBusy(true)
    setError(null)
    try {
      const body = buildTypeBody(f, { create: isNew })
      const features = featuresForSubmit(f, {
        create: isNew,
        initialRole: initial.role,
        initialFeatures: isNew ? null : formFeatures(initial),
      })
      if (features !== undefined) body.features = features
      await onSubmit(body)
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }
  const input =
    'ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2.5 text-[13px] text-ui-text'
  return (
    <Modal
      open={open}
      onClose={onClose}
      persistent
      maxWidth="max-w-3xl"
      title={isNew ? t('chain.dt.new') : t('chain.dt.editTitle', { name: initial.name })}
      footer={
        <>
          <Button onClick={onClose}>{t('chain.cmp.cancel')}</Button>
          <Button
            variant="primary"
            type="submit"
            form="dt-form"
            loading={busy}
            data-testid="dt-save"
          >
            {t('chain.cmp.save')}
          </Button>
        </>
      }
    >
      <form id="dt-form" onSubmit={submit} className="space-y-3">
        {error && !FIELD_OF_CODE[error.code] && (
          <p
            role="alert"
            className="rounded-md bg-ui-err-bg px-3 py-2 text-[13px] font-medium text-ui-err"
          >
            {errorText(error)}
          </p>
        )}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="md:col-span-1">
            <label htmlFor="dt-key" className="mb-1 block text-xs font-semibold text-ui-text-2">
              {t('chain.dt.col.key')}
            </label>
            <input
              id="dt-key"
              value={f.key}
              disabled={!isNew}
              onChange={(e) => set('key', e.target.value)}
              aria-invalid={Boolean(keyError || clientKeyError) || undefined}
              className={`${input} font-mono`}
            />
            {(keyError || clientKeyError) && (
              <p
                role="alert"
                data-testid="err-key"
                className="mt-1 text-xs font-medium text-ui-err"
              >
                {keyError || clientKeyError}
              </p>
            )}
            {isNew && <p className="mt-1 text-[11px] text-ui-text-3">{t('chain.dt.keyHint')}</p>}
          </div>
          <div className="md:col-span-2">
            <label htmlFor="dt-name" className="mb-1 block text-xs font-semibold text-ui-text-2">
              {t('chain.dt.col.name')}
            </label>
            <input
              id="dt-name"
              required
              value={f.name}
              onChange={(e) => set('name', e.target.value)}
              className={input}
            />
          </div>
          <div>
            <label htmlFor="dt-sc" className="mb-1 block text-xs font-semibold text-ui-text-2">
              {t('chain.dt.col.shortCode')}
            </label>
            <input
              id="dt-sc"
              required
              value={f.shortCode}
              onChange={(e) => set('shortCode', e.target.value)}
              className={`${input} font-mono`}
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="md:col-span-2">
            <label htmlFor="dt-role" className="mb-1 block text-xs font-semibold text-ui-text-2">
              {t('dtf.place')}
            </label>
            <select
              id="dt-role"
              value={f.role}
              onChange={(e) => setRole(e.target.value)}
              aria-describedby="dt-role-hint"
              className={input}
            >
              {DOC_ROLES.map((r) => (
                <option key={r} value={r}>
                  {t(`dtf.place.${r}`)}
                </option>
              ))}
            </select>
            <Hint id="dt-role-hint">{t('dtf.place.hint')}</Hint>
          </div>
          <div>
            <label htmlFor="dt-prefix" className="mb-1 block text-xs font-semibold text-ui-text-2">
              {t('chain.dt.col.idPrefix')}
            </label>
            <input
              id="dt-prefix"
              value={f.idPrefix}
              onChange={(e) => set('idPrefix', e.target.value)}
              className={`${input} font-mono`}
            />
          </div>
          <div>
            <label htmlFor="dt-sort" className="mb-1 block text-xs font-semibold text-ui-text-2">
              {t('chain.dt.col.sortIndex')}
            </label>
            <input
              id="dt-sort"
              type="number"
              value={f.sortIndex}
              onChange={(e) => set('sortIndex', e.target.value)}
              className={input}
            />
          </div>
        </div>
        <div>
          <label htmlFor="dt-desc" className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('chain.dt.col.description')}
          </label>
          <textarea
            id="dt-desc"
            rows={2}
            value={f.description}
            onChange={(e) => set('description', e.target.value)}
            className="ui-focus w-full rounded-md border border-ui-field bg-ui-surface px-2.5 py-1.5 text-[13px] text-ui-text"
          />
        </div>
        <fieldset
          className="space-y-2 rounded-md border border-ui-line p-3"
          data-testid="dtf-contents"
        >
          <legend className="px-1 text-[13px] font-bold text-ui-text">{t('dtf.contents')}</legend>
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
          <legend className="px-1 text-[13px] font-bold text-ui-text">{t('dtf.behaviour')}</legend>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <Hint>{t('dtf.behaviour.hint')}</Hint>
            {anyChanged && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => set('featureEdits', {})}
                data-testid="dtf-reset"
              >
                {t('dtf.reset')}
              </Button>
            )}
          </div>
          <div className="grid gap-2.5 md:grid-cols-2">
            {['complianceTracked', 'acceptsIngestion', 'wordTable', 'listed'].map((k) => (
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
                <label htmlFor="dtf-tableView" className="text-xs font-semibold text-ui-text-2">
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
          <legend className="mb-1 text-xs font-semibold text-ui-text-2">{t('dtf.flags')}</legend>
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
      </form>
    </Modal>
  )
}

export default function DocumentTypesPage() {
  const { t } = useLang()
  const { can, isProjectLead } = useAuth()
  const { activeProjectId: projectId } = useProject()
  const canManage = can('manage_documents')
  const [types, setTypes] = useState(null)
  const [profile, setProfile] = useState('')
  const [catalog, setCatalog] = useState([])
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [form, setForm] = useState(null) // { isNew, initial }
  const [del, setDel] = useState(null)
  const [tplType, setTplType] = useState(null)
  const [delError, setDelError] = useState('')
  const [applyPick, setApplyPick] = useState('')
  const [applyBusy, setApplyBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const r = await chain.listDocumentTypes(projectId)
      // Belgeye özel tipler (şablonsuz belgenin kendi tipi) bir uygulama ayrıntısıdır: listede yok.
      setTypes((r?.types || []).filter((ty) => !isDedicatedType(ty)))
      setProfile(r?.profile || '')
    } catch (e) {
      setTypes([])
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

  const active = catalog.find((p) => p.key === profile)
  const picked = catalog.find((p) => p.key === applyPick)

  const submit = async (body) => {
    if (form.isNew) await chain.createDocumentType(projectId, body)
    else await chain.updateDocumentType(projectId, form.initial.key, body)
    setForm(null)
    setNotice('')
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
    setApplyBusy(true)
    setError('')
    try {
      const r = await chain.applyProfile(projectId, applyPick)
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
    <div className="flex min-h-0 flex-1 flex-col overflow-auto" data-testid="document-types-page">
      <ChainPageHeader
        title={t('chain.dt.title')}
        sub={t('chain.dt.sub')}
        actions={
          canManage && (
            <Button
              variant="primary"
              size="sm"
              onClick={() =>
                setForm({ isNew: true, initial: { ...emptyTypeForm(), featureEdits: {} } })
              }
              data-testid="new-type"
            >
              {t('chain.dt.new')}
            </Button>
          )
        }
      />
      <ErrorBanner onDismiss={() => setError('')}>{error}</ErrorBanner>
      {notice && (
        <p
          role="status"
          data-testid="apply-notice"
          className="mx-4 mb-2 rounded-md bg-ui-ok-bg px-3 py-2 text-[13px] font-semibold text-ui-ok"
        >
          {notice}
        </p>
      )}

      <section
        className="mx-4 mb-3 rounded-lg border border-ui-line bg-ui-surface p-3"
        aria-labelledby="profile-h"
      >
        <h2 id="profile-h" className="text-[13px] font-bold text-ui-text">
          {t('chain.dt.profile')}:{' '}
          <span data-testid="active-profile">{active?.name || profile || '—'}</span>
        </h2>
        {active?.description && (
          <p className="mt-0.5 text-[13px] text-ui-text-2">{active.description}</p>
        )}
        {isProjectLead && catalog.length > 0 && (
          <div className="mt-3 border-t border-ui-line pt-3">
            <div className="flex flex-wrap items-end gap-2">
              <div>
                <label
                  htmlFor="apply-pick"
                  className="mb-1 block text-xs font-semibold text-ui-text-2"
                >
                  {t('chain.dt.applyProfile')}
                </label>
                <select
                  id="apply-pick"
                  value={applyPick}
                  onChange={(e) => setApplyPick(e.target.value)}
                  data-testid="apply-select"
                  className="ui-focus h-8 min-w-[220px] rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] text-ui-text"
                >
                  <option value="">{t('chain.dt.applyPick')}</option>
                  {catalog.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <Button
                disabled={!applyPick}
                loading={applyBusy}
                onClick={doApply}
                data-testid="apply-btn"
              >
                {t('chain.dt.apply')}
              </Button>
            </div>
            <p className="mt-1.5 text-[12px] text-ui-text-3">{t('chain.dt.applyExplain')}</p>
            {picked && (
              <p className="mt-1 text-[12px] text-ui-text-2" data-testid="apply-preview">
                {picked.documentTypes?.map((x) => x.name).join(' → ')}
              </p>
            )}
          </div>
        )}
      </section>

      <section className="mx-4 mb-4 overflow-x-auto rounded-lg border border-ui-line bg-ui-surface">
        {types === null ? (
          <p className="p-3 text-[13px] text-ui-text-3">{t('chain.loading')}</p>
        ) : types.length === 0 ? (
          <EmptyState title={t('chain.dt.empty')} hint={t('chain.dt.emptyHint')} />
        ) : (
          <table
            className="w-full min-w-[900px] border-collapse text-left text-[13px]"
            aria-label={t('chain.dt.title')}
          >
            <thead className="bg-ui-surface-2 text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
              <tr>
                <th scope="col" className="px-3 py-1.5">
                  {t('chain.dt.col.name')}
                </th>
                <th scope="col" className="px-2 py-1.5">
                  {t('chain.dt.col.shortCode')}
                </th>
                <th scope="col" className="px-2 py-1.5">
                  {t('dtf.place')}
                </th>
                <th scope="col" className="px-2 py-1.5">
                  {t('dtf.contents')}
                </th>
                <th scope="col" className="px-2 py-1.5">
                  {t('chain.dt.col.flags')}
                </th>
                <th scope="col" className="px-2 py-1.5" />
              </tr>
            </thead>
            <tbody>
              {types.map((ty) => (
                <tr
                  key={ty.key}
                  data-testid="type-row"
                  data-key={ty.key}
                  className={`border-t border-ui-line ${ty.isActive ? '' : 'opacity-60'}`}
                >
                  <td className="px-3 py-1.5">
                    <span className="font-semibold text-ui-text">{ty.name}</span>
                    <span className="ml-2 font-mono text-[11px] text-ui-text-3">{ty.key}</span>
                    {ty.description && (
                      <p className="text-[12px] text-ui-text-3">{ty.description}</p>
                    )}
                  </td>
                  <td className="px-2 py-1.5 font-mono font-semibold text-ui-text-2">
                    {ty.shortCode}
                  </td>
                  <td className="px-2 py-1.5 text-ui-text-2">{t(`chain.role.${ty.role}`)}</td>
                  <td className="px-2 py-1.5 text-[12px] text-ui-text-2">
                    {(ty.nodeKinds || []).map((x) => t(`chain.nodekind.${x}`)).join(', ') || '—'}
                  </td>
                  <td className="px-2 py-1.5">
                    <TypeBadges ty={ty} t={t} />
                  </td>
                  <td className="px-2 py-1.5 text-right">
                    {canManage && (
                      <span className="inline-flex gap-1">
                        {!ty.generated && (
                          <Button
                            size="sm"
                            onClick={() => setTplType(ty)}
                            data-testid="type-template"
                          >
                            {t('tpl.row.button')}
                          </Button>
                        )}
                        <Button
                          size="sm"
                          onClick={() => setForm({ isNew: false, initial: formOfType(ty) })}
                          data-testid="edit-type"
                        >
                          {t('chain.cmp.edit')}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setDel(ty)
                            setDelError('')
                          }}
                          data-testid="delete-type"
                        >
                          {t('chain.dt.delete')}
                        </Button>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {form && (
        <TypeForm
          open
          initial={form.initial}
          isNew={form.isNew}
          onClose={() => setForm(null)}
          onSubmit={submit}
          t={t}
        />
      )}
      {tplType && (
        <TypeTemplateModal
          open
          onClose={() => setTplType(null)}
          projectId={projectId}
          type={tplType}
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
