// ============================================================================
//  ReimportResult.jsx — Uygulama sonucu (13 §7.2): sayaçlar + toplu iş kimliği, satır sonuç tablosu
//  (uygulandı / engellendi; engelleme kodu Türkçe), ekran üstü dışa aktarım (panoya kopyala, CSV
//  indir — istemcide üretilir). Değişiklik Talebi gerektiren satırlar için yalnız yönlendirme:
//  önizlemeye dönülür, uygulama kutusundaki talep seçicisiyle yeniden uygulanır (sunucu `changeRequestId`).
// ============================================================================
import { useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { reimportText } from './reimportText.js'
import { Badge, Button } from '../ui/index.js'
import CopyButton from '../ui/CopyButton.jsx'
import { saveBlob } from '../../utils/download.js'
import { emitNotice } from '../../utils/notify.js'
import { codeText, crRequiredIds, resultsCsv, resultsTsv } from '../../utils/templateUtils.js'

const STATUS_TONE = { applied: 'ok', trashed: 'warn', unchanged: 'neutral', skipped: 'err' }

export function safeResultCell(value) {
  const text = String(value ?? '').replace(/[\r\n\t]/g, ' ')
  return /^\s*[=+@-]/.test(text) ? `'${text}` : text
}

export default function ReimportResult({ result, onRecheck, busy = false }) {
  const { t } = useLang()
  const [limit, setLimit] = useState(60)
  const results = result.results || []
  const counts = result.counts || {}
  const blocked = results.filter((r) => r.status === 'skipped')
  const partial = Boolean(blocked.length || result.errors || result.warnings?.length)
  const safeRows = () =>
    results.map((r) => ({
      ...r,
      textId: safeResultCell(r.textId),
      message: safeResultCell(reimportText(r.code) || r.message),
    }))
  const crIds = crRequiredIds(result)
  const header = [
    t('tpl.reimp.res.row'),
    t('tpl.reimp.res.id'),
    t('tpl.reimp.res.category'),
    t('tpl.reimp.res.status'),
    t('tpl.reimp.res.code'),
    t('tpl.reimp.res.message'),
  ]
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(resultsTsv(safeRows(), header))
      emitNotice('tpl.reimp.copied', 'success')
      return true
    } catch {
      emitNotice('toast.raw', 'error', { text: t('tpl.reimp.copyFailed') })
      return false
    }
  }
  const csv = () =>
    saveBlob(
      new Blob(['﻿', resultsCsv(safeRows(), header)], { type: 'text/csv;charset=utf-8' }),
      `yeniden-iceaktarma-${String(result.batchId || '').slice(0, 8) || 'sonuc'}.csv`,
    )
  return (
    <div className="space-y-3" data-testid="reimport-result">
      <div
        role="status"
        aria-live="polite"
        className={`rounded-lg border p-3 ${partial ? 'border-ui-warn/40 bg-ui-warn-bg' : 'border-ui-ok/40 bg-ui-ok-bg'}`}
      >
        <h2 className="text-[14px] font-bold text-ui-text">
          {partial ? reimportText('partial') : t('tpl.reimp.res.title')}
        </h2>
        {result.errors > 0 && (
          <p className="text-xs text-ui-text">
            {reimportText('excluded')} · {result.errors}
          </p>
        )}
        {result.warnings?.map((code) => (
          <p className="text-xs text-ui-text" key={code}>
            {reimportText(code) || code}
          </p>
        ))}
        <p className="mt-0.5 text-[13px] text-ui-text" data-testid="result-counts">
          {t('tpl.reimp.res.counts', {
            applied: counts.applied ?? 0,
            trashed: counts.trashed ?? 0,
            skipped: counts.skipped ?? blocked.length,
            unchanged: counts.unchanged ?? 0,
          })}
        </p>
        {result.batchId && (
          <p className="mt-0.5 text-[12px] text-ui-text-2">
            {t('tpl.reimp.res.batch')}:{' '}
            <span className="font-mono" data-testid="result-batch">
              {result.batchId}
            </span>
            <span className="ml-2 text-ui-text-3">{t('tpl.reimp.res.batchHint')}</span>
          </p>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <CopyButton size="sm" onCopy={copy} data-testid="result-copy">
          {t('tpl.reimp.res.copy')}
        </CopyButton>
        <Button size="sm" onClick={csv} data-testid="result-csv">
          {t('tpl.reimp.res.csv')}
        </Button>
      </div>

      {blocked.length > 0 && (
        <p
          role="alert"
          className="rounded-md border border-ui-warn/40 bg-ui-warn-bg px-3 py-2 text-[13px] text-ui-text"
          data-testid="result-blocked-note"
        >
          {t('tpl.reimp.res.blocked', { n: blocked.length })}
        </p>
      )}

      {Array.isArray(result.missingRules) && result.missingRules.length > 0 && (
        <p
          role="status"
          className="rounded-md border border-ui-warn/40 bg-ui-warn-bg px-3 py-2 text-[13px] text-ui-text"
          data-testid="result-missing-rules"
        >
          {t('tur2.reimp.missingRules', {
            list: result.missingRules
              .map((m) => `${m.linkTypeKey}: ${m.fromItemType} → ${m.toItemType}`)
              .join(', '),
          })}
        </p>
      )}

      {crIds.length > 0 && (
        <section
          data-testid="cr-retry"
          className="space-y-2 rounded-lg border border-ui-info/40 bg-ui-info-bg p-3"
          aria-labelledby="cr-retry-h"
        >
          <h3 id="cr-retry-h" className="text-[13px] font-bold text-ui-text">
            {t('tpl.reimp.cr.title', { n: crIds.length })}
          </h3>
          <p className="text-[12px] text-ui-text-2">{t('tpl.reimp.cr.hint')}</p>
          <Button
            size="sm"
            variant="primary"
            loading={busy}
            onClick={onRecheck}
            data-testid="cr-retry-run"
          >
            {t('tpl.reimp.cr.run')}
          </Button>
        </section>
      )}

      <div className="overflow-x-auto rounded-lg border border-ui-line bg-ui-surface">
        <table className="w-full min-w-[760px] text-left text-[13px]" data-testid="result-table">
          <caption className="sr-only">{t('tpl.reimp.res.title')}</caption>
          <thead className="bg-ui-surface-2 text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
            <tr>
              {header.map((h) => (
                <th key={h} scope="col" className="px-2 py-1.5">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {results.slice(0, limit).map((r, i) => (
              <tr
                key={`${r.id}-${r.category}-${i}`}
                data-testid="result-row"
                data-status={r.status}
                data-code={r.code || undefined}
                className="border-t border-ui-line align-top"
              >
                <td className="px-2 py-1.5 tabular-nums text-ui-text-3">{r.row ?? '—'}</td>
                <td className="whitespace-nowrap px-2 py-1.5 font-mono font-semibold">
                  {r.textId || '—'}
                </td>
                <td className="px-2 py-1.5">{t(`tpl.reimp.cat.${r.category}`)}</td>
                <td className="px-2 py-1.5">
                  <Badge tone={STATUS_TONE[r.status] || 'neutral'}>
                    {t(`tpl.reimp.status.${r.status}`)}
                  </Badge>
                </td>
                <td className="px-2 py-1.5" data-testid="result-code">
                  {r.code ? (
                    <>
                      <span className="font-mono text-[11px] text-ui-text-3">{r.code}</span>
                      <span className="block text-[12px] text-ui-text-2">
                        {reimportText(r.code) || codeText(r.code, t)}
                      </span>
                    </>
                  ) : (
                    '—'
                  )}
                </td>
                <td className="px-2 py-1.5 text-[12px] text-ui-text-2">
                  {r.holder?.name ? `${t('tpl.reimp.res.holder', { name: r.holder.name })} ` : ''}
                  {reimportText(r.code) ? '' : r.message || ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {results.length > limit && (
        <Button size="sm" onClick={() => setLimit(limit + 60)}>
          {reimportText('more')} · {limit} / {results.length}
        </Button>
      )}
    </div>
  )
}
