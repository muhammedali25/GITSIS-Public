// ============================================================================
//  LinkRequirementsDialog.jsx — Bir ürün kalemine gereksinim bağlama (eski Bileşenler sayfasının
//  LinkRequirementsModal'ından taşındı). Çoklu seçim; seçim pencere AÇILINCA mevcut bağlardan
//  kurulur ve arka plandaki tazelemelerle sıfırlanmaz. Kaydederken fark, o anki gerçek bağlara
//  göre hesaplanır: eklenenler bu kaleme, kaldırılanlar hiçbir kaleme (null) bağlanır.
//  Sunucu atladığı (kilitli / başkasının düzenlediği) kayıtları döndürürse pencere açık kalır.
// ============================================================================
import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../../context/AppContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import Modal from '../../components/common/Modal.jsx'
import { Button, Input } from '../../components/ui/index.js'
import { componentKeyOf } from '../../utils/permissions.js'
import { errorText } from '../../utils/errors.js'
import { foldLoose } from '../../utils/search.js'

export default function LinkRequirementsDialog({ open, item, onClose, onSaved }) {
  const { t } = useLang()
  const app = useApp()
  const { can } = useAuth()
  const [selected, setSelected] = useState(() => new Set())
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [skipped, setSkipped] = useState([])
  const componentId = item?.id || null

  const requirements = useMemo(
    () =>
      (app?.requirements || []).filter((r) => can?.('read', componentKeyOf('requirement', r.type))),
    [app?.requirements, can],
  )
  const linkedIds = useMemo(() => {
    const ids = new Set()
    for (const r of requirements) if (componentId && r.componentId === componentId) ids.add(r.id)
    return ids
  }, [requirements, componentId])
  const linkedRef = useRef(linkedIds)
  useEffect(() => {
    linkedRef.current = linkedIds
  }, [linkedIds])

  useEffect(() => {
    if (!open) return
    setSelected(new Set(linkedRef.current))
    setQuery('')
    setError('')
    setSkipped([])
    setBusy(false)
  }, [open, componentId])

  const filtered = useMemo(() => {
    const q = foldLoose(query).trim()
    if (!q) return requirements
    return requirements.filter(
      (r) => foldLoose(r.text_id).includes(q) || foldLoose(r.title).includes(q),
    )
  }, [requirements, query])

  const toggle = (id) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const allSelected = filtered.length > 0 && filtered.every((r) => selected.has(r.id))
  const toggleAll = () =>
    setSelected((prev) => {
      const next = new Set(prev)
      for (const r of filtered) {
        if (allSelected) next.delete(r.id)
        else next.add(r.id)
      }
      return next
    })

  const save = async () => {
    if (busy || !componentId) return
    setBusy(true)
    setError('')
    setSkipped([])
    try {
      const linked = linkedRef.current
      const add = [...selected].filter((id) => !linked.has(id))
      const remove = [...linked].filter((id) => !selected.has(id))
      const out = []
      if (add.length) {
        const r = await app.linkRequirementsToComponent(componentId, add)
        if (Array.isArray(r?.skipped)) out.push(...r.skipped)
      }
      if (remove.length) {
        const r = await app.linkRequirementsToComponent(null, remove)
        if (Array.isArray(r?.skipped)) out.push(...r.skipped)
      }
      if (add.length || remove.length) onSaved?.()
      if (out.length) {
        setSkipped(out)
        setBusy(false)
        return
      }
      onClose?.()
    } catch (err) {
      setError(errorText(err, t, t('form.saveError')))
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={busy ? () => {} : onClose}
      title={t('comp.linkTitle', { name: item?.name || '' })}
      maxWidth="max-w-2xl"
      footer={
        <>
          <Button variant="primary" onClick={save} loading={busy} data-testid="pt-req-save">
            {t('comp.save')}
          </Button>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t('form.cancel')}
          </Button>
        </>
      }
    >
      <div className="space-y-3" data-testid="pt-req-dialog">
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          data-ot-arama=""
          placeholder={t('comp.linkSearch')}
          aria-label={t('comp.linkSearch')}
          data-testid="pt-req-search"
        />
        <div className="flex items-center justify-between gap-2 px-1">
          <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-ui-text-2">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={toggleAll}
              disabled={filtered.length === 0}
              data-testid="pt-req-all"
            />
            {t('comp.linkSelectAll')}
          </label>
          <span className="text-xs text-ui-text-3" data-testid="pt-req-count">
            {t('comp.linkSelectedCount', { n: selected.size })}
          </span>
        </div>
        <div className="max-h-[50vh] overflow-y-auto rounded-lg border border-ui-line">
          {filtered.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm text-ui-text-3">{t('comp.linkNoRows')}</p>
          ) : (
            <ul className="divide-y divide-ui-line">
              {filtered.map((r) => (
                <li key={r.id}>
                  <label className="flex min-h-[28px] cursor-pointer items-center gap-2 px-3 py-1.5 hover:bg-ui-surface-2">
                    <input
                      type="checkbox"
                      checked={selected.has(r.id)}
                      onChange={() => toggle(r.id)}
                      data-testid={`pt-req-row-${r.text_id || r.id}`}
                    />
                    <span className="font-mono text-xs text-ui-accent">{r.text_id}</span>
                    <span className="min-w-0 [overflow-wrap:anywhere] text-xs text-ui-text">
                      {r.title || '—'}
                    </span>
                    {r.componentId && r.componentId !== componentId && (
                      <span className="ml-auto shrink-0 text-xs font-semibold text-ui-warn">
                        {t('comp.linkedElsewhere')}
                      </span>
                    )}
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
        {error && (
          <p role="alert" className="text-xs font-medium text-ui-err">
            {error}
          </p>
        )}
        {skipped.length > 0 && (
          <div
            role="alert"
            data-testid="pt-req-skipped"
            className="rounded-lg border border-ui-line bg-ui-surface-2 px-3 py-2 text-sm text-ui-text"
          >
            <p className="font-semibold">{t('tur2.comp.skipped', { n: skipped.length })}</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              {skipped.map((it) => {
                const key = `p7.blocked.${it.code}`
                const label = t(key)
                return (
                  <li key={it.id} data-code={it.code}>
                    <span className="font-mono font-semibold">{it.textId || it.id}</span>
                    {' · '}
                    {label && label !== key ? label : it.message || it.code}
                    {it.holder?.name ? ` (${it.holder.name})` : ''}
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  )
}
