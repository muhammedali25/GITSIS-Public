// ============================================================================
//  ResultStep.jsx — Kesinleştirme sonucu: oluşan sayılar; revizyonda sayımlar (yeni / değişti / aynı /
//  kaldırıldı / taşındı / bölündü / birleşti), güncellenmeyen onaylı ya da kilitli maddeler (nedeniyle),
//  aşağı yönde etki özeti (Etki analizi bağlarıyla) ve taslak Değişiklik Talebi (13 §6.2).
//  Kaldırılan maddeler silinmez; "kaynakta kaldırıldı" olarak işaretlenir.
// ============================================================================
import { useState } from 'react'
import { Link, useInRouterContext } from 'react-router-dom'
import { ImportUndoAction, countText } from '../../importHub/ImportUndoPanel.jsx'
import { IconChevron } from '../../common/Icons.jsx'
import { Badge, Button, Menu } from '../../ui/index.js'
import { useLang } from '../../../context/LanguageContext.jsx'
import { specLink } from '../chainUtils.js'
import { contentKind } from './RevisionDiff.jsx'
import { projectPath } from '../../../utils/routes.js'
import { conflictReasonKey } from '../../../utils/templateUtils.js'
import { saveBlob } from '../../../utils/download.js'
import TransferCheck, { needsAttention } from './TransferCheck.jsx'

const REV_BADGES = [
  ['new', 'ok', 'chain.ing.diff.nNew'],
  ['changed', 'warn', 'chain.ing.diff.nChanged'],
  ['unchanged', 'neutral', 'chain.ing.diff.nUnchanged'],
  ['removed', 'err', 'chain.ing.diff.nRemoved'],
  ['moved', 'info', 'tpl.diff.nMoved'],
  ['split', 'violet', 'tpl.diff.nSplit'],
  ['merged', 'violet', 'tpl.diff.nMerged'],
]

function PLink({ to, children, testId, className = '' }) {
  const inRouter = useInRouterContext()
  const cls = `ui-focus rounded font-semibold text-ui-accent-soft-fg underline-offset-2 hover:underline ${className}`
  return inRouter ? (
    <Link to={to} data-testid={testId} className={cls}>
      {children}
    </Link>
  ) : (
    <a href={to} data-testid={testId} className={cls}>
      {children}
    </a>
  )
}

/** Güncellenemeyen içeriğin nedeni, sade cümleyle. */
function conflictText(c, t) {
  if (c.reason === 'DOCX_RICH_REVISION_REVIEW')
    return t(c.partial ? 'imp.rev.partial' : 'imp.rev.edited')
  // Sunucu düzenleyenin adını yalnız iletide, tırnak içinde yazar.
  const holder = c.reason === 'ITEM_LOCKED' && /"([^"]+)"/.exec(c.message || '')?.[1]
  if (holder) return t('spec.err.ITEM_LOCKED', { name: holder })
  const key = conflictReasonKey(c.reason)
  return key ? t(key) : c.message || t('chain.ing.result.reason.locked')
}

const impactPath = (pid, it) =>
  `${projectPath(pid, 'impact')}?${new URLSearchParams({
    type: it.entityType === 'testcase' ? 'testcase' : 'requirement',
    id: it.id,
    dir: 'down',
    depth: '10',
  }).toString()}`

function ImpactSummary({ projectId, impact, t }) {
  if (!impact) return null
  const tot = impact.totals || {}
  const cards = [
    ['requirements', tot.requirements],
    ['tests', tot.tests],
    ['documents', tot.documents],
    ['testsToRerun', tot.testsToRerun],
  ]
  const items = impact.items || []
  return (
    <section
      aria-labelledby="rev-impact-h"
      data-testid="result-impact"
      className="space-y-2 rounded-xl border border-ui-line bg-ui-surface p-3"
    >
      <h3 id="rev-impact-h" className="text-[13px] font-bold text-ui-text">
        {t('tpl.result.impact.title')}
      </h3>
      <p className="text-[12px] text-ui-text-3">
        {t('tpl.result.impact.hint', { n: impact.origins ?? 0 })}
      </p>
      <ul
        className="grid grid-cols-2 gap-2 sm:grid-cols-4"
        aria-label={t('tpl.result.impact.title')}
      >
        {cards.map(([k, v]) => (
          <li
            key={k}
            data-testid={`result-impact-${k}`}
            className="rounded-lg border border-ui-line px-3 py-2"
          >
            <div className="text-lg font-bold tabular-nums text-ui-text">{v ?? 0}</div>
            <div className="text-[11px] font-semibold text-ui-text-2">
              {t(`tpl.result.impact.${k}`)}
            </div>
          </li>
        ))}
      </ul>
      {impact.redacted > 0 && (
        <p className="text-[12px] text-ui-text-2" data-testid="result-impact-redacted">
          {t('tpl.result.impact.redacted', { n: impact.redacted })}
        </p>
      )}
      {(impact.byDocument || []).length > 0 && (
        <table className="w-full text-left text-[12px]">
          <caption className="sr-only">{t('tpl.result.impact.byDocument')}</caption>
          <thead className="text-[11px] text-ui-text-3">
            <tr>
              <th scope="col" className="py-0.5">
                {t('tpl.result.impact.byDocument')}
              </th>
              <th scope="col" className="py-0.5 text-right">
                {t('tpl.result.impact.count')}
              </th>
            </tr>
          </thead>
          <tbody>
            {impact.byDocument.map((d) => (
              <tr key={d.documentId} className="border-t border-ui-line">
                <td className="py-0.5">
                  <span className="whitespace-nowrap font-mono font-semibold">{d.code}</span>{' '}
                  {d.title}
                </td>
                <td className="py-0.5 text-right tabular-nums">{d.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {items.length > 0 && (
        <details>
          <summary className="cursor-pointer text-[12px] font-semibold text-ui-text-2">
            {t('tpl.result.impact.items', { n: items.length })}
          </summary>
          <ul
            className="mt-1 max-h-48 space-y-0.5 overflow-auto text-[12px]"
            data-testid="result-impact-items"
          >
            {items.map((it) => (
              <li key={`${it.entityType}-${it.id}`} className="flex gap-2">
                <PLink to={impactPath(projectId, it)} className="font-mono">
                  {it.code}
                </PLink>
                <span className="min-w-0 flex-1 truncate text-ui-text-2">{it.title}</span>
                <span className="text-ui-text-3">
                  {t('tpl.result.impact.depth', { n: it.depth })}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {items.length > 0 && (
        <PLink
          to={impactPath(projectId, items[0])}
          testId="result-impact-open"
          className="text-[13px]"
        >
          {t('tpl.result.impact.open')}
        </PLink>
      )}
    </section>
  )
}

export default function ResultStep({ projectId, result, onGo, onRestart }) {
  const { t, lang } = useLang()
  const [undoneId, setUndoneId] = useState(null)
  const [undoBusy, setUndoBusy] = useState(false)
  const rev = result.revision
  const cr = result.changeRequest
  const receipt = result.receipt
  const review =
    needsAttention(receipt) ||
    rev?.conflicts?.length ||
    result.missingRules?.length ||
    result.pending?.length ||
    cr?.error
  const saveReport = () => {
    // Export counters and stable error codes only. Avoid filenames, bodies and server error messages.
    const data = {
      schema: 1,
      receipt,
      created: result.created,
      appended: Boolean(result.appended),
      missingRules: result.missingRules?.length || 0,
      pending: result.pending || [],
      conflicts: rev?.conflicts?.map(({ reason, textId }) => ({ reason, textId })) || [],
    }
    saveBlob(
      new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
      'gitsis-transfer.json',
    )
  }
  if (result.undoneAt || (undoneId && undoneId === result.undoId))
    return (
      <div className="space-y-3">
        <p role="status">{t('importUndo.done')}</p>
        <Button onClick={onRestart}>{t('chain.ing.result.again')}</Button>
      </div>
    )
  return (
    <div className="space-y-3" data-testid="commit-result">
      <div
        className={`rounded-lg border p-4 ${review ? 'border-ui-warn/40 bg-ui-warn-bg' : 'border-ui-ok/40 bg-ui-ok-bg'}`}
      >
        <h2 className={`text-base font-bold ${review ? 'text-ui-warn' : 'text-ui-ok'}`}>
          {t(
            rev?.conflicts?.length
              ? 'imp.rev.incomplete'
              : review
                ? 'transfer.review'
                : result.appended
                  ? 'transfer.appendDone'
                  : rev
                    ? 'imp.rev.done'
                    : 'fileIntent.ready',
            { n: rev?.conflicts?.length },
          )}
        </h2>
        {rev?.conflicts?.length > 0 && (
          <p className="mt-1 text-[13px] text-ui-text">{t('imp.rev.notApplied')}</p>
        )}
        <p className="mt-1 text-[13px] text-ui-text">
          {t('chain.ing.result.doc')}: <span className="font-mono font-bold">{result.code}</span>
        </p>
      </div>
      {receipt && <TransferCheck plan={receipt} source={receipt.source} completed />}
      {result.pending?.map((key) => (
        <p key={key} role="status" className="text-[13px] text-ui-warn">
          {t('transfer.' + key)}
        </p>
      ))}
      {result.missingRules?.length > 0 && (
        <p className="text-[13px] text-ui-warn">{t('transfer.missingRules')}</p>
      )}
      {result.counts && (
        <p className="text-[13px] text-ui-text-2" data-testid="result-counts">
          {countText(result.counts, t)}
        </p>
      )}
      {result.created && (
        <ul className="flex flex-wrap gap-2" data-testid="result-created">
          {result.created.tests != null && (
            <li>
              <Badge tone="accent">
                {t('transfer.tests')}: {result.created.tests}
              </Badge>
            </li>
          )}
          {[
            ['headings', 'violet'],
            ['requirements', 'accent'],
            ['texts', 'info'],
            ['clauses', 'warn'],
          ].map(([k, tone]) => (
            <li key={k}>
              <Badge tone={tone}>
                {t(`chain.ing.commit.n.${k}`)}: {result.created[k] ?? 0}
              </Badge>
            </li>
          ))}
        </ul>
      )}
      {rev && (
        <div className="space-y-2" data-testid="result-revision">
          {rev.partial && (
            <p className="text-[13px] text-ui-text-2" data-testid="partial-test-result">
              {lang === 'en'
                ? 'Partial revision. The existing source file and version label were kept. Only the selected test changes were applied.'
                : 'Kısmi aktarım yapıldı. Mevcut kaynak dosya ve sürüm etiketi korundu. Yalnızca seçilen test değişiklikleri uygulandı.'}
            </p>
          )}
          <ul className="flex flex-wrap gap-2">
            {REV_BADGES.filter(
              ([k]) => ['new', 'changed', 'unchanged', 'removed'].includes(k) || rev[k] > 0,
            ).map(([k, tone, key]) => (
              <li key={k}>
                <Badge tone={tone} data-testid={`result-n-${k}`}>
                  {t(key, { n: rev[k] ?? 0 })}
                </Badge>
              </li>
            ))}
          </ul>
          {rev.removed > 0 && (
            <p className="text-[12px] text-ui-text-3" data-testid="result-removed-note">
              {t('tpl.diff.removedNote')}
            </p>
          )}
          {rev.conflicts?.length > 0 && (
            <div role="alert" className="rounded-md border border-ui-warn/50 bg-ui-warn-bg p-3">
              <h3 className="text-[13px] font-bold text-ui-warn">
                {t('chain.ing.result.conflicts', { n: rev.conflicts.length })}
              </h3>
              <ul data-testid="conflict-list" className="mt-2 space-y-2">
                {rev.conflicts.map((c, index) => (
                  <li
                    key={`${c.nodeId ?? c.requirementId ?? index}-${c.reason}`}
                    data-testid="conflict-row"
                    className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 text-[13px]"
                  >
                    <span className="min-w-0 flex-1 break-words">
                      <span className="font-semibold text-ui-text">
                        {[c.kind && contentKind(c.kind, t), c.textId, c.label]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                      {c.section && <span className="text-ui-text-2"> · {c.section}</span>}
                      <span
                        className="block text-[12px] text-ui-text-2"
                        data-testid="conflict-reason"
                      >
                        {conflictText(c, t)}
                        {c.removed && ` ${t('imp.rev.gone')}`}
                      </span>
                    </span>
                    {(c.requirementId || c.nodeId) && result.documentId && (
                      <PLink to={specLink(projectId, result.documentId, c.requirementId, c.nodeId)}>
                        {t('imp.rev.open')}
                      </PLink>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {result.impact && <ImpactSummary projectId={projectId} impact={result.impact} t={t} />}
      {cr && (
        <section
          data-testid="result-cr"
          className={`rounded-lg border p-3 text-[13px] ${
            cr.error ? 'border-ui-err/40 bg-ui-err-bg' : 'border-ui-info/40 bg-ui-info-bg'
          }`}
        >
          {cr.error ? (
            <p role="alert" className="text-ui-err">
              {t('tpl.result.cr.failed', { reason: cr.error })}
            </p>
          ) : (
            <>
              <h3 className="font-bold text-ui-text">{t('tpl.result.cr.title')}</h3>
              <p className="mt-0.5 text-ui-text-2">
                {t('tpl.result.cr.body', {
                  code: cr.code,
                  n: Array.isArray(cr.targets) ? cr.targets.length : (cr.targets ?? 0),
                })}
              </p>
              <PLink
                to={`${projectPath(projectId, 'change-requests')}?cr=${encodeURIComponent(cr.id)}`}
                testId="result-cr-link"
                className="mt-1 inline-block"
              >
                {t('tpl.result.cr.open', { code: cr.code })}
              </PLink>
            </>
          )}
        </section>
      )}
      {result.undoId && (
        <ImportUndoAction
          projectId={projectId}
          undoId={result.undoId}
          kind={rev ? 'revision' : undefined}
          onBusy={setUndoBusy}
          onUndone={() => setUndoneId(result.undoId)}
        />
      )}
      <div className={undoBusy ? 'hidden' : 'flex flex-wrap gap-2'}>
        <Button variant="soft" onClick={() => onGo('spec', result)} data-testid="open-document">
          {t('chain.ing.result.open')}
        </Button>
        <Button onClick={() => onGo('table', result)} data-testid="go-table">
          {t('lmp.ing.table')}
        </Button>
        <Menu
          label={t('shell.moreActions')}
          tooltip={false}
          buttonProps={{ 'data-testid': 'result-more' }}
          triggerClassName="ui-focus inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold text-ui-text hover:bg-ui-surface-3"
          trigger={
            <>
              {t('shell.moreActions')}
              <IconChevron size={14} className="rotate-90" />
            </>
          }
          items={[
            { key: 'again', label: t('chain.ing.result.again'), onSelect: onRestart },
            { key: 'links', label: t('transfer.links'), onSelect: () => onGo('links', result) },
            { key: 'map', label: t('transfer.map'), onSelect: () => onGo('map', result) },
            ...(receipt
              ? [{ key: 'report', label: t('transfer.report'), onSelect: saveReport }]
              : []),
          ]}
        />
      </div>
    </div>
  )
}
