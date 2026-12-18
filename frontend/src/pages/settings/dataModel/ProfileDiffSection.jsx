// ============================================================================
//  ProfileDiffSection.jsx — "Kurum profili ile karşılaştır": proje modelini projenin profilinin yeni-proje
//  modeliyle karşılaştırır (GET /profile-diff) ve YALNIZ eksikleri ekler (POST /profile-diff/apply). Mevcut tip,
//  bağ tipi ve kurallara dokunulmaz; değişiklikleri geri almak için ilgili düzenleme ekranları kullanılır.
// ============================================================================
import { useCallback, useEffect, useState } from 'react'
import Modal from '../../../components/common/Modal.jsx'
import { useLang } from '../../../context/LanguageContext.jsx'
import { Badge, Button } from '../../../components/ui/index.js'
import * as svc from '../../../services/dataModelService.js'
import { SectionCard, errText, typeName } from './dmShared.jsx'

const FIELDS = [
  'nameTr',
  'nameEn',
  'level',
  'rank',
  'prefix',
  'permissionComponent',
  'isActive',
  'forwardNameTr',
  'forwardNameEn',
  'backwardNameTr',
  'backwardNameEn',
  'category',
  'suspectOnSourceChange',
  'suspectOnTargetChange',
  'permissionKey',
  'allowed',
  'isPrimaryParentRule',
]

function Group({ id, title, count, children, tone = 'neutral' }) {
  if (!count) return null
  return (
    <details
      className="rounded-md border border-ui-line bg-ui-surface-2 px-3 py-2"
      data-testid={`pd-${id}`}
      open={count <= 6}
    >
      <summary className="cursor-pointer text-[13px] font-semibold text-ui-text">
        {title} <Badge tone={tone}>{count}</Badge>
      </summary>
      <ul className="mt-1.5 space-y-0.5 text-[13px] text-ui-text-2">{children}</ul>
    </details>
  )
}

export default function ProfileDiffSection({ projectId, model, canManage, mutate }) {
  const { t, lang } = useLang()
  const [diff, setDiff] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setDiff(await svc.getProfileDiff(projectId))
    } catch (err) {
      setDiff(null)
      setError(errText(err, t))
    } finally {
      setLoading(false)
    }
  }, [projectId, t])
  useEffect(() => {
    load()
  }, [load, model.version])

  const missingCount =
    (diff?.itemTypes?.missing?.length || 0) +
    (diff?.linkTypes?.missing?.length || 0) +
    (diff?.rules?.missing?.length || 0)

  const apply = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await mutate(() => svc.applyProfileDiff(projectId))
      setConfirm(false)
      setNotice(
        t('dm.profileDiff.applied', {
          items: res?.added?.itemTypes?.length ?? 0,
          links: res?.added?.linkTypes?.length ?? 0,
          rules: res?.added?.rules ?? 0,
        }),
      )
      if (res?.diff) setDiff(res.diff)
      else await load()
    } catch (err) {
      setError(errText(err, t))
      setConfirm(false)
    } finally {
      setBusy(false)
    }
  }

  const fmt = (v) =>
    v === undefined || v === null || v === ''
      ? '—'
      : typeof v === 'boolean'
        ? t(v ? 'dm.yes' : 'dm.no')
        : typeof v === 'object'
          ? JSON.stringify(v)
          : String(v)
  const fieldName = (f) => (FIELDS.includes(f) ? t(`dm.field.${f}`) : f)
  const itemName = (it) => (lang === 'en' ? it.nameEn : it.nameTr) || it.key
  const linkName = (lt) => (lang === 'en' ? lt.forwardNameEn : lt.forwardNameTr) || lt.key
  const tn = (k) => typeName(model, k, lang, t)
  const ln = (k) => model.linkName(k, 'forward', lang) || k
  const ruleText = (r) => `${ln(r.linkTypeKey)}: ${tn(r.fromItemType)} → ${tn(r.toItemType)}`
  const changedFields = (c) =>
    c.fields
      .map((f) => `${fieldName(f)} (${fmt(c.project?.[f])} → ${fmt(c.profile?.[f])})`)
      .join('; ')

  return (
    <SectionCard
      id="profilediff"
      title={t('dm.profileDiff.title')}
      desc={t('dm.profileDiff.desc')}
      action={
        canManage && (
          <Button
            variant="primary"
            size="sm"
            disabled={!missingCount}
            onClick={() => setConfirm(true)}
            data-testid="pd-apply"
          >
            {t('dm.profileDiff.apply', { n: missingCount })}
          </Button>
        )
      }
    >
      {loading && <p className="mt-3 text-[13px] text-ui-text-3">{t('app.loading')}</p>}
      {error && (
        <p role="alert" className="mt-3 text-[13px] font-medium text-ui-err">
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="mt-3 text-[13px] font-medium text-ui-ok"
          data-testid="pd-notice"
        >
          {notice}
        </p>
      )}
      {diff && (
        <div className="mt-3 space-y-2">
          <p className="text-[13px] text-ui-text-2">
            {t('dm.profileDiff.profile')}:{' '}
            <strong data-testid="pd-profile">
              {t(`chain.proj.profile.${diff.profile}`) !== `chain.proj.profile.${diff.profile}`
                ? t(`chain.proj.profile.${diff.profile}`)
                : diff.profile}
            </strong>{' '}
            {diff.identical && (
              <Badge tone="ok" data-testid="pd-identical">
                {t('dm.profileDiff.identical')}
              </Badge>
            )}
          </p>
          <Group
            id="item-missing"
            tone="warn"
            title={t('dm.profileDiff.itemsMissing')}
            count={diff.itemTypes?.missing?.length}
          >
            {diff.itemTypes.missing.map((x) => (
              <li key={x.key}>
                {itemName(x)} <span className="font-mono text-xs">({x.key})</span>
              </li>
            ))}
          </Group>
          <Group
            id="item-changed"
            title={t('dm.profileDiff.itemsChanged')}
            count={diff.itemTypes?.changed?.length}
          >
            {diff.itemTypes.changed.map((x) => (
              <li key={x.key}>
                <span className="font-mono text-xs">{x.key}</span>: {changedFields(x)}
              </li>
            ))}
          </Group>
          <Group
            id="item-extra"
            title={t('dm.profileDiff.itemsExtra')}
            count={diff.itemTypes?.extra?.length}
          >
            {diff.itemTypes.extra.map((x) => (
              <li key={x.key}>
                {itemName(x)} <span className="font-mono text-xs">({x.key})</span>
              </li>
            ))}
          </Group>
          <Group
            id="link-missing"
            tone="warn"
            title={t('dm.profileDiff.linksMissing')}
            count={diff.linkTypes?.missing?.length}
          >
            {diff.linkTypes.missing.map((x) => (
              <li key={x.key}>
                {linkName(x)} <span className="font-mono text-xs">({x.key})</span>
              </li>
            ))}
          </Group>
          <Group
            id="link-changed"
            title={t('dm.profileDiff.linksChanged')}
            count={diff.linkTypes?.changed?.length}
          >
            {diff.linkTypes.changed.map((x) => (
              <li key={x.key}>
                <span className="font-mono text-xs">{x.key}</span>: {changedFields(x)}
              </li>
            ))}
          </Group>
          <Group
            id="link-extra"
            title={t('dm.profileDiff.linksExtra')}
            count={diff.linkTypes?.extra?.length}
          >
            {diff.linkTypes.extra.map((x) => (
              <li key={x.key}>
                {linkName(x)} <span className="font-mono text-xs">({x.key})</span>
              </li>
            ))}
          </Group>
          <Group
            id="rule-missing"
            tone="warn"
            title={t('dm.profileDiff.rulesMissing')}
            count={diff.rules?.missing?.length}
          >
            {diff.rules.missing.map((r) => (
              <li key={`${r.linkTypeKey}|${r.fromItemType}|${r.toItemType}`}>{ruleText(r)}</li>
            ))}
          </Group>
          <Group
            id="rule-changed"
            title={t('dm.profileDiff.rulesChanged')}
            count={diff.rules?.changed?.length}
          >
            {diff.rules.changed.map((r) => (
              <li key={r.id || ruleText(r)}>
                {ruleText(r)}: {changedFields(r)}
              </li>
            ))}
          </Group>
          <Group
            id="rule-extra"
            title={t('dm.profileDiff.rulesExtra')}
            count={diff.rules?.extra?.length}
          >
            {diff.rules.extra.map((r) => (
              <li key={r.id || ruleText(r)}>{ruleText(r)}</li>
            ))}
          </Group>
          {diff.rules?.changed?.length > 0 && (
            <p className="text-xs text-ui-text-3">{t('dm.profileDiff.changedNote')}</p>
          )}
          <p className="text-xs text-ui-text-3">{t('dm.profileDiff.note')}</p>
        </div>
      )}

      <Modal
        open={confirm}
        onClose={() => setConfirm(false)}
        title={t('dm.profileDiff.confirmTitle')}
        footer={
          <>
            <Button variant="primary" loading={busy} onClick={apply} data-testid="pd-confirm">
              {t('dm.profileDiff.confirm')}
            </Button>
            <Button onClick={() => setConfirm(false)} disabled={busy}>
              {t('form.cancel')}
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-ui-text">
          {t('dm.profileDiff.confirmBody', { n: missingCount })}
        </p>
      </Modal>
    </SectionCard>
  )
}
