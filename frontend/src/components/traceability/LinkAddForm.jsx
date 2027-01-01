import { useEffect, useId, useRef, useState } from 'react'
import { useLang } from '../../context/LanguageContext.jsx'
import { useAuthOptional } from '../../context/AuthContext.jsx'
import { checkLink } from '../../services/dataModelService.js'
import { emitNotice } from '../../utils/notify.js'
import { canLinkPair, linkEndpoints } from '../../utils/linkPermissions.js'
import { getDisplayLabel, recordSearchText } from '../../utils/format.js'
import { foldLoose } from '../../utils/search.js'
import { ruleSentence } from '../../utils/ruleSentence.js'
import LinkRationaleField from '../links/LinkRationaleField.jsx'
import { IconPlus } from '../common/Icons.jsx'
import OutcomeIcon from '../ui/OutcomeIcon.jsx'
import useOutcomeSignal from '../ui/useOutcomeSignal.js'

/** Sonuç listesinde bir kerede çizilen en çok kayıt (büyük projelerde arama ile daraltılır). */
const RESULT_LIMIT = 50

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const byCode = (a, b) => collator.compare(String(a.text_id || ''), String(b.text_id || ''))
const titleOf = (r) => r.term || getDisplayLabel(r).text
/** Basliksiz kayit metninin TAMAMINDA aranir (diger kayit secicileriyle ayni). */
const haystack = (r) =>
  foldLoose([r.text_id, r.term, recordSearchText(r)].filter(Boolean).join(' '))

/** check-link sonucu: yasaklayan kural cumleyle (izinli ciftlerle), agac etkisi ve yineleme uyarisi. */
function LinkCheckNote({ check, t }) {
  const r = check?.result
  if (!r) return null
  if (r.allowed === false) {
    const head =
      t(`dm.check.${r.code}`) !== `dm.check.${r.code}`
        ? t(`dm.check.${r.code}`)
        : t('dm.check.forbidden')
    // Cümle yapısal `rule`dan arayüz dilinde kurulur; sunucu metni yalnız yapı yoksa yedektir.
    const sentence = ruleSentence(r.code, r.rule, r.error || '', t)
    return (
      <div
        role="alert"
        data-testid="link-check-forbidden"
        className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
      >
        <p className="font-semibold">{head}</p>
        {sentence && sentence !== head && (
          <p className="mt-0.5" data-testid="link-check-sentence">
            {sentence}
          </p>
        )}
      </div>
    )
  }
  const tree = r.treeEffect
  return (
    <div className="space-y-0.5 text-xs" data-testid="link-check-ok">
      {r.duplicate && (
        <p role="status" className="text-amber-700 dark:text-amber-300">
          {t('dm.check.duplicate')}
        </p>
      )}
      {tree && (
        <p role="status" data-testid="link-tree-effect" className="text-ui-text-2">
          {t(`dm.check.tree.${tree}`)}
        </p>
      )}
    </div>
  )
}

function Row({ row, selected, reason, onSelect, tabIndex, onFocus }) {
  const disabled = Boolean(reason)
  const tone = selected ? 'bg-ui-accent-soft' : disabled ? '' : 'hover:bg-ui-surface-2'
  return (
    <li className="min-w-0">
      <button
        type="button"
        disabled={disabled}
        aria-pressed={disabled ? undefined : selected}
        onClick={onSelect}
        tabIndex={tabIndex}
        onFocus={onFocus}
        data-testid={disabled ? 'link-add-blocked' : 'link-add-candidate'}
        data-code={row.text_id}
        title={`${row.text_id || ''} ${titleOf(row)}`.trim()}
        className={`ui-focus flex w-full min-w-0 items-center gap-2 px-2 py-1.5 text-left text-[13px] disabled:cursor-not-allowed ${tone}`}
      >
        <span className="shrink-0 font-mono text-xs font-bold text-ui-accent-soft-fg">
          {row.text_id}
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block truncate ${disabled ? 'text-ui-text-3' : 'text-ui-text'}`}>
            {titleOf(row)}
          </span>
          {reason && <span className="block text-xs text-ui-text-3">{reason}</span>}
        </span>
      </button>
    </li>
  )
}

/** Sonuç listesi tek sekme durağıdır: satırlar arasında ok tuşları ve Home/End ile gezilir. */
function moveInList(e) {
  const rows = [...e.currentTarget.querySelectorAll('button')]
  const at = rows.indexOf(e.target)
  const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }[e.key]
  if (at < 0 || next === undefined) return
  e.preventDefault()
  rows[Math.max(0, Math.min(next, rows.length - 1))].focus()
}

/**
 * @param {object} p
 * @param {Array}  p.options      buildLinkOptions(...) sonucu
 * @param {object} p.subject      bağ kurulan kayıt
 * @param {'requirement'|'test'|'glossary'} p.subjectKind
 * @param {object} p.model        veri modeli görünümü
 * @param {Array}  p.requirements
 * @param {Array}  p.testCases
 * @param {Array}  p.glossary
 * @param {string} [p.projectId]
 * @param {(body:object)=>Promise<object>} p.onLink
 */
export default function LinkAddForm({
  options,
  pending = false,
  subject,
  subjectKind,
  model,
  requirements = [],
  testCases = [],
  glossary = [],
  projectId,
  onLink,
  // (linkId, reason) => Promise — verilirse kurulan bağ "Geri al" ile kaldırılabilir.
  onUnlink,
  // Önceden seçili bağ türü (seçenek anahtarı, ör. 'satisfies-up' | 'verified-by').
  initialTypeKey = '',
  // useOutcomeSignal() sonucu: kayıttan sonra form yeniden kurulursa sahibi tutar.
  outcome = null,
}) {
  const { t } = useLang()
  // Oturum bağlamı yoksa (yalıtılmış kullanım) ön-süzgeç uygulanmaz; sunucu aynı kuralları denetler.
  const auth = useAuthOptional()
  const isLead = auth ? Boolean(auth.isProjectLead) : true
  const [typeKey, setTypeKey] = useState(initialTypeKey)
  // Son kurulan bağ: { id, from, to, undone, error } ("Bağ kuruldu: X → Y · Geri al").
  const [done, setDone] = useState(null)
  const [undoBusy, setUndoBusy] = useState(false)
  const keysId = useId()
  const [query, setQuery] = useState('')
  const [targetId, setTargetId] = useState('')
  // Listede odağın son durduğu satır (sekme durağı onu izler).
  const [focusId, setFocusId] = useState('')
  const [check, setCheck] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const ownOutcome = useOutcomeSignal()
  const [linked, fireLinked] = outcome || ownOutcome
  // D1: isteğe bağlı bağ gerekçesi (sunucu sınırı LINK_RATIONALE_MAX).
  const [rationale, setRationale] = useState('')
  // Geç gelen check-link yanıtı güncel seçimi ezmesin.
  const checkToken = useRef(0)
  useEffect(() => () => void (checkToken.current += 1), [pending, projectId, subject.id])

  // "Geri al": aynı silme çağrısı, gerekçe "Geri alındı".
  const undo = async () => {
    if (!done?.id || !onUnlink) return
    setUndoBusy(true)
    try {
      await onUnlink(done.id, t('ec.link.undoReason'))
      fireLinked(false)
      setDone((d) => d && { ...d, undone: true, error: '' })
    } catch (err) {
      setDone((d) => d && { ...d, error: err?.message || t('form.saveError') })
    } finally {
      setUndoBusy(false)
    }
  }

  const notice = done && (
    <p
      role="status"
      aria-live="polite"
      data-testid="link-add-done"
      className="mr-auto min-w-0 text-xs text-ui-text-2"
    >
      {done.undone ? (
        t('ec.link.undone')
      ) : (
        <>
          <span className="text-ui-ok">
            {t('ec.link.created', { from: done.from, to: done.to })}
          </span>
          {done.id && onUnlink && (
            <>
              {' · '}
              <button
                type="button"
                onClick={undo}
                disabled={undoBusy}
                aria-label={t('ec.link.undoAria', { from: done.from, to: done.to })}
                data-testid="link-add-undo"
                className="ui-focus rounded font-semibold text-ui-accent-soft-fg underline disabled:opacity-50"
              >
                {t('ec.link.undo')}
              </button>
            </>
          )}
          {done.error && <span className="block text-ui-err">{done.error}</span>}
        </>
      )}
    </p>
  )

  if (pending) return notice
  if (subject.locked && subjectKind !== 'glossary' && !isLead)
    return (
      <p data-testid="link-subject-locked" className="text-xs text-amber-700 dark:text-amber-300">
        {t('linkadd.subjectLocked')}
      </p>
    )
  if (!options.length)
    return (
      <>
        {notice}
        <p data-testid="link-no-kinds" className="text-[13px] text-ui-text-3">
          {t('linkadd.noKinds')}
        </p>
      </>
    )

  const endpoints = linkEndpoints({ requirements, testCases, glossary })
  endpoints.set(subject.id, { kind: subjectKind, node: subject })

  const permittedOf = (o) => {
    if (!auth) return o.candidates
    return o.candidates.filter((r) => {
      const body = o.toStore(r.id)
      return canLinkPair({
        model,
        can: auth.can,
        type: body.type,
        from: endpoints.get(body.fromId),
        to: endpoints.get(body.toId),
      })
    })
  }
  const isDenied = (o, permitted) => o.permitted === false || !permitted.length

  // Seçim yapılmadıysa kullanıcının kurabildiği ilk bağ türü.
  const option =
    options.find((o) => o.key === typeKey) ||
    options.find((o) => !isDenied(o, permittedOf(o))) ||
    options[0]
  const permitted = permittedOf(option)
  const denied = isDenied(option, permitted)
  const lockedFor = (r) => !isLead && r.locked && endpoints.get(r.id)?.kind !== 'glossary'

  const needle = foldLoose(query.trim())
  const matches = (r) => !needle || haystack(r).includes(needle)
  const found = permitted.filter((r) => !lockedFor(r) && matches(r)).sort(byCode)
  const shown = found.slice(0, RESULT_LIMIT)
  const blocked = needle
    ? permitted
        .filter((r) => lockedFor(r) && matches(r))
        .slice(0, RESULT_LIMIT)
        .map((row) => ({ row, reason: t('linkadd.locked') }))
    : []
  const selected = shown.find((r) => r.id === targetId) || null
  const current = selected && check?.id === selected.id && check.kind === option.key ? check : null
  const tabStop = shown.find((r) => r.id === focusId) || selected || shown[0]
  const approved = (result) =>
    Boolean(projectId && result?.allowed && result.permitted !== false && !result.duplicate)
  const forbidden = !approved(current?.result)

  const clearSelection = () => {
    checkToken.current += 1
    setTargetId('')
    setCheck(null)
    setError('')
  }

  // Seçili çiftin kararı gelmeden işlem yapılmaz.
  const select = (id, submitFirst = false) => {
    if (busy) return
    clearSelection()
    setTargetId(id)
    if (!projectId) return
    const token = checkToken.current
    const apply = (result) => {
      if (checkToken.current !== token) return
      setCheck({ id, kind: option.key, result })
      if (submitFirst && approved(result))
        linkTo(
          shown.find((row) => row.id === id),
          result,
        )
    }
    checkLink(projectId, option.toStore(id))
      .then(apply)
      // Sunucu 400 ile kurali govdede dondurduyse onu da kullan.
      .catch((err) => apply(err?.data?.allowed === false ? err.data : null))
  }

  const linkTo = async (target, immediate = null) => {
    if (!target || denied || busy) return
    if (immediate ? !approved(immediate) : target.id !== selected?.id || forbidden) return
    const note = rationale.trim()
    const body = { ...option.toStore(target.id), ...(note ? { rationale: note } : {}) }
    setError('')
    setBusy(true)
    try {
      const created = await onLink(body)
      fireLinked()
      if (created?.treeParentSet) {
        // Depolama yonu: fromId = UST (karsilanan), toId = alt (karsilayan).
        const parent = endpoints.get(body.fromId)?.node
        emitNotice('link.treeParentSet', 'info', { code: parent?.text_id || '' })
      }
      setDone({
        id: created?.id || null,
        from: endpoints.get(body.fromId).node.text_id || titleOf(endpoints.get(body.fromId).node),
        to: endpoints.get(body.toId).node.text_id || titleOf(endpoints.get(body.toId).node),
      })
      setRationale('')
      clearSelection()
    } catch (err) {
      if (!err?.cancelled) setError(err.message || t('form.saveError'))
    } finally {
      setBusy(false)
    }
  }
  const submit = (e) => {
    e.preventDefault()
    linkTo(selected)
  }
  // Aramada Enter tek / ilk eşleşmeyi seçer; Ctrl+Enter (Mac'te Cmd+Enter) seçiliyi bağlar.
  const onSearchKey = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      if ((e.ctrlKey || e.metaKey) && selected) linkTo(selected)
      else if (shown[0] && shown[0].id !== targetId) select(shown[0].id, e.ctrlKey || e.metaKey)
    }
    if (e.key === 'Escape' && query) {
      e.preventDefault()
      e.stopPropagation()
      clearSelection()
      setQuery('')
    }
  }

  return (
    <form onSubmit={submit} data-testid="link-add-form" className="w-full min-w-0 space-y-2">
      <h4 className="flex items-center gap-1.5 text-sm font-bold text-ui-text">
        <IconPlus size={15} /> {t('linkadd.title')}
      </h4>
      {options.length > 1 && (
        <label className="block min-w-0">
          <span className="label">{t('linkadd.type')}</span>
          <select
            data-testid="link-add-type"
            className="input w-full min-w-0 !py-1.5 text-sm"
            value={option.key}
            onChange={(e) => {
              clearSelection()
              setTypeKey(e.target.value)
            }}
          >
            {options.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <input
        type="search"
        data-testid="link-add-search"
        className="input w-full min-w-0 !py-1.5 text-sm"
        aria-label={t('linkadd.search')}
        data-ot-arama=""
        placeholder={t('linkadd.searchHint')}
        value={query}
        onChange={(e) => {
          clearSelection()
          setQuery(e.target.value)
        }}
        aria-describedby={keysId}
        // Enter formu göndermez, ilk eşleşmeyi seçer; Ctrl+Enter bağlar. Dolu aramada Esc yalnız
        // aramayı temizler (paneli/pencereyi kapatmaz).
        onKeyDown={onSearchKey}
      />
      <span id={keysId} className="sr-only">
        {t('ec.link.keys')}
      </span>
      <div
        data-testid="link-add-results"
        role="group"
        aria-label={t('linkadd.results')}
        className="max-h-56 w-full min-w-0 overflow-y-auto overflow-x-hidden rounded-lg border border-ui-line bg-ui-surface"
      >
        {shown.length > 0 && (
          <ul onKeyDown={moveInList}>
            {shown.map((r) => (
              <Row
                key={r.id}
                row={r}
                selected={r.id === targetId}
                onSelect={() => select(r.id)}
                tabIndex={r.id === tabStop.id ? 0 : -1}
                onFocus={() => setFocusId(r.id)}
              />
            ))}
          </ul>
        )}
        {found.length > shown.length && (
          <p data-testid="link-add-more" className="px-2 py-1.5 text-xs text-ui-text-3">
            {t('linkadd.more', { n: found.length - shown.length })}
          </p>
        )}
        {found.length === 0 && !denied && (
          <p data-testid="link-add-empty" className="px-2 py-1.5 text-xs text-ui-text-3">
            {t('linkadd.empty')}
          </p>
        )}
        {blocked.length > 0 && (
          <div data-testid="link-unavailable" className="border-t border-ui-line">
            <p className="px-2 pt-1.5 text-xs font-bold uppercase text-ui-text-3">
              {t('rule.unavailableGroup')}
            </p>
            <ul>
              {blocked.map(({ row, reason }) => (
                <Row key={row.id} row={row} reason={reason} />
              ))}
            </ul>
          </div>
        )}
      </div>
      {option.type !== 'Assigned To' && (
        <p className="text-xs text-ui-text-3">{t('linkadd.direct')}</p>
      )}
      {current && !current.result && (
        <p role="alert" className="text-xs text-ui-err">
          {t('linkadd.checkFailed')}
        </p>
      )}
      {denied && (
        <p data-testid="link-not-permitted" className="text-xs text-amber-700 dark:text-amber-300">
          {t('dm.link.notPermitted')}
        </p>
      )}
      <LinkCheckNote check={current} t={t} />
      {selected && !denied && (
        <LinkRationaleField
          value={rationale}
          onChange={setRationale}
          disabled={busy}
          testId="link-add-rationale"
        />
      )}
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
        >
          {error}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {notice}
        <button
          type="submit"
          data-testid="link-add-submit"
          disabled={busy || !selected || forbidden || denied}
          className="btn-primary disabled:opacity-50"
        >
          <OutcomeIcon an="bag" signal={linked} /> {t('link.linkBtn')}
        </button>
      </div>
    </form>
  )
}
