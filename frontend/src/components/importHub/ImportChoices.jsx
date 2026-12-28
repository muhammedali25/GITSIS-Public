// ============================================================================
//  ImportChoices.jsx — İçe Aktar sayfasında seçilen dosyanın üç kartı:
//    1 Dosya olarak sakla · 2 Uygulamada düzenlenebilir doküman yap · 3 Var olan dokümanı güncelle.
//  En uygun kart açık gelir (`initial`), ana düğme seçili kartın içindedir. Kapalı kart nedenini
//  yazar. Kart yalnız seçimi toplar: yükleme, sihirbaz ve pencereler sayfanın işidir.
// ============================================================================
import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { updateTargets } from '../../utils/importPlacement.js'
import { libraryAccept } from '../../services/fileIntentService.js'
import UploadClearanceSelect from '../common/UploadClearanceSelect.jsx'
import { IconArrowRight } from '../common/Icons.jsx'
import NewDocumentPurpose from '../spec/NewDocumentPurpose.jsx'
import { Button, Field, Select } from '../ui/index.js'
import { isTestTarget } from './importTargets.js'
import { validOfficeFile } from './OfficeImportDialog.jsx'
import WorkbookLossNotice from './WorkbookLossNotice.jsx'

const WorkbookPreview = lazy(() => import('./WorkbookPreview.jsx'))

const SHEET = /\.(xlsx|xls|csv)$/i
const IMAGE = /\.(png|jpe?g|tiff?)$/i
// Sihirbazın okuduğu biçimler.
const READABLE = /\.(pdf|docx|xlsx|csv|txt|md|png|jpe?g|tiff?)$/i
const CARDS = ['store', 'edit', 'update']

// Seçilen kartın alanları iki eşit sütundadır; tek kalan alan, notlar ve düğme bütün satırı kaplar.
const HALF = 'hub-half'
const BODY =
  'grid gap-3 border-t border-ui-line p-4 lg:grid-cols-2 [&>*]:col-span-full [&>*]:min-w-0 lg:[&>.hub-half]:col-auto'
export const emptyPurpose = (content, language) => ({
  content,
  key: content === 'test' ? 'tdk21' : '',
  language,
  period: { periodStart: '', periodEnd: '' },
})

const inLibrary = (name) => libraryAccept.split(',').some((ext) => name.toLowerCase().endsWith(ext))

/** Kartlardan en az biri bu dosyayı alır mı. */
export const hasChoice = (name) => READABLE.test(name) || SHEET.test(name) || inLibrary(name)

/**
 * suggest: kart kendiliğinden açılsın mı. Dosya için daha uygun başka bir yol önerildiyse kapalı kalır.
 * allow: { store, wizard, sheet, test, office } — her biri '' (açık) ya da eksik izni anlatan cümle.
 * canTarget(type): kullanıcı bu türdeki dokümana içerik ekleyebilir mi.
 */
export default function ImportChoices({
  file,
  projectId,
  suggest,
  classes,
  allow,
  canTarget,
  documents,
  truncated = false,
  projectTypes = [],
  importKeys,
  hint,
  sample,
  busy = false,
  onStore,
  onWizard,
  onSheet,
  onOffice,
}) {
  const { t, lang } = useLang()
  const name = useId()
  const [open, setOpen] = useState(null)
  const [level, setLevel] = useState(classes.defaultLevel)
  const [picked, setPicked] = useState('')
  const [purpose, setPurpose] = useState(() => emptyPurpose('requirement', lang))
  const [target, setTarget] = useState('')
  const body = useRef(null)
  const pointer = useRef(false)

  const office = validOfficeFile(file)
  const readable = READABLE.test(file.name)
  const wizard = readable && !allow.wizard
  const types = [
    wizard && { value: 'general' },
    SHEET.test(file.name) && !allow.sheet && { value: 'sheet' },
    wizard && { value: 'requirement' },
    wizard && office && { value: 'template' },
    office && !allow.test && { value: 'tad' },
    office && !allow.office && { value: 'office' },
  ].filter(Boolean)
  const project = wizard ? projectTypes : []
  const known = (value) =>
    types.some((x) => x.value === value) ||
    project.some((x) => `project:${x.key}` === value && importKeys.has(x.key))
  const type = known(picked)
    ? picked
    : SHEET.test(file.name) && !allow.sheet
      ? 'sheet'
      : types[0]?.value || ''

  const targets = useMemo(
    () =>
      updateTargets(documents).map((doc) => ({
        ...doc,
        reason: doc.reason || (canTarget(doc.type) ? null : 'perm'),
      })),
    [documents, canTarget],
  )
  const openTargets = targets.filter((doc) => !doc.reason)
  const chosen = openTargets.find((doc) => doc.id === target) || null
  const targetReasons = new Set(targets.map((doc) => doc.reason))

  const closed = {
    store: !inLibrary(file.name) ? t('hub.format') : allow.store,
    edit: types.length
      ? ''
      : !readable && !SHEET.test(file.name)
        ? t('hub.format')
        : allow.wizard || allow.sheet,
    update: !readable
      ? t('hub.format')
      : allow.wizard ||
        (openTargets.length
          ? ''
          : targets.length && targetReasons.size === 1
            ? t(`hub.update.only.${[...targetReasons][0]}`)
            : t('hub.update.none')),
  }
  // Görüntü saklanır, belge ve tablolar düzenlenebilir doküman olur. O yol kapalıysa ilk açık kart.
  const first = IMAGE.test(file.name) ? 'store' : 'edit'
  const ready = open || (suggest && [first, 'edit', 'store', 'update'].find((key) => !closed[key]))
  const active = ready && !closed[ready] ? ready : null

  useEffect(() => {
    if (!active || !pointer.current) return
    pointer.current = false
    body.current?.querySelector('select, button')?.focus()
  }, [active])

  const supported =
    hint &&
    (hint.content === 'test'
      ? types.some((x) => x.value === 'tad')
      : wizard && office && ['requirement', 'structured'].includes(hint.content))
  const hintType = { test: 'tad', structured: 'template' }[hint?.content] || 'requirement'
  const hinted =
    supported && (type !== hintType || (hintType !== 'tad' && purpose.key !== hint.key))

  const chooseType = (value) => {
    setPicked(value)
    setPurpose(emptyPurpose(value === 'template' ? 'structured' : 'requirement', lang))
  }
  const takeHint = () => {
    setPicked(hintType)
    setPurpose({ ...emptyPurpose(hint.content, lang), key: hint.key })
  }
  // Tablo ve özgün düzen pencereleri dereceyi kendileri sorar.
  const asksLevel = active === 'store' || active === 'update' || !['sheet', 'office'].includes(type)
  // Yeni doküman projenin derecelerinden birini alır, dosyanın derecesi de onlardan seçilir.
  const levels = active === 'edit' ? classes.levels : undefined
  const missing =
    active === 'update'
      ? chosen
        ? ''
        : t('hub.need.target')
      : active === 'edit' && type === 'template' && !purpose.key
        ? t('hub.need.template')
        : asksLevel && levels && !levels.includes(level)
          ? t('hub.need.level')
          : ''

  const go = () => {
    if (busy || !active || missing) return
    if (active === 'store') return onStore(level)
    if (active === 'update')
      return onWizard({
        level,
        query: `revision=1&target=${encodeURIComponent(chosen.id)}${isTestTarget(chosen.type) ? '&tad=1' : ''}`,
      })
    if (type === 'sheet') return onSheet()
    if (type === 'office') return onOffice()
    if (type === 'tad')
      return onWizard({ level, purpose: emptyPurpose('test', lang), query: 'tad=1' })
    if (type.startsWith('project:'))
      return onWizard({
        level,
        purpose: { projectId, typeKey: type.slice(8), content: 'requirement' },
      })
    if (type === 'general')
      return onWizard({ level, purpose: { key: 'general', content: 'structured' } })
    return onWizard({ level, purpose: purpose.key ? purpose : undefined })
  }

  const levelField = asksLevel && (
    <Field label={t('docs.uploadClearance')} className={active === 'store' ? '' : HALF}>
      <UploadClearanceSelect
        testId="hub-level"
        value={level}
        levels={levels}
        onChange={setLevel}
        disabled={busy}
      />
    </Field>
  )
  // Sayfanın alt boşluğu (pb-24) kadar aşağıdan yapışır, yoksa içeriğin ortasında durur.
  const main = (
    <div className="sticky -bottom-24 -mx-4 -mb-4 -mt-3 flex flex-wrap items-center justify-end gap-3 rounded-b-xl bg-ui-surface px-4 pb-4 pt-3">
      {missing && (
        <p id={`${name}-missing`} className="text-xs text-ui-text-2">
          {missing}
        </p>
      )}
      <Button
        variant="soft"
        data-testid="import-continue"
        disabled={Boolean(missing)}
        aria-describedby={missing ? `${name}-missing` : undefined}
        loading={busy}
        onClick={go}
      >
        {t(active === 'store' ? 'hub.addLibrary' : 'hub.go')} <IconArrowRight size={14} />
      </Button>
    </div>
  )

  return (
    <div
      role="radiogroup"
      aria-label={t('hub.ask')}
      data-testid="import-choices"
      className="space-y-2"
    >
      <p className="text-sm font-semibold text-ui-text">{t('hub.ask')}</p>
      {CARDS.map((key) => {
        const on = active === key
        const why = closed[key]
        return (
          <section
            key={key}
            data-testid={`hub-card-${key}`}
            className={`rounded-xl border bg-ui-surface ${on ? 'border-ui-accent ring-1 ring-ui-accent' : 'border-ui-line'}`}
          >
            <label
              className={`flex items-start gap-3 rounded-xl px-4 py-3 focus-within:ring-2 focus-within:ring-ui-focus ${why ? 'cursor-not-allowed' : 'cursor-pointer'}`}
              onPointerDown={() => {
                pointer.current = true
              }}
            >
              <input
                type="radio"
                name={name}
                className="mt-0.5"
                checked={on}
                disabled={Boolean(why) || busy}
                aria-describedby={`${name}-${key}`}
                onChange={() => setOpen(key)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return
                  e.preventDefault()
                  body.current?.querySelector('select, button')?.focus()
                }}
              />

              <span className="min-w-0 flex-1">
                <span
                  className={`block text-[13px] font-semibold leading-5 ${why ? 'text-ui-text-3' : 'text-ui-text'}`}
                >
                  {t(`hub.${key}`)}
                </span>
                <span id={`${name}-${key}`} className="block text-[13px] text-ui-text-2">
                  {t(`hub.${key}.d`)}
                  {why && (
                    <span
                      className="mt-1 block text-xs font-semibold"
                      data-testid={`hub-closed-${key}`}
                    >
                      {why}
                    </span>
                  )}
                </span>
              </span>
            </label>
            {on && (
              <div ref={body} className={BODY}>
                {key === 'edit' && (
                  <>
                    <Field label={t('hub.type')} className={levelField ? HALF : ''}>
                      <Select
                        data-testid="hub-type"
                        value={type}
                        disabled={busy}
                        onChange={(e) => chooseType(e.target.value)}
                      >
                        {types.map((x) => (
                          <option key={x.value} value={x.value}>
                            {t(`hub.type.${x.value}`)}
                          </option>
                        ))}
                        {project.length > 0 && (
                          <optgroup label={t('hub.type.project')}>
                            {project.map((x) => (
                              <option
                                key={x.key}
                                value={`project:${x.key}`}
                                disabled={!importKeys.has(x.key)}
                              >
                                {x.name} ({x.shortCode})
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </Select>
                    </Field>
                    {levelField}
                    {project.some((x) => !importKeys.has(x.key)) && (
                      <p className="text-xs text-ui-text-2">{t('hub.type.closed')}</p>
                    )}
                    {hinted && (
                      <p className="flex flex-wrap items-center gap-2 text-[13px] text-ui-text-2">
                        <span>{t('hub.hint', { name: t(`tpl.source.${hint.key}`) })}</span>
                        <button
                          type="button"
                          data-testid="import-use-suggestion"
                          className="ui-focus rounded font-semibold text-ui-accent-soft-fg underline"
                          onClick={takeHint}
                        >
                          {t('hub.hint.use')}
                        </button>
                      </p>
                    )}
                    {(type === 'template' || (type === 'requirement' && office)) && (
                      <NewDocumentPurpose
                        content={type === 'template' ? 'structured' : 'requirement'}
                        value={purpose}
                        onChange={setPurpose}
                        allowGeneral={type !== 'template'}
                        disabled={busy}
                        importing
                      />
                    )}
                    {sample?.rows.length > 0 && !allow.office && !allow.sheet && (
                      <Suspense fallback={null}>
                        <WorkbookPreview
                          sample={sample}
                          free={type === 'office'}
                          onChange={(kind) => chooseType(kind === 'text' ? 'office' : 'sheet')}
                          lang={lang}
                        />
                      </Suspense>
                    )}
                    {/\.xlsx$/i.test(file.name) && type !== 'office' && (
                      <WorkbookLossNotice structure={sample?.structure} en={lang === 'en'} />
                    )}
                  </>
                )}
                {key === 'update' && (
                  <>
                    {truncated && (
                      <p role="status" className="text-xs text-ui-warn">
                        {t('hub.update.truncated')}
                      </p>
                    )}
                    <Field label={t('hub.update.pick')} className={HALF}>
                      <Select
                        data-testid="hub-target"
                        value={chosen?.id || ''}
                        disabled={busy}
                        onChange={(e) => setTarget(e.target.value)}
                      >
                        <option value="" disabled>
                          {t('imp.dest.choose')}
                        </option>
                        {targets.map((doc) => (
                          <option key={doc.id} value={doc.id} disabled={Boolean(doc.reason)}>
                            {doc.code} — {doc.title}
                            {doc.reason ? ` · ${t(`hub.update.why.${doc.reason}`)}` : ''}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    {levelField}
                    {targetReasons.has('owner') && (
                      <p className="text-xs text-ui-text-2">{t('hub.update.only.owner')}</p>
                    )}
                  </>
                )}
                {key === 'store' && levelField}
                {main}
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}
