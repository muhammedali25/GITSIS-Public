import { useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { IconArrowDown, IconArrowUp } from '../common/Icons.jsx'
import { specErrorText } from '../../services/specDocumentsService.js'
import { outlineError } from './useOutlineStart.js'

const action =
  'rounded px-2 py-1 text-xs font-medium text-ui-accent hover:bg-ui-accent-soft disabled:opacity-40'
const field =
  'min-w-0 rounded-md border border-ui-field bg-ui-surface px-2 py-1.5 text-sm text-ui-text'

function Content({ parts, t }) {
  const [expanded, setExpanded] = useState(false)
  return (
    <details
      className="ml-6 text-xs text-ui-text-2"
      onToggle={(e) => setExpanded(e.currentTarget.open)}
    >
      <summary className="cursor-pointer">{t('outline.details', { n: parts.length })}</summary>
      <div className="my-1 max-h-40 space-y-1 overflow-auto bg-ui-surface-2 p-2 [overflow-wrap:anywhere]">
        {expanded &&
          parts.map((part, i) =>
            typeof part === 'string' ? (
              <p key={i}>{part}</p>
            ) : (
              <table key={i} className="border-collapse">
                <tbody>
                  {part.map((row, j) => (
                    <tr key={j}>
                      {row.map((cell, k) => (
                        <td key={k} className="border border-ui-line p-1">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            ),
          )}
      </div>
    </details>
  )
}

export default function OutlineStart({ model, documents = [], targetId, disabled }) {
  const { t } = useLang()
  const { mode, file, sourceId, preview, rows, count, choose, edit, swap } = model
  const options = targetId ? ['document', 'word'] : ['blank', 'word', 'document']
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-2" data-testid="outline-start">
      <legend className="mb-1 text-xs font-semibold text-ui-text-2">
        {t(targetId ? 'outline.source' : 'outline.start')}
      </legend>
      <div className="flex gap-1 rounded-lg bg-ui-surface-2 p-1">
        {options.map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={mode === key}
            data-testid={`outline-${key}`}
            className={`min-w-0 flex-1 rounded-md px-1 py-1.5 text-xs font-medium ${
              mode === key
                ? 'bg-ui-surface text-ui-text shadow-sm'
                : 'text-ui-text-2 hover:text-ui-text'
            }`}
            onClick={() => {
              if (mode !== key) choose(key)
            }}
          >
            {t('outline.' + key)}
          </button>
        ))}
      </div>
      {mode === 'word' && (
        <>
          <label className="flex cursor-pointer items-center gap-2 rounded-md border border-dashed border-ui-field px-3 py-2 text-xs focus-within:ring-2 focus-within:ring-ui-accent">
            <input
              type="file"
              className="sr-only"
              aria-label={t('outline.chooseFile')}
              accept=".docx,.dotx"
              onChange={(e) => {
                const picked = e.target.files?.[0]
                e.target.value = ''
                if (picked) choose('word', picked)
              }}
            />
            <span className="shrink-0 font-semibold text-ui-accent">{t('outline.chooseFile')}</span>
            {file && (
              <span className="truncate text-ui-text-2" title={file.name}>
                {file.name}
              </span>
            )}
          </label>
          <p className="text-xs text-ui-text-2">{t('outline.wordHelp')}</p>
        </>
      )}
      {mode === 'document' && (
        <select
          aria-label={t('outline.source')}
          className={field + ' w-full'}
          value={sourceId}
          onChange={(e) => choose('document', null, e.target.value)}
        >
          <option value="">{t('outline.pick')}</option>
          {(documents || [])
            .filter((d) => d.id !== targetId)
            .map((d) => (
              <option key={d.id} value={d.id}>
                {d.code} · {d.title}
              </option>
            ))}
        </select>
      )}
      {model.loading && (
        <p className="text-xs" role="status">
          {t('outline.loading')}
        </p>
      )}
      {preview?.error && (
        <p role="alert" className="text-xs text-ui-err">
          {mode === 'word' && preview.error.code === 'OUTLINE_EMPTY'
            ? t('outline.wordEmpty')
            : outlineError(preview.error, t) || specErrorText(preview.error, t)}
        </p>
      )}
      {mode !== 'blank' && (file || sourceId) && !model.loading && (
        <div className="flex flex-wrap items-center gap-1">
          {rows.length > 0 && (
            <>
              <span role="status" className="mr-auto text-xs font-medium">
                {t('outline.count', { n: count, total: rows.length })}
              </span>
              <button
                type="button"
                className={action}
                onClick={() => edit(null, { selected: count !== rows.length })}
              >
                {t(count === rows.length ? 'outline.none' : 'outline.all')}
              </button>
            </>
          )}
          <button type="button" className={action} onClick={() => choose(mode, file, sourceId)}>
            {t('outline.refresh')}
          </button>
        </div>
      )}
      {rows.length > 0 && (
        <>
          <ol className="max-h-60 min-w-0 space-y-1 overflow-y-auto rounded-lg border border-ui-line p-2">
            {rows.map((row) => (
              <li key={row.key} style={{ paddingInlineStart: Math.min(row.depth, 6) * 12 }}>
                <div className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={row.active}
                    disabled={!row.enabled}
                    aria-label={t('outline.include', { name: row.title })}
                    onChange={(e) => edit(row.key, { selected: e.target.checked })}
                  />
                  <span className="text-xs tabular-nums text-ui-text-3">{row.depth + 1}</span>
                  <input
                    className={field + ' flex-1 disabled:opacity-50'}
                    aria-label={t('outline.rename', { n: row.key + 1 })}
                    aria-invalid={row.active && !row.title.trim()}
                    disabled={!row.active}
                    maxLength={500}
                    value={row.title}
                    onChange={(e) => edit(row.key, { title: e.target.value })}
                  />
                  {['up', 'down'].map((dir) => {
                    const Icon = dir === 'up' ? IconArrowUp : IconArrowDown
                    return (
                      <button
                        key={dir}
                        type="button"
                        className={action}
                        disabled={!row.enabled || row[dir] == null}
                        aria-label={t('outline.' + dir, { name: row.title })}
                        onClick={() => swap(row.key, row[dir])}
                      >
                        <Icon size={14} />
                      </button>
                    )
                  })}
                </div>
                {row.active && row.parts.length > 0 && <Content parts={row.parts} t={t} />}
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs">
            {['descriptions', 'tables', 'keepFormat'].map(
              (key) =>
                (key === 'keepFormat'
                  ? preview.canKeepFormat
                  : rows.some((row) =>
                      row.parts.some((p) => Array.isArray(p) === (key === 'tables')),
                    )) && (
                  <label key={key} className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={model[key]}
                      onChange={(e) => model.update({ [key]: e.target.checked })}
                    />
                    {t('outline.' + key)}
                  </label>
                ),
            )}
          </div>
          <p className="text-xs text-ui-text-2">{t('outline.scope')}</p>
          {preview.dotx && (
            <p className="text-xs text-ui-text-2">
              {t(preview.canKeepFormat ? 'outline.formatHelp' : 'outline.noFormat')}
              {preview.canKeepFormat &&
                ' ' + t(preview.hasCover ? 'outline.cover' : 'outline.noCover')}
            </p>
          )}
          {model.above && (
            <p role="alert" className="text-xs text-ui-err">
              {t('outline.OUTLINE_CLASS')}
            </p>
          )}
        </>
      )}
    </fieldset>
  )
}
