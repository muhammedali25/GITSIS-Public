// ============================================================================
//  IngestionList.jsx — İçe alma taslakları ve geçmişi (GET /ingestions): devam et / at.
// ============================================================================
import { Fragment, useLayoutEffect, useRef, useState } from 'react'
import { Badge, Button, EmptyState, Select, SkeletonRows } from '../../ui/index.js'
import { IconHistory } from '../../common/Icons.jsx'
import { TH } from '../../common/pageClasses.js'
import { useLang } from '../../../context/LanguageContext.jsx'
import * as chain from '../../../services/chainService.js'
import ReasonModal from '../../common/ReasonModal.jsx'
import { formatDateTime } from '../../../utils/format.js'
import { chainErrorText } from '../chainUtils.js'
import { ErrorBanner } from '../ChainUi.jsx'
import TransferCheck from './TransferCheck.jsx'

const TONE = { draft: 'accent', ocr_required: 'warn', committed: 'ok', discarded: 'neutral' }
const REVISION_COUNTS = [
  { key: 'new', labelKey: 'chain.ing.diff.nNew' },
  { key: 'changed', labelKey: 'chain.ing.diff.nChanged' },
  { key: 'unchanged', labelKey: 'chain.ing.diff.nUnchanged' },
  { key: 'removed', labelKey: 'chain.ing.diff.nRemoved' },
]

export default function IngestionList({ projectId, canIngest, onResume, onOpenDoc, refreshKey }) {
  const { t } = useLang()
  const [rows, setRows] = useState(null)
  const [status, setStatus] = useState('')
  const [error, setError] = useState(null)
  const [discard, setDiscard] = useState(null)
  const [receiptId, setReceiptId] = useState(null)
  const [reload, setReload] = useState(0)
  const request = useRef(null)

  useLayoutEffect(() => {
    const scope = { active: true }
    request.current = scope
    setRows(null)
    setError(null)
    setReceiptId(null)
    setDiscard(null)
    const load = async () => {
      // Strict Mode ilk kurulumu temizlerse gereksiz istek gönderme.
      await Promise.resolve()
      if (!scope.active) return
      try {
        const r = await chain.listIngestions(projectId, status ? { status } : undefined)
        if (scope.active) setRows(r?.data || [])
      } catch (e) {
        if (!scope.active) return
        setRows([])
        setError(e)
      }
    }
    load()
    return () => {
      scope.active = false
    }
  }, [projectId, status, refreshKey, reload])

  return (
    <section aria-labelledby="ing-list-h" className="card overflow-hidden">
      <header className="flex flex-wrap items-center min-h-11 gap-2 border-b border-ui-line px-4 py-1.5">
        <h2 id="ing-list-h" className="text-sm font-bold text-ui-text">
          {t('chain.ing.list.title')}
        </h2>
        <div className="ml-auto flex items-center gap-2">
          <Select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            aria-label={t('chain.ing.list.status')}
            className="!w-auto"
          >
            <option value="">{t('chain.ing.list.all')}</option>
            {Object.keys(TONE).map((s) => (
              <option key={s} value={s}>
                {t(`chain.ing.status.${s}`)}
              </option>
            ))}
          </Select>
          <Button disabled={rows === null} onClick={() => setReload((n) => n + 1)}>
            {t('transfer.queryCommit')}
          </Button>
        </div>
      </header>
      <ErrorBanner>{error && chainErrorText(error, t)}</ErrorBanner>
      {rows === null ? (
        !error && <SkeletonRows rows={3} label={t('chain.loading')} />
      ) : rows.length === 0 ? (
        <EmptyState icon={<IconHistory size={32} />} title={t('chain.ing.list.empty')} />
      ) : (
        <table
          className="w-full border-collapse text-left text-[13px]"
          data-testid="ingestion-list"
        >
          <thead className="border-b border-ui-line text-xs text-ui-text-2">
            <tr>
              <th scope="col" className={TH}>
                {t('chain.ing.list.file')}
              </th>
              <th scope="col" className={TH}>
                {t('chain.ing.list.status')}
              </th>
              <th scope="col" className={`text-right ${TH}`}>
                {t('chain.ing.list.counts')}
              </th>
              <th scope="col" className={TH}>
                {t('chain.ing.list.date')}
              </th>
              <th scope="col" className={TH} />
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => {
              const s = p.summary || {}
              const receipt = p.status === 'committed' && s.receipt
              const expanded = receiptId === p.id
              return (
                <Fragment key={p.id}>
                  <tr
                    className="border-t border-ui-line"
                    data-testid="ingestion-row"
                    data-status={p.status}
                  >
                    <td className="px-4 py-2">
                      <span className="font-semibold text-ui-text">{p.sourceFileName}</span>
                      {p.previousDocumentId && (
                        <Badge tone="info" className="ml-2">
                          {t('chain.ing.list.revision')}
                        </Badge>
                      )}
                    </td>
                    <td className="px-4 py-2">
                      <Badge tone={s.undoneAt ? 'neutral' : TONE[p.status] || 'neutral'}>
                        {s.undoneAt ? t('importUndo.done') : t(`chain.ing.status.${p.status}`)}
                      </Badge>
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums text-ui-text-2">
                      {p.status === 'ocr_required'
                        ? '—'
                        : t('chain.ing.list.countsValue', {
                            total: s.total ?? 0,
                            und: s.undecided ?? 0,
                          })}
                    </td>
                    <td className="px-4 py-2 text-ui-text-2">
                      {formatDateTime(p.updatedAt || p.createdAt)}
                    </td>
                    <td className="px-4 py-2 text-right">
                      <span className="inline-flex flex-wrap justify-end gap-1">
                        {(p.status === 'draft' || p.status === 'ocr_required') && canIngest && (
                          <>
                            <Button
                              size="sm"
                              variant="soft"
                              onClick={() => onResume(p)}
                              data-testid="resume-btn"
                            >
                              {p.status === 'ocr_required'
                                ? t('chain.ing.list.retry')
                                : t('chain.ing.list.resume')}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setDiscard(p)}
                              data-testid="discard-btn"
                            >
                              {t('chain.ing.list.discard')}
                            </Button>
                          </>
                        )}
                        {receipt && (
                          <Button
                            size="sm"
                            aria-expanded={expanded}
                            onClick={() => setReceiptId(expanded ? null : p.id)}
                          >
                            {t('transfer.receiptTitle')}
                          </Button>
                        )}
                        {p.status === 'committed' && !s.undoneAt && p.targetDocumentId && (
                          <Button size="sm" onClick={() => onOpenDoc(p.targetDocumentId)}>
                            {t('chain.ing.result.open')}
                          </Button>
                        )}
                      </span>
                    </td>
                  </tr>
                  {receipt && expanded && (
                    <tr>
                      <td
                        colSpan={5}
                        className="space-y-2 border-t border-ui-line p-3 text-ui-text"
                      >
                        <p>{t('transfer.receiptOnly')}</p>
                        <div className="flex flex-wrap gap-3">
                          {['headings', 'requirements', 'texts', 'clauses', 'tests'].map(
                            (key) =>
                              s.commit?.[key] != null && (
                                <span key={key}>
                                  {t(
                                    key === 'tests'
                                      ? 'transfer.tests'
                                      : 'chain.ing.commit.n.' + key,
                                  )}{' '}
                                  · {s.commit[key]}
                                </span>
                              ),
                          )}
                          {REVISION_COUNTS.map(({ key, labelKey }) => {
                            const n = s.commit?.[key]
                            return n != null && <span key={key}>{t(labelKey, { n })}</span>
                          })}
                        </div>
                        <TransferCheck completed plan={receipt} source={receipt.source} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      )}
      {canIngest && discard && (
        <ReasonModal
          open
          onClose={() => setDiscard(null)}
          title={t('chain.ing.discard.title')}
          itemLabel={discard.sourceFileName}
          hint={t('chain.ing.discard.hint')}
          confirmLabel={t('chain.ing.list.discard')}
          onConfirm={async (reason) => {
            const scope = request.current
            await chain.discardIngestion(projectId, discard.id, reason)
            if (scope.active) setReload((n) => n + 1)
          }}
        />
      )}
    </section>
  )
}
