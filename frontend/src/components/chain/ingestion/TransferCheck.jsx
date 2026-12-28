import { useLang } from '../../../context/LanguageContext.jsx'

const messages = {
  DOCX_FORMAT_PARTIAL: 'format',
  DOCX_NUMBERING_PARTIAL: 'format',
  DOCX_RICH_UNVERIFIED: 'verify',
  DOCX_RICH_PARTIAL: 'partialWord',
  DOCX_CONTENT_UNSUPPORTED: 'content',
  DOCX_TAD_TEXT_SKIPPED: 'tadTextSkipped',
  DOCX_TAD_TEXT_LIMIT: 'tadTextLimit',
  DOCX_RICH_UNANCHORED_IMAGE: 'unplaced',
  DOCX_REVIEW_MARKUP: 'markup',
  DOCX_LINK_FLATTENED: 'link',
  DOCX_IMAGE_EXTERNAL: 'external',
  DOCX_IMAGE_LAYOUT: 'layout',
  DOCX_DRAWING_UNSUPPORTED: 'drawing',
  DOCX_IMAGE_LIMIT: 'size',
  DOCX_RICH_LIMIT: 'size',
  DOCX_IMAGE_UNSUPPORTED: 'picture',
  DOCX_IMAGE_UNAVAILABLE: 'picture',
  DOCX_IMAGE_CROPPED: 'cropped',
  DOCX_TABLE_MERGE: 'merged',
  DOCX_TABLE_UNMAPPED: 'unmapped',
  DOCX_HIDDEN_CONTENT: 'hiddenWord',
}

export function needsAttention(receipt) {
  return Boolean(
    receipt &&
    (receipt.requiresReview ||
      receipt.conflicts ||
      receipt.savedImages < receipt.images ||
      receipt.savedTables < receipt.tables),
  )
}

// Source tables and saved table blocks have different units. Only compare
// eligible blocks with saved blocks. Image placements use the same unit.
function TransferSummary({ plan, source }) {
  const { lang } = useLang()
  const en = lang === 'en'
  const count = (n) => Number.isSafeInteger(n) && n >= 0
  const images = count(source.images) && source.images > 0 && count(plan.savedImages)
  const tables = count(source.tables) && source.tables > 0
  const blocks = count(plan.tables) && (plan.tables > 0 || tables) && count(plan.savedTables)
  if (!images && !tables && !blocks) return null
  return (
    <div className="space-y-1 text-[13px]" data-testid="transfer-summary">
      {images && (
        <p>
          {en
            ? `Saved ${plan.savedImages} of ${source.images} image placements from the source.`
            : `Kaynaktaki ${source.images} görsel kullanımından ${plan.savedImages} tanesi kaydedildi.`}
        </p>
      )}
      {(tables || blocks) && (
        <p>
          {tables &&
            (en ? `Source tables · ${source.tables}. ` : `Kaynakta ${source.tables} tablo vardı. `)}
          {blocks &&
            !plan.tables &&
            (en ? 'No table blocks were eligible.' : 'Aktarıma uygun tablo bloğu yoktu.')}
          {blocks &&
            plan.tables > 0 &&
            (en
              ? `Saved ${plan.savedTables} of ${plan.tables} eligible table blocks.`
              : `Aktarıma uygun ${plan.tables} tablo bloğundan ${plan.savedTables} tanesi kaydedildi.`)}
        </p>
      )}
    </div>
  )
}

// A CMS match is only a suggestion. Never submit a number from the document
// automatically or infer it from a requirement ID such as EH-ABCD-SGD-001.
export function sourceNumbers(filename, candidates) {
  const seen = new Set()
  for (const value of [filename, ...candidates.slice(0, 60).map((c) => c.text)]) {
    for (const match of String(value ?? '')
      .slice(0, 1200)
      .matchAll(/(?:^|[^\p{L}\p{N}_-])(EH-[A-Z0-9]{4}-[A-Z0-9]{3})(?![\p{L}\p{N}_-])/giu)) {
      seen.add(match[1].toUpperCase())
      if (seen.size >= 3) return [...seen]
    }
  }
  return [...seen]
}

export default function TransferCheck({
  plan,
  source = {},
  completed = false,
  checked,
  onCheck,
  busy,
}) {
  const { t } = useLang()
  if (!plan) return null
  const delta = completed && (plan.savedImages < plan.images || plan.savedTables < plan.tables)
  const rows = [
    ['detected', source.images],
    ['ready', plan.images],
    ['movedImages', plan.movedImages],
    ['rows', plan.tables],
    ['saved', plan.savedImages],
    ['savedRows', plan.savedTables],
    ['blockedImages', plan.blockedImages],
    ['blockedTables', plan.blockedTables],
    ['excluded', plan.excludedImages],
    ['excludedTables', plan.excludedTables],
    ['missing', source.unplacedImages],
    ['incompatible', source.unsupportedImages],
    ['drawings', source.unsupportedDrawings],
    ['changed', plan.invalidated],
    ['partial', plan.partial],
    ['heading', plan.headingLoss],
    ['conflicts', plan.conflicts],
    ['skipped', completed ? plan.skipped : 0],
    ['ignored', plan.ignored],
  ].filter(
    // Kaydedilen sayısı ancak kayıttan sonra vardır. O zaman sıfır da yazılır.
    ([k, n]) =>
      n > 0 || (n === 0 && ((k === 'saved' && plan.images) || (k === 'savedRows' && plan.tables))),
  )
  const warnings = source.warnings || []
  if (
    !rows.length &&
    !plan.requiresReview &&
    !source.pdf &&
    !warnings.length &&
    !(completed && source.tables > 0)
  )
    return null
  const pdf = source.pdf
  return (
    <section
      aria-label={t('transfer.counts')}
      className="space-y-2 rounded-lg border border-ui-line bg-ui-surface-2 p-3 text-xs text-ui-text"
    >
      <h3 className="font-bold">{t('transfer.counts')}</h3>
      {completed && <TransferSummary plan={plan} source={source} />}
      {!!rows.length && (
        <dl className="space-y-1">
          {rows.map(([key, n]) => (
            <div className="flex justify-between gap-2" key={key}>
              <dt>{t('transfer.' + key)}</dt>
              <dd className="font-semibold tabular-nums">{n}</dd>
            </div>
          ))}
        </dl>
      )}
      {(plan.images > 0 ||
        plan.tables > 0 ||
        source.images > 0 ||
        (completed && source.tables > 0)) && (
        <p className="text-ui-text-2">{t('transfer.unique')}</p>
      )}
      {pdf && !pdf.imageSource && <p>{t('transfer.pdf')}</p>}
      {pdf?.unverified && <p>{t('transfer.pdfUnverified')}</p>}
      {['unscoredPages', 'retainedLayerPages', 'lowConfidencePages']
        .filter((k) => pdf?.[k]?.length)
        .map((k) => (
          <p key={k}>
            {t('transfer.' + k)} · {pdf[k].map((p) => p.page ?? p).join(', ')}
          </p>
        ))}
      {pdf?.emptyPages > 0 && (
        <p>
          {t('transfer.pages', {
            n: pdf.emptyPages,
            pages: (pdf.pagesWithoutText || []).join(', ') + (pdf.emptyPages > 20 ? '…' : ''),
          })}
        </p>
      )}
      <SourceWarnings source={source} expanded={plan.requiresReview} />
      {delta && (
        <p role="status" className="font-semibold">
          {t('transfer.mismatch')}
        </p>
      )}
      {!completed && plan.requiresReview && (
        <label className="flex cursor-pointer items-start gap-2 rounded-md bg-ui-warn-bg p-2 font-semibold text-ui-warn">
          <input
            type="checkbox"
            className="mt-0.5 shrink-0"
            checked={checked}
            disabled={busy}
            onChange={(e) => onCheck(e.target.checked)}
          />
          {t('transfer.consent')}
        </label>
      )}
    </section>
  )
}

export function SourceWarnings({ source, expanded = false }) {
  const { t } = useLang()
  const warnings = source?.warnings || []
  return (
    <>
      {' '}
      {warnings.length > 0 && (
        <details open={expanded || undefined}>
          <summary className="cursor-pointer font-semibold">{t('transfer.details')}</summary>
          {source.issues?.length >= 100 && <p>{t('transfer.issueLimit')}</p>}
          <ul className="mt-1 max-h-48 list-disc space-y-1 overflow-auto pl-4">
            {warnings.map((code) => (
              <li key={code}>{t('transfer.' + (messages[code] || 'verify'))}</li>
            ))}
            {source.issues?.map((issue, i) => (
              <li key={i}>
                {['table', 'row', 'column', 'paragraph', 'image']
                  .filter((k) => issue[k])
                  .map((k) => t('transfer.' + k) + ' ' + issue[k])
                  .join(' · ')}
                {' — '}
                {t('transfer.' + (messages[issue.code] || 'verify'))}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  )
}
