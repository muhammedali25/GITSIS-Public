// ============================================================================
//  ExternalSystemsPage.jsx — Yönetim konsolu "Dış bağlantılar" (Adım 11, 18 §3, §11): OpenProject uçlarının
//  listesi (köken, etkin gizlilik tavanı, anahtar var / yok, son sınama, kuyruk sayaçları, bağlı proje),
//  ekle / düzenle / "Bağlantıyı sına" / pasifleştir / gerekçeli sil. Ürün kapalı ağda çalışır: bağlantı YALNIZ
//  burada tek tek tanımlanan iç ağ sunucusuna gider ve varsayılan KAPALIDIR — hiç uç yokken hiçbir dış çağrı
//  yapılmaz. API anahtarı hiçbir yerde gösterilmez. Güvenlik sınırı sunucudur (yalnız aktif admin).
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import { useLang } from '../context/LanguageContext.jsx'
import { ADMIN_ICONS, BAR_ICONS } from '../components/common/actionIcons.js'
import { IconTrash } from '../components/common/Icons.jsx'
import { Badge, EmptyState } from '../components/ui/index.js'
import { AdminAction, AdminCount, AdminLoading, AdminNote, RowButton } from './AdminParts.jsx'
import { IconPlug, IconPower } from './adminGlyphs.jsx'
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
const FACT_ID = {
  origin: 'ep-origin',
  effectiveCeiling: 'ep-ceiling',
  lastTest: 'ep-last-test',
  bindings: 'ep-bindings',
  queue: 'ep-jobs',
}

function TestResult({ r, t }) {
  if (!r) return null
  return r.ok ? (
    <AdminNote tone="ok" inline role="status" data-testid="ep-test-ok">
      {t('int.test.ok')}
      {r.user ? ` — ${t('int.test.user', { name: r.user })}` : ''}
    </AdminNote>
  ) : (
    <AdminNote tone="err" inline role="alert" data-testid="ep-test-fail">
      {t('int.test.fail')}: {r.message}
      {r.code && ` (${r.code})`}
    </AdminNote>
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

  if (st.loading) return <AdminLoading text={t('app.loading')} />
  if (st.error)
    return (
      <AdminNote tone="err" role="alert" data-testid="ext-error">
        {st.error}
      </AdminNote>
    )
  const { data } = st
  const rows = data?.data || []

  return (
    <div className="gx-admin-page" data-testid="external-systems-page">
      <AdminCount unit="adp.count.links" total={rows.length} />
      <AdminAction onClick={() => setEdit('new')} data-testid="ext-add">
        {t('int.ext.add')}
      </AdminAction>
      {data.disabled && (
        <AdminNote tone="err" role="alert" data-testid="ext-disabled">
          {t('int.ext.disabled')}
        </AdminNote>
      )}
      {notice && (
        <AdminNote tone="ok" role="status" data-testid="ext-notice">
          {notice}
        </AdminNote>
      )}
      {error && (
        <AdminNote tone="err" role="alert" data-testid="ext-op-error">
          {error}
        </AdminNote>
      )}
      <AdminNote tone="info" data-testid="ext-ceiling">
        {t('int.ext.ceiling', { level: clearanceDisplay(data.installationMaxClearance, t) })}
      </AdminNote>

      {rows.length === 0 ? (
        <section className="card flex flex-1 items-center justify-center" data-testid="ext-empty">
          <EmptyState
            icon={<ADMIN_ICONS.integrations size={32} />}
            title={t('int.ext.empty')}
            hint={<span data-testid="ext-purpose">{t('int.ext.purpose')}</span>}
          />
        </section>
      ) : (
        <ul className="card shrink-0 divide-y divide-ui-line" aria-label={t('int.ext.list')}>
          {rows.map((ep) => {
            const tr = tests[ep.id]
            const facts = [
              ['origin', originOf(ep.baseUrl) || ep.baseUrl],
              [
                'effectiveCeiling',
                <>
                  {clearanceDisplay(ep.effectiveMaxClearance, t)}
                  {ep.effectiveMaxClearance < ep.maxClearance && (
                    <span className="block text-xs text-ui-text-3">
                      {t('int.ep.ceilingCapped', { n: clearanceDisplay(ep.maxClearance, t) })}
                    </span>
                  )}
                </>,
              ],
              [
                'lastTest',
                ep.lastTestAt
                  ? `${ep.lastTestOk ? t('int.ep.testOk') : t('int.ep.testFailed')} · ${formatDateTime(ep.lastTestAt)}`
                  : t('int.ep.neverTested'),
              ],
              ['bindings', ep.bindings ?? 0],
              [
                'queue',
                JOB_KEYS.map((k, i) => (
                  <span
                    key={k}
                    className={k === 'dead' && ep.jobs?.[k] ? 'text-ui-err' : undefined}
                  >
                    {i > 0 && ' · '}
                    <span className="whitespace-nowrap">
                      {t(`int.job.status.${k}`)}: {ep.jobs?.[k] ?? 0}
                    </span>
                  </span>
                )),
              ],
            ]
            return (
              <li key={ep.id} className="space-y-3 p-4" data-testid="ep-row" data-id={ep.id}>
                <div className="flex min-h-8 items-center gap-3">
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
                    <h3 className="min-w-0 text-sm font-bold text-ui-text">{ep.name}</h3>
                    {ep.isActive ? (
                      <span className="text-[13px] text-ui-text-2" data-testid="ep-active-badge">
                        {t('int.ep.stateActive')}
                      </span>
                    ) : (
                      <Badge data-testid="ep-active-badge">{t('int.ep.statePassive')}</Badge>
                    )}
                    {ep.hasCredential ? (
                      <span
                        className="text-[13px] text-ui-text-2"
                        data-testid="ep-credential-badge"
                      >
                        {t('int.ep.credentialSaved')}
                      </span>
                    ) : (
                      <Badge tone="warn" data-testid="ep-credential-badge">
                        {t('int.ep.credentialNoneShort')}
                      </Badge>
                    )}
                    {ep.hasCaPem && (
                      <span className="text-[13px] text-ui-text-2">{t('int.ep.caSaved')}</span>
                    )}
                    {ep.allowHttp && (
                      <Badge tone="err" data-testid="ep-http-badge">
                        {t('int.ep.httpBadge')}
                      </Badge>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1 max-sm:flex-wrap">
                    {[
                      ['test', IconPlug, 'test', () => runTest(ep)],
                      ['edit', BAR_ICONS.edit, 'edit', () => setEdit(ep)],
                      [
                        'toggle',
                        IconPower,
                        ep.isActive ? 'deactivate' : 'activate',
                        () => setToggle(ep),
                      ],
                      ['delete', IconTrash, 'delete', () => setDel(ep)],
                    ].map(([key, icon, label, run]) => (
                      <RowButton
                        key={key}
                        icon={icon}
                        label={t(`int.ep.${label}`)}
                        name={ep.name}
                        disabled={key === 'test' && tr === 'busy'}
                        onClick={run}
                        data-testid={`ep-${key}`}
                      />
                    ))}
                  </div>
                </div>
                <dl className="grid gap-x-4 gap-y-3 text-[13px] sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-[repeat(3,minmax(0,1fr))_5rem_21rem]">
                  {facts.map(([key, value]) => (
                    <div key={key} className="min-w-0">
                      <dt className="text-xs text-ui-text-3">{t(`int.ep.${key}`)}</dt>
                      <dd
                        className="mt-1 tabular-nums text-ui-text [overflow-wrap:anywhere]"
                        data-testid={FACT_ID[key]}
                      >
                        {value}
                      </dd>
                    </div>
                  ))}
                </dl>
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
