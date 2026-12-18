// ============================================================================
//  HazardCreateDialog.jsx — "Yeni tehlike" (17 §3): başlık (zorunlu), zengin metin açıklama, nedenler / etkiler,
//  aşama, kategori, emniyet seviyesi (ayarda liste varsa), sahip (varsayılan: oluşturan), gizlilik ve isteğe bağlı
//  başlangıç risk değerlendirmesi (matristen hücre). Kod (HZ-NNN) otomatik verilir, değişmez, yeniden kullanılmaz.
// ============================================================================
import { useEffect, useState } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button, Input, Select } from '../ui/index.js'
import Modal from '../common/Modal.jsx'
import RichTextEditor from '../common/RichTextEditor.jsx'
import RiskGrid from './RiskGrid.jsx'
import { ClassBadge } from './hazardBadges.jsx'
import { hazardErrorText } from './hazardErrors.js'
import * as hs from '../../services/hazardService.js'
import { cellClass, safetyLevelLabel } from '../../utils/hazardUtils.js'
import { CLEARANCE_LEVELS, clearanceDisplay } from '../../utils/clearance.js'

const toList = (s) =>
  String(s || '')
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean)
const AREA =
  'ui-focus w-full rounded-md border border-ui-field bg-ui-surface px-2.5 py-1.5 text-[13px] text-ui-text'

const EMPTY = {
  title: '',
  description: '',
  causes: '',
  effects: '',
  phase: '',
  category: '',
  safetyLevel: '',
  ownerId: '',
  clearanceLevel: 1,
}

export default function HazardCreateDialog({
  open,
  projectId,
  settings,
  onClose,
  onCreated,
  actionScope,
}) {
  const { t, lang } = useLang()
  const { assignees } = useApp()
  const { currentUser } = useAuth()
  const [f, setF] = useState(EMPTY)
  const [withRisk, setWithRisk] = useState(false)
  const [sel, setSel] = useState(null)
  const [rationale, setRationale] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!open) return
    setF({ ...EMPTY, ownerId: currentUser?.id || '' })
    setWithRisk(false)
    setSel(null)
    setRationale('')
    setError('')
    setBusy(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  if (!open) return null
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))
  const sl = settings?.safetyLevels || []
  const cls = sel ? cellClass(settings, sel.severity, sel.probability) : null
  const ok = f.title.trim() && (!withRisk || sel)
  const submit = async () => {
    const scope = actionScope()
    setBusy(true)
    setError('')
    try {
      const body = {
        title: f.title.trim(),
        description: f.description,
        causes: toList(f.causes),
        effects: toList(f.effects),
        phase: f.phase.trim(),
        category: f.category.trim(),
        ...(f.safetyLevel ? { safetyLevel: f.safetyLevel } : {}),
        ...(f.ownerId ? { ownerId: f.ownerId } : {}),
        clearanceLevel: Number(f.clearanceLevel),
        ...(withRisk && sel
          ? {
              initial: {
                severity: sel.severity,
                probability: sel.probability,
                rationale: rationale.trim(),
              },
            }
          : {}),
      }
      const created = await hs.createHazard(projectId, body, scope)
      if (scope.signal.aborted) return
      await onCreated(created)
      if (!scope.signal.aborted) onClose()
    } catch (err) {
      if (scope.signal.aborted) return
      setError(hazardErrorText(err, t, t('form.saveError')))
      setBusy(false)
    }
  }
  return (
    <Modal
      persistent
      open
      onClose={busy ? () => {} : onClose}
      title={t('hz.new.title')}
      maxWidth="max-w-3xl"
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            {t('form.cancel')}
          </Button>
          <Button
            variant="primary"
            onClick={submit}
            loading={busy}
            disabled={!ok}
            data-testid="hazard-create-confirm"
          >
            {t('hz.new.create')}
          </Button>
        </>
      }
    >
      <div className="space-y-3" data-testid="hazard-create-dialog">
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('hz.f.title')} *
          </span>
          <Input
            value={f.title}
            maxLength={300}
            onChange={(e) => set('title', e.target.value)}
            data-testid="hazard-new-title"
          />
        </label>
        <div>
          <span className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('hz.f.description')}
          </span>
          <RichTextEditor
            value={f.description}
            onChange={(v) => set('description', v)}
            minHeight={90}
            ariaLabel={t('hz.f.description')}
          />
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ui-text-2">
              {t('hz.f.causes')}
            </span>
            <textarea
              rows={3}
              className={AREA}
              value={f.causes}
              onChange={(e) => set('causes', e.target.value)}
              data-testid="hazard-new-causes"
            />
            <span className="text-[11px] text-ui-text-3">{t('hz.f.linesHint')}</span>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ui-text-2">
              {t('hz.f.effects')}
            </span>
            <textarea
              rows={3}
              className={AREA}
              value={f.effects}
              onChange={(e) => set('effects', e.target.value)}
              data-testid="hazard-new-effects"
            />
            <span className="text-[11px] text-ui-text-3">{t('hz.f.linesHint')}</span>
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ui-text-2">
              {t('hz.f.phase')}
            </span>
            <Input value={f.phase} maxLength={200} onChange={(e) => set('phase', e.target.value)} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ui-text-2">
              {t('hz.f.category')}
            </span>
            <Input
              value={f.category}
              maxLength={200}
              onChange={(e) => set('category', e.target.value)}
            />
          </label>
          {sl.length > 0 && (
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-ui-text-2">
                {t('hz.f.safetyLevel')}
              </span>
              <Select
                value={f.safetyLevel}
                onChange={(e) => set('safetyLevel', e.target.value)}
                data-testid="hazard-new-safety-level"
              >
                <option value="">{t('hz.f.none')}</option>
                {sl.map((l) => (
                  <option key={l.key} value={l.key}>
                    {safetyLevelLabel(l, lang)}
                  </option>
                ))}
              </Select>
            </label>
          )}
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ui-text-2">
              {t('hz.f.owner')}
            </span>
            <Select
              value={f.ownerId}
              onChange={(e) => set('ownerId', e.target.value)}
              data-testid="hazard-new-owner"
            >
              <option value="">{t('hz.f.none')}</option>
              {(assignees || []).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ui-text-2">
              {t('hz.f.clearance')}
            </span>
            <Select
              value={String(f.clearanceLevel)}
              onChange={(e) => set('clearanceLevel', Number(e.target.value))}
              data-testid="hazard-new-clearance"
            >
              {CLEARANCE_LEVELS.map((l) => (
                <option key={l} value={l}>
                  {clearanceDisplay(l, t)}
                </option>
              ))}
            </Select>
          </label>
        </div>
        <label className="flex items-center gap-2 text-[13px] font-semibold text-ui-text">
          <input
            type="checkbox"
            checked={withRisk}
            onChange={(e) => setWithRisk(e.target.checked)}
            data-testid="hazard-new-with-risk"
          />
          {t('hz.new.withRisk')}
        </label>
        {withRisk && settings && (
          <div
            className="space-y-2 rounded-lg border border-ui-line p-3"
            data-testid="hazard-new-risk"
          >
            <RiskGrid
              matrix={settings.matrix}
              mode="select"
              selected={sel}
              onSelect={(severity, probability) => setSel({ severity, probability })}
              testId="hazard-new-grid"
            />
            <p
              className="min-h-[22px] text-[13px]"
              aria-live="polite"
              data-testid="hazard-new-result"
            >
              {sel && cls ? (
                <span className="inline-flex items-center gap-2">
                  <ClassBadge classKey={cls.key} settings={settings} />
                  <span className="text-ui-text-3">{t(`hz.acc.${cls.acceptability}`)}</span>
                </span>
              ) : (
                <span className="text-ui-text-3">{t('hz.assess.none')}</span>
              )}
            </p>
            <textarea
              rows={2}
              maxLength={5000}
              className={AREA}
              value={rationale}
              placeholder={t('hz.assess.rationale')}
              aria-label={t('hz.assess.rationale')}
              onChange={(e) => setRationale(e.target.value)}
            />
          </div>
        )}
        {error && (
          <p
            role="alert"
            className="text-[13px] font-medium text-ui-err"
            data-testid="hazard-create-error"
          >
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
