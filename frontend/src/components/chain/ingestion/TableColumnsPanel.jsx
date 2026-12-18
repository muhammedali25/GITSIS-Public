// ============================================================================
//  TableColumnsPanel.jsx — 2.2: içe aktarmada "Tablo sütunları".
//  Seçilen kaynak dosyadaki başlık satırlı tablolar (POST /ingestion/tables) listelenir; kullanıcı her
//  sütunun nereye aktarılacağını seçer (madde numarası, gereksinim metni, tür, bölüm, doğrulama yöntemi,
//  mevcut ya da yeni öznitelik, alma). Seçim `tableMaps` olarak içe almaya gider; kural seti
//  kaydetmek gerekmez. Tablo yoksa bölüm hiç görünmez.
// ============================================================================
import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { useLang } from '../../../context/LanguageContext.jsx'
import * as chain from '../../../services/chainService.js'
import { entityAttrDefs } from '../../../utils/viewConfig.js'

const SINGLE = ['id', 'text', 'kind', 'section', 'method']
const BASE_ROLES = ['id', 'text', 'kind', 'section', 'method']
const NO_TABLES = []

const normHead = (s) =>
  String(s || '')
    .toLocaleLowerCase('tr')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ı/g, 'i')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** Sunucunun önerdiği rolü seçim değerine çevirir; öznitelikte aynı adlı mevcut tanım önce gelir. */
function initialRole(col, defs) {
  if (col.role !== 'attribute') return col.role || 'ignore'
  const h = normHead(col.header)
  const hit = defs.find((d) => d.key === col.key || (h && normHead(d.label) === h))
  return hit ? `attr:${hit.key}` : 'new'
}

/** Gruptaki seçimlerden sunucunun beklediği tablo eşlemesini kurar (metin sütunu yoksa null). */
export function buildTableMap(group, roles, defLabels = {}) {
  const columns = { attributes: [] }
  const usedKeys = new Set()
  for (const col of group.columns) {
    const role = roles[col.index] || 'ignore'
    if (role === 'ignore') continue
    if (['id', 'text', 'kind', 'section'].includes(role)) columns[role] = col.ref
    else if (role === 'method')
      columns.attributes.push({ column: col.ref, target: 'plannedVerificationMethod' })
    else if (role.startsWith('attr:')) {
      const key = role.slice(5)
      usedKeys.add(key)
      const label = String(defLabels[key] || '').slice(0, 100)
      // Mevcut tanımın adı yalnız ayıklama ekranında gösterilir; tanım değişmez.
      columns.attributes.push({ column: col.ref, key, ...(label ? { label } : {}) })
    } else if (role === 'new') {
      let key = col.key || `sutun_${col.index + 1}`
      if (usedKeys.has(key)) key = `${key}_${col.index + 1}`.slice(0, 64)
      usedKeys.add(key)
      columns.attributes.push({
        column: col.ref,
        key,
        label: col.label || col.header || key,
      })
    }
  }
  if (columns.text === undefined) return null
  return { headerRow: true, rowsAreClauses: true, columns }
}

export default function TableColumnsPanel({
  projectId,
  sourceDocumentId,
  attributeDefs,
  onChange,
}) {
  const { t } = useLang()
  const defs = useMemo(() => entityAttrDefs(attributeDefs, 'requirement'), [attributeDefs])
  const defLabels = useMemo(() => Object.fromEntries(defs.map((d) => [d.key, d.label])), [defs])
  const [info, setInfo] = useState(null) // { docId, tables, truncated }
  const [choices, setChoices] = useState({}) // groupId -> { on, roles: {index: value} }

  useEffect(() => {
    setInfo(null)
    setChoices({})
    if (!sourceDocumentId) return undefined
    let off = false
    Promise.resolve()
      .then(() => chain.detectTables(projectId, sourceDocumentId))
      .then((r) => {
        if (off) return
        const tables = Array.isArray(r?.tables) ? r.tables : []
        setInfo({ docId: sourceDocumentId, tables, truncated: Boolean(r?.truncated) })
        const next = {}
        for (const g of tables) {
          const roles = {}
          for (const c of g.columns || []) roles[c.index] = initialRole(c, defs)
          next[g.id] = { on: Boolean(g.suggested), roles }
        }
        setChoices(next)
      })
      // Öneri alınamazsa bölüm görünmez; içe alma yerleşik kurallarla sürer.
      .catch(() => {
        if (!off) setInfo({ docId: sourceDocumentId, tables: [], truncated: false })
      })
    return () => {
      off = true
    }
    // Tanımlar değişince seçimler sıfırlanmaz; ilk öneri yükleme anındaki tanımlarla yapılır.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, sourceDocumentId])

  const tables = info?.docId === sourceDocumentId ? info.tables : NO_TABLES
  const maps = useMemo(() => {
    const out = []
    let invalid = false
    for (const g of tables) {
      const ch = choices[g.id]
      if (!ch?.on) continue
      const m = buildTableMap(g, ch.roles, defLabels)
      if (m) out.push(m)
      else invalid = true
    }
    return { maps: out, invalid }
  }, [tables, choices, defLabels])

  // Görünen sütun seçimleriyle Başlat'ın göndereceği eşlemeler aynı anda güncellenir.
  // Pasif etkiyi beklemek, ilk çizimden hemen sonraki tıklamada eski/null eşleme gönderirdi.
  useLayoutEffect(() => {
    onChange?.(maps.maps.length ? maps.maps : null, !maps.invalid)
  }, [maps, onChange])

  if (!tables.length) return null

  const setRole = (gid, index, value) =>
    setChoices((cur) => {
      const ch = cur[gid]
      const roles = { ...ch.roles }
      // Tekil roller (ve aynı mevcut öznitelik) yalnız bir sütunda olur: önceki sahibi "Alma"ya düşer.
      if (SINGLE.includes(value) || value.startsWith('attr:'))
        for (const k of Object.keys(roles)) if (roles[k] === value) roles[k] = 'ignore'
      roles[index] = value
      return { ...cur, [gid]: { ...ch, roles } }
    })
  const toggle = (gid, on) => setChoices((cur) => ({ ...cur, [gid]: { ...cur[gid], on } }))

  return (
    <section
      aria-labelledby="tblcols-h"
      data-testid="table-columns"
      className="rounded-lg border border-ui-line bg-ui-surface px-3 py-2.5"
    >
      <h2 id="tblcols-h" className="text-[13px] font-bold text-ui-text">
        {t('chain.ing.cols.title')}
      </h2>
      <p className="mt-0.5 text-[12px] text-ui-text-3">{t('chain.ing.cols.hint')}</p>
      {tables.map((g) => {
        const ch = choices[g.id] || { on: false, roles: {} }
        const noText = ch.on && !Object.values(ch.roles).includes('text')
        return (
          <fieldset
            key={g.id}
            data-testid={`table-group-${g.id}`}
            className="mt-2 rounded-md border border-ui-line px-3 py-2"
          >
            <legend className="sr-only">{g.headers.filter(Boolean).join(' · ')}</legend>
            <label className="flex items-start gap-2 text-[13px] font-semibold text-ui-text">
              <input
                type="checkbox"
                checked={ch.on}
                onChange={(e) => toggle(g.id, e.target.checked)}
                data-testid={`table-use-${g.id}`}
                className="mt-0.5"
              />
              <span>
                {t('chain.ing.cols.use')}
                <span className="block text-[12px] font-normal text-ui-text-3">
                  {g.headers.filter(Boolean).join(' · ')} —{' '}
                  {t('chain.ing.cols.meta', { rows: g.bodyRows, tables: g.tables })}
                </span>
                {g.revisionLike && (
                  <span className="block text-[12px] font-normal text-ui-warn">
                    {t('chain.ing.cols.revision')}
                  </span>
                )}
              </span>
            </label>
            {ch.on && (
              <table className="mt-2 w-full table-fixed border-collapse text-left text-[13px]">
                <thead className="text-[11px] font-bold uppercase tracking-wide text-ui-text-3">
                  <tr className="border-b border-ui-line">
                    <th scope="col" className="w-1/4 py-1 pr-2">
                      {t('chain.ing.cols.column')}
                    </th>
                    <th scope="col" className="py-1 pr-2">
                      {t('chain.ing.cols.sample')}
                    </th>
                    <th scope="col" className="w-[240px] py-1">
                      {t('chain.ing.cols.target')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {g.columns.map((c) => {
                    const name = c.header || t('chain.ing.cols.unnamed', { n: c.index + 1 })
                    const samples = (g.sample || [])
                      .map((row) => row[c.index])
                      .filter(Boolean)
                      .slice(0, 2)
                    return (
                      <tr key={c.index} className="border-b border-ui-line last:border-b-0">
                        <td className="break-words py-1 pr-2 align-top font-semibold text-ui-text">
                          {name}
                        </td>
                        <td className="py-1 pr-2 align-top text-[12px] text-ui-text-2">
                          {samples.length ? (
                            samples.map((s, i) => (
                              <span key={i} className="block truncate" title={s}>
                                {s}
                              </span>
                            ))
                          ) : (
                            <span className="text-ui-text-3">—</span>
                          )}
                        </td>
                        <td className="py-1 align-top">
                          <select
                            value={ch.roles[c.index] || 'ignore'}
                            onChange={(e) => setRole(g.id, c.index, e.target.value)}
                            aria-label={t('chain.ing.cols.targetFor', { name })}
                            data-testid={`table-role-${g.id}-${c.index}`}
                            className="ui-focus h-8 w-full rounded-md border border-ui-field bg-ui-surface px-2 text-[13px] text-ui-text"
                          >
                            {BASE_ROLES.map((r) => (
                              <option key={r} value={r}>
                                {t(`chain.ing.cols.role.${r}`)}
                              </option>
                            ))}
                            <optgroup label={t('chain.ing.cols.attributes')}>
                              {defs.map((d) => (
                                <option key={d.key} value={`attr:${d.key}`}>
                                  {d.label || d.key}
                                </option>
                              ))}
                              <option value="new">{t('chain.ing.cols.role.new', { name })}</option>
                            </optgroup>
                            <option value="ignore">{t('chain.ing.cols.role.ignore')}</option>
                          </select>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
            {noText && (
              <p role="alert" className="mt-1 text-[12px] font-semibold text-ui-err">
                {t('chain.ing.cols.needText')}
              </p>
            )}
          </fieldset>
        )
      })}
      {info?.truncated && (
        <p className="mt-1 text-[12px] text-ui-text-3">{t('chain.ing.cols.truncated')}</p>
      )}
    </section>
  )
}
