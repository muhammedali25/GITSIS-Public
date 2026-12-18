// ============================================================================
//  HazardGeneralTab.jsx — Tehlike paneli › Genel (17 §3): başlık, zengin metin açıklama (mevcut düzenleyici),
//  nedenler ve etkiler (satır başına bir madde), aşama, kategori, emniyet seviyesi (DAL; ayarda liste varsa),
//  sahip (üye seçici), gizlilik (yalnız yükseltme). `locked` (kabul edilmiş / kapalı / geçersiz) iken içerik
//  alanları salt okunur ve nedeni yazılır; sahip ve gizlilik yine değişebilir. Yalnız değişen alanlar gider.
// ============================================================================
import { useEffect, useMemo, useState } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Button, Input, Select } from '../ui/index.js'
import RichTextEditor from '../common/RichTextEditor.jsx'
import { clearanceChoices, clearanceDisplay } from '../../utils/clearance.js'
import { hazardErrorText } from './hazardErrors.js'
import { safetyLevelLabel } from '../../utils/hazardUtils.js'

const lines = (list) => (list || []).join('\n')
const toList = (s) =>
  String(s || '')
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean)

const FIELD_AREA =
  'ui-focus w-full rounded-md border border-ui-field bg-ui-surface px-2.5 py-1.5 text-[13px] text-ui-text disabled:opacity-60'

function toDraft(h) {
  return {
    title: h.title || '',
    description: h.description || '',
    causes: lines(h.causes),
    effects: lines(h.effects),
    phase: h.phase || '',
    category: h.category || '',
    safetyLevel: h.safetyLevel || '',
    ownerId: h.ownerId || '',
    clearanceLevel: h.clearanceLevel || 1,
  }
}

/** Taslak ile kayıt arasındaki farktan PATCH gövdesi (yalnız değişen alanlar). */
export function buildPatch(draft, h) {
  const base = toDraft(h)
  const p = {}
  if (draft.title.trim() !== base.title) p.title = draft.title.trim()
  if (draft.description !== base.description) p.description = draft.description
  if (JSON.stringify(toList(draft.causes)) !== JSON.stringify(h.causes || []))
    p.causes = toList(draft.causes)
  if (JSON.stringify(toList(draft.effects)) !== JSON.stringify(h.effects || []))
    p.effects = toList(draft.effects)
  if (draft.phase.trim() !== base.phase) p.phase = draft.phase.trim()
  if (draft.category.trim() !== base.category) p.category = draft.category.trim()
  if (draft.safetyLevel !== base.safetyLevel) p.safetyLevel = draft.safetyLevel || null
  if (draft.ownerId !== base.ownerId) p.ownerId = draft.ownerId || null
  if (Number(draft.clearanceLevel) !== base.clearanceLevel)
    p.clearanceLevel = Number(draft.clearanceLevel)
  return p
}

export default function HazardGeneralTab({ hazard, settings, canEdit, locked, onSave }) {
  const { t, lang } = useLang()
  const { assignees } = useApp()
  const [draft, setDraft] = useState(() => toDraft(hazard))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    setDraft(toDraft(hazard))
    setError('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hazard.id, hazard.version])

  const patch = useMemo(() => buildPatch(draft, hazard), [draft, hazard])
  const dirty = Object.keys(patch).length > 0
  const contentRo = !canEdit || locked
  const metaRo = !canEdit
  const set = (k, v) => {
    setSaved(false)
    setDraft((d) => ({ ...d, [k]: v }))
  }
  const levels = settings?.safetyLevels || []
  const currentLevel = hazard.clearanceLevel ?? 1
  const clearanceOptions = clearanceChoices(currentLevel).filter((l) => l >= currentLevel)
  const owners = useMemo(() => {
    const list = [...(assignees || [])]
    if (hazard.ownerId && !list.some((a) => a.id === hazard.ownerId))
      list.push({ id: hazard.ownerId, name: hazard.ownerName || hazard.ownerId })
    return list
  }, [assignees, hazard.ownerId, hazard.ownerName])

  const save = async () => {
    setBusy(true)
    setError('')
    try {
      await onSave(patch)
      setSaved(true)
    } catch (err) {
      setError(hazardErrorText(err, t, t('form.saveError')))
    } finally {
      setBusy(false)
    }
  }

  const lab = (k) => <span className="mb-1 block text-xs font-semibold text-ui-text-2">{t(k)}</span>

  return (
    <div className="space-y-3" data-testid="hazard-general">
      {locked && (
        <p
          role="note"
          data-testid="hazard-locked-note"
          className="rounded-md border border-ui-warn/40 bg-ui-warn-bg px-3 py-1.5 text-[13px] font-medium text-ui-warn"
        >
          <span aria-hidden="true">🔒 </span>
          {t('hz.locked', { status: t(`hz.status.${hazard.status}`) })}
        </p>
      )}
      <label className="block">
        {lab('hz.f.title')}
        <Input
          value={draft.title}
          maxLength={300}
          disabled={contentRo}
          onChange={(e) => set('title', e.target.value)}
          data-testid="hazard-title"
        />
      </label>
      <div>
        {lab('hz.f.description')}
        <RichTextEditor
          value={draft.description}
          onChange={(v) => set('description', v)}
          readOnly={contentRo}
          minHeight={140}
          ariaLabel={t('hz.f.description')}
          emptyText={t('hz.f.descriptionEmpty')}
          itemClearance={hazard.clearanceLevel}
        />
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="block">
          {lab('hz.f.causes')}
          <textarea
            rows={4}
            className={FIELD_AREA}
            value={draft.causes}
            disabled={contentRo}
            onChange={(e) => set('causes', e.target.value)}
            data-testid="hazard-causes"
          />
          <span className="text-[11px] text-ui-text-3">{t('hz.f.linesHint')}</span>
        </label>
        <label className="block">
          {lab('hz.f.effects')}
          <textarea
            rows={4}
            className={FIELD_AREA}
            value={draft.effects}
            disabled={contentRo}
            onChange={(e) => set('effects', e.target.value)}
            data-testid="hazard-effects"
          />
          <span className="text-[11px] text-ui-text-3">{t('hz.f.linesHint')}</span>
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="block">
          {lab('hz.f.phase')}
          <Input
            value={draft.phase}
            maxLength={200}
            disabled={contentRo}
            onChange={(e) => set('phase', e.target.value)}
            data-testid="hazard-phase"
          />
        </label>
        <label className="block">
          {lab('hz.f.category')}
          <Input
            value={draft.category}
            maxLength={200}
            disabled={contentRo}
            onChange={(e) => set('category', e.target.value)}
            data-testid="hazard-category"
          />
        </label>
        {(levels.length > 0 || draft.safetyLevel) && (
          <label className="block">
            {lab('hz.f.safetyLevel')}
            <Select
              value={draft.safetyLevel}
              disabled={contentRo}
              onChange={(e) => set('safetyLevel', e.target.value)}
              data-testid="hazard-safety-level"
            >
              <option value="">{t('hz.f.none')}</option>
              {levels.map((l) => (
                <option key={l.key} value={l.key}>
                  {safetyLevelLabel(l, lang)}
                </option>
              ))}
              {draft.safetyLevel && !levels.some((l) => l.key === draft.safetyLevel) && (
                <option value={draft.safetyLevel}>{draft.safetyLevel}</option>
              )}
            </Select>
          </label>
        )}
        <label className="block">
          {lab('hz.f.owner')}
          <Select
            value={draft.ownerId}
            disabled={metaRo}
            onChange={(e) => set('ownerId', e.target.value)}
            data-testid="hazard-owner"
          >
            <option value="">{t('hz.f.none')}</option>
            {owners.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </label>
        <label className="block">
          {lab('hz.f.clearance')}
          <Select
            value={String(draft.clearanceLevel)}
            disabled={metaRo || clearanceOptions.length <= 1}
            onChange={(e) => set('clearanceLevel', Number(e.target.value))}
            data-testid="hazard-clearance"
          >
            {clearanceOptions.map((l) => (
              <option key={l} value={l}>
                {clearanceDisplay(l, t)}
              </option>
            ))}
          </Select>
          <span className="text-[11px] text-ui-text-3">{t('hz.f.clearanceHint')}</span>
        </label>
      </div>
      {error && (
        <p
          role="alert"
          className="text-[13px] font-medium text-ui-err"
          data-testid="hazard-general-error"
        >
          {error}
        </p>
      )}
      {canEdit && (
        <div className="flex items-center gap-3">
          <Button
            variant="primary"
            onClick={save}
            loading={busy}
            disabled={!dirty || !draft.title.trim()}
            data-testid="hazard-save"
          >
            {t('hz.save')}
          </Button>
          {saved && !dirty && (
            <span role="status" className="text-[13px] text-ui-ok">
              {t('hz.saved')}
            </span>
          )}
        </div>
      )}
    </div>
  )
}
