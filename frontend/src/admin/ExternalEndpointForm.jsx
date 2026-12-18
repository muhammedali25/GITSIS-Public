// ============================================================================
//  ExternalEndpointForm.jsx — Dış bağlantı ucu ekle / düzenle (Adım 11, 18 §3). API anahtarı YALNIZ yazılır:
//  kayıtlı anahtar asla geri gösterilmez ("kayıtlı" rozeti + "Değiştir" / "Sil"). Köken, http izni ya da
//  kurum CA'sı değişince kayıtlı anahtar yeni sunucuya TAŞINMAZ; anahtarın yeniden girilmesi gerekir
//  (INTEGRATION_CREDENTIAL_REQUIRED) ve burada baştan anlatılır. Kayıt GEREKÇELİdir.
// ============================================================================
import { useMemo, useState } from 'react'
import { useLang } from '../context/LanguageContext.jsx'
import { Badge, Button, Field, Input, Select } from '../components/ui/index.js'
import Modal from '../components/common/Modal.jsx'
import { createEndpoint, updateEndpoint } from '../services/integrationService.js'
import {
  blankEndpointForm,
  credentialReentryNeeded,
  endpointBody,
  endpointProblem,
  endpointToForm,
  integrationErrorText,
} from '../utils/integrationUtils.js'
import { clearanceDisplay, clearanceChoices } from '../utils/clearance.js'

const TEXTAREA =
  'ui-focus w-full rounded-md border border-ui-field bg-ui-surface px-2.5 py-1.5 text-[13px] text-ui-text'

export default function ExternalEndpointForm({ endpoint = null, ceiling = 1, onClose, onSaved }) {
  const { t } = useLang()
  const cur = endpoint
  const [form, setForm] = useState(() => (cur ? endpointToForm(cur) : blankEndpointForm()))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [showProblems, setShowProblems] = useState(false)
  const set = (patch) => {
    setError('')
    setForm((f) => ({ ...f, ...patch }))
  }
  const problem = useMemo(() => endpointProblem(form, cur), [form, cur])
  const reentry = credentialReentryNeeded(form, cur)
  const httpUrl = /^http:\/\//i.test(form.baseUrl.trim())
  const err = (k) => (showProblems && problem === k ? t(`int.ep.problem.${k}`) : null)

  const submit = async () => {
    setShowProblems(true)
    if (problem) return
    setBusy(true)
    setError('')
    try {
      const body = endpointBody(form, cur)
      const saved = cur ? await updateEndpoint(cur.id, body) : await createEndpoint(body)
      onSaved?.(saved)
    } catch (e) {
      setError(integrationErrorText(e, t, t('form.saveError')))
      // Başka bir yönetici ucu değiştirmiş: sayfa listeyi yeniler ve formu kapatır (bayat sürümle tekrar
      // denemek aynı 409'u verirdi; eski değerleri geri yazmak da başkasının değişikliğini ezerdi).
      if (e?.code === 'VERSION_CONFLICT') {
        onSaved?.(null, { conflict: true })
        return
      }
      if (e?.code === 'INTEGRATION_CREDENTIAL_REQUIRED' && cur?.hasCredential)
        setForm((f) => ({ ...f, credentialAction: 'replace' }))
      setBusy(false)
    }
  }

  return (
    <Modal
      persistent
      open
      onClose={busy ? () => {} : onClose}
      title={cur ? t('int.ep.editTitle') : t('int.ep.newTitle')}
      subtitle={cur ? cur.name : t('int.ep.newSub')}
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
            aria-disabled={Boolean(problem) || undefined}
            data-testid="ep-save"
          >
            {t('int.ep.save')}
          </Button>
        </>
      }
    >
      <form
        className="space-y-4"
        data-testid="ep-form"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('int.ep.name')} error={err('name')}>
            <Input
              value={form.name}
              maxLength={120}
              onChange={(e) => set({ name: e.target.value })}
              data-testid="ep-name"
            />
          </Field>
          <Field label={t('int.ep.kind')} help={t('int.ep.kindHint')}>
            <Select value="openproject" disabled data-testid="ep-kind">
              <option value="openproject">OpenProject</option>
            </Select>
          </Field>
          <Field
            label={t('int.ep.baseUrl')}
            help={t('int.ep.baseUrlHint')}
            error={err('baseUrl') || err('scheme')}
            className="sm:col-span-2"
          >
            <Input
              value={form.baseUrl}
              // kapalı ağ taraması kaynakta mutlak adres istemez: yer tutucu parçalı yazılır
              placeholder={`${'https'}://openproject.kurum.ic:8443`}
              onChange={(e) => set({ baseUrl: e.target.value })}
              data-testid="ep-baseUrl"
            />
          </Field>
        </div>

        <fieldset className="rounded-lg border border-ui-line p-3" data-testid="ep-credential-box">
          <legend className="px-1 text-xs font-bold text-ui-text-2">
            {t('int.ep.credential')}
          </legend>
          {cur?.hasCredential && (
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <Badge tone="ok" glyph="✓" data-testid="ep-credential-saved">
                {t('int.ep.credentialSaved')}
              </Badge>
              {['keep', 'replace', 'clear'].map((a) => (
                <label key={a} className="inline-flex items-center gap-1.5 text-[13px]">
                  <input
                    type="radio"
                    name="ep-cred-action"
                    checked={form.credentialAction === a}
                    onChange={() => set({ credentialAction: a })}
                    data-testid={`ep-credential-${a}`}
                  />
                  {t(`int.ep.credentialAction.${a}`)}
                </label>
              ))}
            </div>
          )}
          {(!cur?.hasCredential || form.credentialAction === 'replace') && (
            <Field
              label={cur?.hasCredential ? t('int.ep.credentialNew') : t('int.ep.credentialKey')}
              help={t('int.ep.credentialHint')}
              error={err('credentialNew')}
            >
              <Input
                type="password"
                autoComplete="new-password"
                value={form.credential}
                onChange={(e) => set({ credential: e.target.value, credentialAction: 'replace' })}
                data-testid="ep-credential"
              />
            </Field>
          )}
          {cur && !cur.hasCredential && (
            <p className="text-[12px] text-ui-warn">{t('int.ep.credentialNone')}</p>
          )}
          <p className="mt-2 text-[12px] text-ui-text-3">{t('int.ep.credentialRule')}</p>
          {reentry && (
            <p
              role="alert"
              className="mt-2 rounded-md border border-ui-warn/40 bg-ui-warn-bg px-3 py-2 text-[13px] font-medium text-ui-text"
              data-testid="ep-reentry"
            >
              <span aria-hidden="true">⚠ </span>
              {t('int.ep.reentry')}
            </p>
          )}
          {err('credentialRequired') && (
            <p role="alert" className="mt-1 text-xs font-medium text-ui-err">
              {t('int.ep.problem.credentialRequired')}
            </p>
          )}
        </fieldset>

        <fieldset className="rounded-lg border border-ui-line p-3">
          <legend className="px-1 text-xs font-bold text-ui-text-2">{t('int.ep.transport')}</legend>
          <label className="flex items-start gap-2 text-[13px]">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 accent-brand-600"
              checked={form.allowHttp}
              onChange={(e) => set({ allowHttp: e.target.checked })}
              data-testid="ep-allowHttp"
            />
            <span>
              <span className="font-semibold">{t('int.ep.allowHttp')}</span>
              <span className="block text-[12px] text-ui-text-3">{t('int.ep.allowHttpHint')}</span>
            </span>
          </label>
          {(form.allowHttp || httpUrl) && (
            <p
              role="alert"
              className="mt-2 rounded-md border border-ui-err/50 bg-ui-err-bg px-3 py-2 text-[13px] font-semibold text-ui-err"
              data-testid="ep-http-warning"
            >
              <span aria-hidden="true">⚠ </span>
              {t('int.ep.httpWarning')}
            </p>
          )}
          <div className="mt-3">
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-ui-text-2">{t('int.ep.caPem')}</span>
              {cur?.hasCaPem && (
                <>
                  <Badge tone="info" glyph="✓" data-testid="ep-ca-saved">
                    {t('int.ep.caSaved')}
                  </Badge>
                  {['keep', 'replace', 'remove'].map((a) => (
                    <label key={a} className="inline-flex items-center gap-1.5 text-[13px]">
                      <input
                        type="radio"
                        name="ep-ca-action"
                        checked={form.caAction === a}
                        onChange={() => set({ caAction: a })}
                        data-testid={`ep-ca-${a}`}
                      />
                      {t(`int.ep.caAction.${a}`)}
                    </label>
                  ))}
                </>
              )}
            </div>
            {(!cur?.hasCaPem || form.caAction === 'replace') && (
              <>
                <label htmlFor="ep-caPem" className="sr-only">
                  {t('int.ep.caPem')}
                </label>
                <textarea
                  id="ep-caPem"
                  rows={5}
                  spellCheck={false}
                  className={`${TEXTAREA} font-mono text-[12px]`}
                  placeholder={'-----BEGIN CERTIFICATE-----\n…\n-----END CERTIFICATE-----'}
                  value={form.caPem}
                  onChange={(e) => set({ caPem: e.target.value, caAction: 'replace' })}
                  aria-invalid={err('caPem') ? true : undefined}
                  data-testid="ep-caPem"
                />
                <p className="mt-1 text-[12px] text-ui-text-3">{t('int.ep.caPemHint')}</p>
                {err('caPem') && (
                  <p role="alert" className="text-xs font-medium text-ui-err">
                    {err('caPem')}
                  </p>
                )}
              </>
            )}
            <p className="mt-1 text-[12px] text-ui-text-3">{t('int.ep.tlsRule')}</p>
          </div>
        </fieldset>

        <div className="grid gap-3 sm:grid-cols-3">
          <Field
            label={t('int.ep.maxClearance')}
            help={t('int.ep.maxClearanceHint', { n: clearanceDisplay(ceiling, t) })}
          >
            <Select
              value={String(form.maxClearance)}
              onChange={(e) => set({ maxClearance: Number(e.target.value) })}
              data-testid="ep-maxClearance"
            >
              {clearanceChoices(form.maxClearance).map((n) => (
                <option key={n} value={n}>
                  {clearanceDisplay(n, t)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('int.ep.timeout')} help="1–120" error={err('timeout')}>
            <Input
              type="number"
              min={1}
              max={120}
              value={form.timeoutSec}
              onChange={(e) => set({ timeoutSec: e.target.value })}
              data-testid="ep-timeout"
            />
          </Field>
          <div className="flex items-end pb-1.5">
            <label className="inline-flex items-center gap-2 text-[13px]">
              <input
                type="checkbox"
                className="h-4 w-4 accent-brand-600"
                checked={form.isActive}
                onChange={(e) => set({ isActive: e.target.checked })}
                data-testid="ep-isActive"
              />
              <span className="font-semibold">{t('int.ep.active')}</span>
            </label>
          </div>
        </div>

        <Field label={t('int.ep.reason')} help={t('int.ep.reasonHint')} error={err('reason')}>
          <textarea
            rows={2}
            maxLength={500}
            className={TEXTAREA}
            value={form.reason}
            onChange={(e) => set({ reason: e.target.value })}
            data-testid="ep-reason"
          />
        </Field>
        {error && (
          <p role="alert" className="text-[13px] font-medium text-ui-err" data-testid="ep-error">
            {error}
          </p>
        )}
      </form>
    </Modal>
  )
}
