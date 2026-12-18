// ============================================================================
//  RulesSection.jsx — "Kurallar": bağ tipi başına matris (satır = kaynak tip, sütun = hedef tip, onay kutusu =
//  izinli). Ağaç bağ tipinde ek olarak "birincil üst" işareti (★): hangi tipin hangi tipin ağaç üstü
//  olabileceği. Değişiklikler önce BEKLEYEN olarak birikir (alt çubuk: say, uygula, vazgeç); sıkılaştırma
//  mevcut kayıtları aykırı bırakıyorsa sunucunun 409 RULE_IN_USE ihlalleri gösterilir ve gerekçeyle zorlanır.
// ============================================================================
import { useMemo, useState } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import { Badge, Button, Tabs } from '../../../components/ui/index.js'
import { GLOSSARY_KEY } from '../../../utils/dataModel.js'
import { SectionCard, errText, typeName } from './dmShared.jsx'
import { applyRuleChanges, pendingToChanges } from './ruleOps.js'
import RuleForceDialog from './RuleForceDialog.jsx'
import { linkColors } from './ModelDiagram.jsx'

/** Bağ tipine göre matrisin satır ve sütun tipleri. */
export function matrixAxes(model, lt) {
  const reqs = model.reqTypes({ active: false })
  const tests = model.testTypes({ active: false })
  if (lt.definesTree) return { rows: reqs, cols: reqs }
  if (lt.countsAsVerification || lt.category === 'verification') return { rows: reqs, cols: tests }
  if (lt.category === 'glossary') return { rows: reqs, cols: [GLOSSARY_KEY] }
  return { rows: [...reqs, ...tests], cols: [...reqs, ...tests] }
}

const key = (a, b) => `${a}|${b}`

export default function RulesSection({ projectId, model, canManage, mutate }) {
  const { t, lang } = useLang()
  const [current, setCurrent] = useState(model.treeLinkType)
  // Bekleyen değişiklikler: bağ tipi -> { allowed: {from|to: bool}, primary: {from|to: bool} }
  const [pending, setPending] = useState({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [blocked, setBlocked] = useState(null) // [{ change, violations }]
  const colors = linkColors(model.linkTypes)

  const lt = model.linkType(current) || model.linkTypes[0]
  const axes = useMemo(() => (lt ? matrixAxes(model, lt) : { rows: [], cols: [] }), [model, lt])
  const rulesOf = (k) => model.rules.filter((r) => r.linkTypeKey === k)
  const nameOf = (k) => typeName(model, k, lang, t)

  const bucket = pending[lt?.key] || { allowed: {}, primary: {} }
  const effective = (from, to) => {
    const r = model.ruleFor(lt.key, from, to)
    const k = key(from, to)
    const allowed =
      bucket.allowed[k] !== undefined ? bucket.allowed[k] : Boolean(r && r.allowed !== false)
    const primary =
      bucket.primary[k] !== undefined ? bucket.primary[k] : Boolean(r?.isPrimaryParentRule)
    return {
      allowed,
      primary,
      exists: Boolean(r),
      dirty: bucket.allowed[k] !== undefined || bucket.primary[k] !== undefined,
    }
  }

  const setCell = (kind, from, to, value) => {
    const k = key(from, to)
    const r = model.ruleFor(lt.key, from, to)
    const base =
      kind === 'allowed' ? Boolean(r && r.allowed !== false) : Boolean(r?.isPrimaryParentRule)
    setPending((p) => {
      const b = {
        allowed: { ...(p[lt.key]?.allowed || {}) },
        primary: { ...(p[lt.key]?.primary || {}) },
      }
      if (value === base) delete b[kind][k]
      else b[kind][k] = value
      return { ...p, [lt.key]: b }
    })
    setNotice('')
  }

  const allChanges = useMemo(() => {
    const out = []
    for (const [lk, b] of Object.entries(pending)) {
      out.push(...pendingToChanges(lk, rulesOf(lk), b.allowed, b.primary))
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, model.rules])

  const describe = (c) => {
    const lk = model.linkName(c.linkTypeKey, 'forward', lang)
    const pair = `${nameOf(c.from)} → ${nameOf(c.to)}`
    const act =
      c.kind === 'create' && c.isPrimaryParentRule
        ? t('dm.rules.changeOpenPrimary')
        : c.allowed === true || c.kind === 'create'
          ? t('dm.rules.changeOpen')
          : c.allowed === false
            ? t('dm.rules.changeClose')
            : c.isPrimaryParentRule
              ? t('dm.rules.changePrimaryOn')
              : t('dm.rules.changePrimaryOff')
    return `${lk}: ${pair} — ${act}`
  }

  const apply = async (changes, opts = {}) => {
    const res = await mutate(() => applyRuleChanges(projectId, changes, opts))
    const keep = res.blocked.map((b) => b.change)
    // Uygulananları bekleyenlerden çıkar; engellenenler bekleyen kalır (zorlama penceresinden sonra).
    setPending((p) => {
      const next = {}
      for (const [lk, b] of Object.entries(p)) {
        const stillPending = pendingToChanges(lk, rulesOf(lk), b.allowed, b.primary).filter((c) =>
          keep.some((k) => k.linkTypeKey === c.linkTypeKey && k.from === c.from && k.to === c.to),
        )
        if (stillPending.length) {
          const nb = { allowed: {}, primary: {} }
          for (const c of stillPending) {
            const k = key(c.from, c.to)
            if (b.allowed[k] !== undefined) nb.allowed[k] = b.allowed[k]
            if (b.primary[k] !== undefined) nb.primary[k] = b.primary[k]
          }
          next[lk] = nb
        }
      }
      return next
    })
    return res
  }

  const save = async () => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const res = await apply(allChanges)
      if (res.blocked.length) setBlocked(res.blocked)
      else setNotice(t('dm.rules.saved', { n: res.applied }))
    } catch (err) {
      setError(errText(err, t))
    } finally {
      setBusy(false)
    }
  }

  if (!lt) return null
  const pendingCount = allChanges.length
  const treeType = Boolean(lt.definesTree)

  return (
    <SectionCard id="rules" title={t('dm.rules.title')} desc={t('dm.rules.desc')}>
      <div className="mt-3 overflow-x-auto">
        <Tabs
          variant="segment"
          idPrefix="dmrule"
          ariaLabel={t('dm.rules.pickLink')}
          value={lt.key}
          onChange={setCurrent}
          testIdPrefix="rule-link-"
          tabs={model.linkTypes.map((l) => ({
            key: l.key,
            label: model.linkName(l.key, 'forward', lang),
            content: (
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="inline-block h-1 w-3.5 rounded"
                  style={{ backgroundColor: colors[l.key] }}
                />
                {model.linkName(l.key, 'forward', lang)}
                {pending[l.key] &&
                  pendingToChanges(
                    l.key,
                    rulesOf(l.key),
                    pending[l.key].allowed,
                    pending[l.key].primary,
                  ).length > 0 && (
                    <span aria-hidden="true" className="text-ui-warn">
                      ●
                    </span>
                  )}
              </span>
            ),
          }))}
        />
      </div>

      <p className="mt-2 text-[13px] text-ui-text-2" data-testid="rules-explain">
        {t(`dm.rules.explain.${lt.category}`, { link: model.linkName(lt.key, 'forward', lang) })}
        {treeType && ` ${t('dm.rules.explainTree')}`}
      </p>

      <div className="mt-2 overflow-x-auto rounded-md border border-ui-line">
        <table
          className="w-full border-collapse text-[12px]"
          aria-label={t('dm.rules.matrix', { link: model.linkName(lt.key, 'forward', lang) })}
          data-testid="rules-matrix"
        >
          <thead>
            <tr>
              <th
                scope="col"
                className="sticky left-0 z-10 w-44 border-b border-r border-ui-line bg-ui-surface-2 px-2 py-1.5 text-left text-xs font-bold uppercase tracking-wide text-ui-text-3"
              >
                {t('dm.rules.fromTo')}
              </th>
              {axes.cols.map((c) => (
                <th
                  key={c}
                  scope="col"
                  data-testid={`rules-col-${c}`}
                  className="min-w-[88px] border-b border-ui-line bg-ui-surface-2 px-1.5 py-1.5 text-center align-bottom text-xs font-semibold leading-tight text-ui-text-2"
                >
                  {nameOf(c)}
                  {model.itemType(c)?.isActive === false && (
                    <div className="mt-0.5">
                      <Badge tone="neutral">{t('dm.inactive')}</Badge>
                    </div>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {axes.rows.map((from) => (
              <tr key={from}>
                <th
                  scope="row"
                  className="sticky left-0 z-10 border-b border-r border-ui-line bg-ui-surface-2 px-2 py-1.5 text-left text-[12px] font-semibold text-ui-text"
                >
                  {nameOf(from)}
                  {model.itemType(from)?.isActive === false && (
                    <span className="ml-1">
                      <Badge tone="neutral">{t('dm.inactive')}</Badge>
                    </span>
                  )}
                </th>
                {axes.cols.map((to) => {
                  const e = effective(from, to)
                  const pair = `${nameOf(from)} → ${nameOf(to)}`
                  return (
                    <td
                      key={to}
                      data-testid={`rule-cell-${from}|${to}`}
                      data-allowed={e.allowed ? 'true' : 'false'}
                      data-dirty={e.dirty ? 'true' : 'false'}
                      className={`border-b border-ui-line px-1.5 py-1 text-center ${e.dirty ? 'bg-ui-warn-bg' : ''}`}
                    >
                      <div className="flex items-center justify-center gap-1.5">
                        <label className="ui-check-hit">
                          <input
                            type="checkbox"
                            checked={e.allowed}
                            disabled={!canManage || busy}
                            onChange={(ev) => setCell('allowed', from, to, ev.target.checked)}
                            aria-label={t('dm.rules.cellAllowed', { pair })}
                            data-testid={`rule-allowed-${from}|${to}`}
                          />
                        </label>
                        {treeType && (
                          <button
                            type="button"
                            aria-pressed={e.primary}
                            aria-label={t('dm.rules.cellPrimary', { pair })}
                            title={t('dm.rules.primaryHelp')}
                            disabled={!canManage || busy || !e.allowed}
                            onClick={() => setCell('primary', from, to, !e.primary)}
                            data-testid={`rule-primary-${from}|${to}`}
                            className={`ui-focus min-w-6 rounded px-1 text-[14px] leading-none disabled:opacity-30 ${
                              e.primary ? 'text-ui-accent' : 'text-ui-text-3'
                            }`}
                          >
                            {e.primary ? '★' : '☆'}
                          </button>
                        )}
                      </div>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {treeType && <p className="mt-1.5 text-xs text-ui-text-3">{t('dm.rules.legendPrimary')}</p>}

      {error && (
        <p
          role="alert"
          className="mt-2 text-[13px] font-medium text-ui-err"
          data-testid="rules-error"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="mt-2 text-[13px] font-medium text-ui-ok"
          data-testid="rules-notice"
        >
          {notice}
        </p>
      )}

      {canManage && pendingCount > 0 && (
        <div
          role="region"
          aria-label={t('dm.rules.pendingBar')}
          data-testid="rules-pending"
          className="sticky bottom-0 mt-3 rounded-md border border-ui-warn/40 bg-ui-warn-bg px-3 py-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[13px] font-semibold text-ui-text" data-testid="rules-pending-count">
              {t('dm.rules.pending', { n: pendingCount })}
            </p>
            <div className="flex gap-2">
              <Button
                size="sm"
                onClick={() => setPending({})}
                disabled={busy}
                data-testid="rules-discard"
              >
                {t('dm.rules.discard')}
              </Button>
              <Button
                size="sm"
                variant="primary"
                loading={busy}
                onClick={save}
                data-testid="rules-apply"
              >
                {t('dm.rules.apply')}
              </Button>
            </div>
          </div>
          <ul
            className="mt-1 max-h-24 list-disc space-y-0.5 overflow-auto pl-5 text-xs text-ui-text-2"
            data-testid="rules-pending-list"
          >
            {allChanges.map((c) => (
              <li key={`${c.linkTypeKey}|${c.from}|${c.to}`}>{describe(c)}</li>
            ))}
          </ul>
        </div>
      )}

      <RuleForceDialog
        model={model}
        blocked={blocked}
        onClose={() => setBlocked(null)}
        onForce={async (reason) => {
          const res = await apply(
            blocked.map((b) => b.change),
            { force: true, reason },
          )
          setBlocked(null)
          if (!res.blocked.length) setNotice(t('dm.rules.savedForced'))
        }}
      />
    </SectionCard>
  )
}
