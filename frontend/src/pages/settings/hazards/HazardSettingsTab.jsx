import Mark from '../../../components/common/Mark.jsx'
import HeadingHelp from '../../../components/common/HeadingHelp.jsx'
// ============================================================================
//  HazardSettingsTab.jsx — Proje ayarları › "Tehlike / risk" (17 §2, §12.1). Kapalıyken açıklama + "Modülü aç"
//  (`recommended` ise "Bu profil için önerilir"); açıkken "Kapat" (gerekçe; kayıtlar silinmez). Risk matrisi
//  düzenleyicisi (şiddet / olasılık ölçekleri sıra = önem, sınıflar: ad, renk, kabul edilebilirlik, kabul rolleri,
//  hücre ızgarası), emniyet seviyesi (DAL) listesi, emniyet gereksinimi ölçütü (madde tipleri veri modelinden +
//  öznitelik), kabul kuralları. Kaydet = PUT + gerekçe + expectedVersion; 409 HAZARD_SETTINGS_IN_USE →
//  kaldırılan anahtarlar gösterilir, "Yine de kaydet" (force). "Tutarlılık" /hazard-settings/check.
// ============================================================================
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useApp } from '../../../context/AppContext.jsx'
import { useLang } from '../../../context/LanguageContext.jsx'
import useDataModel from '../../../hooks/useDataModel.js'
import useHazardModule from '../../../hooks/useHazardModule.js'
import { Badge, Button, Input, Select } from '../../../components/ui/index.js'
import ReasonModal from '../../../components/common/ReasonModal.jsx'
import RiskGrid from '../../../components/hazards/RiskGrid.jsx'
import useRoleNames from '../../../components/hazards/useRoleNames.js'
import { selectableRoles } from '../../../utils/roles.js'
import { hazardErrorText } from '../../../components/hazards/hazardErrors.js'
import * as hs from '../../../services/hazardService.js'
import {
  draftChanged,
  draftToSettings,
  fillCells,
  moveItem,
  removedCount,
  settingsToDraft,
  slugKey,
  validateDraft,
} from '../../../utils/hazardUtils.js'
import { typeLabel } from '../../../utils/valueLabels.js'

const card = 'rounded-lg border border-ui-line bg-ui-surface p-4'

function LevelList({ id, title, list, onChange, disabled }) {
  const { t } = useLang()
  const setAt = (i, patch) => onChange(list.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  return (
    <div data-testid={`hz-levels-${id}`}>
      <h4 className="mb-1 text-xs font-bold uppercase tracking-wide text-ui-text-3">{title}</h4>
      <ul className="space-y-1">
        {list.map((x, i) => (
          <li
            key={x.key}
            className="flex flex-wrap items-center gap-1"
            data-testid={`hz-level-${id}-${i}`}
          >
            <span className="w-5 text-center text-xs tabular-nums text-ui-text-3">{i + 1}</span>
            <Input
              className="!w-36"
              value={x.label}
              disabled={disabled}
              aria-label={t('hz.set.levelLabel')}
              onChange={(e) => setAt(i, { label: e.target.value })}
              data-testid={`hz-level-${id}-label-${i}`}
            />
            <Input
              className="!w-48"
              value={x.description || ''}
              disabled={disabled}
              placeholder={t('hz.set.levelDesc')}
              aria-label={t('hz.set.levelDesc')}
              onChange={(e) => setAt(i, { description: e.target.value })}
            />
            <Button
              size="sm"
              variant="ghost"
              disabled={disabled || i === 0}
              aria-label={t('hz.set.up')}
              onClick={() => onChange(moveItem(list, i, -1))}
            >
              <Mark>↑</Mark>
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={disabled || i === list.length - 1}
              aria-label={t('hz.set.down')}
              onClick={() => onChange(moveItem(list, i, 1))}
            >
              <Mark>↓</Mark>
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={disabled || list.length <= 2}
              aria-label={t('hz.set.remove')}
              onClick={() => onChange(list.filter((_, j) => j !== i))}
              data-testid={`hz-level-${id}-remove-${i}`}
            >
              <Mark>✕</Mark>
            </Button>
          </li>
        ))}
      </ul>
      <Button
        size="sm"
        className="mt-1"
        disabled={disabled || list.length >= 10}
        onClick={() =>
          onChange([
            ...list,
            {
              key: slugKey(
                `${id}-${list.length + 1}`,
                list.map((l) => l.key),
              ),
              label: '',
              description: '',
            },
          ])
        }
        data-testid={`hz-level-${id}-add`}
      >
        {t('hz.set.add')}
      </Button>
    </div>
  )
}

export default function HazardSettingsTab() {
  const { t } = useLang()
  const { projectId, attributeDefs } = useApp()
  const { model } = useDataModel()
  const mod = useHazardModule()
  const { roles, roleName } = useRoleNames()
  const [draft, setDraft] = useState(null)
  const [base, setBase] = useState(null)
  const [reason, setReason] = useState('')
  const [msg, setMsg] = useState(null)
  const [inUse, setInUse] = useState(null)
  const [busy, setBusy] = useState(false)
  const [offOpen, setOffOpen] = useState(false)
  const [check, setCheck] = useState(null)
  const [loadError, setLoadError] = useState('')
  const { apply } = mod
  const ro = !mod.canConfigure

  const load = useCallback(async () => {
    try {
      const res = await hs.getSettings(projectId)
      apply(res)
      const d = settingsToDraft(res.settings)
      setDraft(d)
      setBase(d)
      setLoadError('')
      return res
    } catch (e) {
      setLoadError(hazardErrorText(e, t, t('hz.loadError')))
      return null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId])
  useEffect(() => {
    load()
  }, [load])

  const errors = useMemo(() => (draft ? validateDraft(draft) : []), [draft])
  const dirty = draft && base && draftChanged(draft, base)
  const reasonOk = reason.trim().length >= 3

  if (loadError && !draft)
    return (
      <p role="alert" className="text-sm text-ui-err" data-testid="hz-set-error">
        {loadError}
      </p>
    )
  if (!draft || !mod.data) return <p className="text-sm text-ui-text-3">{t('app.loading')}</p>

  const set = (patch) => {
    setMsg(null)
    setInUse(null)
    setDraft((d) => ({ ...d, ...patch }))
  }
  const setMatrix = (patch) => set({ matrix: { ...draft.matrix, ...patch } })
  const withCells = (patch) => {
    const next = fillCells({ ...draft, matrix: { ...draft.matrix, ...patch } })
    set({ matrix: next.matrix })
  }

  const enable = async () => {
    setBusy(true)
    setMsg(null)
    try {
      apply(await hs.enableModule(projectId, {}))
      await load()
    } catch (e) {
      setMsg({ ok: false, text: hazardErrorText(e, t, t('form.saveError')) })
    } finally {
      setBusy(false)
    }
  }

  const save = async (force = false) => {
    setBusy(true)
    setMsg(null)
    try {
      const res = await hs.putSettings(projectId, {
        settings: draftToSettings(draft),
        reason: reason.trim(),
        expectedVersion: mod.version,
        ...(force ? { force: true } : {}),
      })
      apply(res)
      setReason('')
      setInUse(null)
      await load()
      setMsg({ ok: true, text: t('hz.set.saved') })
    } catch (e) {
      if (e?.code === 'HAZARD_SETTINGS_IN_USE') setInUse(e.data?.removed || {})
      else if (e?.code === 'VERSION_CONFLICT') {
        // Taslak korunur: yalnız sürüm ve karşılaştırma tabanı tazelenir; kullanıcıya söylenir.
        try {
          const fresh = await hs.getSettings(projectId)
          apply(fresh)
          setBase(settingsToDraft(fresh.settings))
        } catch {
          /* tazelenemedi: taslak yine korunur */
        }
        setMsg({ ok: false, text: t('tur2.conflict.draftKept') })
      } else setMsg({ ok: false, text: hazardErrorText(e, t, t('form.saveError')) })
    } finally {
      setBusy(false)
    }
  }

  const runCheck = async () => {
    try {
      setCheck(await hs.checkSettings(projectId))
    } catch (e) {
      setCheck({ error: hazardErrorText(e, t, t('hz.loadError')) })
    }
  }

  const reqTypes = model.reqTypes({ active: false })
  const attrOptions = (attributeDefs || []).map((a) => ({ key: a.key || a.id, label: a.label }))

  return (
    <div className="space-y-4" data-testid="hazard-settings">
      <section className={card}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <HeadingHelp title={t('hz.set.title')} help={t('hz.set.desc')}>
              <h2 className="flex flex-wrap items-center gap-2 text-sm font-bold text-ui-text">
                {t('hz.set.title')}
                <Badge
                  tone={mod.enabled ? 'ok' : 'neutral'}
                  glyph={mod.enabled ? '●' : '○'}
                  data-testid="hz-set-state"
                >
                  {mod.enabled ? t('hz.set.on') : t('hz.set.off')}
                </Badge>
                {mod.recommended && (
                  <Badge tone="info" glyph="★" data-testid="hz-set-recommended">
                    {t('hz.set.recommended')}
                  </Badge>
                )}
              </h2>
            </HeadingHelp>
            {ro && <p className="text-[12px] text-ui-text-3">{t('hz.set.readOnly')}</p>}
          </div>
          {!ro &&
            (mod.enabled ? (
              <Button
                variant="danger"
                onClick={() => setOffOpen(true)}
                data-testid="hz-set-disable"
              >
                {t('hz.set.disable')}
              </Button>
            ) : (
              <Button variant="soft" onClick={enable} loading={busy} data-testid="hz-set-enable">
                {t('hz.set.enable')}
              </Button>
            ))}
        </div>
        {mod.enabled && <p className="mt-2 text-[12px] text-ui-text-3">{t('hz.set.keepNote')}</p>}
        {!mod.enabled && <p className="mt-2 text-[12px] text-ui-text-3">{t('hz.set.offNote')}</p>}
      </section>

      <section className={card} data-testid="hz-set-matrix">
        <h3 className="text-sm font-bold text-ui-text">{t('hz.set.matrix')}</h3>
        <p className="mb-3 text-[13px] text-ui-text-3">{t('hz.set.matrixDesc')}</p>
        <div className="grid gap-4 lg:grid-cols-2">
          <LevelList
            id="severity"
            title={t('hz.set.severities')}
            list={draft.matrix.severities}
            disabled={ro}
            onChange={(l) => withCells({ severities: l })}
          />
          <LevelList
            id="probability"
            title={t('hz.set.probabilities')}
            list={draft.matrix.probabilities}
            disabled={ro}
            onChange={(l) => withCells({ probabilities: l })}
          />
        </div>
        <h4 className="mb-1 mt-4 text-xs font-bold uppercase tracking-wide text-ui-text-3">
          {t('hz.set.classes')}
        </h4>
        <ul className="space-y-2" data-testid="hz-classes">
          {draft.matrix.classes.map((c, i) => {
            const setC = (patch) =>
              setMatrix({
                classes: draft.matrix.classes.map((x, j) => (j === i ? { ...x, ...patch } : x)),
              })
            return (
              <li
                key={c.key}
                className="rounded-md border border-ui-line p-2"
                data-testid={`hz-class-${i}`}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="w-5 text-center text-xs tabular-nums text-ui-text-3">
                    {i + 1}
                  </span>
                  <Input
                    className="!w-36"
                    value={c.label}
                    disabled={ro}
                    aria-label={t('hz.set.classLabel')}
                    onChange={(e) => setC({ label: e.target.value })}
                    data-testid={`hz-class-label-${i}`}
                  />
                  <input
                    type="color"
                    value={c.color || '#888888'}
                    disabled={ro}
                    aria-label={t('hz.set.classColor')}
                    onChange={(e) => setC({ color: e.target.value })}
                    className="h-8 w-9 rounded border border-ui-field bg-ui-surface"
                  />
                  <Select
                    className="!w-52"
                    value={c.acceptability}
                    disabled={ro}
                    aria-label={t('hz.set.acceptability')}
                    onChange={(e) => setC({ acceptability: e.target.value })}
                    data-testid={`hz-class-acc-${i}`}
                  >
                    {hs.ACCEPTABILITY.map((a) => (
                      <option key={a} value={a}>
                        {t(`hz.acc.${a}`)}
                      </option>
                    ))}
                  </Select>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={ro || i === 0}
                    aria-label={t('hz.set.up')}
                    onClick={() => setMatrix({ classes: moveItem(draft.matrix.classes, i, -1) })}
                  >
                    <Mark>↑</Mark>
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={ro || i === draft.matrix.classes.length - 1}
                    aria-label={t('hz.set.down')}
                    onClick={() => setMatrix({ classes: moveItem(draft.matrix.classes, i, 1) })}
                  >
                    <Mark>↓</Mark>
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={ro || draft.matrix.classes.length <= 2}
                    aria-label={t('hz.set.remove')}
                    onClick={() =>
                      withCells({ classes: draft.matrix.classes.filter((_, j) => j !== i) })
                    }
                  >
                    <Mark>✕</Mark>
                  </Button>
                </div>
                <fieldset
                  className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1"
                  disabled={ro || c.acceptability !== 'requires_acceptance'}
                >
                  <legend className="sr-only">{t('hz.set.acceptRoles')}</legend>
                  <span className="text-[12px] font-semibold text-ui-text-2">
                    {t('hz.set.acceptRoles')}:
                  </span>
                  {c.acceptability !== 'requires_acceptance' ? (
                    <span className="text-[12px] text-ui-text-3">{t('hz.set.acceptRolesNA')}</span>
                  ) : (
                    <>
                      {/* Gizlenen eski rol kayıtta kalır. */}
                      {selectableRoles(roles).map((r) => (
                        <label
                          key={r.key}
                          className="flex items-center gap-1 text-[12px] text-ui-text"
                        >
                          <input
                            type="checkbox"
                            checked={c.acceptanceRoles.includes(r.key)}
                            onChange={(e) =>
                              setC({
                                acceptanceRoles: e.target.checked
                                  ? [...c.acceptanceRoles, r.key]
                                  : c.acceptanceRoles.filter((k) => k !== r.key),
                              })
                            }
                            data-testid={`hz-class-${i}-role-${r.key}`}
                          />
                          {roleName(r.key)}
                        </label>
                      ))}
                      {c.acceptanceRoles.length === 0 && (
                        <span className="text-[12px] text-ui-text-3">
                          {t('hz.set.acceptRolesEmpty')}
                        </span>
                      )}
                    </>
                  )}
                </fieldset>
              </li>
            )
          })}
        </ul>
        <Button
          size="sm"
          className="mt-2"
          disabled={ro || draft.matrix.classes.length >= 8}
          onClick={() =>
            withCells({
              classes: [
                ...draft.matrix.classes,
                {
                  key: slugKey(
                    `sinif-${draft.matrix.classes.length + 1}`,
                    draft.matrix.classes.map((c) => c.key),
                  ),
                  label: '',
                  acceptability: 'acceptable',
                  acceptanceRoles: [],
                },
              ],
            })
          }
          data-testid="hz-class-add"
        >
          {t('hz.set.addClass')}
        </Button>
        <h4 className="mb-1 mt-4 text-xs font-bold uppercase tracking-wide text-ui-text-3">
          {t('hz.set.cells')}
        </h4>
        <p className="mb-1 text-[12px] text-ui-text-3">{t('hz.set.cellsDesc')}</p>
        <RiskGrid
          matrix={draft.matrix}
          mode="edit"
          disabled={ro}
          onCell={(s, p, k) => setMatrix({ cells: { ...draft.matrix.cells, [`${s}|${p}`]: k } })}
          testId="hz-set-grid"
        />
      </section>

      <section className={card} data-testid="hz-set-safety">
        <h3 className="text-sm font-bold text-ui-text">{t('hz.set.levels')}</h3>
        <p className="mb-2 text-[13px] text-ui-text-3">{t('hz.set.levelsDesc')}</p>
        <ul className="space-y-1">
          {draft.safetyLevels.map((l, i) => (
            <li key={i} className="flex flex-wrap items-center gap-1">
              <Input
                className="!w-28"
                value={l.key}
                disabled={ro}
                aria-label={t('hz.set.levelKey')}
                placeholder={t('hz.set.levelKey')}
                onChange={(e) =>
                  set({
                    safetyLevels: draft.safetyLevels.map((x, j) =>
                      j === i ? { ...x, key: e.target.value } : x,
                    ),
                  })
                }
                data-testid={`hz-sl-key-${i}`}
              />
              <Input
                className="!w-48"
                value={l.label}
                disabled={ro}
                aria-label={t('hz.set.levelLabel')}
                placeholder={t('hz.set.levelLabel')}
                onChange={(e) =>
                  set({
                    safetyLevels: draft.safetyLevels.map((x, j) =>
                      j === i ? { ...x, label: e.target.value } : x,
                    ),
                  })
                }
              />
              <Button
                size="sm"
                variant="ghost"
                disabled={ro}
                aria-label={t('hz.set.remove')}
                onClick={() => set({ safetyLevels: draft.safetyLevels.filter((_, j) => j !== i) })}
              >
                <Mark>✕</Mark>
              </Button>
            </li>
          ))}
        </ul>
        <Button
          size="sm"
          className="mt-1"
          disabled={ro || draft.safetyLevels.length >= 20}
          onClick={() => set({ safetyLevels: [...draft.safetyLevels, { key: '', label: '' }] })}
          data-testid="hz-sl-add"
        >
          {t('hz.set.add')}
        </Button>
      </section>

      <section className={card} data-testid="hz-set-criteria">
        <h3 className="text-sm font-bold text-ui-text">{t('hz.set.criteria')}</h3>
        <p className="mb-2 text-[13px] text-ui-text-3">{t('hz.set.criteriaDesc')}</p>
        <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
          <legend className="mb-1 text-xs font-semibold text-ui-text-2">
            {t('hz.set.criteriaTypes')}
          </legend>
          {reqTypes.map((k) => (
            <label key={k} className="flex items-center gap-1 text-[13px] text-ui-text">
              <input
                type="checkbox"
                disabled={ro}
                checked={draft.safetyRequirementTypes.includes(k)}
                onChange={(e) =>
                  set({
                    safetyRequirementTypes: e.target.checked
                      ? [...draft.safetyRequirementTypes, k]
                      : draft.safetyRequirementTypes.filter((x) => x !== k),
                  })
                }
                data-testid={`hz-crit-type-${k}`}
              />
              {typeLabel(k, t)}
            </label>
          ))}
        </fieldset>
        <label className="mt-2 block max-w-xs">
          <span className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('hz.set.criteriaAttr')}
          </span>
          <Select
            value={draft.safetyRequirementAttribute || ''}
            disabled={ro}
            onChange={(e) => set({ safetyRequirementAttribute: e.target.value || null })}
            data-testid="hz-crit-attr"
          >
            <option value="">{t('hz.f.none')}</option>
            {attrOptions.map((a) => (
              <option key={a.key} value={a.key}>
                {a.label}
              </option>
            ))}
          </Select>
          <span className="text-xs text-ui-text-3">{t('hz.set.criteriaAttrHint')}</span>
        </label>
      </section>

      <section className={card} data-testid="hz-set-acceptance">
        <h3 className="text-sm font-bold text-ui-text">{t('hz.set.acceptance')}</h3>
        <div className="mt-2 space-y-1">
          <label className="flex items-start gap-2 text-[13px]">
            <input
              type="checkbox"
              disabled={ro}
              checked={draft.acceptance.requireSignature}
              onChange={(e) =>
                set({ acceptance: { ...draft.acceptance, requireSignature: e.target.checked } })
              }
              data-testid="hz-acc-sign"
              className="mt-0.5"
            />
            <span>
              <span className="font-semibold text-ui-text">{t('hz.set.accSign')}</span>
              <span className="block text-[12px] text-ui-text-3">{t('hz.set.accSignHint')}</span>
            </span>
          </label>
          <label className="flex items-start gap-2 text-[13px]">
            <input
              type="checkbox"
              disabled={ro}
              checked={draft.acceptance.fourEyes}
              onChange={(e) =>
                set({ acceptance: { ...draft.acceptance, fourEyes: e.target.checked } })
              }
              data-testid="hz-acc-four"
              className="mt-0.5"
            />
            <span>
              <span className="font-semibold text-ui-text">{t('hz.set.accFour')}</span>
              <span className="block text-[12px] text-ui-text-3">{t('hz.set.accFourHint')}</span>
            </span>
          </label>
        </div>
      </section>

      {!ro && (
        <section className={card}>
          {errors.length > 0 && (
            <ul
              role="alert"
              className="mb-2 space-y-0.5 text-[13px] text-ui-err"
              data-testid="hz-set-validation"
            >
              {errors.map((e) => (
                <li key={e}>{t(`hz.set.err.${e}`)}</li>
              ))}
            </ul>
          )}
          {inUse && (
            <div
              role="alert"
              className="mb-2 rounded-md border border-ui-warn/40 bg-ui-warn-bg p-3 text-[13px] text-ui-warn"
              data-testid="hz-set-inuse"
            >
              <p className="font-semibold">{t('hz.set.inUse', { n: removedCount(inUse) })}</p>
              <ul className="mt-1 list-disc pl-5">
                {Object.entries(inUse)
                  .filter(([, a]) => a?.length)
                  .map(([k, a]) => (
                    <li key={k}>
                      {t(`hz.set.inUse.${k}`)}: {a.join(', ')}
                    </li>
                  ))}
              </ul>
              <p className="mt-1">{t('hz.set.inUseNote')}</p>
              <Button
                size="sm"
                variant="danger"
                className="mt-2"
                disabled={!reasonOk}
                loading={busy}
                onClick={() => save(true)}
                data-testid="hz-set-force"
              >
                {t('hz.set.force')}
              </Button>
            </div>
          )}
          <label className="block max-w-xl">
            <span className="mb-1 block text-xs font-semibold text-ui-text-2">
              {t('hz.set.reason')} *
            </span>
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              data-testid="hz-set-reason"
            />
          </label>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button
              variant="soft"
              disabled={!dirty || errors.length > 0 || !reasonOk}
              loading={busy}
              onClick={() => save(false)}
              data-testid="hz-set-save"
            >
              {t('hz.save')}
            </Button>
            <Button
              disabled={!dirty}
              onClick={() => {
                setDraft(base)
                setInUse(null)
                setMsg(null)
              }}
            >
              {t('hz.set.discard')}
            </Button>
            <Button
              onClick={() => setDraft(settingsToDraft(mod.data.defaults))}
              data-testid="hz-set-defaults"
            >
              {t('hz.set.defaults')}
            </Button>
            {msg && (
              <span
                role={msg.ok ? 'status' : 'alert'}
                className={`text-[13px] ${msg.ok ? 'text-ui-ok' : 'text-ui-err'}`}
                data-testid="hz-set-msg"
              >
                {msg.text}
              </span>
            )}
          </div>
        </section>
      )}

      <section className={card} data-testid="hz-set-check">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-ui-text">{t('hz.set.check')}</h3>
            <p className="text-[13px] text-ui-text-3">{t('hz.set.checkDesc')}</p>
          </div>
          <Button onClick={runCheck} disabled={!mod.enabled} data-testid="hz-set-check-run">
            {t('hz.set.checkRun')}
          </Button>
        </div>
        {check?.error && (
          <p role="alert" className="mt-2 text-[13px] text-ui-err">
            {check.error}
          </p>
        )}
        {check && !check.error && (
          <div className="mt-2" data-testid="hz-set-check-result">
            {check.ok ? (
              <p className="text-[13px] text-ui-ok">
                <span aria-hidden="true">✓ </span>
                {t('hz.set.checkOk')}
              </p>
            ) : (
              <ul className="space-y-0.5 text-[13px]">
                {check.issues.map((x, i) => (
                  <li key={i} className="flex items-center gap-2" data-problem={x.problem}>
                    <span className="font-mono text-xs font-bold text-ui-accent-soft-fg">
                      {x.code}
                    </span>
                    <span>
                      {t(`hz.set.problem.${x.problem}`, {
                        kind: x.kind ? t(`hz.set.kind.${x.kind}`) : '',
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      <ReasonModal
        open={offOpen}
        onClose={() => setOffOpen(false)}
        onConfirm={async (r) => {
          apply(await hs.disableModule(projectId, { reason: r }))
          setOffOpen(false)
          await load()
        }}
        title={t('hz.set.disableTitle')}
        warning={t('hz.set.disableWarn')}
        hint={t('reason.hint')}
        confirmLabel={t('hz.set.disable')}
      />
    </div>
  )
}
