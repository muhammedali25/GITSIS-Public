import { Fragment, useState } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import { Button } from '../../ui/index.js'
import { useTriage } from './useTriage.js'
import { importError } from './importError.js'

const reasons = {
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
          <th className="px-3 py-2">{en ? 'Current Test' : 'Mevcut Test'}</th>
          <th className="px-3 py-2">{en ? 'Proposed Test' : 'Önerilen Test'}</th>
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
          label={en ? 'Preconditions' : 'Ön Koşullar'}
          before={diff.previousPreconditions}
          after={row.preconditions}
        />
        {Array.from({ length: Math.max(prev.length, next.length) }, (_, i) => (
          <Fragment key={i}>
            <Values
              label={en ? 'Step ' + (i + 1) : i + 1 + '. Adım'}
              before={prev[i]?.action}
              after={next[i]?.action}
            />
            <Values
              label={en ? 'Expected Result ' + (i + 1) : i + 1 + '. Beklenen Sonuç'}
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
  const changed = candidates.filter((c) => c.diff?.status === 'changed')
  const selected = changed.filter((c) => c.decision === 'requirement').length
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
        <h2 className="font-bold">{en ? 'Test Revision Preview' : 'Test Revizyonu Önizlemesi'}</h2>
        <p className="text-[13px] text-ui-text-2">
          {en
            ? 'Review the highlighted fields. Only selected matching tests will change. Other tests will be kept.'
            : 'Vurgulanan alanları inceleyin. Yalnızca seçtiğiniz eşleşen testler güncellenir. Diğer testler korunur.'}
        </p>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-auto pb-2">
        {candidates.map((row) => {
          const status = row.diff?.status
          const editable = status === 'changed'
          const code = row.diff?.textId || row.textId || row.clauseNo || '—'
          const reason = reasons[row.diff?.code]?.[en ? 1 : 0]
          return (
            <article
              key={row.id}
              className="overflow-hidden rounded-xl border border-ui-line bg-ui-surface"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 bg-ui-surface-2 px-3 py-2 text-[13px]">
                <h3 className="break-words font-semibold">
                  {code} · {row.title || row.diff?.previousTitle}
                </h3>
                {editable ? (
                  <label className="flex items-center gap-2 font-semibold">
                    <input
                      type="checkbox"
                      disabled={pending || error}
                      checked={row.decision === 'requirement'}
                      aria-label={(en ? 'Update ' : 'Güncelle ') + code}
                      onChange={(e) =>
                        triage.apply({
                          op: 'set',
                          id: row.id,
                          decision: e.target.checked ? 'requirement' : 'reject',
                        })
                      }
                    />
                    {en ? 'Update' : 'Güncelle'}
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
              <TestChanges row={row} en={en} />
            </article>
          )
        })}
      </div>
      {error && (
        <div role="alert" className="text-sm text-ui-err">
          {importError(saveError, t, 'chain.ing.save.error')}
          <Button
            disabled={pending}
            onClick={() => (saveStatus === 'conflict' ? triage.reload() : triage.retry())}
          >
            {saveStatus === 'conflict'
              ? en
                ? 'Reload'
                : 'Yeniden Yükle'
              : en
                ? 'Retry'
                : 'Tekrar Dene'}
          </Button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3 border-t border-ui-line py-2 text-[13px]">
        <Button disabled={pending} onClick={() => proceed(false)}>
          {en ? 'Back' : 'Geri'}
        </Button>
        <span role="status" className="flex-1">
          {en
            ? `${selected} of ${changed.length} changes selected`
            : `${changed.length} değişiklikten ${selected} tanesi seçildi`}
        </span>
        <Button
          variant="primary"
          disabled={!selected || pending || error}
          onClick={() => proceed(true)}
        >
          {en ? 'Review Selection' : 'Seçimi İncele'}
        </Button>
      </div>
    </section>
  )
}
