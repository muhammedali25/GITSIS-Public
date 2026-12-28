// ============================================================================
//  ExternalLinksPanel.jsx — Öğe panelinde "Dış bağlar" bölümü (Adım 11, 18 §5, §11): öğeye bağlı dış iş
//  paketleri (dış başlık, durum, tip, son eşitleme), "İş paketi oluştur", "Var olana bağla" (numarayla),
//  "Yenile", bağı kaldır (gerekçeli; dış kayıt silinmez). İşlemler 202 döner: "kuyruğa alındı" gösterilir ve
//  sonuç `useItemIntegration` ile (yalnız bekleyen iş varken, sekme görünürken, sınırlı) yoklanır.
//  Dış sistemden gelen metin HER ZAMAN düz metindir; tıklanabilir bağlantı YALNIZ tanımlı ucun kökenine
//  giden http(s) adresiyse verilir. Gizlilik tavanı üstündeki öğe: 403 INTEGRATION_CLEARANCE açık iletiyle.
// ============================================================================
import Mark from '../common/Mark.jsx'
import { useEffect, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, Button, Input, Select } from '../ui/index.js'
import ReasonModal from '../common/ReasonModal.jsx'
import useIntegrationBindings from '../../hooks/useIntegrationBindings.js'
import {
  createWorkPackage,
  linkWorkPackage,
  refreshLinks,
  removeLink,
} from '../../services/integrationService.js'
import {
  integrationErrorText,
  isLiveJob,
  isPendingLink,
  isWorkPackageNumber,
  linkStateMeta,
  safeExternalUrl,
} from '../../utils/integrationUtils.js'
import { errorKeyForCode } from '../../utils/errors.js'
import { formatDateTime } from '../../utils/format.js'

function LinkRow({ link, binding, canWrite, onRefresh, onRemove, busy }) {
  const { t } = useLang()
  const meta = linkStateMeta(link)
  const href = safeExternalUrl(link.externalUrl, binding?.endpoint?.baseUrl)
  const pending = isPendingLink(link)
  return (
    <li
      className="space-y-1.5 rounded-lg border border-ui-line bg-ui-surface p-3"
      data-testid="ext-link"
      data-state={link.state}
      data-id={link.id}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={meta.tone} glyph={meta.icon} data-testid="ext-link-state">
          {t(`int.link.state.${meta.key}`)}
        </Badge>
        {link.externalId && (
          <span className="font-mono text-xs font-bold" data-testid="ext-link-id">
            #{link.externalId}
          </span>
        )}
        <span className="ml-auto text-[11px] text-ui-text-3">{binding?.endpoint?.name || ''}</span>
      </div>
      <p className="break-words text-[13px] font-semibold" data-testid="ext-link-title">
        {link.externalTitle || (pending ? t('int.link.noTitleYet') : '—')}
      </p>
      <dl className="flex flex-wrap gap-x-4 gap-y-0.5 text-[12px] text-ui-text-2">
        <div className="flex gap-1">
          <dt className="font-semibold">{t('int.link.status')}:</dt>
          <dd data-testid="ext-link-status">{link.externalStatus || '—'}</dd>
        </div>
        <div className="flex gap-1">
          <dt className="font-semibold">{t('int.link.type')}:</dt>
          <dd data-testid="ext-link-type">{link.externalType || '—'}</dd>
        </div>
        <div className="flex gap-1">
          <dt className="font-semibold">{t('int.link.synced')}:</dt>
          <dd>
            {link.lastSyncedAt ? formatDateTime(link.lastSyncedAt) : t('int.link.neverSynced')}
          </dd>
        </div>
      </dl>
      {(link.state === 'error' || link.state === 'missing') && (
        <p
          role="alert"
          className="text-[12px] font-medium text-ui-err"
          data-testid="ext-link-problem"
        >
          {link.lastErrorCode && errorKeyForCode(link.lastErrorCode)
            ? t(errorKeyForCode(link.lastErrorCode))
            : link.state === 'missing'
              ? t('int.link.missingHint')
              : t('int.link.errorHint')}
          {link.lastError ? ` — ${link.lastError}` : ''}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="ui-focus rounded text-[12px] font-semibold text-ui-accent-soft-fg hover:underline"
            data-testid="ext-link-open"
          >
            {t('int.link.open')}{' '}
            <span aria-hidden="true">
              <Mark>↗</Mark>
            </span>
          </a>
        ) : (
          link.externalUrl && (
            <span
              className="break-all font-mono text-[11px] text-ui-text-3"
              title={t('int.link.notClickable')}
              data-testid="ext-link-plain-url"
            >
              {link.externalUrl}
            </span>
          )
        )}
        <span className="ml-auto flex gap-2">
          <Button
            size="sm"
            disabled={pending || busy}
            onClick={() => onRefresh([link.id])}
            data-testid="ext-link-refresh"
          >
            {t('int.item.refresh')}
          </Button>
          {canWrite && (
            <Button
              size="sm"
              disabled={busy}
              onClick={() => onRemove(link)}
              data-testid="ext-link-remove"
            >
              {t('int.item.unlink')}
            </Button>
          )}
        </span>
      </div>
    </li>
  )
}

export default function ExternalLinksPanel({
  projectId,
  entityType,
  entityId,
  canWrite,
  integration,
}) {
  const { t } = useLang()
  const { bindings, active } = useIntegrationBindings(projectId)
  const { loading, links, jobs, error, waiting, exhausted, reload, watchRefresh } = integration
  const [bindingId, setBindingId] = useState('')
  const [linkMode, setLinkMode] = useState(false)
  const [number, setNumber] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [settled, setSettled] = useState(false) // işlem sonrası liste yenilendi mi
  const [done, setDone] = useState(false) // kuyruktaki iş bitti
  const [opError, setOpError] = useState('')
  const [remove, setRemove] = useState(null)

  const byId = new Map(bindings.map((b) => [b.id, b]))
  const used = new Set(links.map((l) => l.bindingId))
  const pushable = active.filter((b) => ['push', 'both'].includes(b.direction) && !used.has(b.id))
  const target = pushable.find((b) => b.id === bindingId) || pushable[0] || null
  const dead = jobs.filter((j) => j.status === 'dead').slice(0, 3)
  const live = jobs.filter(isLiveJob)

  // "Kuyruğa alındı" bildirimi bekleyen bağ / iş kalmayınca bayat kalmasın: yerini "tamamlandı" alır.
  useEffect(() => {
    if (notice && settled && !waiting) {
      setNotice('')
      setDone(true)
    }
  }, [notice, settled, waiting])

  const run = async (fn, okKey, { watch = null } = {}) => {
    setBusy(true)
    setOpError('')
    setNotice('')
    setDone(false)
    setSettled(false)
    try {
      await fn()
      if (watch) watchRefresh?.(watch)
      setNotice(t(okKey))
      await reload()
      setSettled(true)
    } catch (e) {
      setOpError(integrationErrorText(e, t, t('form.saveError')))
    } finally {
      setBusy(false)
    }
  }
  const doRefresh = (ids) =>
    run(() => refreshLinks(projectId, { linkIds: ids }), 'int.item.refreshQueued', { watch: ids })

  if (error && !links.length)
    return (
      <p role="alert" className="text-[13px] text-ui-err" data-testid="ext-load-error">
        {integrationErrorText(error, t, t('int.item.loadError'))}
      </p>
    )

  return (
    <section className="space-y-3" aria-label={t('int.item.title')} data-testid="ext-links">
      <p className="text-[12px] text-ui-text-3">{t('int.item.intro')}</p>

      {canWrite && (
        <div
          className="space-y-2 rounded-lg border border-ui-line bg-ui-surface-2 p-3"
          data-testid="ext-actions"
        >
          {pushable.length === 0 ? (
            <p className="text-[12px] text-ui-text-3" data-testid="ext-no-target">
              {active.length === 0 ? t('int.item.noActiveBinding') : t('int.item.noFreeBinding')}
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {pushable.length > 1 && (
                <Select
                  aria-label={t('int.item.pickBinding')}
                  className="!w-64"
                  value={target?.id || ''}
                  onChange={(e) => setBindingId(e.target.value)}
                  data-testid="ext-binding"
                >
                  {pushable.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.endpoint?.name} → {b.externalProjectId}
                    </option>
                  ))}
                </Select>
              )}
              <Button
                variant="primary"
                size="sm"
                disabled={busy}
                onClick={() =>
                  run(
                    () => createWorkPackage(projectId, target.id, entityType, entityId),
                    'int.item.createQueued',
                  )
                }
                data-testid="ext-create"
              >
                {t('int.item.create')}
              </Button>
              <Button
                size="sm"
                disabled={busy}
                onClick={() => setLinkMode((v) => !v)}
                aria-expanded={linkMode}
                data-testid="ext-link-toggle"
              >
                {t('int.item.linkExisting')}
              </Button>
            </div>
          )}
          {linkMode && target && (
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                if (!isWorkPackageNumber(number)) return
                run(
                  () => linkWorkPackage(projectId, target.id, entityType, entityId, number.trim()),
                  'int.item.linkQueued',
                ).then(() => setNumber(''))
              }}
            >
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-ui-text-2">
                  {t('int.item.number')}
                </span>
                <Input
                  inputMode="numeric"
                  className="!w-40"
                  value={number}
                  onChange={(e) => setNumber(e.target.value)}
                  placeholder="1234"
                  aria-invalid={number && !isWorkPackageNumber(number) ? true : undefined}
                  data-testid="ext-number"
                />
              </label>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={busy || !isWorkPackageNumber(number)}
                data-testid="ext-link-submit"
              >
                {t('int.item.link')}
              </Button>
              <span className="text-[12px] text-ui-text-3">{t('int.item.numberHint')}</span>
            </form>
          )}
        </div>
      )}

      <div role="status" aria-live="polite" className="min-h-[1.25rem] space-y-1">
        {notice && (
          <p className="text-[13px] font-medium text-ui-ok" data-testid="ext-notice">
            <span aria-hidden="true">⟳ </span>
            {notice}
          </p>
        )}
        {done && !waiting && (
          <p className="text-[13px] font-medium text-ui-ok" data-testid="ext-done">
            <span aria-hidden="true">✓ </span>
            {t('int.item.done')}
          </p>
        )}
        {waiting && !exhausted && (
          <p className="text-[12px] text-ui-text-3" data-testid="ext-waiting">
            {t('int.item.waiting')}
            {live.length > 0 && ` (${live.map((j) => t(`int.job.kind.${j.kind}`)).join(', ')})`}
          </p>
        )}
        {exhausted && (
          <p className="text-[12px] text-ui-warn" data-testid="ext-exhausted">
            {t('int.item.exhausted')}
          </p>
        )}
      </div>
      {opError && (
        <p
          role="alert"
          className="rounded-md bg-ui-err-bg px-3 py-2 text-[13px] font-medium text-ui-err"
          data-testid="ext-op-error"
        >
          {opError}
        </p>
      )}

      {loading ? (
        <p className="text-[13px] text-ui-text-3">{t('app.loading')}</p>
      ) : links.length === 0 ? (
        <p className="text-[13px] text-ui-text-3" data-testid="ext-empty">
          {t('int.item.empty')}
        </p>
      ) : (
        <ul className="space-y-2" aria-label={t('int.item.list')}>
          {links.map((l) => (
            <LinkRow
              key={l.id}
              link={l}
              binding={byId.get(l.bindingId)}
              canWrite={canWrite}
              busy={busy}
              onRefresh={doRefresh}
              onRemove={setRemove}
            />
          ))}
        </ul>
      )}

      {links.some((l) => !isPendingLink(l)) && (
        <Button
          size="sm"
          disabled={busy || waiting}
          onClick={() => doRefresh(links.filter((l) => !isPendingLink(l)).map((l) => l.id))}
          data-testid="ext-refresh-all"
        >
          {t('int.item.refreshAll')}
        </Button>
      )}

      {dead.length > 0 && (
        <div
          className="rounded-md border border-ui-err/40 bg-ui-err-bg px-3 py-2 text-[12px] text-ui-err"
          role="alert"
          data-testid="ext-dead"
        >
          <p className="font-semibold">{t('int.item.dead')}</p>
          <ul className="list-disc pl-4">
            {dead.map((j) => (
              <li key={j.id}>
                {t(`int.job.kind.${j.kind}`)}
                {j.lastErrorCode && errorKeyForCode(j.lastErrorCode)
                  ? `: ${t(errorKeyForCode(j.lastErrorCode))}`
                  : j.lastError
                    ? `: ${j.lastError}`
                    : ''}
              </li>
            ))}
          </ul>
        </div>
      )}

      <ReasonModal
        open={Boolean(remove)}
        onClose={() => setRemove(null)}
        onConfirm={async (reason) => {
          await removeLink(projectId, remove.id, reason)
          setRemove(null)
          setNotice('')
          await reload()
        }}
        title={t('int.item.unlinkTitle')}
        itemLabel={remove ? `#${remove.externalId || '?'} ${remove.externalTitle || ''}` : ''}
        hint={t('int.item.unlinkHint')}
        confirmLabel={t('int.item.unlink')}
      />
    </section>
  )
}
