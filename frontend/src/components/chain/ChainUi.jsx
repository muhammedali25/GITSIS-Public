import Mark from '../common/Mark.jsx'
import HeadingHelp from '../common/HeadingHelp.jsx'
// ============================================================================
//  ChainUi.jsx — Belge zinciri ekranlarının ortak parçaları: sayfa başlığı,
//  özet kutusu, şartname bağlantısı, yöntem / durum rozetleri, dışa aktarma düğmesi.
// ============================================================================
import { useState } from 'react'
import { Link, useInRouterContext } from 'react-router-dom'
import { Badge, Button } from '../ui/index.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { saveBlob } from '../../utils/download.js'
import { parsePlannedMethods, plannedMethodCode } from '../../utils/plannedMethods.js'
import { downloadExport } from '../../services/chainService.js'
import {
  COMPLIANCE_TONE,
  TEST_STATUS_GLYPH,
  TEST_STATUS_TONE,
  chainErrorText,
  specLink,
} from './chainUtils.js'

export function ChainPageHeader({ title, sub = null, actions = null, headingAs: Heading = 'h1' }) {
  return (
    <div className="gx-page-bar mb-3">
      <HeadingHelp title={title} help={sub}>
        <Heading className="text-base font-bold tracking-tight text-ui-text">{title}</Heading>
      </HeadingHelp>
      {actions && <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

/** Destek için istek kimliği, iletinin altında kapalı durur. */
export function RequestDetails({ id }) {
  const { t } = useLang()
  if (!id) return null
  return (
    <details className="mt-1 text-xs font-normal">
      <summary className="ui-focus cursor-pointer">{t('file.details')}</summary>
      <p className="break-all">{t('importUx.request', { ref: id })}</p>
    </details>
  )
}

/** `details` alanı istek kimliğidir (chainUtils.requestRef). */
export function ErrorBanner({ children, details = '', onDismiss = null, className = 'mx-4 mb-2' }) {
  if (!children) return null
  return (
    <div
      role="alert"
      className={`flex items-start justify-between gap-3 rounded-md border border-ui-err/40 bg-ui-err-bg px-3 py-2 text-[13px] font-medium text-ui-err ${className}`}
    >
      <div className="min-w-0">
        <span>{children}</span>
        {details && <RequestDetails id={details} />}
      </div>
      {onDismiss && (
        <button type="button" onClick={onDismiss} className="min-w-6 ui-focus rounded px-1 text-xs">
          <Mark>×</Mark>
        </button>
      )}
    </div>
  )
}

const TILE_TONE = {
  neutral: 'text-ui-text',
  ok: 'text-ui-ok',
  warn: 'text-ui-warn',
  err: 'text-ui-err',
  info: 'text-ui-info',
}
export function SummaryTile({
  label,
  value,
  tone = 'neutral',
  active = false,
  onClick = null,
  testId,
}) {
  const body = (
    <>
      {/* 0 değeri renk taşımaz. */}
      <span
        className={`text-xl font-bold tabular-nums leading-none ${TILE_TONE[value === 0 ? 'neutral' : tone]}`}
      >
        {value}
      </span>
      <span className="mt-1 text-[11px] font-semibold leading-tight text-ui-text-3">{label}</span>
    </>
  )
  const cls = `flex min-w-[96px] flex-col items-start rounded-md border px-3 py-2 text-left ${
    active ? 'border-ui-accent bg-ui-accent-soft' : 'border-ui-line bg-ui-surface'
  }`
  if (onClick)
    return (
      <button
        type="button"
        data-testid={testId}
        aria-pressed={active}
        onClick={onClick}
        className={`ui-focus ${cls} hover:bg-ui-surface-2`}
      >
        {body}
      </button>
    )
  return (
    <div data-testid={testId} className={cls}>
      {body}
    </div>
  )
}

/** Şartname görünümüne bağlantı; yönlendirici yoksa düz <a>. */
export function SpecLink({
  projectId,
  documentId,
  requirementId,
  children,
  className = '',
  title,
}) {
  const inRouter = useInRouterContext()
  const to = specLink(projectId, documentId, requirementId)
  const cls = `ui-focus whitespace-nowrap rounded font-mono text-[12px] font-semibold text-ui-accent-soft-fg underline-offset-2 hover:underline ${className}`
  if (inRouter)
    return (
      <Link to={to} title={title} className={cls}>
        {children}
      </Link>
    )
  return (
    <a href={to} title={title} className={cls}>
      {children}
    </a>
  )
}

export function MethodBadge({ method, className = '' }) {
  const { t, lang } = useLang()
  if (!method) return <span className="text-ui-text-3">—</span>
  // Bir ya da birkaç yöntem ("T,A"); bilinmeyen ham değer aynen gösterilir.
  const keys = parsePlannedMethods(method)
  if (!keys.length)
    return (
      <Badge tone="info" className={className}>
        {String(method)}
      </Badge>
    )
  const names = keys.map((k) => t(`chain.method.${k}`)).join(', ')
  return (
    <Badge tone="info" title={names} className={className} data-value={keys.join(',')}>
      {keys.map((k) => `${plannedMethodCode(k, lang)} · ${t(`chain.method.${k}`)}`).join(', ')}
    </Badge>
  )
}

export function TestStatusBadge({ status }) {
  const { t } = useLang()
  if (!status) return <span className="text-ui-text-3">—</span>
  return (
    <Badge tone={TEST_STATUS_TONE[status] || 'neutral'} glyph={TEST_STATUS_GLYPH[status] || ''}>
      {t(`chain.vstatus.${status}`)}
    </Badge>
  )
}

export function ComplianceBadge({ status }) {
  const { t } = useLang()
  return <Badge tone={COMPLIANCE_TONE[status] || 'neutral'}>{t(`chain.cstatus.${status}`)}</Badge>
}

/** Dışa aktarma düğmesi: Blob'u indirir, hata satırını üst bileşene bildirir. */
export function ExportButton({ projectId, path, params, fallbackName, label, onError, testId }) {
  const { t } = useLang()
  const [busy, setBusy] = useState(false)
  const run = async () => {
    setBusy(true)
    try {
      const { blob, filename } = await downloadExport(projectId, path, params, fallbackName)
      saveBlob(blob, filename)
    } catch (e) {
      onError?.(chainErrorText(e, t, t('chain.export.failed')))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Button size="sm" loading={busy} onClick={run} data-testid={testId}>
      {label}
    </Button>
  )
}

/** Düz metin (≤ N karakter) kısaltma; asla HTML olarak yorumlanmaz. */
export const clip = (s, n = 140) => {
  const x = String(s ?? '')
  return x.length > n ? `${x.slice(0, n - 1)}…` : x
}
