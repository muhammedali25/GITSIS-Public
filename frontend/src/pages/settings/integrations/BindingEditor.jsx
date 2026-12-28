// ============================================================================
//  BindingEditor.jsx — Proje ↔ dış proje bağlaması oluştur / düzenle (18 §4; yalnız proje lideri). Oluştururken
//  uç, dış proje kimliği ve yön seçilir; ardından düzenleme açılır: "Bağlamayı sına" dış taraftan proje, tip
//  ve durum listelerini getirir, eşleme bunlardan seçilir. Kayıt GEREKÇELİdir ve `version` ile gider (409
//  VERSION_CONFLICT ekranı yeniler). Dış çağrı yalnız "Bağlamayı sına" ile (yapılandırma anı) yapılır.
// ============================================================================
import { useMemo, useState } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import { Badge, Button, Field, Input, Select } from '../../../components/ui/index.js'
import Modal from '../../../components/common/Modal.jsx'
import MappingEditor from './MappingEditor.jsx'
import {
  DIRECTIONS,
  createBinding,
  testBinding,
  updateBinding,
} from '../../../services/integrationService.js'
import {
  draftToMapping,
  integrationErrorText,
  isExternalProjectId,
  mappingDirty,
  mappingProblem,
  mappingToDraft,
} from '../../../utils/integrationUtils.js'
import { clearanceDisplay } from '../../../utils/clearance.js'

const TEXTAREA =
  'ui-focus w-full rounded-md border border-ui-field bg-ui-surface px-2.5 py-1.5 text-[13px] text-ui-text'
const reasonOk = (r) => String(r || '').replace(/[^\p{L}\p{N}]/gu, '').length >= 3

export default function BindingEditor({
  projectId,
  binding = null,
  endpoints = [],
  onClose,
  onSaved,
}) {
  const { t } = useLang()
  const cur = binding
  const [endpointId, setEndpointId] = useState(cur?.endpointId || endpoints[0]?.id || '')
  const [extId, setExtId] = useState(cur?.externalProjectId || '')
  const [direction, setDirection] = useState(cur?.direction || 'both')
  const [draft, setDraft] = useState(() => mappingToDraft(cur?.mapping))
  const [remote, setRemote] = useState(null)
  const [testing, setTesting] = useState(false)
  const [testError, setTestError] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [shown, setShown] = useState(false)
  const ep = endpoints.find((e) => e.id === endpointId)
  // Sınama kayıtlı dış projeyi sınar; kimlik taslakta değiştiyse eldeki sonuç bayattır ve sınama kayıttan sonra yapılır.
  const extChanged = Boolean(cur) && extId !== cur.externalProjectId
  const problem = mappingProblem(draft)
  const extOk = isExternalProjectId(extId)

  const dirty = useMemo(
    () =>
      !cur ||
      extId !== cur.externalProjectId ||
      direction !== cur.direction ||
      mappingDirty(draft, cur.mapping),
    [cur, extId, direction, draft],
  )
  const canSave = extOk && !problem && reasonOk(reason) && dirty && (cur || endpointId)

  const runTest = async () => {
    setTesting(true)
    setTestError('')
    try {
      setRemote(await testBinding(projectId, cur.id))
    } catch (e) {
      setRemote(null)
      setTestError(integrationErrorText(e, t, t('int.bind.testFail')))
    } finally {
      setTesting(false)
    }
  }

  const save = async () => {
    setShown(true)
    if (!canSave) return
    setBusy(true)
    setError('')
    try {
      if (!cur) {
        const created = await createBinding(projectId, {
          endpointId,
          externalProjectId: extId.trim(),
          direction,
          mapping: draftToMapping(draft),
          reason: reason.trim(),
        })
        onSaved?.(created, { created: true })
      } else {
        const body = { version: cur.version, reason: reason.trim() }
        if (extId !== cur.externalProjectId) body.externalProjectId = extId.trim()
        if (direction !== cur.direction) body.direction = direction
        if (mappingDirty(draft, cur.mapping)) body.mapping = draftToMapping(draft)
        // "Bağlamayı sına" KAYITLI dış projeyi sınar: kimlik değiştiyse eski ad yazılmaz (yenisi sınamayla gelir).
        if (extId !== cur.externalProjectId) body.externalProjectName = ''
        else if (remote?.project?.name && remote.project.name !== cur.externalProjectName)
          body.externalProjectName = remote.project.name
        onSaved?.(await updateBinding(projectId, cur.id, body), { created: false })
      }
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
      title={cur ? t('int.bind.editTitle') : t('int.bind.newTitle')}
      subtitle={
        cur ? `${cur.endpoint?.name || ''} → ${cur.externalProjectId}` : t('int.bind.newSub')
      }
      maxWidth="max-w-4xl"
      footer={
        <>
          <Button
            variant="primary"
            onClick={save}
            loading={busy}
            aria-disabled={!canSave || undefined}
            data-testid="bind-save"
          >
            {cur ? t('int.bind.save') : t('int.bind.create')}
          </Button>
          <Button onClick={onClose} disabled={busy}>
            {t('form.cancel')}
          </Button>
        </>
      }
    >
      <div className="space-y-4" data-testid="binding-editor">
        <div className="grid gap-3 sm:grid-cols-3">
          {!cur && (
            <Field label={t('int.bind.endpoint')} help={t('int.bind.endpointHint')}>
              <Select
                value={endpointId}
                onChange={(e) => setEndpointId(e.target.value)}
                data-testid="bind-endpoint"
              >
                {endpoints.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field
            label={t('int.bind.externalProject')}
            help={t('int.bind.externalProjectHint')}
            error={shown && !extOk ? t('int.bind.externalProjectInvalid') : null}
          >
            <Input
              value={extId}
              onChange={(e) => {
                setExtId(e.target.value)
                setRemote(null)
                setTestError('')
              }}
              data-testid="bind-extId"
            />
          </Field>
          <Field label={t('int.bind.direction')}>
            <Select
              value={direction}
              onChange={(e) => setDirection(e.target.value)}
              data-testid="bind-direction"
            >
              {DIRECTIONS.map((d) => (
                <option key={d} value={d}>
                  {t(`int.bind.dir.${d}`)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <p className="text-[12px] text-ui-text-3">{t(`int.bind.dirHint.${direction}`)}</p>
        {ep && (
          <p className="text-[12px] text-ui-text-2" data-testid="bind-ceiling">
            {t('int.bind.ceiling', { level: clearanceDisplay(ep.effectiveMaxClearance, t) })}
          </p>
        )}

        {cur ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                onClick={runTest}
                loading={testing}
                disabled={extChanged}
                data-testid="bind-test"
              >
                {t('int.bind.test')}
              </Button>
              {extChanged && (
                <span className="text-[12px] text-ui-warn" data-testid="bind-test-stale">
                  {t('int.bind.testAfterSave')}
                </span>
              )}
              {remote && (
                <Badge tone="ok" glyph="✓" data-testid="bind-test-ok">
                  {t('int.bind.testOk', {
                    name: remote.project?.name || remote.project?.identifier || '',
                  })}
                </Badge>
              )}
              {testError && (
                <span
                  role="alert"
                  className="text-[13px] font-medium text-ui-err"
                  data-testid="bind-test-error"
                >
                  <span aria-hidden="true">✕ </span>
                  {testError}
                </span>
              )}
            </div>
            <MappingEditor draft={draft} onChange={setDraft} remote={remote} problem={problem} />
          </>
        ) : (
          <p className="rounded-md bg-ui-info-bg px-3 py-2 text-[12px] text-ui-info">
            {t('int.bind.mapAfterCreate')}
          </p>
        )}

        <Field
          label={t('int.bind.reason')}
          help={t('int.bind.reasonHint')}
          error={shown && !reasonOk(reason) ? t('int.bind.reasonRequired') : null}
        >
          <textarea
            rows={2}
            maxLength={500}
            className={TEXTAREA}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            data-testid="bind-reason"
          />
        </Field>
        {error && (
          <p role="alert" className="text-[13px] font-medium text-ui-err" data-testid="bind-error">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
