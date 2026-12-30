import MeasuredReveal from '../common/MeasuredReveal.jsx'
// ============================================================================
//  ImpactTable.jsx — Belgeye göre gruplu tablo (12 §1 `groups.byDocument`): belge › bölüm, seviye,
//  kod, başlık, neden, yol ve bayraklar. Yön rozeti her satırdadır (yukarı / aşağı / yanal).
// ============================================================================
import { useId, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import '../../styles/interactionDetails.css'
import { Badge } from '../ui/index.js'
import ImpactFlags from './ImpactFlags.jsx'
import { groupByDocument, nodeTypeText, pathText, reasonSentence } from './impactUtils.js'
import { FollowButton, FollowPanel, followable, useFollow } from './VerificationFollow.jsx'

const DIR_TONE = { up: 'violet', down: 'info', side: 'neutral' }
const DIR_GLYPH = { up: '↑', down: '↓', side: '↔' }

function Row({ n, onOpen, projectId, renderCode }) {
  const { t, lang } = useLang()
  const hidden = t('ie.hiddenStep')
  const [expanded, setExpanded] = useState(false)
  const [closing, setClosing] = useState(false)
  const pathId = useId()
  const path = pathText(n.path, hidden)
  const follow = useFollow(n)
  const canFollow = Boolean(projectId) && followable(n)
  return (
    <>
      <tr data-testid={`impact-row-${n.key}`} className="align-top">
        <td className="px-3 py-1.5">
          <Badge tone={DIR_TONE[n.direction] || 'neutral'} glyph={DIR_GLYPH[n.direction]}>
            {t(`ie.dir.${n.direction}`)}
            {n.depth ? ` · ${n.depth}` : ''}
          </Badge>
        </td>
        <td className="px-2 py-1.5 tabular-nums text-ui-text-2">
          {n.document?.sectionNumber || '—'}
        </td>
        <td className="px-2 py-1.5 text-ui-text-2">{nodeTypeText(n, t)}</td>
        <td className="px-2 py-1.5">
          {renderCode ? (
            renderCode(n)
          ) : (
            <button
              type="button"
              onClick={() => onOpen?.(n)}
              className="whitespace-nowrap ui-focus rounded font-mono font-bold text-ui-accent-soft-fg hover:underline"
            >
              {n.code}
            </button>
          )}
          {n.customerClause && (
            <Badge tone="violet" glyph="§" className="ml-1">
              {n.customerClause.clauseNo || t('ie.customerClause')}
            </Badge>
          )}
        </td>
        <td className="max-w-[260px] px-2 py-1.5 text-ui-text">{n.title}</td>
        <td className="max-w-[240px] px-2 py-1.5 text-ui-text-2">
          {reasonSentence(n, lang) || '—'}
        </td>
        <td className="max-w-[220px] px-2 py-1.5 font-mono text-[11px] text-ui-text-3">
          {n.path?.length > 1 ? (
            <button
              type="button"
              className="ui-focus flex items-start gap-1 rounded text-left text-ui-accent-soft-fg"
              aria-expanded={expanded}
              aria-controls={expanded ? pathId : undefined}
              onClick={() => {
                setClosing(expanded)
                setExpanded(!expanded)
              }}
            >
              <span aria-hidden="true">{expanded ? '▾' : '▸'}</span>
              <span>{path}</span>
            </button>
          ) : (
            path
          )}
        </td>
        <td className="px-2 py-1.5">
          <ImpactFlags node={n} />
          {canFollow && (
            <div className="mt-1">
              <FollowButton
                node={n}
                open={follow.open}
                panelId={follow.panelId}
                onToggle={follow.toggle}
                buttonRef={follow.buttonRef}
              />
            </div>
          )}
        </td>
      </tr>

      {(expanded || closing) && n.path?.length > 1 && (
        <tr id={pathId} aria-hidden={!expanded || undefined} className="gx-route-row">
          <td colSpan={8} className="bg-ui-surface-2 p-0">
            <MeasuredReveal open={expanded} onExit={() => setClosing(false)}>
              <div className="px-3 py-2">
                <ol
                  className="gx-impact-route"
                  data-direction={n.direction}
                  aria-label={t('ie.col.path')}
                >
                  {n.path.map((step, index) => (
                    <li key={index} style={{ '--gx-stop': Math.min(index, 7) }}>
                      <span className="font-mono">{pathText([step], hidden)}</span>
                      {!step.redacted && step.title && <span>{step.title}</span>}
                    </li>
                  ))}
                </ol>
                {reasonSentence(n, lang) && <p className="mt-2">{reasonSentence(n, lang)}</p>}
              </div>
            </MeasuredReveal>
          </td>
        </tr>
      )}
      {canFollow && follow.open && (
        <tr data-testid={`impact-follow-row-${n.key}`}>
          <td colSpan={8} className="px-3 pb-2">
            <FollowPanel
              projectId={projectId}
              node={n}
              id={follow.panelId}
              onClose={follow.close}
            />
          </td>
        </tr>
      )}
    </>
  )
}

export default function ImpactTable({ data, onOpen, projectId, renderCode }) {
  const { t } = useLang()
  const groups = groupByDocument(data)
  const th = 'px-2 py-1.5 font-semibold'
  return (
    <div data-testid="impact-table" className="space-y-4">
      {groups.length === 0 && <p className="text-[13px] text-ui-text-3">{t('ie.table.empty')}</p>}
      {groups.map((g) => (
        <section
          key={g.documentId || 'none'}
          data-testid={`impact-group-${g.documentId || 'none'}`}
          aria-label={g.code || t('ie.table.noDocument')}
          className="overflow-hidden rounded-lg border border-ui-line bg-ui-surface"
        >
          <header className="flex flex-wrap items-center gap-2 border-b border-ui-line bg-ui-surface-2 px-3 py-1.5">
            <span className="font-mono text-xs font-bold text-ui-accent-soft-fg">
              {g.code || t('ie.table.noDocument')}
            </span>
            {g.title && <span className="text-[13px] font-semibold text-ui-text">{g.title}</span>}
            <span className="ml-auto text-[11px] tabular-nums text-ui-text-3">
              {t('ie.table.groupCount', { n: new Set(g.rows.map((n) => n.id)).size })}
            </span>
          </header>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-[12px]">
              <thead className="text-[11px] uppercase tracking-wide text-ui-text-3">
                <tr>
                  <th scope="col" className={`${th} px-3`}>
                    {t('ie.col.dir')}
                  </th>
                  <th scope="col" className={th}>
                    {t('ie.col.section')}
                  </th>
                  <th scope="col" className={th}>
                    {t('ie.col.level')}
                  </th>
                  <th scope="col" className={th}>
                    {t('ie.col.code')}
                  </th>
                  <th scope="col" className={th}>
                    {t('ie.col.title')}
                  </th>
                  <th scope="col" className={th}>
                    {t('ie.col.reason')}
                  </th>
                  <th scope="col" className={th}>
                    {t('ie.col.path')}
                  </th>
                  <th scope="col" className={th}>
                    {t('ie.col.flags')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ui-line">
                {g.rows.map((n) => (
                  <Row
                    key={n.key}
                    n={n}
                    onOpen={onOpen}
                    projectId={projectId}
                    renderCode={renderCode}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  )
}
