// ============================================================================
//  EnvironmentsTab.jsx — Test ortamları (16 §4): ad, açıklama, anahtar-değer yapılandırması (≤ 50 çift),
//  pasifleştirme (pasif ortam yeni döngüye seçilemez). Yönetim: proje lideri ya da test yazma izni.
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, Button } from '../ui/index.js'
import Modal from '../common/Modal.jsx'
import * as vs from '../../services/verificationService.js'
import { errorText } from '../../utils/errors.js'

const FIELD =
  'ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] text-ui-text'

/** "anahtar=değer" satırları <-> nesne. */
export const configToText = (c) =>
  Object.entries(c || {})
    .map(([k, v]) => `${k}=${v}`)
    .join('\n')
export function textToConfig(text) {
  const out = {}
  for (const line of String(text || '').split('\n')) {
    const i = line.indexOf('=')
    if (i < 1) continue
    const k = line.slice(0, i).trim()
    if (k)
      out[k.slice(0, 60)] = line
        .slice(i + 1)
        .trim()
        .slice(0, 500)
  }
  return out
}

function EnvDialog({ env, onClose, onSaved }) {
  const { t } = useLang()
  const { projectId } = useApp()
  const [name, setName] = useState(env?.name || '')
  const [description, setDescription] = useState(env?.description || '')
  const [config, setConfig] = useState(configToText(env?.configuration))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async () => {
    setBusy(true)
    setError('')
    try {
      const body = { name: name.trim(), description, configuration: textToConfig(config) }
      if (env?.id) await vs.updateEnvironment(projectId, env.id, body)
      else await vs.createEnvironment(projectId, body)
      onSaved()
    } catch (err) {
      setError(errorText(err, t, t('form.saveError')))
      setBusy(false)
    }
  }
  return (
    <Modal
      persistent
      open
      onClose={busy ? () => {} : onClose}
      title={env?.id ? t('s10.env.edit') : t('s10.env.new')}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            {t('form.cancel')}
          </Button>
          <Button
            variant="primary"
            onClick={submit}
            loading={busy}
            disabled={!name.trim()}
            data-testid="env-save"
          >
            {t('s10.env.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('s10.env.name')}
          </span>
          <input
            className={FIELD}
            value={name}
            maxLength={120}
            onChange={(e) => setName(e.target.value)}
            data-testid="env-name"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('s10.env.description')}
          </span>
          <input
            className={FIELD}
            value={description}
            maxLength={500}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-ui-text-2">
            {t('s10.env.config')}
          </span>
          <textarea
            rows={5}
            className="ui-focus w-full rounded-md border border-ui-field bg-ui-surface p-2 font-mono text-[12px] text-ui-text"
            value={config}
            onChange={(e) => setConfig(e.target.value)}
            data-testid="env-config"
          />
          <span className="text-[12px] text-ui-text-3">{t('s10.env.configHint')}</span>
        </label>
        {error && (
          <p role="alert" className="text-[13px] font-medium text-ui-err" data-testid="env-error">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}

export default function EnvironmentsTab({ canManage }) {
  const { t } = useLang()
  const { projectId } = useApp()
  const [state, setState] = useState({ loading: true, error: '', rows: [] })
  const [edit, setEdit] = useState(null) // null | {} | env
  const load = useCallback(async () => {
    try {
      const r = await vs.listEnvironments(projectId, { all: true })
      setState({ loading: false, error: '', rows: r?.data || [] })
    } catch (err) {
      setState({ loading: false, error: errorText(err, t, t('s10.env.loadError')), rows: [] })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId])
  useEffect(() => {
    load()
  }, [load])
  const toggle = async (env) => {
    try {
      await vs.updateEnvironment(projectId, env.id, { isActive: !env.isActive })
      await load()
    } catch (err) {
      setState((s) => ({ ...s, error: errorText(err, t, t('form.saveError')) }))
    }
  }
  return (
    <div className="space-y-3" data-testid="environments-tab">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] text-ui-text-2">{t('s10.env.hint')}</p>
        {canManage && (
          <Button variant="primary" size="sm" onClick={() => setEdit({})} data-testid="env-new">
            {t('s10.env.new')}
          </Button>
        )}
      </div>
      {state.error && (
        <p role="alert" className="text-[13px] text-ui-err">
          {state.error}
        </p>
      )}
      <div className="overflow-x-auto rounded-md border border-ui-line">
        <table className="w-full text-[13px]">
          <caption className="sr-only">{t('s10.env.title')}</caption>
          <thead className="bg-ui-surface-2 text-left text-[11px] uppercase tracking-wide text-ui-text-3">
            <tr>
              <th className="px-3 py-1.5">{t('s10.env.name')}</th>
              <th className="px-3 py-1.5">{t('s10.env.description')}</th>
              <th className="px-3 py-1.5">{t('s10.env.config')}</th>
              <th className="px-3 py-1.5" />
            </tr>
          </thead>
          <tbody className="divide-y divide-ui-line">
            {state.rows.map((e) => (
              <tr key={e.id} data-testid="env-row" data-active={e.isActive ? 'true' : 'false'}>
                <td className="px-3 py-1.5 font-semibold">
                  {e.name} {!e.isActive && <Badge tone="neutral">{t('s10.env.inactive')}</Badge>}
                </td>
                <td className="px-3 py-1.5 text-ui-text-2">{e.description || '—'}</td>
                <td className="px-3 py-1.5 font-mono text-[11px] text-ui-text-3">
                  {Object.keys(e.configuration || {}).length
                    ? Object.entries(e.configuration)
                        .slice(0, 3)
                        .map(([k, v]) => `${k}=${v}`)
                        .join(' · ')
                    : '—'}
                </td>
                <td className="px-3 py-1.5 text-right">
                  {canManage && (
                    <span className="inline-flex gap-1.5">
                      <Button size="sm" onClick={() => setEdit(e)} data-testid="env-edit">
                        {t('s10.env.edit')}
                      </Button>
                      <Button size="sm" onClick={() => toggle(e)} data-testid="env-toggle">
                        {e.isActive ? t('s10.env.deactivate') : t('s10.env.activate')}
                      </Button>
                    </span>
                  )}
                </td>
              </tr>
            ))}
            {!state.loading && state.rows.length === 0 && (
              <tr>
                <td colSpan={4} className="px-3 py-3 text-ui-text-3" data-testid="env-empty">
                  {t('s10.env.none')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {edit && (
        <EnvDialog
          env={edit}
          onClose={() => setEdit(null)}
          onSaved={async () => {
            setEdit(null)
            await load()
          }}
        />
      )}
    </div>
  )
}
