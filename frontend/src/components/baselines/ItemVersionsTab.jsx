// ============================================================================
//  ItemVersionsTab.jsx — "Sürümler" sekmesi (11 §6, akış 9.3): gereksinim, test ve belge düğümü için
//  sürüm listesi (kim, ne zaman, değişiklik notu, öneri / gözden geçirme göndermesi, "…'dan döndürüldü"),
//  bir sürümü görüntüleme, iki sürümü kelime düzeyinde karşılaştırma ve "Bu sürüme dön" (gerekçe zorunlu).
//  Dönüş normal güncelleme yolundan YENİ sürüm yazar (geçmiş yeniden yazılmaz). Hata kodları açıkça
//  gösterilir: 403 onay kilidi, 423 düzenleme kilidi (tutan kişi), 409 sürüm çakışması.
//  Eski, eksik alanlı geçmiş (legacyHistory) ayrı blokta "eksik" etiketiyle sunulur.
// ============================================================================
import Mark from '../common/Mark.jsx'
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import Modal from '../common/Modal.jsx'
import { useAppOptional } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import ContextActions, { actionTarget } from '../ui/ContextActions.jsx'
import { attributeValue } from '../../utils/attributeLabels.js'
import { versionNoteLabel } from '../../utils/baselineLabels.js'
import { fixedReason } from '../../utils/serverText.js'
import { Badge, Button, SkeletonRows } from '../ui/index.js'
import { formatDateTime } from '../../utils/format.js'
import { groupRuns } from '../../utils/versionRuns.js'
import {
  getItemVersion,
  getItemVersionDiff,
  listItemVersions,
  revertItem,
} from '../../services/docBaselineService.js'
import { AttributeChanges, ApprovalChange, FieldChangeView } from './FieldChanges.jsx'
import { useDeltaMotion } from '../spec/history/versionMotion.jsx'
import PlaybackButton from '../spec/history/PlaybackButton.jsx'
import useHistoryPlayback from '../spec/history/useHistoryPlayback.js'
import VersionRichValue from './VersionRichValue.jsx'
import { TadText } from '../spec/TadText.jsx'
import {
  baselineErrorText,
  fieldLabel,
  fieldNames,
  rawFieldName,
  componentName,
  showFieldValue,
  showValue,
} from './baselineUtils.js'
import { reasonText } from './RevertPlan.jsx'
import ChangeLinkField, { NO_CR, withCrBody } from '../changes/ChangeLinkField.jsx'
import useChangeRequired from '../changes/useChangeRequired.jsx'

/** Dönmeden önce: bugünkü içerikten seçilen sürüme giderken ne değişecek. */
function RevertPreview({ projectId, kind, itemId, docId, version }) {
  const { t } = useLang()
  const [state, setState] = useState(null)
  useEffect(() => {
    let active = true
    setState(null)
    // Karşılaştırma okunamazsa dönüş engellenmez, yalnız söylenir.
    Promise.resolve(
      getItemVersionDiff(projectId, kind, itemId, { from: 'current', to: String(version) }, docId),
    )
      .then((diff) => active && setState(diff ? { diff } : { failed: true }))
      .catch(() => active && setState({ failed: true }))
    return () => {
      active = false
    }
  }, [projectId, kind, itemId, docId, version])
  const diff = state?.diff
  const same = diff && !diff.fields?.length && !diff.attributes?.length
  return (
    <section className="space-y-1.5" data-testid="ver-revert-changes">
      <h4 className="text-xs font-semibold text-ui-text-2">{t('bl.ver.revertChanges')}</h4>
      {!state && (
        <p role="status" className="text-[13px] text-ui-text-3">
          {t('app.loading')}
        </p>
      )}
      {state?.failed && <p className="text-[13px] text-ui-text-2">{t('bl.ver.revertUnknown')}</p>}
      {same && <p className="text-[13px] text-ui-text-2">{t('bl.ver.revertSame')}</p>}
      {diff && !same && (
        <div className="max-h-64 space-y-2 overflow-auto rounded-md border border-ui-line p-2">
          {(diff.fields || []).map((f) => (
            <FieldChangeView version key={f.field} fc={f} entityType={kind} projectId={projectId} />
          ))}
          <AttributeChanges version attributes={diff.attributes} entityType={kind} />
        </div>
      )}
    </section>
  )
}

function RevertDialog({
  open,
  onClose,
  projectId,
  kind,
  itemId,
  docId,
  version,
  currentVersion,
  refreshing,
  askReason,
  onDone,
}) {
  const { t } = useLang()
  const [typed, setReason] = useState('')
  // Kişinin hiç gönderilmemiş taslağında neden sorulmaz, geçmişe hazır cümle yazılır.
  const reason = askReason ? typed : t('bl.ver.revertAuto', { v: version ?? '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const [cr, setCr] = useState(NO_CR)
  // 409 CHANGE_REQUEST_REQUIRED: talep secilip ayni cagri yeniden denenir (12 §5.7)
  const { guard, dialog: crDialog } = useChangeRequired({
    projectId,
    entityType: kind,
    entityId: itemId,
  })
  useEffect(() => {
    if (!open) return
    setCr(NO_CR)
    setReason('')
    setBusy(false)
    setError('')
    setResult(null)
  }, [open, version])
  const reasonOk = reason.trim().replace(/[^\p{L}\p{N}]/gu, '').length >= 3
  const submit = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await guard(
        (c) =>
          revertItem(
            projectId,
            kind,
            itemId,
            withCrBody(
              { toVersion: version, reason: reason.trim(), expectedVersion: currentVersion },
              c,
            ),
            docId,
          ),
        cr,
      )
      setResult(res)
      onDone?.(res)
    } catch (e) {
      setError(baselineErrorText(e, t))
      if (e?.code === 'VERSION_CONFLICT') onDone?.(null)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open={open}
      persistent
      onClose={busy ? () => {} : onClose}
      title={t('bl.ver.revertTitle', { v: version })}
      maxWidth="max-w-lg"
      footer={
        result ? (
          <div className="flex justify-end">
            <Button variant="primary" onClick={onClose} data-testid="ver-revert-close">
              {t('common.close')}
            </Button>
          </div>
        ) : (
          <div className="ui-dialog-actions">
            <Button
              variant="primary"
              onClick={submit}
              loading={busy}
              disabled={!reasonOk || refreshing}
              data-testid="ver-revert-submit"
            >
              {t('bl.ver.revertConfirm')}
            </Button>
            <Button onClick={onClose} disabled={busy}>
              {t('form.cancel')}
            </Button>
          </div>
        )
      }
    >
      {result ? (
        <div className="space-y-2" data-testid="ver-revert-result">
          <p role="status" className="text-sm font-semibold text-ui-ok">
            ✓ {t('bl.ver.reverted', { to: result.version, from: result.revertedFromVersion })}
          </p>
          {result.notReverted?.length > 0 && (
            <div
              data-testid="ver-not-reverted"
              className="rounded-md bg-ui-warn-bg px-3 py-2 text-[13px]"
            >
              <p className="font-semibold">{t('bl.ver.notReverted')}</p>
              <ul className="mt-1 list-disc pl-5 text-xs">
                {result.notReverted.map((n) => (
                  <li key={n.field}>
                    {fieldLabel(n.field, t, kind)}: {reasonText(n.reason, t)}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-[13px] text-ui-text-2">
            {t('bl.ver.revertExplain', { v: version })} {t('bl.ver.revertKeep')}
          </p>
          {open && version != null && (
            <RevertPreview {...{ projectId, kind, itemId, docId, version }} />
          )}
          {askReason && (
            <label className="block text-xs font-semibold text-ui-text-2">
              {t('bl.revert.reason')}
              <textarea
                rows={2}
                maxLength={500}
                value={typed}
                onChange={(e) => setReason(e.target.value)}
                data-testid="ver-revert-reason"
                className="ui-focus mt-1 w-full rounded-md border border-ui-field bg-ui-surface px-2.5 py-1.5 text-[13px] font-normal text-ui-text"
              />
            </label>
          )}
          <ChangeLinkField
            hideWhenNone
            autoLink={false}
            projectId={projectId}
            entityType={kind}
            entityId={itemId}
            value={cr}
            onChange={setCr}
          />
          {error && (
            <p
              role="alert"
              className="text-[13px] font-medium text-ui-err"
              data-testid="ver-revert-error"
            >
              {error}
            </p>
          )}
        </div>
      )}
      {crDialog}
    </Modal>
  )
}

function hasValue(value) {
  if (value == null) return false
  if (typeof value === 'object') return Object.values(value).some(hasValue)
  if (typeof value !== 'string') return true
  return /<img\s/i.test(value) || Boolean(showValue(value, ''))
}

/** Doküman öğesinin türü ("Başlık", "Metin"). Adı yoksa boş. */
function nodeKindName(value, t) {
  const key = `spec.kind.${value}`
  const name = t(key)
  return name === key ? '' : name
}

export function VersionView({ detail, kind, projectId }) {
  const { t, lang } = useLang()
  const app = useAppOptional()
  const defs = app?.attributeDefs
  const readable = (key, value) => {
    if (key === 'kind') return nodeKindName(value, t)
    if (key === 'plannedVerificationMethod') return showFieldValue(key, value, '', lang)
    if (key === 'componentId') return value && componentName(value, app?.components, t)
    const attribute = key.startsWith('attributes.') && key.slice('attributes.'.length)
    return showValue(attribute ? attributeValue(attribute, value, t, defs, kind) : value, '', 600)
  }
  const content = detail.content || detail.data || {}
  const fields = Object.entries(content)
    .flatMap(([key, value]) =>
      key === 'attributes' && value && typeof value === 'object'
        ? Object.entries(value).map(([name, entry]) => [`attributes.${name}`, entry])
        : [[key, value]],
    )
    .filter(([key, value]) => hasValue(value) && (key !== 'kind' || nodeKindName(value, t)))
  return (
    <div
      className="min-w-0 rounded-md border border-ui-accent/40 bg-ui-surface p-2"
      data-testid="version-view"
    >
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h4 className="text-[13px] font-bold">
          {detail.legacy ? t('bl.ver.legacyView') : t('bl.ver.viewTitle', { v: detail.version })}
        </h4>
        {!detail.complete && (
          <Badge tone="warn" glyph="!" data-testid="version-incomplete">
            {t('bl.ver.incomplete')}
          </Badge>
        )}
      </div>
      {detail.missingFields?.length > 0 && (
        <p className="mb-2 text-xs text-ui-warn">
          {t('bl.ver.missingFields', {
            list: fieldNames(detail.missingFields, t, 'requirement'),
          })}
        </p>
      )}
      {!fields.length && (
        <p className="text-xs text-ui-text-3">
          {lang === 'en' ? 'No content to display.' : 'Gösterilecek içerik yok.'}
        </p>
      )}
      <dl className="divide-y divide-ui-line text-[13px]">
        {fields.map(([k, v]) => (
          <div key={k} className="min-w-0 py-1 [overflow-wrap:anywhere]">
            <dt className="text-xs font-semibold text-ui-text-3" title={rawFieldName(k, kind)}>
              {fieldLabel(k, t, kind, defs)}
            </dt>
            <dd className="min-w-0 whitespace-pre-wrap">
              {(k === 'description' || k === 'body') && typeof v === 'string' ? (
                <VersionRichValue value={v} projectId={projectId} />
              ) : k === 'steps' && Array.isArray(v) && v.length > 0 ? (
                <ol className="list-decimal space-y-1 pl-5">
                  {v.map((step, i) => (
                    <li key={i}>
                      <TadText value={step?.action} />
                      <div className="text-ui-text-2">
                        <TadText value={step?.expected} />
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                readable(k, v)
              )}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

export default function ItemVersionsTab(props) {
  const { projectId, kind, itemId, docId } = props
  return <VersionPanel key={JSON.stringify([projectId, kind, itemId, docId])} {...props} />
}

function VersionPanel({
  projectId,
  kind,
  itemId,
  docId = null,
  currentVersion = null,
  canRevert = true,
  // `onReverted(sonuç)` true dönerse sayfa sonucu kendisi söylüyordur, pencere kapanır.
  onReverted,
  askRevertReason = true,
}) {
  const { t } = useLang()
  const [state, setState] = useState(null)
  const [revertTo, setRevertTo] = useState(null)
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    let active = true
    setState(null)
    listItemVersions(projectId, kind, itemId, docId)
      .then((data) => {
        if (active) setState({ currentVersion, data })
      })
      .catch((e) => {
        if (active) setState({ currentVersion, error: baselineErrorText(e, t) })
      })
    return () => {
      active = false
    }
  }, [projectId, kind, itemId, docId, currentVersion, refresh, t])

  // Sürüm değiştiğinde eski ayrıntıyı ilk çizimde bile gösterme. Geri dönüş
  // sonucu ise liste yenilenirken kullanıcı kapatana kadar görünür kalır.
  const ready = state && state.currentVersion === currentVersion
  const cur = ready ? (state.data?.currentVersion ?? currentVersion) : currentVersion
  return (
    <>
      {!ready ? (
        <SkeletonRows rows={4} label={t('app.loading')} />
      ) : state.error ? (
        <p
          role="alert"
          className="py-6 text-center text-sm text-ui-err"
          data-testid="versions-error"
        >
          {state.error}
        </p>
      ) : (
        <VersionList
          projectId={projectId}
          kind={kind}
          itemId={itemId}
          docId={docId}
          d={state.data}
          cur={cur}
          canRevert={canRevert}
          onRevert={(version) => setRevertTo({ version, expectedVersion: cur })}
        />
      )}
      <RevertDialog
        open={revertTo != null && canRevert}
        onClose={() => setRevertTo(null)}
        projectId={projectId}
        kind={kind}
        itemId={itemId}
        docId={docId}
        version={revertTo?.version}
        currentVersion={revertTo?.expectedVersion ?? cur}
        refreshing={!ready || Boolean(state.error)}
        askReason={askRevertReason}
        onDone={(res) => {
          setRefresh((n) => n + 1)
          if (!res) setRevertTo((target) => target && { version: target.version })
          else if (
            onReverted?.({ ...res, expectedVersion: revertTo?.expectedVersion }) === true &&
            !res.notReverted?.length
          )
            setRevertTo(null)
        }}
      />
    </>
  )
}

function VersionList(props) {
  const { projectId, kind, itemId, docId, d, cur } = props
  const { t } = useLang()
  const uid = useId()
  const [picked, setPicked] = useState([])
  const [detail, setDetail] = useState({})
  const { diff, error, loading, active } = detail
  const diffRoot = useDeltaMotion(diff)
  const comparing = active === 'diff'
  const latest = useRef(0)
  const trigger = useRef(null)
  const diffHeading = useRef(null)

  // Keep the clicked control in sight even when a tall earlier row collapses.
  // Only reveal the control and the start of the panel, never the entire list.
  useLayoutEffect(() => {
    if (detail.step) return
    const anchor = diffHeading.current ?? trigger.current
    if (detail.request) anchor?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [detail.request, detail.step, diff])

  const close = useCallback(() => {
    latest.current += 1
    setDetail({})
  }, [])
  const readDetail = useCallback(
    async (active, read, step) => {
      const request = ++latest.current
      setDetail({ active, request, step, loading: true })
      try {
        const result = await read()
        if (request === latest.current)
          setDetail({ active, request, step, [active === 'diff' ? 'diff' : 'view']: result })
      } catch (e) {
        if (request === latest.current)
          setDetail({ active, request, step, error: baselineErrorText(e, t) })
      }
    },
    [t],
  )

  // Use only returned, numbered versions. Never infer missing versions or change the user's picks.
  const recorded = useMemo(() => {
    const ordered = d.versions
      .filter((v) => Number.isSafeInteger(v.version) && Number.isFinite(Date.parse(v.changedAt)))
      .sort((a, b) => Date.parse(a.changedAt) - Date.parse(b.changedAt) || a.version - b.version)
    return ordered.slice(1).map((v, i) => ({
      from: String(ordered[i].version),
      to: String(v.version),
    }))
  }, [d.versions])
  const playStep = useCallback(
    (step) =>
      readDetail('diff', () => getItemVersionDiff(projectId, kind, itemId, step, docId), step),
    [readDetail, projectId, kind, itemId, docId],
  )
  const playback = useHistoryPlayback({
    recorded,
    pairs: true,
    current: detail.step,
    ready: !!diff && !loading,
    error,
    select: playStep,
  })

  const compare = useCallback(
    (selection) => {
      let from
      let to = 'current'
      if (selection.length === 2) {
        // eski -> yeni: sayısal sürümler küçükten büyüğe; eski geçmiş (h<n>) hep "eski" sayılır
        const ord = (r) => (String(r).startsWith('h') ? -1 : Number(r))
        ;[from, to] = [...selection].sort((a, b) => ord(a) - ord(b))
      } else from = selection[0]
      return readDetail('diff', () =>
        getItemVersionDiff(projectId, kind, itemId, { from, to }, docId),
      )
    },
    [readDetail, projectId, kind, itemId, docId],
  )

  return (
    <div className="space-y-3" data-testid="versions-tab">
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <span className="font-semibold text-ui-text">{t('bl.ver.current', { v: cur })}</span>
        {d.currentRecorded === false && (
          <Badge tone="warn" glyph="!">
            {t('bl.ver.notRecorded')}
          </Badge>
        )}
        <PlaybackButton playback={playback} />
        <Button
          ref={comparing ? trigger : null}
          size="sm"
          className="ml-auto scroll-mb-24"
          disabled={picked.length === 0}
          aria-expanded={comparing}
          aria-controls={diff ? `${uid}-diff` : undefined}
          onClick={() => compare(picked)}
          data-testid="versions-compare"
        >
          {picked.length === 2 ? t('bl.ver.compareTwo') : t('bl.ver.compareCurrent')}
        </Button>
      </div>
      {comparing && loading && (
        <p role="status" className="text-sm text-ui-text-2">
          {t('app.loading')}
        </p>
      )}
      {comparing && error && (
        <p role="alert" className="text-[13px] text-ui-err" data-testid="versions-diff-error">
          {error}
        </p>
      )}
      {diff && (
        <section
          id={`${uid}-diff`}
          ref={diffRoot}
          aria-labelledby={`${uid}-diff-title`}
          className="min-w-0 space-y-2 overflow-x-auto rounded-md border border-ui-accent/40 p-2"
          key={detail.request}
          data-testid="versions-diff"
        >
          <div className="flex flex-wrap items-center gap-2">
            <h4
              ref={diffHeading}
              aria-live={detail.step ? 'polite' : undefined}
              id={`${uid}-diff-title`}
              className="scroll-mb-24 text-[13px] font-bold"
            >
              {t('bl.ver.diffTitle', {
                a: diff.from?.version ?? diff.from?.ref ?? '',
                b: diff.to?.current ? t('bl.ver.currentWord') : (diff.to?.version ?? ''),
              })}
            </h4>
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto"
              onClick={() => {
                const origin = detail.step ? playback.button.current : trigger.current
                origin?.focus({ preventScroll: true })
                close()
              }}
            >
              {t('common.close')}
            </Button>
          </div>
          {diff.partial && (
            <p className="text-xs text-ui-warn" data-testid="versions-partial">
              ! {t('bl.ver.partialDiff')}
            </p>
          )}
          {!diff.fields?.length && !diff.attributes?.length && !diff.approval && (
            <p className="text-[13px] text-ui-text-3">{t('bl.ver.noDiff')}</p>
          )}
          {(diff.fields || []).map((f) => (
            <FieldChangeView version key={f.field} fc={f} entityType={kind} projectId={projectId} />
          ))}
          <AttributeChanges version attributes={diff.attributes} entityType={kind} />
          <ApprovalChange approval={diff.approval} />
        </section>
      )}

      <VersionRows
        {...props}
        uid={uid}
        picked={picked}
        setPicked={setPicked}
        detail={active == null || comparing ? null : detail}
        trigger={trigger}
        readDetail={readDetail}
        compare={compare}
        close={close}
      />
    </div>
  )
}

// Playback updates only the controls and comparison. Keep the numbered and
// legacy rows intact unless a selection, row detail, data or permission changes.
const VersionRows = memo(function VersionRows({
  projectId,
  kind,
  itemId,
  docId,
  d,
  canRevert,
  onRevert,
  uid,
  picked,
  setPicked,
  detail,
  trigger,
  readDetail,
  compare,
  close,
}) {
  const { t, lang } = useLang()
  const en = lang === 'en'
  const { active, loading, view, error } = detail || {}
  const toggle = (ref) =>
    setPicked((p) => (p.includes(ref) ? p.filter((x) => x !== ref) : [...p, ref].slice(-2)))

  const open = (ref) => readDetail(ref, () => getItemVersion(projectId, kind, itemId, ref, docId))
  const versionNumbers = new Set(d.versions.map((v) => v.version))
  // Sunucu eski geçmişe her kayıtta satır yazar. Tam sürüm kaydı başladıktan sonrakiler yinelenmez.
  const firstFull = Math.min(...d.versions.map((v) => Date.parse(v.changedAt) || Infinity))
  const legacyRows = (d.legacyHistory || []).filter((h) => !(Date.parse(h.changedAt) > firstFull))
  const versionMenu = (ref, current = false, before = ref - 1) => {
    const numeric = typeof ref === 'number'
    const selected = picked.includes(String(ref))
    const compareWith = (...refs) => {
      setPicked(refs)
      compare(refs)
    }
    return (
      <ContextActions
        label={`${en ? 'Version' : 'Sürüm'} ${numeric ? 'v' : ''}${ref}`}
        items={[
          {
            key: 'view',
            label: t(active === ref ? 'common.close' : 'spec.open'),
            onSelect: () => (active === ref ? close() : open(ref)),
          },
          numeric && {
            key: 'previous',
            label: en ? 'Compare with previous version' : 'Önceki sürümle karşılaştır',
            disabled: !versionNumbers.has(before),
            reason: !versionNumbers.has(before)
              ? en
                ? 'Previous version unavailable'
                : 'Önceki sürüm yok'
              : undefined,
            onSelect: () => compareWith(String(before), String(ref)),
          },
          !current && {
            key: 'current',
            label: t('bl.ver.compareCurrent'),
            onSelect: () => compareWith(String(ref)),
          },
          {
            key: 'pick',
            label: selected
              ? en
                ? 'Deselect version'
                : 'Sürüm seçimini kaldır'
              : en
                ? 'Select for comparison'
                : 'Karşılaştırma için seç',
            onSelect: () => toggle(String(ref)),
          },
          numeric &&
            !current &&
            canRevert && {
              key: 'revert',
              label: t('bl.ver.revert'),
              separatorBefore: true,
              danger: true,
              onSelect: () => onRevert(ref),
            },
        ]}
      />
    )
  }
  const rowClass = (ref) =>
    `min-w-0 px-3 py-2 [overflow-wrap:anywhere] ${active === ref ? 'bg-ui-accent-soft ring-1 ring-inset ring-ui-accent' : ''}`

  const viewButton = (ref) => {
    const expanded = active === ref
    const legacy = typeof ref === 'string'
    const label = t(expanded ? 'common.close' : 'spec.open')
    return (
      <Button
        ref={expanded ? trigger : null}
        size="sm"
        variant={expanded ? 'primary' : 'secondary'}
        className="scroll-mb-24"
        aria-expanded={expanded}
        aria-controls={`${uid}-detail-${ref}`}
        aria-label={`${label} · ${legacy ? ref : `v${ref}`}`}
        onClick={() => (expanded ? close() : open(ref))}
        data-testid={`${legacy ? 'legacy' : 'version'}-view-${ref}`}
      >
        <span aria-hidden="true">
          <Mark>{expanded ? '▾' : '▸'}</Mark>
        </span>
        {label}
      </Button>
    )
  }
  const rowDetail = (ref) => (
    <div
      id={`${uid}-detail-${ref}`}
      hidden={active !== ref}
      aria-busy={active === ref && Boolean(loading)}
      className="mt-2 min-w-0"
    >
      {active === ref && (
        <>
          {loading && (
            <p role="status" className="text-xs text-ui-text-2">
              {t('app.loading')}
            </p>
          )}
          {error && (
            <div className="flex flex-wrap items-center gap-2">
              <p role="alert" className="text-[13px] text-ui-err">
                {error}
              </p>
              <Button size="sm" onClick={() => open(ref)}>
                {t('itemTimeline.retry')}
              </Button>
            </div>
          )}
          {view && (
            <VersionView key={detail.request} detail={view} kind={kind} projectId={projectId} />
          )}
        </>
      )}
    </div>
  )

  /** Bir sürüm satırı. `rest`: aynı yazma işinin önceki kayıtları, satırın içinde açılır listededir. */
  const versionRow = (v, rest = []) => {
    const from = rest.length ? rest.at(-1).version : v.version
    return (
      <li
        {...actionTarget}
        key={v.version}
        data-testid={`version-row-${v.version}`}
        className={rowClass(v.version)}
      >
        <div className="flex flex-wrap items-center gap-2">
          <label className="ui-check-hit">
            <input
              type="checkbox"
              checked={picked.includes(String(v.version))}
              onChange={() => toggle(String(v.version))}
              aria-label={t('bl.ver.select', { v: v.version })}
              data-testid={`version-select-${v.version}`}
            />
          </label>
          <span className={`text-[13px] font-bold ${rest.length ? '' : 'font-mono'}`}>
            {rest.length ? t('bl.ver.run', { from, to: v.version }) : `v${v.version}`}
          </span>
          {v.current && (
            <Badge tone="info" data-testid="version-current">
              {t('bl.ver.currentBadge')}
            </Badge>
          )}
          {v.revertedFromVersion != null && (
            <Badge tone="info" glyph="↺" data-testid={`version-reverted-${v.version}`}>
              {t('bl.ver.revertedFrom', { v: v.revertedFromVersion })}
            </Badge>
          )}
          {v.proposalCode && <Badge tone="neutral">{v.proposalCode}</Badge>}
          {v.changeRequestCode && (
            <Badge tone="violet" glyph="⇄" data-testid={`version-cr-${v.version}`}>
              {v.changeRequestCode}
            </Badge>
          )}
          {v.cosmetic && (
            <Badge
              tone="neutral"
              glyph="~"
              title={t('ie.cosmetic.help')}
              data-testid={`version-cosmetic-${v.version}`}
            >
              {t('ie.cosmetic.badge')}
            </Badge>
          )}
          {v.source && v.source !== 'update' && v.revertedFromVersion == null && (
            <Badge tone="neutral">{t(`bl.ver.source.${v.source}`)}</Badge>
          )}
          {v.contentChanged === false && (
            <span className="text-[11px] text-ui-text-3">{t('bl.ver.noContentChange')}</span>
          )}
          {(v.reviews || []).map((r) => (
            <Badge key={r.campaignId} tone="info" title={r.status}>
              {r.campaignCode}
            </Badge>
          ))}
        </div>
        <p className="mt-0.5 text-xs text-ui-text-3">
          {v.changedByName ||
            (v.source === 'backfill' ? t('bl.ver.backfillActor') : t('common.unknown'))}{' '}
          · {formatDateTime(v.changedAt)}
          {v.changeNote ? ` · ${versionNoteLabel(fixedReason(v.changeNote, t), t)}` : ''}
        </p>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {viewButton(v.version)}
          {versionMenu(v.version, v.current, from - 1)}
          {!v.current && canRevert && (
            <Button
              size="sm"
              onClick={() => onRevert(v.version)}
              data-testid={`version-revert-${v.version}`}
            >
              {t('bl.ver.revert')}
            </Button>
          )}
        </div>
        {rowDetail(v.version)}
        {rest.length > 0 && (
          <details className="mt-1.5" data-testid={`version-run-${from}-${v.version}`}>
            <summary className="ui-focus cursor-pointer rounded py-1 text-xs font-semibold text-ui-text-2">
              {t('bl.ver.runOpen', { from, to: v.version })}
            </summary>
            <ul className="mt-1 divide-y divide-ui-line rounded-md border border-ui-line">
              {rest.map((x) => versionRow(x))}
            </ul>
          </details>
        )}
      </li>
    )
  }

  return (
    <>
      <ul
        className="divide-y divide-ui-line rounded-md border border-ui-line"
        data-testid="versions-list"
      >
        {groupRuns(d.versions).map((run) => versionRow(run[0], run.slice(1)))}
      </ul>

      {d.reviews?.length > 0 && (
        <p className="text-xs text-ui-text-3">
          {t('bl.ver.reviews')}:{' '}
          {d.reviews
            .map(
              (r) =>
                `${r.campaignCode} (v${r.versionAtStart}${r.versionAtClose != null ? `→v${r.versionAtClose}` : ''})`,
            )
            .join(', ')}
        </p>
      )}

      {legacyRows.length > 0 && (
        <section
          aria-labelledby={`${uid}-legacy`}
          className="space-y-1.5"
          data-testid="legacy-block"
        >
          <h4
            id={`${uid}-legacy`}
            className="flex flex-wrap items-center gap-2 text-[13px] font-bold text-ui-text"
          >
            {t('bl.ver.legacyTitle')}
            <Badge tone="warn" glyph="!">
              {t('bl.ver.incomplete')}
            </Badge>
          </h4>
          <p className="text-xs text-ui-text-3">{t('bl.ver.legacyHint')}</p>
          <ul className="divide-y divide-ui-line rounded-md border border-dashed border-ui-line">
            {legacyRows.map((h) => (
              <li
                {...actionTarget}
                key={h.ref}
                data-testid={`legacy-row-${h.ref}`}
                className={rowClass(h.ref)}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <label className="ui-check-hit">
                    <input
                      type="checkbox"
                      checked={picked.includes(h.ref)}
                      onChange={() => toggle(h.ref)}
                      aria-label={t('bl.ver.selectLegacy', { n: h.historyVersion })}
                      data-testid={`legacy-select-${h.ref}`}
                    />
                  </label>
                  <span className="font-mono text-[13px]">h{h.historyVersion}</span>
                  <span className="text-xs text-ui-text-3">
                    {h.changedByName || t('common.unknown')} · {formatDateTime(h.changedAt)}
                  </span>
                  {viewButton(h.ref)}
                  {versionMenu(h.ref)}
                </div>
                {h.missingFields?.length > 0 &&
                  !(active === h.ref && view?.missingFields?.length) && (
                    <p className="mt-0.5 text-[11px] text-ui-text-3">
                      {t('bl.ver.missingFields', {
                        list: fieldNames(h.missingFields, t, 'requirement'),
                      })}
                    </p>
                  )}
                {rowDetail(h.ref)}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
})
