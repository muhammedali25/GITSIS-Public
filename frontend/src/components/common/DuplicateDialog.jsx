// ============================================================================
//  DuplicateDialog.jsx — 2b-2 (K-4, 3.5.11): "Çoğalt". Gereksinim ya da testi (tek ya da çok seçim)
//  YENİ kodla kopyalar. Kurallar kullanıcıya açıkça gösterilir: başlık adlandırma kuralı (sona / başa ekle
//  / değiştirme), kopya orijinalin belgedeki hemen arkasına konur, bağların kopyalanması (varsayılan
//  bağsız; üst gereksinim bağı ayrıca seçilir), onay durumu sıfırlanır.
//  Sunucu: POST /items/duplicate (kodlar asla kopyalanmaz; kopyalandığı madde izlenir).
// ============================================================================
import { useEffect, useState } from 'react'
import Modal from './Modal.jsx'
import { Button, Input, Select } from '../ui/index.js'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { useSafeAuth } from '../../hooks/useSafeAuth.js'
import { duplicateItems } from '../../services/tableService.js'
import { duplicateTitle, DEFAULT_PREFIX, DEFAULT_SUFFIX } from '../../utils/duplicate.js'
import { errorText } from '../../utils/errors.js'
import { skipReasonText } from '../../utils/bulkReasons.js'

export default function DuplicateDialog({
  open,
  onClose,
  entityType = 'requirement',
  rows = [],
  onDone,
}) {
  const { t } = useLang()
  const { projectId, refresh } = useApp()
  const { can } = useSafeAuth()
  const [mode, setMode] = useState('suffix')
  const [text, setText] = useState(DEFAULT_SUFFIX)
  const [place, setPlace] = useState(true)
  const [keepParent, setKeepParent] = useState(true)
  const [links, setLinks] = useState('none')
  // Aşama 6 (14 §11.3): alt ağaçla çoğaltma (yalnız gereksinim).
  const [subtree, setSubtree] = useState(false)
  const [maxDepth, setMaxDepth] = useState(20)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)

  useEffect(() => {
    if (open) {
      setMode('suffix')
      setText(DEFAULT_SUFFIX)
      setPlace(true)
      setKeepParent(true)
      setLinks('none')
      setSubtree(false)
      setMaxDepth(20)
      setError('')
      setResult(null)
    }
  }, [open])
  if (!open) return null

  const isReq = entityType === 'requirement'
  const rule = { titleMode: mode, titleText: mode === 'none' ? undefined : text }
  const canPlace = can('manage_documents')
  const placed = canPlace && place
  const canSatisfy = isReq && can('read', 'req-system') && can('link_satisfies', 'req-system')
  const canVerify =
    can('read', 'req-system') && can('read', 'test-system') && can('link_verifies', 'test-system')
  const linkOptions = ['none']
  if (canSatisfy) linkOptions.push('satisfies')
  if (canVerify) linkOptions.push('verifies')
  if (canSatisfy && canVerify) linkOptions.push('all')
  const copyLinks = placed && linkOptions.includes(links) ? links : 'none'
  const includeSubtree = placed && canSatisfy && subtree
  const sample = rows.slice(0, 4)

  const submit = async () => {
    setBusy(true)
    setError('')
    try {
      const out = await duplicateItems(projectId, {
        entityType,
        ids: rows.map((r) => r.id),
        options: {
          ...rule,
          placeInDocument: placed,
          ...(isReq ? { keepParent: placed && canSatisfy && keepParent } : {}),
          copyLinks,
          ...(includeSubtree ? { includeSubtree: true, maxDepth: Number(maxDepth) || 20 } : {}),
        },
      })
      setResult(out)
      await refresh?.()
      onDone?.(out)
    } catch (e) {
      setError(errorText(e, t, t('form.saveError')))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      persistent
      open={open}
      onClose={onClose}
      title={t('tbl2.dup.title')}
      subtitle={t('tbl2.dup.subtitle', { count: rows.length })}
      maxWidth="max-w-xl"
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button onClick={onClose} data-testid="dup-close">
            {result ? t('tbl2.close') : t('tbl2.cancel')}
          </Button>
          {!result && (
            <Button variant="primary" onClick={submit} loading={busy} data-testid="dup-submit">
              {t('tbl2.dup.submit', { n: rows.length })}
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-4" data-testid="duplicate-dialog">
        {error && (
          <div
            role="alert"
            className="rounded-md border border-ui-err/40 bg-ui-err-bg px-3 py-2 text-sm text-ui-err"
          >
            {error}
          </div>
        )}
        {!result && (
          <>
            <p className="text-sm text-ui-text-2">{t('tbl2.dup.intro')}</p>
            <fieldset className="space-y-2">
              <legend className="mb-1 text-xs font-semibold text-ui-text-2">
                {t('tbl2.dup.titleRule')}
              </legend>
              <div className="flex flex-wrap gap-2">
                <Select
                  aria-label={t('tbl2.dup.titleRule')}
                  value={mode}
                  onChange={(e) => {
                    setMode(e.target.value)
                    setText(e.target.value === 'prefix' ? DEFAULT_PREFIX : DEFAULT_SUFFIX)
                  }}
                  className="!w-auto"
                  data-testid="dup-mode"
                >
                  <option value="suffix">{t('tbl2.dup.mode.suffix')}</option>
                  <option value="prefix">{t('tbl2.dup.mode.prefix')}</option>
                  <option value="none">{t('tbl2.dup.mode.none')}</option>
                </Select>
                {mode !== 'none' && (
                  <Input
                    aria-label={t('tbl2.dup.text')}
                    value={text}
                    maxLength={60}
                    onChange={(e) => setText(e.target.value)}
                    className="!w-48"
                    data-testid="dup-text"
                  />
                )}
              </div>
              <ul
                className="rounded-md bg-ui-surface-2 px-3 py-2 text-[13px]"
                data-testid="dup-preview"
              >
                {sample.map((r) => (
                  <li key={r.id} className="flex items-baseline gap-2">
                    <span className="font-mono text-xs font-bold text-ui-accent-soft-fg">
                      {r.text_id}
                    </span>
                    <span aria-hidden="true">→</span>
                    <span className="min-w-0 truncate text-ui-text">
                      {duplicateTitle(r.title, rule) || t('tbl2.dup.noTitle')}
                    </span>
                    <span className="shrink-0 text-xs text-ui-text-3">{t('tbl2.dup.newCode')}</span>
                  </li>
                ))}
                {rows.length > sample.length && (
                  <li className="text-xs text-ui-text-3">
                    {t('tbl2.dup.more', { n: rows.length - sample.length })}
                  </li>
                )}
              </ul>
            </fieldset>
            <label className="flex items-start gap-2 text-sm text-ui-text">
              <input
                type="checkbox"
                checked={placed}
                disabled={!canPlace}
                onChange={(e) => setPlace(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[rgb(var(--ui-accent))]"
                data-testid="dup-place"
              />
              <span>
                {t('tbl2.dup.place')}
                <span className="block text-xs text-ui-text-3">{t('tbl2.dup.placeHint')}</span>
              </span>
            </label>
            <fieldset disabled={!placed}>
              <legend className="mb-1 text-xs font-semibold text-ui-text-2">
                {t('tbl2.dup.links')}
              </legend>
              <div className="space-y-1">
                {linkOptions.map((o) => (
                  <label key={o} className="flex items-center gap-2 text-sm text-ui-text">
                    <input
                      type="radio"
                      name="dup-links"
                      checked={copyLinks === o}
                      onChange={() => setLinks(o)}
                      className="h-4 w-4 accent-[rgb(var(--ui-accent))]"
                      data-testid={`dup-links-${o}`}
                    />
                    {t(
                      `tbl2.dup.links.${entityType === 'testcase' && o === 'verifies' ? 'testVerifies' : o}`,
                    )}
                  </label>
                ))}
              </div>
              {isReq && rows.some((r) => r.parentId) && (
                <label className="mt-2 flex items-center gap-2 text-sm text-ui-text">
                  <input
                    type="checkbox"
                    disabled={!canSatisfy}
                    checked={placed && canSatisfy && keepParent}
                    onChange={(e) => setKeepParent(e.target.checked)}
                    data-testid="dup-keep-parent"
                  />
                  {t('tbl2.dup.keepParent')}
                </label>
              )}
              <p className="mt-1 text-xs text-ui-text-3">
                {t(
                  !placed
                    ? 'tbl2.dup.unfiled'
                    : isReq
                      ? 'tbl2.dup.parentHint'
                      : 'tbl2.dup.testHint',
                )}
              </p>
            </fieldset>
            {isReq && (
              <fieldset className="space-y-1" disabled={!placed || !canSatisfy}>
                <label className="flex items-start gap-2 text-sm text-ui-text">
                  <input
                    type="checkbox"
                    checked={includeSubtree}
                    onChange={(e) => setSubtree(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[rgb(var(--ui-accent))]"
                    data-testid="dup-subtree"
                  />
                  <span>
                    {t('p6.dup.subtree')}
                    <span className="block text-xs text-ui-text-3">{t('p6.dup.subtreeHint')}</span>
                  </span>
                </label>
                {includeSubtree && (
                  <label className="ml-6 flex items-center gap-2 text-xs text-ui-text-2">
                    {t('p6.dup.maxDepth')}
                    <Input
                      type="number"
                      min={1}
                      max={50}
                      value={maxDepth}
                      onChange={(e) => setMaxDepth(e.target.value)}
                      className="!w-20"
                      data-testid="dup-max-depth"
                    />
                  </label>
                )}
              </fieldset>
            )}
            <ul className="list-disc space-y-0.5 pl-5 text-xs text-ui-text-3">
              <li>{t('tbl2.dup.note.approval')}</li>
              <li>{t('tbl2.dup.note.trace')}</li>
            </ul>
          </>
        )}
        {result && (
          <div data-testid="dup-result">
            <p className="mb-2 text-sm font-semibold text-ui-text">
              {t('tbl2.dup.done', {
                created: result.counts.created,
                skipped: result.counts.skipped,
              })}
            </p>
            <ul className="max-h-[40vh] divide-y divide-ui-line overflow-auto rounded-md border border-ui-line text-[13px]">
              {result.results.map((r) => (
                <li
                  key={r.sourceId}
                  className="flex flex-wrap items-baseline gap-2 px-3 py-1.5"
                  data-status={r.status}
                >
                  <span className="font-mono text-xs font-bold text-ui-text-3">
                    {r.sourceTextId}
                  </span>
                  <span aria-hidden="true">→</span>
                  {r.status === 'created' ? (
                    <>
                      <span
                        className="font-mono text-xs font-bold text-ui-accent-soft-fg"
                        data-testid="dup-new-code"
                      >
                        {r.textId}
                      </span>
                      {r.subtree && (
                        <span className="text-xs text-ui-text-3" data-testid="dup-subtree-info">
                          {t('p6.dup.subtreeInfo', { n: r.subtree.items, d: r.subtree.depth })}
                        </span>
                      )}
                      {r.copies?.length > 1 && (
                        <details className="basis-full text-xs" data-testid="dup-copies">
                          <summary className="cursor-pointer text-ui-text-2">
                            {t('p6.dup.copies', { n: r.copies.length })}
                          </summary>
                          <ul className="mt-1 space-y-0.5 font-mono">
                            {r.copies.map((c) => (
                              <li key={c.id} style={{ paddingLeft: `${(c.depth || 0) * 12}px` }}>
                                {c.sourceTextId} → {c.textId}
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}
                      {r.placement?.placed && (
                        <span className="text-xs text-ui-text-3">
                          {t('tbl2.dup.placed', { doc: r.placement.documentCode })}
                        </span>
                      )}
                      {(r.links?.satisfies > 0 || r.links?.verifies > 0) && (
                        <span className="text-xs text-ui-text-3">
                          {t('tbl2.dup.linksCopied', {
                            n: (r.links.satisfies || 0) + (r.links.verifies || 0),
                          })}
                        </span>
                      )}
                      {r.links?.skipped > 0 && (
                        <span className="text-xs text-ui-warn">
                          {t('tbl2.dup.linksSkipped', { n: r.links.skipped })}
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="text-xs font-semibold text-ui-warn">
                      {skipReasonText(r, t)}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  )
}
