// ============================================================================
//  LinkDropDialog.jsx — Sürükle-bırak (ya da seç + "Bağla") sonrası açılan küçük pencere (A4).
//    1) POST /links/check-bulk  (yazmaz): bu çift(ler) için İZİNLİ bağ tipleri — her çift iki yönde;
//       engellenen çiftler nedenleriyle (izin, onaylı-kilitli uç, görünmeyen uç, kural yok, zaten bağlı)
//    2) tip + yön seçilir, "Bağ kur" → POST /links/bulk (tek transaction; engellenen çiftler raporlanır;
//       "hiçbiri kurulmasın" seçeneği = abortOnError)
//    3) sonuç özeti: kurulan / atlanan / engellenen (neden kodlarıyla), ağaç üstü (birincil Satisfies)
//       olarak benimsenen bağlar; "Geri al" toplu işlemi sunucuda atomik olarak tersine çevirir.
//  Sunucu kuralları (veri modeli, izin, hiyerarşi) burada YENİDEN YAZILMAZ; yalnız sunucunun yanıtı gösterilir.
// ============================================================================
import { useEffect, useMemo, useRef, useState } from 'react'
import LinkRationaleField from './LinkRationaleField.jsx'
import Modal from '../common/Modal.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import useDataModel from '../../hooks/useDataModel.js'
import { Button } from '../ui/index.js'
import {
  BULK_LINK_LIMITS,
  checkLinksBulk,
  createLinksBulk,
  undoLinksBulk,
} from '../../services/linkOpsService.js'
import {
  bulkBody,
  exceedsBulkLimit,
  optionsFromPairs,
  workbenchPairs,
  treeParentCount,
  undoIds,
  unlinkablePairs,
} from '../../utils/linkWorkbench.js'
import LinkRelationPreview from './LinkRelationPreview.jsx'
import { flowEnds } from './linkFlow.js'
import { prefersReducedMotion } from '../../utils/motion.js'

/** Neden kodu → çevrilmiş metin; bilinmeyen kodda sunucu metni (varsa), yoksa kodun kendisi. */
export function reasonText(t, code, fallback = '') {
  const key = ['BULK_UNDO_EXPIRED', 'BULK_UNDO_CHANGED'].includes(code)
    ? `err.${code}`
    : `lw.reason.${code}`
  const out = t(key)
  return out !== key ? out : fallback || String(code || '')
}

function PairLine({ s, t, rows, code, text }) {
  const label = (id) => rows.get(id)?.code || '—'
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 text-[13px]" data-code={code}>
      <span className="font-mono text-xs font-bold text-ui-text">
        {label(s.sourceId || s.fromId)} · {label(s.targetId || s.toId)}
      </span>
      <span className="text-ui-text-2">{text ?? reasonText(t, code)}</span>
    </li>
  )
}

export default function LinkDropDialog(props) {
  if (!props.open) return null
  const { projectId, sourceIds, targetId } = props
  return <DropSession key={JSON.stringify([projectId, sourceIds, targetId])} {...props} />
}

function DropSession({
  open,
  projectId,
  sourceIds,
  targetId,
  rowsById, // Map<id, { code, title, type }>
  onClose,
  onChanged, // oluşan / geri alınan bağlardan sonra çağrılır (liste yenilenir)
  directions,
  showFlow = false,
  requireExplicitChoice = false,
  // Önceden seçilecek bağ tipi (belge haritasından açılan "Bağ kur"); izinli seçenek yoksa ilk seçenek.
  preferredType = '',
  // Önceden seçilecek yön ('forward' | 'reverse'); tip iki yönde de izinliyse bu yön seçilir (belge
  // haritasında satisfies / verifies için madde bağı TO belgesinden FROM belgesine kurulur: 'reverse').
  preferredDirection = '',
}) {
  const { t } = useLang()
  const { model } = useDataModel()
  const [phase, setPhase] = useState('checking') // checking | choose | creating | result | error
  const [pairs, setPairs] = useState([])
  const [error, setError] = useState('')
  const [chosen, setChosen] = useState('')
  const [abortOnError, setAbortOnError] = useState(false)
  // D1: isteğe bağlı ortak bağ gerekçesi.
  const [rationale, setRationale] = useState('')
  const [result, setResult] = useState(null) // { ...201 gövdesi } | { failed: true, ...hata gövdesi }
  const [preCodes, setPreCodes] = useState(() => new Map()) // 'from|to' → denetimde bilinen engel kodu
  const [undo, setUndo] = useState(null) // { running, remaining: [], done: n, failed: [{id,code,text}] }
  const alive = useRef(true)
  const modelRef = useRef(model)
  modelRef.current = model
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  // Açılışta TEK denetim isteği (fare hareketiyle istek yok): kaynaklar × hedef.
  const sourceKey = sourceIds?.join('|')
  useEffect(() => {
    if (!open || !targetId || !sourceIds?.length) return undefined
    let stop = false
    setPhase('checking')
    setPairs([])
    setError('')
    setResult(null)
    setUndo(null)
    setAbortOnError(false)
    setRationale('')
    checkLinksBulk(projectId, { sourceIds, targetIds: [targetId] })
      .then((res) => {
        if (stop) return
        const sources = new Set(sourceIds)
        const ps = workbenchPairs(res?.pairs, directions).filter(
          (p) => sources.has(p.sourceId) && p.targetId === targetId,
        )
        if (new Set(ps.map((p) => p.sourceId)).size !== sources.size || ps.length !== sources.size)
          throw new Error(t('lw.dlg.checkError'))
        setPairs(ps)
        const opts = optionsFromPairs(
          ps,
          modelRef.current.linkTypes.map((l) => l.key),
        )
        const preferred = preferredType
          ? (preferredDirection &&
              opts.find((o) => o.type === preferredType && o.direction === preferredDirection)) ||
            opts.find((o) => o.type === preferredType)
          : null
        setChosen(requireExplicitChoice && opts.length > 1 ? '' : (preferred || opts[0])?.key || '')
        setPhase('choose')
      })
      .catch((err) => {
        if (stop) return
        setError(err?.message || t('lw.dlg.checkError'))
        setPhase('error')
      })
    return () => {
      stop = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    open,
    projectId,
    directions,
    requireExplicitChoice,
    preferredType,
    preferredDirection,
    targetId,
    sourceKey,
  ])

  const typeOrder = useMemo(() => model.linkTypes.map((l) => l.key), [model])
  const options = useMemo(() => optionsFromPairs(pairs, typeOrder), [pairs, typeOrder])
  const option = options.find((o) => o.key === chosen) || null
  const unlinkableAll = useMemo(() => {
    if (option || options.length) return unlinkablePairs(pairs, option)
    return pairs
      .filter((p) => !p.existing?.length)
      .map((p) => ({
        sourceId: p.sourceId,
        targetId: p.targetId,
        code: p.blocked?.[0]?.code || 'NO_RULE',
      }))
  }, [pairs, option, options.length])
  // Sunucuda "zaten bağlı" çiftler ATLANIR (skipped); yalnız engellenenler (blocked) "hepsi ya da hiçbiri"yi tetikler.
  const unlinkable = useMemo(
    () => unlinkableAll.filter((u) => u.code !== 'ALREADY_LINKED'),
    [unlinkableAll],
  )
  const alreadyLinkedPairs = useMemo(
    () => unlinkableAll.filter((u) => u.code === 'ALREADY_LINKED'),
    [unlinkableAll],
  )
  const existing = useMemo(
    () =>
      pairs.flatMap((p) =>
        (p.existing || []).map((e) => ({ ...e, sourceId: p.sourceId, targetId: p.targetId })),
      ),
    [pairs],
  )
  const target = rowsById.get(targetId)
  const showChoices = options.length > 1
  const singlePair = sourceIds.length === 1

  const tooMany = exceedsBulkLimit(pairs)
  const cannotCreate = !option || tooMany || (abortOnError && unlinkable.length > 0)
  const create = async () => {
    if (cannotCreate) return
    setPhase('creating')
    // Sunucu bazı engelleri kodsuz döndürür (örn. 403 kilitli uç): çiftin ön denetimdeki kodu kullanılır.
    setPreCodes(
      new Map(
        unlinkable.map((u) => [
          option.direction === 'reverse'
            ? `${u.targetId}|${u.sourceId}`
            : `${u.sourceId}|${u.targetId}`,
          u.code,
        ]),
      ),
    )
    try {
      const res = await createLinksBulk(
        projectId,
        bulkBody(option, pairs, { abortOnError, rationale }),
      )
      if (!alive.current) return
      setResult(res)
      setPhase('result')
      onChanged?.(res)
    } catch (err) {
      if (!alive.current) return
      const d = err?.data || {}
      // 409 NO_LINKS_CREATED / BULK_LINK_BLOCKED: gövde engellenen ve atlanan çiftleri taşır.
      if (d.blocked || d.skipped) {
        setResult({
          failed: true,
          code: err.code,
          message: err.message,
          blocked: d.blocked || [],
          skipped: d.skipped || [],
          created: [],
        })
        setPhase('result')
      } else {
        setError(err?.message || t('lw.dlg.createError'))
        setPhase('error')
      }
    }
  }

  const doUndo = async () => {
    const ids = undo?.remaining || undoIds(result)
    if (!ids.length || !result?.batchId) return
    setUndo({ running: true, remaining: ids, done: undo?.done || 0, failed: [] })
    try {
      await undoLinksBulk(projectId, result.batchId)
      if (!alive.current) return
      setUndo({ running: false, remaining: [], done: undoIds(result).length, failed: [] })
      onChanged?.()
    } catch (err) {
      if (!alive.current) return
      // Atomik ret: hiçbir bağı yerelde kaldırma; aynı işlemi yeniden dene.
      setUndo({
        running: false,
        remaining: ids,
        done: 0,
        failed: [{ id: result.batchId, code: err?.code || null, text: err?.message || '' }],
      })
    }
  }

  const close = () => {
    if (phase !== 'creating' && !undo?.running) onClose?.()
  }
  const rowsMap = rowsById
  const [start, end] =
    showFlow && result?.created?.length === 1 && !undo?.done
      ? flowEnds(result.created[0]).map((id) => rowsMap.get(id)?.code)
      : []

  const title =
    target && !singlePair
      ? t('lw.dlg.title', { n: sourceIds?.length || 0, target: target.code })
      : t('lw.dlg.titleNoTarget')

  const footer =
    phase === 'result' ? (
      <>
        {!result?.failed &&
          result?.batchId &&
          undoIds(result).length > 0 &&
          (undo?.remaining?.length ?? 1) > 0 && (
            <Button onClick={doUndo} loading={undo?.running} data-testid="lw-undo">
              {t('lw.undo.button')}
            </Button>
          )}
        <Button variant="primary" onClick={close} data-testid="lw-dlg-close">
          {t('common.close')}
        </Button>
      </>
    ) : (
      <>
        {phase === 'choose' && (
          <Button
            variant="primary"
            onClick={create}
            disabled={cannotCreate}
            data-testid="lw-dlg-create"
          >
            {option && !singlePair
              ? t('lw.dlg.create', { n: option.pairs.length })
              : t('lw.dlg.createNone')}
          </Button>
        )}
        <Button onClick={close} data-testid="lw-dlg-cancel">
          {t('form.cancel')}
        </Button>
      </>
    )

  return (
    <Modal
      open={open}
      onClose={close}
      title={title}
      subtitle={singlePair ? undefined : t('lw.dlg.sub')}
      maxWidth="max-w-2xl"
      persistent
      footer={footer}
    >
      <div className="space-y-3 text-[13px]" data-testid="lw-dialog" data-phase={phase}>
        {phase === 'checking' && (
          <p role="status" className="text-ui-text-3" data-testid="lw-dlg-checking">
            {t('lw.dlg.checking')}
          </p>
        )}
        {phase === 'error' && (
          <p
            role="alert"
            className="rounded-md border border-ui-err/40 bg-ui-err-bg px-3 py-2 text-ui-err"
          >
            <span aria-hidden="true">⚠ </span>
            {error}
          </p>
        )}

        {(phase === 'choose' || phase === 'creating') && (
          <>
            {tooMany && (
              <p
                role="alert"
                className="rounded-md border border-ui-warn/40 bg-ui-warn-bg px-3 py-2 text-ui-text"
                data-testid="lw-dlg-toomany"
              >
                <span aria-hidden="true">⚠ </span>
                {t('lw.dlg.tooMany', { n: pairs.length, max: BULK_LINK_LIMITS.create })}
              </p>
            )}
            {options.length === 0 ? (
              <p
                role="alert"
                className="rounded-md border border-ui-warn/40 bg-ui-warn-bg px-3 py-2 text-ui-text"
                data-testid="lw-dlg-none"
              >
                <span aria-hidden="true">⊘ </span>
                {t('lw.dlg.noTypes')}
              </p>
            ) : (
              <fieldset
                className="min-w-0 space-y-2 sm:max-h-80 sm:overflow-y-auto sm:pr-1"
                disabled={phase === 'creating'}
                data-testid="lw-options"
              >
                {showChoices && (
                  <legend className="mb-1 text-xs font-semibold text-ui-text-2">
                    {t('lw.dlg.pickType')}
                  </legend>
                )}
                {options.map((o) => {
                  const Container = showChoices ? 'label' : 'div'
                  return (
                    <Container
                      key={o.key}
                      className={
                        showChoices
                          ? `flex cursor-pointer items-start gap-2 rounded-md border px-3 py-1.5 ${
                              chosen === o.key
                                ? 'border-ui-accent bg-ui-accent-soft'
                                : 'border-ui-line bg-ui-surface'
                            }`
                          : 'flex items-start'
                      }
                      data-testid={`lw-opt-${o.type}-${o.direction}`}
                    >
                      {showChoices && (
                        <input
                          type="radio"
                          name="lw-link-type"
                          checked={chosen === o.key}
                          onChange={() => {
                            setChosen(o.key)
                            setAbortOnError(false)
                          }}
                          className="mt-0.5 accent-[rgb(var(--ui-accent))]"
                        />
                      )}
                      <span className="min-w-0 flex-1 space-y-3">
                        {!singlePair && (
                          <span className="block text-xs font-semibold text-ui-text-2">
                            {t('lw.dlg.pairsOk', { n: o.pairs.length, total: pairs.length })}
                          </span>
                        )}
                        {o.pairs.map((pair) => (
                          <LinkRelationPreview
                            key={pair.fromId + '|' + pair.toId}
                            type={o.type}
                            from={rowsMap.get(pair.fromId)}
                            to={rowsMap.get(pair.toId)}
                          />
                        ))}
                      </span>
                    </Container>
                  )
                })}
              </fieldset>
            )}

            {unlinkable.length > 0 && (
              <div data-testid="lw-dlg-blocked">
                <p className="mb-1 text-xs font-semibold text-ui-text-2">
                  {t('lw.dlg.blocked', { n: unlinkable.length })}
                </p>
                <ul className="space-y-0.5 rounded-md border border-ui-line bg-ui-surface-2 px-3 py-2">
                  {unlinkable.slice(0, 40).map((u) => (
                    <PairLine
                      key={`${u.sourceId}|${u.targetId}`}
                      s={u}
                      t={t}
                      rows={rowsMap}
                      code={u.code}
                    />
                  ))}
                  {unlinkable.length > 40 && (
                    <li className="text-xs text-ui-text-3">…{unlinkable.length - 40}</li>
                  )}
                </ul>
              </div>
            )}
            {alreadyLinkedPairs.length > 0 && (
              <div data-testid="lw-dlg-skipped">
                <p className="mb-1 text-xs font-semibold text-ui-text-2">
                  {t('lw.dlg.skipped', { n: alreadyLinkedPairs.length })}
                </p>
                <ul className="space-y-0.5 rounded-md border border-ui-line bg-ui-surface-2 px-3 py-2">
                  {alreadyLinkedPairs.slice(0, 40).map((u) => (
                    <PairLine
                      key={`${u.sourceId}|${u.targetId}`}
                      s={u}
                      t={t}
                      rows={rowsMap}
                      code={u.code}
                    />
                  ))}
                  {alreadyLinkedPairs.length > 40 && (
                    <li className="text-xs text-ui-text-3">…{alreadyLinkedPairs.length - 40}</li>
                  )}
                </ul>
              </div>
            )}
            {options.length === 0 && existing.length > 0 && (
              <div>
                <p className="mb-1 text-xs font-semibold text-ui-text-2">{t('lw.dlg.existing')}</p>
                <ul className="space-y-0.5 rounded-md border border-ui-line bg-ui-surface-2 px-3 py-2">
                  {existing.slice(0, 20).map((e) => (
                    <li key={e.linkId} className="py-2">
                      <LinkRelationPreview
                        type={e.type}
                        from={rowsMap.get(e.fromId)}
                        to={rowsMap.get(e.toId)}
                      />
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {options.length > 0 && (unlinkable.length > 0 || option?.pairs.length > 1) && (
              <label className="flex items-start gap-2 text-ui-text">
                <input
                  type="checkbox"
                  checked={abortOnError}
                  onChange={(e) => setAbortOnError(e.target.checked)}
                  className="mt-0.5 accent-[rgb(var(--ui-accent))]"
                  data-testid="lw-dlg-abort"
                />
                <span>{t('lw.dlg.abort')}</span>
              </label>
            )}
            {options.length > 0 && (
              <LinkRationaleField
                value={rationale}
                onChange={setRationale}
                testId="lw-dlg-rationale"
              />
            )}
          </>
        )}

        {phase === 'result' && result && (
          <div
            className="space-y-2"
            data-testid="lw-result"
            data-failed={result.failed ? 'true' : 'false'}
          >
            {result.failed ? (
              <p
                role="alert"
                className="rounded-md border border-ui-err/40 bg-ui-err-bg px-3 py-2 text-ui-err"
                data-testid="lw-result-failed"
              >
                <span aria-hidden="true">⚠ </span>
                {result.code === 'BULK_LINK_BLOCKED' ? t('lw.result.aborted') : t('lw.result.none')}
              </p>
            ) : (
              <p
                role="status"
                className="rounded-md border border-ui-ok/40 bg-ui-ok-bg px-3 py-2 text-ui-ok"
                data-testid="lw-result-ok"
              >
                <span aria-hidden="true">✓ </span>
                {t('lw.result.created', { n: result.created.length })}
                {start && end && (
                  <span
                    className={`ml-2 inline-flex max-w-full gap-2 font-mono [overflow-wrap:anywhere] ${prefersReducedMotion() ? '' : 'lw-receipt'}`}
                    data-preserve-case=""
                  >
                    <span>{start}</span>
                    <span>→</span>
                    <span>{end}</span>
                  </span>
                )}
              </p>
            )}
            {treeParentCount(result) > 0 && (
              <p
                className="rounded-md border border-ui-warn/40 bg-ui-warn-bg px-3 py-2 text-ui-text"
                data-testid="lw-result-tree"
              >
                <span aria-hidden="true">⚑ </span>
                {t('lw.result.tree', { n: treeParentCount(result) })}
              </p>
            )}
            {(result.skipped?.length || 0) > 0 && (
              <div data-testid="lw-result-skipped">
                <p className="mb-1 text-xs font-semibold text-ui-text-2">
                  {t('lw.result.skipped', { n: result.skipped.length })}
                </p>
                <ul className="space-y-0.5 rounded-md border border-ui-line bg-ui-surface-2 px-3 py-2">
                  {result.skipped.slice(0, 20).map((s) => (
                    <PairLine
                      key={`${s.index}`}
                      s={s}
                      t={t}
                      rows={rowsMap}
                      code={s.reason}
                      text={reasonText(t, s.reason)}
                    />
                  ))}
                </ul>
              </div>
            )}
            {(result.blocked?.length || 0) > 0 && (
              <div data-testid="lw-result-blocked">
                <p className="mb-1 text-xs font-semibold text-ui-text-2">
                  {t('lw.result.blocked', { n: result.blocked.length })}
                </p>
                <ul className="space-y-0.5 rounded-md border border-ui-line bg-ui-surface-2 px-3 py-2">
                  {result.blocked.slice(0, 40).map((b) => (
                    <PairLine
                      key={`${b.index}`}
                      s={b}
                      t={t}
                      rows={rowsMap}
                      code={b.code || preCodes.get(`${b.fromId}|${b.toId}`) || `HTTP_${b.status}`}
                      text={reasonText(t, b.code || preCodes.get(`${b.fromId}|${b.toId}`), b.error)}
                    />
                  ))}
                </ul>
              </div>
            )}
            {undo && (
              <div
                role="status"
                className="rounded-md border border-ui-line bg-ui-surface-2 px-3 py-2"
                data-testid="lw-undo-result"
              >
                {undo.running ? (
                  t('lw.undo.running')
                ) : (
                  <>
                    <p>{t('lw.undo.done', { n: undo.done })}</p>
                    {undo.failed.length > 0 && (
                      <>
                        <p className="mt-1 font-semibold text-ui-warn">
                          <span aria-hidden="true">⚠ </span>
                          {t('lw.undo.failed', { n: undo.remaining.length })}
                        </p>
                        <ul className="mt-0.5 space-y-0.5">
                          {undo.failed.slice(0, 10).map((f) => (
                            <li
                              key={f.id}
                              className="text-xs text-ui-text-2"
                              data-code={f.code || ''}
                            >
                              {reasonText(t, f.code, f.text)}
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                  </>
                )}
              </div>
            )}
            {!result.failed && !undo && (
              <p className="text-xs text-ui-text-3">{t('lw.undo.hint')}</p>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}
