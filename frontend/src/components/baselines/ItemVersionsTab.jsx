// ============================================================================
//  ItemVersionsTab.jsx — "Sürümler" sekmesi (11 §6, akış 9.3): gereksinim, test ve belge düğümü için
//  sürüm listesi (kim, ne zaman, değişiklik notu, öneri / gözden geçirme göndermesi, "…'dan döndürüldü"),
//  bir sürümü görüntüleme, iki sürümü kelime düzeyinde karşılaştırma ve "Bu sürüme dön" (gerekçe zorunlu).
//  Dönüş normal güncelleme yolundan YENİ sürüm yazar (geçmiş yeniden yazılmaz). Hata kodları açıkça
//  gösterilir: 403 onay kilidi, 423 düzenleme kilidi (tutan kişi), 409 sürüm çakışması.
//  Eski, eksik alanlı geçmiş (legacyHistory) ayrı blokta "eksik" etiketiyle sunulur.
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import Modal from '../common/Modal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { versionNoteLabel } from '../../utils/baselineLabels.js'
import { Badge, Button, SkeletonRows } from '../ui/index.js'
import { formatDateTime } from '../../utils/format.js'
import {
  getItemVersion,
  getItemVersionDiff,
  listItemVersions,
  revertItem,
} from '../../services/docBaselineService.js'
import { AttributeChanges, ApprovalChange, FieldChangeView } from './FieldChanges.jsx'
import { baselineErrorText, fieldLabel, showValue } from './baselineUtils.js'
import { reasonText } from './RevertPlan.jsx'
import ChangeLinkField, { NO_CR, withCrBody } from '../changes/ChangeLinkField.jsx'
import useChangeRequired from '../changes/useChangeRequired.jsx'

function RevertDialog({
  open,
  onClose,
  projectId,
  kind,
  itemId,
  docId,
  version,
  currentVersion,
  onDone,
}) {
  const { t } = useLang()
  const [reason, setReason] = useState('')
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
              disabled={!reasonOk}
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
          <p className="text-[13px] text-ui-text-2">{t('bl.ver.revertExplain', { v: version })}</p>
          <label className="block text-xs font-semibold text-ui-text-2">
            {t('bl.revert.reason')}
            <textarea
              rows={2}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              data-testid="ver-revert-reason"
              className="ui-focus mt-1 w-full rounded-md border border-ui-field bg-ui-surface px-2.5 py-1.5 text-[13px] font-normal text-ui-text"
            />
          </label>
          <ChangeLinkField
            hideWhenNone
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

function VersionView({ detail, kind, onClose }) {
  const { t } = useLang()
  const content = detail.content || detail.data || {}
  return (
    <div
      className="rounded-md border border-ui-accent/40 bg-ui-surface p-3"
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
        <Button size="sm" variant="ghost" className="ml-auto" onClick={onClose}>
          {t('common.close')}
        </Button>
      </div>
      {detail.missingFields?.length > 0 && (
        <p className="mb-2 text-xs text-ui-warn">
          {t('bl.ver.missingFields', { list: detail.missingFields.join(', ') })}
        </p>
      )}
      <dl className="divide-y divide-ui-line text-[13px]">
        {Object.entries(content).map(([k, v]) => (
          <div key={k} className="flex gap-3 py-1">
            <dt className="w-36 shrink-0 text-xs font-semibold text-ui-text-3">
              {fieldLabel(k, t, kind)}
            </dt>
            <dd className="min-w-0 flex-1 whitespace-pre-wrap break-words">
              {showValue(v, t('bl.empty'), 600)}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

export default function ItemVersionsTab({
  projectId,
  kind,
  itemId,
  docId = null,
  currentVersion = null,
  canRevert = true,
  onReverted,
}) {
  const { t } = useLang()
  const [state, setState] = useState({ loading: true, error: '', data: null })
  const [picked, setPicked] = useState([])
  const [diff, setDiff] = useState(null)
  const [diffErr, setDiffErr] = useState('')
  const [view, setView] = useState(null)
  const [revertTo, setRevertTo] = useState(null)
  const seq = useRef(0)

  const load = useCallback(async () => {
    const my = ++seq.current
    try {
      const data = await listItemVersions(projectId, kind, itemId, docId)
      if (my === seq.current) setState({ loading: false, error: '', data })
    } catch (e) {
      if (my === seq.current)
        setState((s) => ({ loading: false, error: baselineErrorText(e, t), data: s.data }))
    }
  }, [projectId, kind, itemId, docId, t])

  useEffect(() => {
    setState({ loading: true, error: '', data: null })
    setPicked([])
    setDiff(null)
    setView(null)
    load()
    return () => {
      seq.current += 1
    }
  }, [load])

  const toggle = (ref) =>
    setPicked((p) => (p.includes(ref) ? p.filter((x) => x !== ref) : [...p, ref].slice(-2)))

  const compare = async () => {
    setDiffErr('')
    setDiff(null)
    let from
    let to = 'current'
    if (picked.length === 2) {
      // eski -> yeni: sayısal sürümler küçükten büyüğe; eski geçmiş (h<n>) hep "eski" sayılır
      const ord = (r) => (String(r).startsWith('h') ? -1 : Number(r))
      ;[from, to] = [...picked].sort((a, b) => ord(a) - ord(b))
    } else from = picked[0]
    try {
      setDiff(await getItemVersionDiff(projectId, kind, itemId, { from, to }, docId))
    } catch (e) {
      setDiffErr(baselineErrorText(e, t))
    }
  }

  const open = async (ref) => {
    setDiffErr('')
    try {
      setView(await getItemVersion(projectId, kind, itemId, ref, docId))
    } catch (e) {
      setDiffErr(baselineErrorText(e, t))
    }
  }

  if (state.loading) return <SkeletonRows rows={4} label={t('app.loading')} />
  if (state.error && !state.data)
    return (
      <p role="alert" className="py-6 text-center text-sm text-ui-err" data-testid="versions-error">
        {state.error}
      </p>
    )
  const d = state.data
  const cur = d.currentVersion ?? currentVersion

  return (
    <div className="space-y-3" data-testid="versions-tab">
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <span className="font-semibold text-ui-text">{t('bl.ver.current', { v: cur })}</span>
        {d.currentRecorded === false && (
          <Badge tone="warn" glyph="!">
            {t('bl.ver.notRecorded')}
          </Badge>
        )}
        <Button
          size="sm"
          className="ml-auto"
          disabled={picked.length === 0}
          onClick={compare}
          data-testid="versions-compare"
        >
          {picked.length === 2 ? t('bl.ver.compareTwo') : t('bl.ver.compareCurrent')}
        </Button>
      </div>
      {diffErr && (
        <p role="alert" className="text-[13px] text-ui-err" data-testid="versions-diff-error">
          {diffErr}
        </p>
      )}
      {diff && (
        <section
          className="space-y-2 rounded-md border border-ui-line p-3"
          data-testid="versions-diff"
        >
          <div className="flex items-center gap-2">
            <h4 className="text-[13px] font-bold">
              {t('bl.ver.diffTitle', {
                a: diff.from?.version ?? diff.from?.ref ?? '',
                b: diff.to?.current ? t('bl.ver.currentWord') : (diff.to?.version ?? ''),
              })}
            </h4>
            <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setDiff(null)}>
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
            <FieldChangeView key={f.field} fc={f} entityType={kind} />
          ))}
          <AttributeChanges attributes={diff.attributes} />
          <ApprovalChange approval={diff.approval} />
        </section>
      )}
      {view && <VersionView detail={view} kind={kind} onClose={() => setView(null)} />}

      <ul
        className="divide-y divide-ui-line rounded-md border border-ui-line"
        data-testid="versions-list"
      >
        {d.versions.map((v) => (
          <li key={v.version} data-testid={`version-row-${v.version}`} className="px-3 py-2">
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
              <span className="font-mono text-[13px] font-bold">v{v.version}</span>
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
              {v.source && v.source !== 'update' && (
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
              {v.changeNote ? ` · ${versionNoteLabel(v.changeNote, t)}` : ''}
            </p>
            <div className="mt-1 flex gap-1.5">
              <Button
                size="sm"
                onClick={() => open(v.version)}
                data-testid={`version-view-${v.version}`}
              >
                {t('bl.ver.view')}
              </Button>
              {!v.current && canRevert && (
                <Button
                  size="sm"
                  onClick={() => setRevertTo(v.version)}
                  data-testid={`version-revert-${v.version}`}
                >
                  {t('bl.ver.revert')}
                </Button>
              )}
            </div>
          </li>
        ))}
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

      {d.legacyHistory?.length > 0 && (
        <section aria-labelledby="legacy-h" className="space-y-1.5" data-testid="legacy-block">
          <h4 id="legacy-h" className="flex items-center gap-2 text-[13px] font-bold text-ui-text">
            {t('bl.ver.legacyTitle')}
            <Badge tone="warn" glyph="!">
              {t('bl.ver.incomplete')}
            </Badge>
          </h4>
          <p className="text-xs text-ui-text-3">{t('bl.ver.legacyHint')}</p>
          <ul className="divide-y divide-ui-line rounded-md border border-dashed border-ui-line">
            {d.legacyHistory.map((h) => (
              <li key={h.ref} data-testid={`legacy-row-${h.ref}`} className="px-3 py-1.5">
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
                  <Button
                    size="sm"
                    onClick={() => open(h.ref)}
                    data-testid={`legacy-view-${h.ref}`}
                  >
                    {t('bl.ver.view')}
                  </Button>
                </div>
                {h.missingFields?.length > 0 && (
                  <p className="mt-0.5 text-[11px] text-ui-text-3">
                    {t('bl.ver.missingFields', { list: h.missingFields.join(', ') })}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <RevertDialog
        open={revertTo != null}
        onClose={() => setRevertTo(null)}
        projectId={projectId}
        kind={kind}
        itemId={itemId}
        docId={docId}
        version={revertTo}
        currentVersion={cur}
        onDone={(res) => {
          load()
          if (res) onReverted?.(res)
        }}
      />
    </div>
  )
}
