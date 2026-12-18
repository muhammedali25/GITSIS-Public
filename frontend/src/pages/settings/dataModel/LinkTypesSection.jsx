// ============================================================================
//  LinkTypesSection.jsx — "Bağ tipleri" tablosu + ekle/düzenle penceresi (10 §3.2).
//  Ağacı tanımlayan ve doğrulama sayılan bağ tipleri sabittir (değişmez, pasifleştirilemez). Yeni bağ tipi
//  kategorisi hierarchy | allocation | reference | conflict olabilir. Kullanımdaki bağ tipi silinemez:
//  sayılarla açıklanır ve pasifleştirme sunulur.
// ============================================================================
import { useEffect, useState } from 'react'
import Modal from '../../../components/common/Modal.jsx'
import ReasonModal from '../../../components/common/ReasonModal.jsx'
import { useLang } from '../../../context/LanguageContext.jsx'
import { Badge, Button, Field, Input, Select } from '../../../components/ui/index.js'
import * as svc from '../../../services/dataModelService.js'
import { CUSTOM_LINK_CATEGORIES, LINK_PERMISSION_KEYS } from '../../../utils/dataModel.js'
import { KEY_RE, SectionCard, TD, TH, errText, slugKey, usageSentence } from './dmShared.jsx'
import { linkColors } from './ModelDiagram.jsx'

function emptyForm(model) {
  const ranks = model.linkTypes.map((x) => x.rank || 0)
  return {
    key: '',
    keyTouched: false,
    forwardNameTr: '',
    forwardNameEn: '',
    backwardNameTr: '',
    backwardNameEn: '',
    category: 'reference',
    suspectOnSourceChange: false,
    suspectOnTargetChange: true,
    permissionKey: 'link_satisfies',
    rank: String(Math.max(0, ...ranks) + 10),
    description: '',
    isActive: true,
  }
}

function LinkTypeDialog({ open, onClose, initial, model, onSubmit }) {
  const { t } = useLang()
  const isNew = !initial?.key
  const builtin = Boolean(initial?.isSystem)
  const [f, setF] = useState(() => initial || emptyForm(model))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    setF(
      initial?.key
        ? { ...initial, rank: String(initial.rank ?? 0), keyTouched: true }
        : emptyForm(model),
    )
    setError('')
    setBusy(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initial])
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const chk = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.checked }))
  const keyErr = isNew && f.key && !KEY_RE.test(f.key) ? t('dm.item.keyInvalid') : null
  const ready =
    f.forwardNameTr.trim() &&
    f.forwardNameEn.trim() &&
    f.backwardNameTr.trim() &&
    f.backwardNameEn.trim() &&
    (!isNew || (f.key && KEY_RE.test(f.key)))

  const submit = async (e) => {
    e.preventDefault()
    if (!ready) return
    setBusy(true)
    setError('')
    try {
      await onSubmit(f, isNew)
    } catch (err) {
      setError(errText(err, t))
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={busy ? () => {} : onClose}
      persistent
      title={isNew ? t('dm.link.new') : t('dm.link.edit')}
      subtitle={isNew ? null : f.key}
      maxWidth="max-w-2xl"
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            {t('form.cancel')}
          </Button>
          <Button
            variant="primary"
            loading={busy}
            disabled={!ready}
            onClick={submit}
            data-testid="link-save"
          >
            {t('dm.save')}
          </Button>
        </>
      }
    >
      <form
        onSubmit={submit}
        className="grid grid-cols-6 gap-x-3 gap-y-2.5"
        data-testid="linktype-form"
      >
        {error && (
          <p
            role="alert"
            className="col-span-6 rounded-md bg-ui-err-bg px-3 py-2 text-[13px] font-medium text-ui-err"
          >
            {error}
          </p>
        )}
        <p className="col-span-6 text-xs text-ui-text-3">{t('dm.link.namesHelp')}</p>
        <Field label={t('dm.link.forwardTr')} className="col-span-3">
          <Input
            value={f.forwardNameTr}
            onChange={set('forwardNameTr')}
            maxLength={80}
            data-testid="link-forwardTr"
          />
        </Field>
        <Field label={t('dm.link.forwardEn')} className="col-span-3">
          <Input
            value={f.forwardNameEn}
            onChange={(e) => {
              const v = e.target.value
              setF((x) => ({
                ...x,
                forwardNameEn: v,
                ...(isNew && !x.keyTouched ? { key: slugKey(v.split(' ')[0]) } : {}),
              }))
            }}
            maxLength={80}
            data-testid="link-forwardEn"
          />
        </Field>
        <Field label={t('dm.link.backwardTr')} className="col-span-3">
          <Input
            value={f.backwardNameTr}
            onChange={set('backwardNameTr')}
            maxLength={80}
            data-testid="link-backwardTr"
          />
        </Field>
        <Field label={t('dm.link.backwardEn')} className="col-span-3">
          <Input
            value={f.backwardNameEn}
            onChange={set('backwardNameEn')}
            maxLength={80}
            data-testid="link-backwardEn"
          />
        </Field>
        <Field label={t('dm.item.key')} error={keyErr} className="col-span-2">
          <Input
            value={f.key}
            onChange={(e) => setF((x) => ({ ...x, key: e.target.value, keyTouched: true }))}
            readOnly={!isNew}
            title={isNew ? t('dm.item.keyHelp') : t('dm.item.keyFixed')}
            data-testid="link-key"
            className="font-mono"
          />
        </Field>
        <Field label={t('dm.link.category')} className="col-span-2">
          <Select
            value={f.category}
            onChange={set('category')}
            disabled={builtin}
            title={builtin ? t('dm.link.builtinFixed') : undefined}
            data-testid="link-category"
          >
            {(builtin ? [f.category] : CUSTOM_LINK_CATEGORIES).map((c) => (
              <option key={c} value={c}>
                {t(`dm.linkcat.${c}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('dm.link.permission')} className="col-span-2">
          <Select
            value={f.permissionKey}
            onChange={set('permissionKey')}
            disabled={builtin}
            title={t('dm.link.permissionHelp')}
            data-testid="link-permission"
          >
            {LINK_PERMISSION_KEYS.map((k) => (
              <option key={k} value={k}>
                {t(`dm.linkperm.${k}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('dm.item.rank')} className="col-span-2">
          <Input type="number" value={f.rank} onChange={set('rank')} data-testid="link-rank" />
        </Field>
        <Field label={t('dm.item.description')} className="col-span-4">
          <Input value={f.description} onChange={set('description')} maxLength={500} />
        </Field>
        <fieldset className="col-span-6">
          <legend className="mb-1 text-xs font-semibold text-ui-text-2">
            {t('dm.link.suspect')}
          </legend>
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            <label className="flex items-center gap-2 text-[13px] text-ui-text">
              <input
                type="checkbox"
                checked={f.suspectOnSourceChange}
                onChange={chk('suspectOnSourceChange')}
                data-testid="link-suspectSource"
              />
              {t('dm.link.suspectSource')}
            </label>
            <label className="flex items-center gap-2 text-[13px] text-ui-text">
              <input
                type="checkbox"
                checked={f.suspectOnTargetChange}
                onChange={chk('suspectOnTargetChange')}
                data-testid="link-suspectTarget"
              />
              {t('dm.link.suspectTarget')}
            </label>
          </div>
        </fieldset>
      </form>
    </Modal>
  )
}

export default function LinkTypesSection({ projectId, model, canManage, usageOf, mutate }) {
  const { t, lang } = useLang()
  const [dialog, setDialog] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [del, setDel] = useState(null)
  const [busyKey, setBusyKey] = useState('')
  const colors = linkColors(model.linkTypes)

  const save = async (f, isNew) => {
    const common = {
      forwardNameTr: f.forwardNameTr.trim(),
      forwardNameEn: f.forwardNameEn.trim(),
      backwardNameTr: f.backwardNameTr.trim(),
      backwardNameEn: f.backwardNameEn.trim(),
      suspectOnSourceChange: f.suspectOnSourceChange,
      suspectOnTargetChange: f.suspectOnTargetChange,
      rank: Number(f.rank) || 0,
      description: f.description || '',
      isActive: f.isActive,
    }
    if (isNew)
      await mutate(() =>
        svc.createLinkType(projectId, {
          ...common,
          key: f.key,
          category: f.category,
          permissionKey: f.permissionKey,
        }),
      )
    else {
      // Yerleşik bağ tipinde kategori ve izin anahtarı değişmez (gönderilmez).
      await mutate(() =>
        svc.updateLinkType(
          projectId,
          f.key,
          f.isSystem ? common : { ...common, category: f.category, permissionKey: f.permissionKey },
        ),
      )
    }
    setDialog(null)
    setNotice(isNew ? t('dm.link.created') : t('dm.link.saved'))
  }

  const toggleActive = async (lt) => {
    setBusyKey(lt.key)
    setError('')
    setNotice('')
    try {
      await mutate(() => svc.updateLinkType(projectId, lt.key, { isActive: lt.isActive === false }))
    } catch (err) {
      setError(errText(err, t))
    } finally {
      setBusyKey('')
    }
  }

  const askDelete = (lt) => {
    setError('')
    const links = usageOf.link(lt.key) || 0
    const rules = model.rules.filter((r) => r.linkTypeKey === lt.key).length
    setDel({ type: lt, usage: { links, rules } })
  }
  const inUse = del && (del.usage.links > 0 || del.usage.rules > 0 || del.usage.hiddenUsage)

  return (
    <SectionCard
      id="linktypes"
      title={t('dm.link.title')}
      desc={t('dm.link.desc')}
      action={
        canManage && (
          <Button
            variant="primary"
            size="sm"
            onClick={() => setDialog({ initial: null })}
            data-testid="link-new"
          >
            {t('dm.link.new')}
          </Button>
        )
      }
    >
      {error && (
        <p
          role="alert"
          className="mt-2 text-[13px] font-medium text-ui-err"
          data-testid="link-error"
        >
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="mt-2 text-[13px] font-medium text-ui-ok">
          {notice}
        </p>
      )}
      <div className="mt-3 overflow-x-auto">
        <table
          className="w-full border-collapse"
          aria-label={t('dm.link.title')}
          data-testid="linktype-table"
        >
          <thead>
            <tr>
              <th className={TH}>{t('dm.link.names')}</th>
              <th className={TH}>{t('dm.item.key')}</th>
              <th className={TH}>{t('dm.link.category')}</th>
              <th className={TH}>{t('dm.link.flags')}</th>
              <th className={TH}>{t('dm.link.permission')}</th>
              <th className={`${TH} text-right`}>{t('dm.usage.col')}</th>
              <th className={TH}>{t('dm.item.active')}</th>
              {canManage && <th className={TH}>{t('dm.actions')}</th>}
            </tr>
          </thead>
          <tbody>
            {model.linkTypes.map((lt) => {
              const inactive = lt.isActive === false
              const locked = lt.definesTree || lt.countsAsVerification
              const links = usageOf.link(lt.key)
              return (
                <tr
                  key={lt.key}
                  data-testid={`link-row-${lt.key}`}
                  className={inactive ? 'opacity-70' : ''}
                >
                  <td className={TD}>
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <span
                        aria-hidden="true"
                        className="inline-block h-1 w-5 rounded"
                        style={{ backgroundColor: colors[lt.key] }}
                      />
                      {model.linkName(lt.key, 'forward', lang)}
                    </span>
                    <div className="text-xs text-ui-text-3">
                      {t('dm.link.backwardShort', {
                        name: model.linkName(lt.key, 'backward', lang),
                      })}
                    </div>
                  </td>
                  <td className={`${TD} font-mono text-xs`}>{lt.key}</td>
                  <td className={TD}>{t(`dm.linkcat.${lt.category}`)}</td>
                  <td className={TD}>
                    <div className="flex flex-wrap gap-1">
                      {lt.definesTree && <Badge tone="info">{t('dm.diagram.tagTree')}</Badge>}
                      {lt.countsAsVerification && (
                        <Badge tone="ok">{t('dm.diagram.tagVerify')}</Badge>
                      )}
                      {lt.suspectOnSourceChange && (
                        <Badge tone="warn">{t('dm.link.flagSource')}</Badge>
                      )}
                      {lt.suspectOnTargetChange && (
                        <Badge tone="warn">{t('dm.link.flagTarget')}</Badge>
                      )}
                    </div>
                  </td>
                  <td className={`${TD} text-xs`}>{t(`dm.linkperm.${lt.permissionKey}`)}</td>
                  <td
                    className={`${TD} text-right tabular-nums`}
                    data-testid={`link-usage-${lt.key}`}
                  >
                    {links === null ? '—' : links}
                  </td>
                  <td className={TD}>
                    <label className="inline-flex items-center gap-1.5 text-xs">
                      <input
                        type="checkbox"
                        checked={!inactive}
                        disabled={!canManage || lt.definesTree || busyKey === lt.key}
                        onChange={() => toggleActive(lt)}
                        aria-label={t('dm.item.activeFor', {
                          name: model.linkName(lt.key, 'forward', lang),
                        })}
                        data-testid={`link-active-${lt.key}`}
                      />
                      {inactive ? (
                        <Badge tone="neutral">{t('dm.inactive')}</Badge>
                      ) : (
                        t('dm.item.active')
                      )}
                    </label>
                  </td>
                  {canManage && (
                    <td className={TD}>
                      <div className="flex gap-1">
                        <Button
                          size="sm"
                          onClick={() =>
                            setDialog({ initial: { ...lt, description: lt.description || '' } })
                          }
                          data-testid={`link-edit-${lt.key}`}
                        >
                          {t('dm.edit')}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={lt.isSystem || locked}
                          title={lt.isSystem ? t('dm.item.systemNoDelete') : undefined}
                          onClick={() => askDelete(lt)}
                          data-testid={`link-delete-${lt.key}`}
                        >
                          {t('dm.delete')}
                        </Button>
                      </div>
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <LinkTypeDialog
        open={Boolean(dialog)}
        initial={dialog?.initial}
        model={model}
        onClose={() => setDialog(null)}
        onSubmit={save}
      />

      <Modal
        open={Boolean(del && inUse)}
        onClose={() => setDel(null)}
        title={t('dm.link.inUseTitle')}
        subtitle={del?.type?.key}
        footer={
          <>
            <Button
              variant="primary"
              disabled={del?.type?.isActive === false}
              data-testid="link-deactivate"
              onClick={() => {
                const lt = del.type
                setDel(null)
                toggleActive({ ...lt, isActive: true })
              }}
            >
              {t('dm.item.deactivate')}
            </Button>
            <Button onClick={() => setDel(null)}>{t('form.cancel')}</Button>
          </>
        }
      >
        <p className="text-[13px] text-ui-text" data-testid="link-inuse-text">
          {t('dm.link.inUseBody', {
            name: del ? model.linkName(del.type.key, 'forward', lang) : '',
            usage: del ? usageSentence(del.usage, t) : '',
          })}
        </p>
      </Modal>
      <ReasonModal
        open={Boolean(del && !inUse)}
        onClose={() => setDel(null)}
        title={t('dm.link.deleteTitle')}
        itemLabel={del ? `${model.linkName(del.type.key, 'forward', lang)} (${del.type.key})` : ''}
        hint={t('dm.item.deleteHint')}
        onConfirm={async (reason) => {
          try {
            await mutate(() => svc.deleteLinkType(projectId, del.type.key, reason))
            setDel(null)
          } catch (err) {
            if (err?.code === 'TYPE_IN_USE') {
              setDel({
                type: del.type,
                usage: { links: 0, rules: 0, ...(err.data?.usage || {}), hiddenUsage: true },
              })
              return
            }
            throw new Error(errText(err, t), { cause: err })
          }
        }}
      />
    </SectionCard>
  )
}
