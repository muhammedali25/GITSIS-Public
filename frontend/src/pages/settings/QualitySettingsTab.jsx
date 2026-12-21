// ============================================================================
//  QualitySettingsTab.jsx — Proje ayarları › "Yazım kalitesi" (14 §6): kurallar (açık / kapalı,
//  ciddiyet), zorunluluk kipi kuralı, proje belirsiz sözcükleri (JSON içe / dışa aktarma), EARS kipi,
//  eşikler ve yinelenme eşiği. Okuma her üyeye; değiştirmek proje yürütücüsüne (gerekçe zorunlu).
//  Ayar değişince kayıtlı sonuçlar bayat sayılır (yeniden çözümleme gerekmez, okunurken yenilenir).
// ============================================================================
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useProject } from '../../context/ProjectContext.jsx'
import { Button, Input, Select } from '../../components/ui/index.js'
import SeverityBadge from '../../components/quality/SeverityBadge.jsx'
import { RULE_IDS, SEVERITIES, ruleKey } from '../../components/quality/qualityUtils.js'
import {
  getAmbiguityWords,
  getQualityRules,
  getQualitySettings,
  importAmbiguityWords,
  putQualitySettings,
} from '../../services/qualityService.js'
import { saveBlob } from '../../utils/download.js'
import { errorText } from '../../utils/errors.js'

const LEVELS = ['user', 'system', 'subsystem', 'other']
const MIN_REASON = 3

const wordsToText = (list) => (list || []).join('\n')
const textToWords = (s) => [
  ...new Set(
    String(s || '')
      .split(/\r?\n/)
      .map((w) => w.trim())
      .filter(Boolean),
  ),
]

/** Düzenleme biçimi -> sunucuya gidecek ayar (yalnız varsayılandan farklı kural geçersiz kılmaları). */
export function buildSettings(form, rules) {
  const overrides = {}
  for (const r of rules || []) {
    const o = form.rules[r.id]
    if (!o) continue
    const out = {}
    if (o.enabled === false) out.enabled = false
    if (o.severity && o.severity !== r.severity) out.severity = o.severity
    if (Object.keys(out).length) overrides[r.id] = out
  }
  return {
    enabled: form.enabled,
    language: form.language,
    rules: overrides,
    obligationConvention: form.obligationConvention,
    ambiguityWords: { tr: textToWords(form.wordsTr), en: textToWords(form.wordsEn) },
    ears: form.ears,
    maxSentenceWords: Number(form.maxSentenceWords),
    minDescriptionChars: Number(form.minDescriptionChars),
    requireVerificationMethod: form.requireVerificationMethod,
    requireRationale: form.requireRationale,
    rationaleAttribute: form.rationaleAttribute,
    duplicateThreshold: Number(form.duplicateThreshold),
    designWordLevels: form.designWordLevels,
  }
}

function toForm(s) {
  return {
    enabled: s.enabled !== false,
    language: s.language || 'auto',
    rules: Object.fromEntries(Object.entries(s.rules || {}).map(([k, v]) => [k, { ...v }])),
    obligationConvention: { tr: 'any', en: 'any', ...(s.obligationConvention || {}) },
    wordsTr: wordsToText(s.ambiguityWords?.tr),
    wordsEn: wordsToText(s.ambiguityWords?.en),
    ears: Boolean(s.ears),
    maxSentenceWords: s.maxSentenceWords ?? 40,
    minDescriptionChars: s.minDescriptionChars ?? 10,
    requireVerificationMethod: Boolean(s.requireVerificationMethod),
    requireRationale: Boolean(s.requireRationale),
    rationaleAttribute: s.rationaleAttribute || 'rationale',
    duplicateThreshold: s.duplicateThreshold ?? 0.85,
    designWordLevels: s.designWordLevels || ['user', 'system'],
  }
}

function Check({ id, checked, onChange, disabled, label, hint }) {
  return (
    <label htmlFor={id} className="flex items-start gap-2 text-[13px]">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        data-testid={id}
        className="mt-0.5 h-4 w-4"
      />
      <span>
        <span className="font-semibold text-ui-text">{label}</span>
        {hint && <span className="block text-xs text-ui-text-3">{hint}</span>}
      </span>
    </label>
  )
}

export default function QualitySettingsTab() {
  const { activeProjectId: pid } = useProject()
  const { isProjectLead } = useAuth()
  const { t } = useLang()
  const [rules, setRules] = useState([])
  const [saved, setSaved] = useState(null)
  const [form, setForm] = useState(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [importMode, setImportMode] = useState('merge')
  // F2-15: GET'in settingsHash'i kayıtta expectedHash olarak gider (arada değişirse 409).
  const [hash, setHash] = useState(null)
  const fileRef = useRef(null)
  const ro = !isProjectLead

  const load = useCallback(async () => {
    if (!pid) return
    try {
      const [s, r] = await Promise.all([getQualitySettings(pid), getQualityRules(pid)])
      setRules(r.rules || [])
      setHash(typeof s.settingsHash === 'string' ? s.settingsHash : null)
      const f = toForm(s.settings)
      setSaved(f)
      setForm(f)
      setReason('')
    } catch (e) {
      setError(errorText(e, t, t('qs.loadError')))
    }
  }, [pid, t])
  useEffect(() => {
    load()
  }, [load])

  const dirty = useMemo(
    () => form && saved && JSON.stringify(form) !== JSON.stringify(saved),
    [form, saved],
  )
  if (!form)
    return error ? (
      <p role="alert" className="text-sm text-ui-err">
        {error}
      </p>
    ) : (
      <p className="text-sm text-ui-text-3">{t('rte.loading')}</p>
    )

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))
  const setRule = (id, patch) =>
    setForm((f) => ({ ...f, rules: { ...f.rules, [id]: { ...(f.rules[id] || {}), ...patch } } }))
  const numOk =
    Number.isInteger(Number(form.maxSentenceWords)) &&
    Number(form.maxSentenceWords) >= 5 &&
    Number.isInteger(Number(form.minDescriptionChars)) &&
    Number(form.minDescriptionChars) >= 0 &&
    Number(form.duplicateThreshold) >= 0.5 &&
    Number(form.duplicateThreshold) <= 1
  const reasonOk = reason.trim().length >= MIN_REASON

  const save = async (e) => {
    e.preventDefault()
    if (!dirty || !numOk || !reasonOk || busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await putQualitySettings(pid, buildSettings(form, rules), reason.trim(), hash ?? undefined)
      await load()
      setNotice(t('qs.saved'))
    } catch (err) {
      if (err?.code === 'VERSION_CONFLICT') {
        // Taslak korunur; karşılaştırma tabanı ve özet tazelenir, kullanıcıya söylenir.
        try {
          const fresh = await getQualitySettings(pid)
          setHash(typeof fresh.settingsHash === 'string' ? fresh.settingsHash : null)
          setSaved(toForm(fresh.settings))
        } catch {
          /* tazelenemedi: taslak yine korunur */
        }
        setError(t('tur2.conflict.draftKept'))
        return
      }
      setError(errorText(err, t, t('form.saveError')))
    } finally {
      setBusy(false)
    }
  }

  const exportWords = async () => {
    try {
      const res = await getAmbiguityWords(pid)
      saveBlob(
        new Blob([JSON.stringify(res, null, 2)], { type: 'application/json' }),
        'belirsiz-sozcukler.json',
      )
    } catch (err) {
      setError(errorText(err, t, t('qs.loadError')))
    }
  }
  const importWords = async (file) => {
    if (!file) return
    setError('')
    setNotice('')
    try {
      const parsed = JSON.parse(await file.text())
      const words = parsed?.words || parsed
      if (!Array.isArray(words?.tr) && !Array.isArray(words?.en)) throw new Error('format')
      if (!reasonOk) {
        setError(t('qs.words.needReason'))
        return
      }
      await importAmbiguityWords(pid, words, importMode, reason.trim())
      // Yalnız sözcük listeleri birleştirilir: kaydedilmemiş eşik / kural düzenlemeleri korunur.
      const fresh = await getQualitySettings(pid)
      setHash(typeof fresh.settingsHash === 'string' ? fresh.settingsHash : null)
      const f = toForm(fresh.settings)
      const words2 = { wordsTr: f.wordsTr, wordsEn: f.wordsEn }
      setSaved((cur) => ({ ...(cur || f), ...words2 }))
      setForm((cur) => ({ ...(cur || f), ...words2 }))
      setNotice(t('qs.words.imported'))
    } catch (err) {
      setError(
        err?.message === 'format' || err instanceof SyntaxError
          ? t('qs.words.badFile')
          : errorText(err, t, t('form.saveError')),
      )
    } finally {
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const card = 'rounded-lg border border-ui-line bg-ui-surface p-4'
  const h = 'text-sm font-bold text-ui-text'
  return (
    <form onSubmit={save} className="space-y-4" data-testid="quality-settings">
      <section className={card}>
        <h2 className={h}>{t('qs.title')}</h2>
        <p className="text-[13px] text-ui-text-3">{ro ? t('qs.readOnly') : t('qs.desc')}</p>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <Check
            id="qs-enabled"
            checked={form.enabled}
            disabled={ro}
            onChange={(v) => set('enabled', v)}
            label={t('qs.enabled')}
            hint={t('qs.enabledHint')}
          />
          <Check
            id="qs-ears"
            checked={form.ears}
            disabled={ro}
            onChange={(v) => set('ears', v)}
            label={t('qs.ears')}
            hint={t('qs.earsHint')}
          />
          <Check
            id="qs-method"
            checked={form.requireVerificationMethod}
            disabled={ro}
            onChange={(v) => set('requireVerificationMethod', v)}
            label={t('qs.requireMethod')}
          />
          <Check
            id="qs-rationale"
            checked={form.requireRationale}
            disabled={ro}
            onChange={(v) => set('requireRationale', v)}
            label={t('qs.requireRationale')}
            hint={t('qs.requireRationaleHint')}
          />
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block text-xs font-semibold text-ui-text-2">
            {t('qs.language')}
            <Select
              value={form.language}
              disabled={ro}
              onChange={(e) => set('language', e.target.value)}
              data-testid="qs-language"
            >
              {['auto', 'tr', 'en'].map((l) => (
                <option key={l} value={l}>
                  {t(`qs.language.${l}`)}
                </option>
              ))}
            </Select>
          </label>
          <label className="block text-xs font-semibold text-ui-text-2">
            {t('qs.conv.tr')}
            <Select
              value={form.obligationConvention.tr}
              disabled={ro}
              onChange={(e) =>
                set('obligationConvention', { ...form.obligationConvention, tr: e.target.value })
              }
              data-testid="qs-conv-tr"
            >
              {['any', 'meli', 'ecek'].map((v) => (
                <option key={v} value={v}>
                  {t(`qs.conv.tr.${v}`)}
                </option>
              ))}
            </Select>
          </label>
          <label className="block text-xs font-semibold text-ui-text-2">
            {t('qs.conv.en')}
            <Select
              value={form.obligationConvention.en}
              disabled={ro}
              onChange={(e) =>
                set('obligationConvention', { ...form.obligationConvention, en: e.target.value })
              }
              data-testid="qs-conv-en"
            >
              {['any', 'shall', 'must'].map((v) => (
                <option key={v} value={v}>
                  {t(`qs.conv.en.${v}`)}
                </option>
              ))}
            </Select>
          </label>
          <label className="block text-xs font-semibold text-ui-text-2">
            {t('qs.rationaleAttr')}
            <Input
              value={form.rationaleAttribute}
              disabled={ro}
              onChange={(e) => set('rationaleAttribute', e.target.value)}
              data-testid="qs-rationale-attr"
            />
          </label>
          <label className="block text-xs font-semibold text-ui-text-2">
            {t('qs.maxWords')}
            <Input
              type="number"
              min={5}
              value={form.maxSentenceWords}
              disabled={ro}
              onChange={(e) => set('maxSentenceWords', e.target.value)}
              data-testid="qs-max-words"
            />
          </label>
          <label className="block text-xs font-semibold text-ui-text-2">
            {t('qs.minChars')}
            <Input
              type="number"
              min={0}
              value={form.minDescriptionChars}
              disabled={ro}
              onChange={(e) => set('minDescriptionChars', e.target.value)}
              data-testid="qs-min-chars"
            />
          </label>
          <label className="block text-xs font-semibold text-ui-text-2">
            {t('qs.dupThreshold')}
            <Input
              type="number"
              min={0.5}
              max={1}
              step={0.01}
              value={form.duplicateThreshold}
              disabled={ro}
              onChange={(e) => set('duplicateThreshold', e.target.value)}
              data-testid="qs-dup-threshold"
            />
          </label>
          <fieldset className="text-xs font-semibold text-ui-text-2">
            <legend>{t('qs.designLevels')}</legend>
            <div className="mt-1 flex flex-wrap gap-2">
              {LEVELS.map((l) => (
                <label key={l} className="flex items-center gap-1 font-normal">
                  <input
                    type="checkbox"
                    disabled={ro}
                    checked={form.designWordLevels.includes(l)}
                    onChange={(e) =>
                      set(
                        'designWordLevels',
                        e.target.checked
                          ? [...form.designWordLevels, l]
                          : form.designWordLevels.filter((x) => x !== l),
                      )
                    }
                    data-testid={`qs-level-${l}`}
                  />
                  {t(`qs.level.${l}`)}
                </label>
              ))}
            </div>
          </fieldset>
        </div>
        {!numOk && (
          <p role="alert" className="mt-2 text-xs text-ui-err" data-testid="qs-num-error">
            {t('qs.numInvalid')}
          </p>
        )}
      </section>

      <section className={card}>
        <h2 className={h}>{t('qs.rules')}</h2>
        <p className="text-[13px] text-ui-text-3">{t('qs.rulesDesc')}</p>
        <div className="mt-2 overflow-hidden rounded-lg border border-ui-line">
          <table className="w-full text-[13px]" data-testid="qs-rules">
            <thead className="bg-ui-surface-2 text-xs text-ui-text-2">
              <tr>
                <th scope="col" className="px-3 py-1.5 text-left">
                  {t('qs.col.on')}
                </th>
                <th scope="col" className="px-3 py-1.5 text-left">
                  {t('qs.col.rule')}
                </th>
                <th scope="col" className="px-3 py-1.5 text-left">
                  {t('qs.col.default')}
                </th>
                <th scope="col" className="px-3 py-1.5 text-left">
                  {t('qs.col.severity')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ui-line">
              {(rules.length ? rules : RULE_IDS.map((id) => ({ id, severity: 'minor' }))).map(
                (r) => {
                  const o = form.rules[r.id] || {}
                  const on = o.enabled !== false
                  const sev = o.severity || r.severity
                  return (
                    <tr
                      key={r.id}
                      data-testid={`qs-rule-${r.id}`}
                      className={on ? '' : 'opacity-60'}
                    >
                      <td className="px-3 py-1.5">
                        <label className="ui-check-hit">
                          <input
                            type="checkbox"
                            checked={on}
                            disabled={ro}
                            aria-label={`${r.id} ${t('qs.col.on')}`}
                            onChange={(e) => setRule(r.id, { enabled: e.target.checked })}
                            data-testid={`qs-rule-on-${r.id}`}
                          />
                        </label>
                      </td>
                      <td className="px-3 py-1.5">
                        <span className="font-mono text-xs font-bold text-ui-text-3">{r.id}</span>{' '}
                        {t(ruleKey(r.id)) === ruleKey(r.id) ? '' : t(ruleKey(r.id))}
                        {r.gtwr && <span className="ml-1 text-xs text-ui-text-3">· {r.gtwr}</span>}
                      </td>
                      <td className="px-3 py-1.5">
                        <SeverityBadge severity={r.severity} />
                      </td>
                      <td className="px-3 py-1.5">
                        <Select
                          value={sev}
                          disabled={ro || !on}
                          aria-label={`${r.id} ${t('qs.col.severity')}`}
                          onChange={(e) => setRule(r.id, { severity: e.target.value })}
                          className="!w-auto"
                          data-testid={`qs-rule-sev-${r.id}`}
                        >
                          {SEVERITIES.filter((s) => !r.advisory || s !== 'blocking').map((s) => (
                            <option key={s} value={s}>
                              {t(`qa.sev.${s}`)}
                            </option>
                          ))}
                        </Select>
                      </td>
                    </tr>
                  )
                },
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className={card}>
        <h2 className={h}>{t('qs.words')}</h2>
        <p className="text-[13px] text-ui-text-3">{t('qs.wordsDesc')}</p>
        <div className="mt-2 grid gap-3 md:grid-cols-2">
          <label className="block text-xs font-semibold text-ui-text-2">
            {t('qs.words.tr')}
            <textarea
              rows={5}
              value={form.wordsTr}
              disabled={ro}
              onChange={(e) => set('wordsTr', e.target.value)}
              data-testid="qs-words-tr"
              className="mt-1 w-full rounded-md border border-ui-field bg-ui-surface px-2 py-1 font-mono text-[13px]"
            />
          </label>
          <label className="block text-xs font-semibold text-ui-text-2">
            {t('qs.words.en')}
            <textarea
              rows={5}
              value={form.wordsEn}
              disabled={ro}
              onChange={(e) => set('wordsEn', e.target.value)}
              data-testid="qs-words-en"
              className="mt-1 w-full rounded-md border border-ui-field bg-ui-surface px-2 py-1 font-mono text-[13px]"
            />
          </label>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={exportWords} data-testid="qs-words-export">
            {t('qs.words.export')}
          </Button>
          {!ro && (
            <>
              <Select
                aria-label={t('qs.words.mode')}
                value={importMode}
                onChange={(e) => setImportMode(e.target.value)}
                className="!w-auto"
                data-testid="qs-words-mode"
              >
                <option value="merge">{t('qs.words.merge')}</option>
                <option value="replace">{t('qs.words.replace')}</option>
              </Select>
              <input
                ref={fileRef}
                type="file"
                accept="application/json,.json"
                aria-label={t('qs.words.import')}
                onChange={(e) => importWords(e.target.files?.[0])}
                data-testid="qs-words-import"
                className="text-xs"
              />
            </>
          )}
        </div>
      </section>

      {!ro && (
        <section className={card}>
          <label className="block text-sm font-medium text-ui-text-2">
            {t('qs.reason')}
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t('qs.reasonPh')}
              data-testid="qs-reason"
            />
          </label>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button
              type="submit"
              variant="primary"
              disabled={!dirty || !numOk || !reasonOk}
              loading={busy}
              data-testid="qs-save"
            >
              {t('qs.save')}
            </Button>
            {notice && (
              <span role="status" className="text-sm text-ui-ok" data-testid="qs-notice">
                {notice}
              </span>
            )}
          </div>
        </section>
      )}
      {error && (
        <p role="alert" data-testid="qs-error" className="text-sm text-ui-err">
          {error}
        </p>
      )}
    </form>
  )
}
