import { Fragment, useState } from 'react'
import { Button } from '../../ui/index.js'
import { tadSections } from '../../spec/tadModel.js'

const englishLabels = {
  ...Object.fromEntries(tadSections.map(([key, , label]) => [key, label])),
  tad_addressed: 'Source Requirement IDs',
  tad_groups: 'Step groups',
  tad_steprefs: 'Step requirements',
}
export const tadFieldLabel = (row, key, en) =>
  (en && englishLabels[key]) || row.attributeLabels?.[key] || key

const sectionLabels = {
  kapsam: ['1 Kapsam', '1 Scope'],
  notlar: ['6 Notlar', '6 Notes'],
  kimlik: ['1.1 Tanım', '1.1 Identification'],
  sistem: ['1.2 Sisteme Genel Bakış', '1.2 System Overview'],
  ozet: ['1.3 Dokümana Genel Bakış', '1.3 Document Overview'],
  ortak: ['Test Hazırlıkları', 'Test Preparations'],
  donanim: ['Donanım Hazırlığı', 'Hardware Preparation'],
  yazilim: ['Yazılım Hazırlığı', 'Software Preparations'],
  diger: ['Diğer Test Öncesi Hazırlıklar', 'Other Pre-Test Preparations'],
}

function CompleteSteps({ row, en, onFill, disabled }) {
  const notes = row.tad.notes
  const fields = row.steps.flatMap((s, i) =>
    ['action', 'expected'].filter((k) => !s[k]).map((field) => ({ step: i + 1, field })),
  )
  return (
    <form
      className="space-y-3 rounded-lg border border-ui-line p-3"
      onSubmit={(e) => {
        e.preventDefault()
        const form = new FormData(e.currentTarget)
        onFill({
          cells: fields.map((f, i) => ({ ...f, value: form.get('v' + i).trim() })),
          useOrder: form.has('ordered'),
          acceptReferences: form.has('references'),
        })
      }}
    >
      {fields.map(({ step, field }, i) => (
        <label key={i} className="block font-medium">
          {step}.{' '}
          {field === 'action' ? (en ? 'Step' : 'Adım') : en ? 'Expected result' : 'Beklenen sonuç'}
          <textarea
            name={'v' + i}
            required
            maxLength={4000}
            rows={2}
            className="mt-1 w-full rounded-lg border border-ui-line bg-ui-surface px-2 py-1"
            onChange={(e) =>
              e.target.setCustomValidity(
                e.target.value.trim() ? '' : en ? 'Enter a value.' : 'Alanı doldurun.',
              )
            }
          />
        </label>
      ))}
      {notes.length > 0 && (
        <label className="flex items-start gap-2">
          <input type="checkbox" required name="ordered" className="mt-1" />
          {en
            ? 'Use the row order instead of these source numbers'
            : 'Şu numaralar için tablodaki satır sırasını kullan'}{' '}
          · {notes.map((n) => n.ordinal + ' → ' + n.step).join(', ')}
        </label>
      )}
      {!!row.tad.referenceSteps?.length && (
        <label className="flex items-start gap-2">
          <input type="checkbox" required name="references" className="mt-1" />
          {en
            ? 'I checked the Word cross-references. Import their displayed values as fixed text. Steps'
            : 'Word çapraz başvurularını kontrol ettim. Görünen değerleri sabit metin olarak aktar. İlgili adımlar'}{' '}
          · {row.tad.referenceSteps.join(', ')}
        </label>
      )}
      <Button type="submit" disabled={disabled}>
        {en ? 'Complete and review' : 'Tamamla ve incele'}
      </Button>
    </form>
  )
}

export default function TadDetails({ row, creation, en, onFill, disabled, children, preparation }) {
  const [open, setOpen] = useState(false)
  const fields = Object.entries(row.attributes ?? {})
  const parts =
    creation || !row.diff?.testCaseId
      ? [
          [en ? 'Description' : 'Açıklama', row.text],
          [en ? 'Preconditions' : 'Ön koşullar', row.preconditions],
        ]
      : []
  for (const [key, value] of fields) {
    const known = Object.hasOwn(row.diff?.previousTadAttributes ?? {}, key)
    if (creation || !known) parts.push([tadFieldLabel(row, key, en), value])
  }
  if (row.tad?.links?.length) {
    const add = row.diff?.changedFields?.includes('links')
    const label = add
      ? en
        ? 'Add missing verification links from Word'
        : 'Word’deki eksik doğrulama bağlarını ekle'
      : en
        ? 'GİTSİS links in Word'
        : 'Word’deki GİTSİS Bağları'
    parts.push([label, row.tad.links.join(', ')])
  }
  const sections = creation
    ? { ...row.tad?.outline?.common, ...preparation }
    : row.diff?.tadSections
  for (const [key, value] of Object.entries(sections ?? {})) {
    const label = sectionLabels[key]?.[en ? 1 : 0] || key
    parts.push([
      creation ? label : (en ? 'Fill empty section · ' : 'Boş bölümü doldur · ') + label,
      value,
    ])
  }
  const editable =
    row.tad &&
    (creation || row.diff?.testCaseId) &&
    ['TEST_STEP_SEQUENCE', 'TAD_INCOMPLETE_STEP', 'TAD_REFERENCE_REVIEW'].includes(row.issue)
  const groups = new Map(row.tad?.groups.map((g) => [g.step, g.title]))
  const refs = new Map(row.tad?.stepRefs.map((r) => [r.step, r.ref]))
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)} className="text-[13px]">
      <summary className="cursor-pointer px-3 py-2 text-ui-accent-soft-fg">
        {row.steps.length} {en ? 'steps' : 'adım'}
        {row.tad?.tables.length > 0 && ' · ' + row.tad.tables.length + (en ? ' tables' : ' tablo')}
        {Object.keys(sections ?? {}).length > 0 && (en ? ' · Section text' : ' · Bölüm metinleri')}
        {row.diff?.changedFields?.includes('links') &&
          (en ? ' · New verification links' : ' · Yeni doğrulama bağları')}
        {' · '}
        {editable
          ? en
            ? 'Complete missing fields'
            : 'Eksikleri tamamla'
          : en
            ? 'View test details'
            : 'Test ayrıntılarını incele'}
      </summary>
      {open && (
        <div className="space-y-3 p-3 pt-1 [overflow-wrap:anywhere]">
          {!creation &&
            fields.some(([k]) => !Object.hasOwn(row.diff?.previousTadAttributes ?? {}, k)) && (
              <p className="text-ui-warn">
                {en
                  ? 'Additional source fields outside the comparison are preview only.'
                  : 'Karşılaştırma tablosu dışındaki ek kaynak alanları yalnızca önizlemede gösterilir.'}
              </p>
            )}
          {row.tad?.hasImages && (
            <p className="text-ui-warn">
              {en
                ? 'Check images in the original file.'
                : 'Görseller kaynak dosyada kalır. Aktarmadan önce kontrol edin.'}
            </p>
          )}
          <dl className="space-y-2">
            {parts.map(
              ([label, value]) =>
                value && (
                  <div key={label}>
                    <dt className="font-semibold text-ui-text-2">{label}</dt>
                    <dd className="whitespace-pre-wrap">{value}</dd>
                  </div>
                ),
            )}
          </dl>
          {creation || !row.diff?.testCaseId
            ? row.steps.length > 0 && (
                <table className="w-full table-fixed text-left">
                  <thead>
                    <tr className="bg-ui-surface-2">
                      <th className="w-12 p-2">#</th>
                      <th className="p-2">{en ? 'Test step' : 'Test adımı'}</th>
                      <th className="p-2">{en ? 'Expected result' : 'Beklenen sonuç'}</th>
                      {refs.size > 0 && (
                        <th className="w-1/5 p-2">
                          {en ? 'Source requirement' : 'Kaynak gereksinim'}
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {row.steps.map((s, i) => (
                      <Fragment key={i}>
                        {groups.has(i + 1) && (
                          <tr>
                            <th colSpan={refs.size ? 4 : 3} className="bg-ui-accent-soft p-2">
                              {groups.get(i + 1)}
                            </th>
                          </tr>
                        )}
                        <tr className="border-b border-ui-line align-top">
                          <th scope="row" className="p-2 text-ui-text-2">
                            {i + 1}
                          </th>
                          {[s.action, s.expected].map((v, j) => (
                            <td key={j} className="whitespace-pre-wrap p-2">
                              {v || (
                                <span className="text-ui-warn">{en ? 'Missing' : 'Eksik'}</span>
                              )}
                            </td>
                          ))}
                          {refs.size > 0 && (
                            <td className="whitespace-pre-wrap p-2">{refs.get(i + 1) || '—'}</td>
                          )}
                        </tr>
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              )
            : children}
          {editable && <CompleteSteps {...{ row, en, onFill, disabled }} />}
        </div>
      )}
    </details>
  )
}
