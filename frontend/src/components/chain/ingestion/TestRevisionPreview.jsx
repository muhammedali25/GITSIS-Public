import { Fragment, useState } from 'react'
import { SourceWarnings } from './TransferCheck.jsx'
import { useLang } from '../../../context/LanguageContext.jsx'
import FrontMatterNotice from './FrontMatterNotice.jsx'
import { Button } from '../../ui/index.js'
import { useTriage } from './useTriage.js'
import { importError } from './importError.js'
import { RequestDetails } from '../ChainUi.jsx'
import { requestRef } from '../chainUtils.js'
import TadDetails, { tadFieldLabel } from './TadDetails.jsx'
import { TadWorkbookReview } from './TadTableGuide.jsx'

const reasons = {
  TAD_CATEGORY: [
    'Test kategorisi hedef belgedeki hazırlık bölümüyle eşleştirilemedi. 4. bölümdeki kategori kimliğini kontrol edin.',
    'The test category could not be matched to its preparation section. Check the category ID in Section 4.',
  ],
  TAD_INVALID_ID: [
    'Test veya kategori kimliğinin biçimini kontrol edin.',
    'Check the format of the test or category ID.',
  ],
  TAD_REFERENCE_REVIEW: [
    'Word çapraz başvurularındaki değerleri kontrol edin.',
    'Check the values of Word cross-references.',
  ],
  TAD_NO_ID: [
    'Test başlığında kod yok. Otomatik eşleştirme yapılmadı.',
    'No test ID in the heading. Not matched.',
  ],
  TAD_NO_PROCEDURE: [
    'Adım tablosu bulunamadı. Kaynaktaki ekleri kontrol edin.',
    'No steps found. Check the source appendices.',
  ],
  TAD_INCOMPLETE_STEP: ['Adım veya beklenen sonuç eksik.', 'Missing step or expected result.'],
  INVALID_TEST_DEFINITION: [
    'Test içeriğini ve adım sınırlarını kontrol edin.',
    'Check test content and step limits.',
  ],
  INVALID_FIELD: ['Kaynak alanı uzunluk sınırını aşıyor.', 'A field exceeds its length limit.'],
  APPROVAL_LOCKED: ['Test kilitli.', 'Test is locked.'],
  TEST_NOT_MATCHED: [
    'Bu kod hedefte yok. Yeni test oluşturulmayacak.',
    'Code not found. No new test will be created.',
  ],
  REVISION_AMBIGUOUS: ['Kod birden çok satırla eşleşiyor.', 'The match is ambiguous.'],
  TEST_STEP_LOSS: [
    'Kaynakta daha az adım var. Adım silme işlemi uygulanmaz.',
    'Source has fewer steps. Steps will not be deleted.',
  ],
  TEST_STEP_SEQUENCE: ['Adım numaralarını kontrol edin.', 'Check the step numbers.'],
  DOCX_RICH_REVISION_REVIEW: [
    'Mevcut biçimlendirmeyi korumak için elle inceleyin.',
    'Review manually to preserve formatting.',
  ],
}

function Values({ label, before, after }) {
  if (!before && !after) return null
  const changed = (before || '') !== (after || '')
  return (
    <tr className="border-t border-ui-line align-top">
      <th scope="row" className="px-3 py-2 text-left font-medium text-ui-text-2">
        {label}
      </th>
      <td className="whitespace-pre-wrap px-3 py-2">{before || '—'}</td>
      <td
        className={`whitespace-pre-wrap px-3 py-2 ${changed ? 'bg-ui-accent-soft font-semibold text-ui-accent-soft-fg' : ''}`}
      >
        {after || '—'}
      </td>
    </tr>
  )
}

export function TestChanges({ row, en }) {
  const diff = row.diff ?? {}
  const prev = diff.previousSteps || []
  const next = row.steps || []
  return (
    <table className="w-full table-fixed border-collapse text-left text-[13px] [overflow-wrap:anywhere]">
      <thead className="text-xs text-ui-text-2">
        <tr>
          <th className="w-[24%] px-3 py-2">{en ? 'Field' : 'Alan'}</th>
          <th className="px-3 py-2">{en ? 'Current test' : 'Mevcut test'}</th>
          <th className="px-3 py-2">{en ? 'Proposed test' : 'Önerilen test'}</th>
        </tr>
      </thead>
      <tbody>
        <Values label={en ? 'Title' : 'Başlık'} before={diff.previousTitle} after={row.title} />
        <Values
          label={en ? 'Description' : 'Açıklama'}
          before={diff.previousText}
          after={row.text}
        />
        <Values
          label={en ? 'Preconditions' : 'Ön koşullar'}
          before={diff.previousPreconditions}
          after={row.preconditions}
        />
        {Object.entries(diff.previousTadAttributes ?? {}).map(([k, value]) => (
          <Values
            key={k}
            label={tadFieldLabel(row, k, en)}
            before={value}
            after={row.attributes[k]}
          />
        ))}
        {Array.from({ length: Math.max(prev.length, next.length) }, (_, i) => (
          <Fragment key={i}>
            <Values
              label={en ? 'Step ' + (i + 1) : i + 1 + '. Adım'}
              before={prev[i]?.action}
              after={next[i]?.action}
            />
            <Values
              label={en ? 'Expected result ' + (i + 1) : i + 1 + '. Beklenen sonuç'}
              before={prev[i]?.expected}
              after={next[i]?.expected}
            />
          </Fragment>
        ))}
      </tbody>
    </table>
  )
}

export default function TestRevisionPreview({
  projectId,
  proposal,
  onNext,
  onBack,
  delay,
  actorId,
}) {
  const { t, lang } = useLang()
  const en = lang === 'en'
  const triage = useTriage(projectId, proposal, { delay, actorId })
  const { candidates, saveStatus, saveError, reloading } = triage
  const [leaving, setLeaving] = useState(false)
  const error = saveStatus === 'error' || saveStatus === 'conflict'
  const pending = reloading || leaving
  const creation = proposal.summary?.testImport === true
  const structured = creation || candidates.some((c) => c.tad)
  const changed = candidates.filter((c) => (creation ? !c.issue : c.diff?.status === 'changed'))
  const selected = changed.filter((c) => c.decision === 'requirement').length
  const blocked = candidates.filter((c) =>
    creation ? c.issue : c.diff?.status === 'blocked',
  ).length
  const fill = async (id, tadFill) => {
    if (pending || error) return
    setLeaving(true)
    try {
      triage.apply({ op: 'set', id, decision: 'requirement', tadFill })
      await triage.flush()
    } finally {
      setLeaving(false)
    }
  }
  const proceed = async (next) => {
    if (pending) return
    setLeaving(true)
    try {
      if (await triage.flush()) {
        if (next) onNext({ ...proposal, candidates, version: triage.getVersion() })
        else onBack()
      }
    } finally {
      setLeaving(false)
    }
  }
  return (
    <section
      data-testid="test-revision-preview"
      className="flex min-h-0 flex-1 flex-col gap-3 text-ui-text"
    >
      <div className="space-y-1">
        <h2 className="font-bold">
          {creation
            ? en
              ? 'New Test Description Document · TDK 21'
              : 'Yeni Test Açıklama Dokümanı · TDK 21'
            : en
              ? 'Test revision preview'
              : 'Test revizyonu önizlemesi'}
        </h2>
        <p className="text-[13px] text-ui-text-2">
          {creation
            ? en
              ? 'Test cases keep their source IDs and steps. Section 3 shows preparation titles without IDs. Section 4 shows category and test IDs.'
              : 'Testler kaynak kimliklerini ve adımlarını korur. 3. bölümde hazırlık başlıkları kimliksiz gösterilir. Kategori ve test kimlikleri 4. bölümde yer alır.'
            : en
              ? 'Review the highlighted fields. Only selected matching tests will change. Other tests will be kept.'
              : 'Vurgulanan alanları inceleyin. Yalnızca seçtiğiniz eşleşen testler güncellenir. Diğer testler korunur.'}
        </p>
        {structured && (
          <>
            <p className="text-xs text-ui-text-2">
              {en
                ? 'Exact requirement IDs can add verification links where the document map and permissions allow. Existing links are kept. Verdicts are excluded.'
                : 'Tam eşleşen gereksinim kodları için belge haritası ve yetkiler izin veriyorsa doğrulama bağı eklenir. Mevcut bağlar korunur. Test sonuçları aktarılmaz.'}
            </p>
            <div className="flex flex-wrap items-center gap-3 text-sm font-medium">
              <span>
                {candidates.length} {en ? 'cases' : 'test'} ·{' '}
                {candidates.reduce((s, r) => s + r.steps.length, 0)} {en ? 'steps' : 'adım'}
              </span>
              {blocked > 0 && (
                <span className="text-ui-warn">
                  {blocked} {en ? 'excluded' : 'test aktarım dışında'}
                </span>
              )}
              {changed.length > 1 && (
                <Button
                  disabled={pending || error}
                  onClick={() =>
                    triage.apply({
                      op: 'bulk',
                      ids: changed.map((r) => r.id),
                      decision: selected === changed.length ? 'reject' : 'requirement',
                    })
                  }
                >
                  {selected === changed.length
                    ? en
                      ? 'Clear selection'
                      : 'Seçimi kaldır'
                    : en
                      ? 'Select all eligible'
                      : 'Uygun olanları seç'}
                </Button>
              )}
            </div>
          </>
        )}
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-auto pb-2">
        <FrontMatterNotice report={proposal.summary?.frontMatter} />
        <TadWorkbookReview
          review={
            proposal.summary?.sheetReview ??
            (/\.xlsx$/i.test(proposal.sourceFileName || '') ? {} : null)
          }
          en={en}
        />
        {proposal.summary?.transfer?.source?.warnings?.length > 0 && (
          <div className="rounded-lg border border-ui-line p-3 text-sm text-ui-warn" role="status">
            <p>
              {en
                ? 'Parts of the source may be missing. Compare the reported locations with the file before saving.'
                : 'Kaynakta aktarılmamış içerik olabilir. Kaydetmeden önce aşağıdaki konumları dosyayla karşılaştırın.'}
            </p>
            <SourceWarnings source={proposal.summary.transfer.source} expanded />
          </div>
        )}
        {candidates.map((row, index) => {
          const status = row.diff?.status
          const category = row.tad?.category
          const position = category?.position ?? 1
          const first = !index || position !== (candidates[index - 1]?.tad?.category?.position ?? 1)
          const editable = creation ? !row.issue : status === 'changed'
          const code =
            row.diff?.textId ||
            row.textId ||
            row.clauseNo ||
            (creation && !row.issue ? (en ? 'Automatic ID' : 'Otomatik ID') : '—')
          const reason = reasons[row.diff?.code ?? row.issue]?.[en ? 1 : 0]
          const action = creation ? (en ? 'Import' : 'İçe aktar') : en ? 'Update' : 'Güncelle'
          return (
            <article
              key={row.id}
              className="overflow-hidden rounded-xl border border-ui-line bg-ui-surface"
            >
              {category && (
                <p className="break-words px-3 py-1 text-xs font-medium text-ui-text-2">
                  {row.diff?.changedFields?.includes('category')
                    ? en
                      ? 'Move to category'
                      : 'Taşınacağı kategori'
                    : en
                      ? 'Source category'
                      : 'Kaynak kategorisi'}{' '}
                  · 4.{position} {category.code && '[' + category.code + '] '}
                  {category.title}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-ui-surface-2 px-3 py-2 text-[13px]">
                <h3 className="break-words font-semibold">
                  {code} · {row.title || row.diff?.previousTitle}
                  {row.textId && row.textId !== code && (
                    <span className="ml-2 font-normal text-ui-text-2">({row.textId})</span>
                  )}
                </h3>
                {editable ? (
                  <label className="flex items-center gap-2 font-semibold">
                    <input
                      type="checkbox"
                      disabled={pending || error}
                      checked={row.decision === 'requirement'}
                      aria-label={action + ' ' + code + (creation ? ' ' + row.title : '')}
                      onChange={(e) =>
                        triage.apply({
                          op: 'set',
                          id: row.id,
                          decision: e.target.checked ? 'requirement' : 'reject',
                        })
                      }
                    />
                    {action}
                  </label>
                ) : status === 'unchanged' ? (
                  <span>{en ? 'Unchanged' : 'Değişmedi'}</span>
                ) : (
                  <span className="text-ui-warn">
                    {reason ||
                      (en
                        ? 'Check the test definition. This row is excluded.'
                        : 'Test tanımını kontrol edin. Bu satır atlanacak.')}
                  </span>
                )}
              </div>
              {row.tad?.sourceOnly && (
                <p className="break-words px-3 py-2 text-sm text-ui-warn">
                  {en
                    ? 'Source reference saved as text. Check it in the Link Center before linking.'
                    : 'Kaynak referansı metin olarak korunur. Otomatik bağlantı kurulmaz. Bağlantı Merkezi’nde kontrol edin.'}{' '}
                  <strong>
                    {Array.isArray(row.tad.addressed)
                      ? row.tad.addressed.join(', ')
                      : row.tad.addressed}
                  </strong>
                </p>
              )}
              {creation || row.tad ? (
                <TadDetails
                  row={row}
                  en={en}
                  preparation={first ? candidates[0]?.tad?.outline?.preparations?.[position] : null}
                  creation={creation}
                  onFill={(data) => fill(row.id, data)}
                  disabled={pending || error}
                >
                  <TestChanges row={row} en={en} />
                </TadDetails>
              ) : (
                <TestChanges row={row} en={en} />
              )}
            </article>
          )
        })}
      </div>
      {error && (
        <div role="alert" className="text-sm text-ui-err">
          {importError({ code: saveError?.code }, t, 'chain.ing.save.error')}
          <RequestDetails id={requestRef(saveError)} />
          <Button
            disabled={pending}
            onClick={() => (saveStatus === 'conflict' ? triage.reload() : triage.retry())}
          >
            {saveStatus === 'conflict'
              ? en
                ? 'Reload'
                : 'Yeniden yükle'
              : en
                ? 'Try again'
                : 'Yeniden dene'}
          </Button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3 border-t border-ui-line py-2 text-[13px]">
        <Button disabled={pending} onClick={() => proceed(false)}>
          {en ? 'Back' : 'Geri'}
        </Button>
        <span role="status" className="flex-1">
          {creation
            ? en
              ? selected + ' tests selected'
              : selected + ' test seçildi'
            : en
              ? `${selected} of ${changed.length} changes selected`
              : `${changed.length} değişiklikten ${selected} tanesi seçildi`}
        </span>
        <Button
          variant="primary"
          disabled={!selected || pending || error}
          onClick={() => proceed(true)}
        >
          {en ? 'Review selection' : 'Seçimi incele'}
        </Button>
      </div>
    </section>
  )
}
