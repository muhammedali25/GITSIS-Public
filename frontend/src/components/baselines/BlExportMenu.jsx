// ============================================================================
//  BlExportMenu.jsx — Baseline / fark çıktısı menüsü. `onExport(format)` { blob, filename, headers } döndürür.
//  Word raporu indirmeden önce değerlendirilir. HTML betiksiz CSP ile yeni sekmede açılır (await'ten ÖNCE
//  açılır; engellenirse dosya olarak indirilir). Hata `onError(err)` ile bildirilir.
// ============================================================================
import { useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { wordLosses } from '../../services/templateService.js'
import { reviewWord } from '../templates/wordReview.jsx'
import { Menu } from '../ui/index.js'
import { IconDownload } from '../common/Icons.jsx'
import { saveBlob } from '../../utils/download.js'
import ActionMark from '../ui/ActionMark.jsx'
import useOutcome from '../ui/useOutcome.js'
import { withNoScriptCsp } from './baselineUtils.js'
import { emitNotice } from '../../utils/notify.js'

export default function BlExportMenu({
  nativeFormat,
  formats = nativeFormat ? [nativeFormat] : ['docx', 'html'],
  onExport,
  onError,
  label,
  testId = 'bl-export',
  size = 'sm',
  disabled = false,
  quiet = false,
}) {
  const { t } = useLang()
  const [busy, setBusy] = useState(false)
  const [outcome, mark] = useOutcome()
  const spreadsheet = nativeFormat === 'xlsx'
  const exportLabel = label || t(spreadsheet ? 'exportUx.action' : 'bl.export')
  const run = async (format) => {
    if (disabled || busy) return
    setBusy(true)
    const win = format === 'html' ? window.open('', '_blank') : null
    try {
      const { blob, filename, headers } = await onExport(format)
      if (format === 'html') {
        const html = withNoScriptCsp(await blob.text())
        const out = new Blob([html], { type: 'text/html;charset=utf-8' })
        if (win) {
          const url = URL.createObjectURL(out)
          win.location.href = url
          setTimeout(() => URL.revokeObjectURL(url), 120000)
        } else {
          saveBlob(out, filename)
          emitNotice('docView.export.popupBlocked', 'info')
        }
      } else if (format === 'docx') {
        if (!(await reviewWord({ blob, filename, losses: wordLosses(headers) }, t))) return
        saveBlob(blob, filename)
        // 7a: şablonlu Word çıktısında kullanılan şablon bildirilir (X-Template-Source).
        const src = headers?.['x-template-source']
        if (src === 'uploaded' || src === 'builtin')
          emitNotice('tpl.export.done', 'success', {
            file: filename,
            template: t(`tpl.source.${src}`),
          })
      } else {
        saveBlob(blob, filename)
      }
      mark('success')
    } catch (err) {
      win?.close()
      mark('error')
      onError?.(err)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Menu
      label={exportLabel}
      items={formats.map((f) => ({
        key: f,
        label: t(spreadsheet ? 'exportUx.spreadsheet' : `bl.export.${f}`),
        onSelect: () => run(f),
        disabled: disabled || busy,
      }))}
      trigger={
        <span className="inline-flex items-center gap-1.5">
          {!quiet && (
            <ActionMark state={busy ? 'pending' : outcome()}>
              <IconDownload size={14} />
            </ActionMark>
          )}
          <span>{exportLabel}</span>
        </span>
      }
      triggerClassName={`ui-focus inline-flex items-center rounded-md font-semibold disabled:opacity-50 ${
        quiet
          ? 'text-ui-text-2 hover:bg-ui-surface-3 hover:text-ui-text'
          : 'border border-ui-field bg-ui-surface text-ui-text hover:bg-ui-surface-2'
      } ${size === 'sm' ? 'h-[26px] px-2 text-xs' : 'h-8 px-3 text-[13px]'}`}
      buttonProps={{ 'data-testid': testId, disabled: disabled || busy }}
      tooltip={false}
    />
  )
}
