import HeadingHelp from '../components/common/HeadingHelp.jsx'
// ============================================================================
//  ExternalSystemsPage.jsx — Yönetim konsolu "Dış bağlantılar" (Adım 11, 18 §3, §11): OpenProject uçlarının
//  listesi (köken, etkin gizlilik tavanı, anahtar var / yok, son sınama, kuyruk sayaçları, bağlı proje),
//  ekle / düzenle / "Bağlantıyı sına" / pasifleştir / gerekçeli sil. Ürün kapalı ağda çalışır: bağlantı YALNIZ
//  burada tek tek tanımlanan iç ağ sunucusuna gider ve varsayılan KAPALIDIR — hiç uç yokken hiçbir dış çağrı
//  yapılmaz. API anahtarı hiçbir yerde gösterilmez. Güvenlik sınırı sunucudur (yalnız aktif admin).
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import { useLang } from '../context/LanguageContext.jsx'
import { Badge, Button, EmptyState } from '../components/ui/index.js'
import ReasonModal from '../components/common/ReasonModal.jsx'
import ExternalEndpointForm from './ExternalEndpointForm.jsx'
import {
  deleteEndpoint,
  listEndpoints,
  testEndpoint,
  updateEndpoint,
} from '../services/integrationService.js'
import { integrationErrorText, originOf } from '../utils/integrationUtils.js'
import { formatDateTime } from '../utils/format.js'
import { clearanceDisplay } from '../utils/clearance.js'

const JOB_KEYS = ['pending', 'running', 'done', 'dead']

function TestResult({ r, t }) {
  if (!r) return null
  return r.ok ? (
    <p
      role="status"
      className="mt-2 rounded-md border border-ui-ok/40 bg-ui-ok-bg px-3 py-1.5 text-[13px] text-ui-ok"
      data-testid="ep-test-ok"
    >
      <span aria-hidden="true">✓ </span>
      {t('int.test.ok')}
      {r.user ? ` — ${t('int.test.user', { name: r.user })}` : ''}
    </p>
  ) : (
    <p
      role="alert"
      className="mt-2 rounded-md border border-ui-err/40 bg-ui-err-bg px-3 py-1.5 text-[13px] text-ui-err"
      data-testid="ep-test-fail"
    >
      <span aria-hidden="true">✕ </span>
      {t('int.test.fail')}: {r.message}
      {r.code && <span className="ml-1 font-mono text-xs">({r.code})</span>}
    </p>
  )
}

export default function ExternalSystemsPage() {
  const { t } = useLang()
  const [st, setSt] = useState({ loading: true, data: null, error: '' })
  const [edit, setEdit] = useState(null) // null | 'new' | endpoint
  const [del, setDel] = useState(null)
  const [toggle, setToggle] = useState(null)
  const [tests, setTests] = useState({}) // id -> { ok, user } | { ok:false, message, code } | 'busy'
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const data = await listEndpoints()
      setSt({ loading: false, data, error: '' })
      return data
    } catch (err) {
      setSt({
        loading: false,
        data: null,
        error: integrationErrorText(err, t, t('int.ep.loadError')),
      })
      return null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    load()
  }, [load])

  const runTest = async (ep) => {
    setTests((m) => ({ ...m, [ep.id]: 'busy' }))
    try {
      const r = await testEndpoint(ep.id)
      setTests((m) => ({ ...m, [ep.id]: r }))
    } catch (err) {
      setTests((m) => ({
        ...m,
        [ep.id]: {
          ok: false,
          message: integrationErrorText(err, t, t('int.test.fail')),
          code: err?.code,
        },
      }))
    }
    load()
  }

  if (st.loading) return <p className="text-sm text-slate-500">{t('app.loading')}</p>
  if (st.error)
    return (
      <p role="alert" className="text-sm text-rose-600" data-testid="ext-error">
        {st.error}
      </p>
    )
  const { data } = st
  const rows = data?.data || []

  return (
    <div className="mx-auto max-w-5xl space-y-4" data-testid="external-systems-page">
      <section className="card p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <HeadingHelp title={t('int.ext.title')} help={t('int.ext.intro')}>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              {t('int.ext.title')}
            </h2>
          </HeadingHelp>
          <Badge tone="info" data-testid="ext-ceiling">
            {t('int.ext.ceiling', { level: clearanceDisplay(data.installationMaxClearance, t) })}
          </Badge>
          <div className="ml-auto">
            <Button variant="primary" onClick={() => setEdit('new')} data-testid="ext-add">
              {t('int.ext.add')}
            </Button>
          </div>
        </div>
        {data.disabled && (
          <p
            role="alert"
            className="rounded-md border border-ui-err/50 bg-ui-err-bg px-3 py-2 text-[13px] font-semibold text-ui-err"
            data-testid="ext-disabled"
          >
            <span aria-hidden="true">⚠ </span>
            {t('int.ext.disabled')}
          </p>
        )}
        {notice && (
          <p
            role="status"
            className="text-[13px] font-medium text-emerald-700 dark:text-emerald-300"
            data-testid="ext-notice"
          >
            {notice}
          </p>
        )}
        {error && (
          <p
            role="alert"
            className="text-[13px] font-medium text-rose-600"
            data-testid="ext-op-error"
          >
            {error}
          </p>
        )}
      </section>

      {rows.length === 0 ? (
        <section className="card" data-testid="ext-empty">
          <EmptyState title={t('int.ext.empty')} hint={t('int.ext.emptyHint')} />
        </section>
      ) : (
        <ul className="space-y-3" aria-label={t('int.ext.list')}>
          {rows.map((ep) => {
            const tr = tests[ep.id]
            const warnClearance = ep.effectiveMaxClearance < ep.maxClearance
            return (
              <li key={ep.id} className="card p-4 space-y-2" data-testid="ep-row" data-id={ep.id}>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="min-w-0 truncate text-sm font-bold text-slate-900 dark:text-white">
                    {ep.name}
                  </h3>
                  <Badge tone="neutral">OpenProject</Badge>
                  <Badge
                    tone={ep.isActive ? 'ok' : 'neutral'}
                    glyph={ep.isActive ? '●' : '○'}
                    data-testid="ep-active-badge"
                  >
                    {ep.isActive ? t('int.ep.stateActive') : t('int.ep.statePassive')}
                  </Badge>
                  {ep.allowHttp && (
                    <Badge tone="err" glyph="⚠" data-testid="ep-http-badge">
                      {t('int.ep.httpBadge')}
                    </Badge>
                  )}
                  <Badge
                    tone={ep.hasCredential ? 'ok' : 'warn'}
                    glyph={ep.hasCredential ? '✓' : '!'}
                    data-testid="ep-credential-badge"
                  >
                    {ep.hasCredential
                      ? t('int.ep.credentialSaved')
                      : t('int.ep.credentialNoneShort')}
                  </Badge>
                  {ep.hasCaPem && <Badge tone="info">{t('int.ep.caSaved')}</Badge>}
                </div>
                <dl className="grid gap-x-4 gap-y-1 text-[13px] sm:grid-cols-2">
                  <div className="flex gap-1">
                    <dt className="font-semibold text-slate-600 dark:text-slate-300">
                      {t('int.ep.origin')}:
                    </dt>
                    <dd className="min-w-0 break-all font-mono text-[12px]" data-testid="ep-origin">
                      {originOf(ep.baseUrl) || ep.baseUrl}
                    </dd>
                  </div>
                  <div className="flex gap-1">
                    <dt className="font-semibold text-slate-600 dark:text-slate-300">
                      {t('int.ep.effectiveCeiling')}:
                    </dt>
                    <dd data-testid="ep-ceiling">
                      {clearanceDisplay(ep.effectiveMaxClearance, t)}
                      {warnClearance && (
                        <span className="ml-1 text-[12px] text-ui-warn">
                          ({t('int.ep.ceilingCapped', { n: clearanceDisplay(ep.maxClearance, t) })})
                        </span>
                      )}
                    </dd>
                  </div>
                  <div className="flex gap-1">
                    <dt className="font-semibold text-slate-600 dark:text-slate-300">
                      {t('int.ep.lastTest')}:
                    </dt>
                    <dd data-testid="ep-last-test">
                      {ep.lastTestAt ? (
                        <>
                          <span aria-hidden="true">{ep.lastTestOk ? '✓ ' : '✕ '}</span>
                          {ep.lastTestOk ? t('int.ep.testOk') : t('int.ep.testFailed')} ·{' '}
                          {formatDateTime(ep.lastTestAt)}
                        </>
                      ) : (
                        t('int.ep.neverTested')
                      )}
                    </dd>
                  </div>
                  <div className="flex gap-1">
                    <dt className="font-semibold text-slate-600 dark:text-slate-300">
                      {t('int.ep.bindings')}:
                    </dt>
                    <dd data-testid="ep-bindings">{ep.bindings ?? 0}</dd>
                  </div>
                  <div className="flex flex-wrap items-center gap-1 sm:col-span-2">
                    <dt className="font-semibold text-slate-600 dark:text-slate-300">
                      {t('int.ep.queue')}:
                    </dt>
                    <dd className="flex flex-wrap gap-1" data-testid="ep-jobs">
                      {JOB_KEYS.map((k) => (
                        <Badge key={k} tone={k === 'dead' && ep.jobs?.[k] ? 'err' : 'neutral'}>
                          {t(`int.job.status.${k}`)}: {ep.jobs?.[k] ?? 0}
                        </Badge>
                      ))}
                    </dd>
                  </div>
                </dl>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    size="sm"
                    onClick={() => runTest(ep)}
                    loading={tr === 'busy'}
                    data-testid="ep-test"
                  >
                    {t('int.ep.test')}
                  </Button>
                  <Button size="sm" onClick={() => setEdit(ep)} data-testid="ep-edit">
                    {t('int.ep.edit')}
                  </Button>
                  <Button size="sm" onClick={() => setToggle(ep)} data-testid="ep-toggle">
                    {ep.isActive ? t('int.ep.deactivate') : t('int.ep.activate')}
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => setDel(ep)}
                    data-testid="ep-delete"
                  >
                    {t('int.ep.delete')}
                  </Button>
                </div>
                {tr && tr !== 'busy' && <TestResult r={tr} t={t} />}
              </li>
            )
          })}
        </ul>
      )}

      {edit && (
        <ExternalEndpointForm
          endpoint={edit === 'new' ? null : edit}
          ceiling={data.installationMaxClearance}
          onClose={() => setEdit(null)}
          onSaved={(_saved, info) => {
            if (info?.conflict) {
              setEdit(null)
              setNotice('')
              setError(t('int.ep.conflictReloaded'))
              load()
              return
            }
            setError('')
            setNotice(edit === 'new' ? t('int.ep.created') : t('int.ep.saved'))
            setEdit(null)
            load()
          }}
        />
      )}
      <ReasonModal
        open={Boolean(toggle)}
        onClose={() => setToggle(null)}
        onConfirm={async (reason) => {
          setError('')
          try {
            await updateEndpoint(toggle.id, {
              version: toggle.version,
              isActive: !toggle.isActive,
              reason,
            })
            setNotice(toggle.isActive ? t('int.ep.deactivated') : t('int.ep.activated'))
            setToggle(null)
            await load()
          } catch (err) {
            if (err?.code === 'VERSION_CONFLICT') {
              // Bayat satır yerine yenilenen satır: sonraki deneme güncel version ile gider.
              const fresh = (await load())?.data?.find((x) => x.id === toggle.id)
              if (!fresh || fresh.isActive !== toggle.isActive) {
                // Uç silinmiş ya da durumu başkasınca zaten değiştirilmiş: istenen iş kalmadı.
                setToggle(null)
                setError(t('int.ep.conflictReloaded'))
                return
              }
              setToggle(fresh)
            }
            throw err
          }
        }}
        title={toggle?.isActive ? t('int.ep.deactivateTitle') : t('int.ep.activateTitle')}
        itemLabel={toggle?.name}
        hint={toggle?.isActive ? t('int.ep.deactivateHint') : t('int.ep.activateHint')}
        confirmLabel={toggle?.isActive ? t('int.ep.deactivate') : t('int.ep.activate')}
        tone="primary"
      />
      <ReasonModal
        open={Boolean(del)}
        onClose={() => setDel(null)}
        onConfirm={async (reason) => {
          // Projeye bağlı uç silinemez (409 ENDPOINT_IN_USE): ileti pasifleştirmeyi önerir.
          await deleteEndpoint(del.id, reason)
          setNotice(t('int.ep.deleted'))
          setDel(null)
          await load()
        }}
        title={t('int.ep.deleteTitle')}
        itemLabel={del?.name}
        warning={t('int.ep.deleteWarning')}
        confirmLabel={t('int.ep.delete')}
      />
    </div>
  )
}
