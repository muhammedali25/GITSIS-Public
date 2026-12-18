// ============================================================================
//  ImpactTable.jsx — Belgeye göre gruplu tablo (12 §1 `groups.byDocument`): belge › bölüm, seviye,
//  kod, başlık, neden, yol ve bayraklar. Yön rozeti her satırdadır (yukarı / aşağı / yanal).
// ============================================================================
import { useLang } from '../../context/LanguageContext.jsx'
import { Badge, Button } from '../ui/index.js'
import ImpactFlags from './ImpactFlags.jsx'
import { groupByDocument, nodeTypeText, pathText, reasonSentence } from './impactUtils.js'
import { FollowButton, FollowPanel, followable, useFollow } from './VerificationFollow.jsx'

const DIR_TONE = { up: 'violet', down: 'info', side: 'neutral' }
const DIR_GLYPH = { up: '↑', down: '↓', side: '↔' }

function Row({ n, onOpen, projectId }) {
  const { t, lang } = useLang()
  const hidden = t('ie.hiddenStep')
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
          <button
            type="button"
            onClick={() => onOpen?.(n)}
            className="whitespace-nowrap ui-focus rounded font-mono font-bold text-ui-accent-soft-fg hover:underline"
          >
            {n.code}
          </button>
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
          {pathText(n.path, hidden)}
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

export default function ImpactTable({ data, onOpen, onMore, loadingMore = false, projectId }) {
  const { t } = useLang()
  const groups = groupByDocument(data)
  const loaded = (data?.nodes || []).length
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
              {t('ie.table.groupCount', { n: g.rows.length })}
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
                  <Row key={n.key} n={n} onOpen={onOpen} projectId={projectId} />
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
      {data?.nextOffset != null && onMore && (
        <div className="flex items-center gap-3">
          <span className="text-[12px] text-ui-text-3">
            {t('ie.table.loaded', { n: loaded, total: data.total })}
          </span>
          <Button size="sm" loading={loadingMore} onClick={onMore} data-testid="impact-more">
            {t('ie.table.more')}
          </Button>
        </div>
      )}
    </div>
  )
}
