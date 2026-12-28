import Mark from '../common/Mark.jsx'
import { useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import useReadAccessScope from '../../hooks/useReadAccessScope.js'
import { get } from '../../services/apiClient.js'
import useDocumentInsight from '../spec/insights/useDocumentInsight.js'

const labels = {
  tr: {
    title: 'Doküman sağlığı',
    scope: 'Kayıtlı ve görünür maddeler kontrol edilir. Bu sonuçlar onay durumunu göstermez.',
    checked: 'Alan ve bağlantı sorunu bulunmayan madde',
    empty: 'Kontrol edilecek kayıtlı madde yok.',
    missing: 'Eksik alan',
    broken: 'Kopuk veya erişilemeyen bağlantı',
    all: 'Tümü',
    fields: {
      title: 'Başlık',
      description: 'Açıklama',
      body: 'Metin',
      heading: 'Bölüm başlığı',
      steps: 'Test adımları',
    },
    go: 'Maddeye git',
    row: 'Satır',
    more: 'Daha fazla göster',
    cover: 'Resmî çıktı için eksikler',
    openCover: 'Kapağı aç',
    openTerms: 'Kısaltmaları aç',
    refresh: 'Yenile',
    loading: 'Kontrol ediliyor…',
    failed: 'Doküman sağlığı kontrol edilemedi.',
  },
  en: {
    title: 'Document health',
    scope: 'Checks saved items visible to you. Results do not indicate approval status.',
    checked: 'Items without field or link issues',
    empty: 'No saved items to check.',
    missing: 'Missing fields',
    broken: 'Broken or inaccessible links',
    all: 'All',
    fields: {
      title: 'Title',
      description: 'Description',
      body: 'Text',
      heading: 'Section heading',
      steps: 'Test steps',
    },
    go: 'Go to item',
    row: 'Row',
    more: 'Show more',
    cover: 'Missing for official publication',
    openCover: 'Open cover',
    openTerms: 'Open abbreviations',
    refresh: 'Refresh',
    loading: 'Checking…',
    failed: 'Could not check document health.',
  },
}

const load = (projectId, documentId, { signal }) =>
  get(
    '/projects/' +
      encodeURIComponent(projectId) +
      '/spec-documents/' +
      encodeURIComponent(documentId) +
      '/quality-checks',
    undefined,
    { signal },
  )

const link = 'ui-focus rounded px-1 py-0.5 text-ui-accent-soft-fg hover:underline'
const pageSize = 20

function Checks({ projectId, documentId, refreshKey, accessKey, onJump, onCover, onTerms }) {
  const { lang } = useLang()
  const t = labels[lang] || labels.tr
  const { data, error, loading, retry } = useDocumentInsight(load, {
    projectId,
    documentId,
    refreshKey,
    accessKey,
  })
  const [filter, setFilter] = useState('all')
  const [shown, setShown] = useState(pageSize)
  if (loading)
    return (
      <p role="status" className="p-2 text-xs">
        {t.loading}
      </p>
    )
  if (error)
    return (
      <p role="alert" className="p-2 text-xs text-ui-warn">
        {t.failed}{' '}
        <button type="button" className={link} onClick={retry}>
          {t.refresh}
        </button>
      </p>
    )
  if (!data?.available) return null
  const { checked, clean, issues, missing, broken } = data
  const cover = data.cover?.[lang] || []
  const counts = { all: issues.length, missing, broken }
  const active = counts[filter] ? filter : 'all'
  const rows = issues.filter(
    (issue) =>
      active === 'all' ||
      (active === 'broken' ? issue.links : issue.fields.length + issue.attributes.length),
  )
  return (
    <section
      aria-label={t.title}
      className="mb-3 rounded-lg border border-ui-line bg-ui-surface px-3 py-2.5 text-xs text-ui-text-2 print:hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h3 className="text-[13px] font-semibold text-ui-text">{t.title}</h3>
        <button type="button" className={link} onClick={retry}>
          {t.refresh}
        </button>
      </div>
      <p className="my-1 text-ui-text-3">{t.scope}</p>
      <p className="mb-2 font-medium tabular-nums">
        {checked ? t.checked + ' · ' + clean + ' / ' + checked : t.empty}
      </p>
      {cover.length > 0 && (
        <p className="mb-2 rounded bg-ui-warn-bg p-2 text-ui-warn">
          <strong>{t.cover}</strong> · {cover.join(', ')}{' '}
          {onCover && data.cover.coverFields !== false && (
            <button type="button" className={link} onClick={onCover}>
              {t.openCover}
            </button>
          )}
          {onTerms && data.cover.abbreviations && (
            <button type="button" className={link} onClick={onTerms}>
              {t.openTerms}
            </button>
          )}
        </p>
      )}
      {issues.length > 0 && (
        <>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(counts).map(([key, count]) => (
              <button
                key={key}
                type="button"
                aria-pressed={active === key}
                disabled={!count}
                onClick={() => {
                  setFilter(key)
                  setShown(pageSize)
                }}
                className="ui-focus rounded-md border border-ui-line px-2 py-1 text-left font-semibold tabular-nums aria-pressed:bg-ui-surface-3 disabled:opacity-60"
              >
                {t[key]} · {count}
              </button>
            ))}
          </div>
          <ul className="mt-1 max-h-64 divide-y divide-ui-line overflow-auto overscroll-contain">
            {rows.slice(0, shown).map((issue) => {
              const name = issue.code || t.row + ' ' + issue.position
              const fields = [...issue.fields.map((key) => t.fields[key]), ...issue.attributes]
              return (
                <li
                  key={issue.nodeId}
                  className="flex flex-wrap items-baseline gap-x-2 gap-y-1 py-1.5 [overflow-wrap:anywhere]"
                >
                  <button
                    type="button"
                    className={link + ' text-left font-semibold'}
                    aria-label={t.go + ' · ' + name + ' · ' + t.row + ' ' + issue.position}
                    onClick={() => onJump(issue.nodeId)}
                  >
                    {name}{' '}
                    <span aria-hidden="true">
                      <Mark>↗</Mark>
                    </span>
                  </button>
                  {fields.length > 0 && <span>{fields.join(', ')}</span>}
                  {issue.links > 0 && (
                    <span className="text-ui-warn">
                      {t.broken} · {issue.links}
                    </span>
                  )}
                </li>
              )
            })}
          </ul>
          {rows.length > shown && (
            <button type="button" className={link} onClick={() => setShown((n) => n + pageSize)}>
              {t.more}
            </button>
          )}
        </>
      )}
    </section>
  )
}

export default function DocumentChecks(props) {
  const access = useReadAccessScope(props.projectId)
  if (!props.documentId || !access.enabled) return null
  return (
    <Checks
      key={JSON.stringify([access.key, props.documentId])}
      {...props}
      accessKey={access.key}
    />
  )
}
