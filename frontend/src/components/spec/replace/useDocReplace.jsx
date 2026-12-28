// ============================================================================
//  useDocReplace.jsx — Belge içi "bul ve değiştir" (arama kutusunun altında). Bul, belge aramasının
//  kendisidir (SpecOutline + SpecDocument.stepHit); burada yalnız DEĞİŞTİR vardır:
//    replaceOne(yeni)  geçerli isabetteki maddede değiştirir, sonra sıradaki isabete geçer
//    replaceAll(yeni)  önce sayar (kaç madde / kaç geçiş / kaç madde kilitli ya da yetki dışı),
//                      ZORUNLU onaydan sonra maddeleri tek tek kaydeder
//  Her madde NORMAL kayıt yolundan geçer: madde kilidi alınır, `expectedVersion` ile kaydedilir
//  (PUT /requirements|testcases/:id ya da PATCH düğüm), kilit kayıtla bırakılır — sürüm, geçmiş,
//  denetim kaydı, değişiklik notu ve talep kapıları sunucuda aynen uygulanır. Kullanıcının
//  düzenleyemediği maddeler hiç denenmez; onaylı / başkasının düzenlediği / yaşam döngüsü ya da
//  değişiklik talebi kilitli maddeler atlanır ve sayılır. Onay sürecindeki maddeler (oy ya da davet
//  var, henüz Approved değil — sunucu içerik değişince oyları sıfırlar) "tümünü değiştir"de ayrıca
//  sayılıp atlanır (otomatik kayıtla aynı kural: writing/autosave.js inApprovalProcess); "bunu
//  değiştir" böyle bir maddede önce uyarır. Proje politikası not istiyorsa pencere notu zorunlu sorar.
// ============================================================================
import { useCallback, useRef, useState } from 'react'
import Modal from '../../common/Modal.jsx'
import ChangeNoteField from '../../common/ChangeNoteField.jsx'
import { Button } from '../../ui/index.js'
import { emitNotice } from '../../../utils/notify.js'
import { acquireLock, patchNode, releaseLock } from '../../../services/specDocumentsService.js'
import { getEditability, saveRequirement, saveTestCase } from '../../../services/writingService.js'
import {
  entityOfNode,
  labelOfNode,
  lockTargetOfNode,
  versionOfNode,
} from '../writing/writingModel.js'
import { noteRequiredBy } from '../writing/useNotePolicy.js'
import { inApprovalProcess } from '../writing/autosave.js'
import { planReplace, replacementExample } from './replaceText.js'

/** Bu dokümanda değiştirme penceresi not istemeden kaydetmez. */
const needsNote = (env) => Boolean(env.reasonNeeded || noteRequiredBy(env.notePolicy, env.doc))

/** Kayıt yanıtındaki koddan sonuç: ok | locked | note | failed. */
export function outcomeOf(err) {
  const code = err?.code
  if (code === 'CHANGE_NOTE_REQUIRED') return 'note'
  if (
    err?.status === 423 ||
    err?.status === 403 ||
    [
      'ITEM_LOCKED',
      'APPROVAL_LOCKED',
      'WORKFLOW_LOCKED',
      'WORKFLOW_STATE_ROLE',
      'CHANGE_REQUEST_REQUIRED',
      'CHANGE_REQUEST_SCOPE',
      'DOCUMENT_LOCKED',
      'PERMISSION_DENIED',
    ].includes(code)
  )
    return 'locked'
  return 'failed'
}

/** Yerel (istek atmadan bilinen) engel: noPerm | locked | null. */
export function localBlock(node, { canEditNode, lockOf, docLocked, reqOf }) {
  if (!canEditNode?.(node)) return 'noPerm'
  const isItem = node.kind === 'requirement' || node.kind === 'testItem'
  if (!isItem && docLocked) return 'locked'
  const row =
    node.kind === 'requirement'
      ? reqOf?.(node.requirementId) || node.requirement
      : node.kind === 'testItem'
        ? node.testCase
        : null
  if (row?.locked) return 'locked'
  const lk = lockOf?.(node)
  if (lk && !lk.mine) return 'locked'
  return null
}

/** Onay penceresindeki listede çizilen en çok satır; işaretler bütün maddeleri kapsar. */
const LIST_LIMIT = 200

const ENTITY_KINDS = ['requirement', 'testcase', 'documentNode']

/**
 * Değiştirme planı: eşleşen maddeler, düzenlenebilir olanlar ve atlananlar.
 *  approval: onay sürecindeki düzenlenebilir maddeler (toplu değiştirmede atlanır; tekte uyarıyla).
 * @returns {Promise<{ ok: Array<{node, fields, count}>, approval: Array<{node, fields, count}>,
 *   locked: number, noPerm: number, inApproval: number, items: number, count: number }>}
 */
export async function prepareReplace(nodes, query, replacement, env) {
  const cands = []
  for (const node of nodes || []) {
    const p = planReplace(node, query, replacement)
    if (p.count) cands.push({ node, fields: p.fields, count: p.count })
  }
  let locked = 0
  let noPerm = 0
  const open = []
  for (const c of cands) {
    const b = localBlock(c.node, env)
    if (b === 'noPerm') noPerm += 1
    else if (b === 'locked') locked += 1
    else open.push(c)
  }
  // Toplu düzenlenebilirlik (madde başına istek yok): onay / yaşam döngüsü / talep kilidi.
  const byKind = Object.fromEntries(ENTITY_KINDS.map((k) => [k, []]))
  for (const c of open) {
    const ent = entityOfNode(c.node)
    if (ent?.id) byKind[ent.entity].push(ent.id)
  }
  const maps = await Promise.all(
    ENTITY_KINDS.map((k) =>
      byKind[k].length ? getEditability(env.projectId, k, byKind[k]) : new Map(),
    ),
  )
  const ed = new Map(maps.flatMap((m) => [...m]))
  const ok = []
  const approval = []
  for (const c of open) {
    const it = ed.get(entityOfNode(c.node)?.id)
    if (it && (it.reasons || []).length) {
      if (it.reasons.some((r) => r.code === 'PERMISSION_DENIED')) noPerm += 1
      else locked += 1
    } else if (inApprovalProcess(c.node, env)) approval.push(c)
    else ok.push(c)
  }
  return {
    ok,
    approval,
    locked,
    noPerm,
    inApproval: approval.length,
    items: cands.length,
    count: ok.reduce((s, c) => s + c.count, 0),
  }
}

/**
 * Tek maddeyi normal yoldan kaydeder: kilit al -> kaydet (kilidi bırakarak); hata olursa kilidi bırak.
 * @returns {Promise<{ outcome: 'ok'|'locked'|'note'|'failed', kind, id, from, to }>} `from`/`to` geri alma içindir
 */
export async function saveVersioned({ projectId, docId }, node, fields, note = '') {
  const target = lockTargetOfNode(node)
  const { entity: kind, id } = entityOfNode(node)
  const from = versionOfNode(node)
  const done = (outcome, version) => ({
    outcome,
    kind,
    id,
    from,
    to: Number.isFinite(version) ? version : from + 1,
  })
  try {
    await acquireLock(projectId, target.kind, target.id, docId)
  } catch (err) {
    return done(outcomeOf(err))
  }
  const body = { expectedVersion: from, releaseLock: true, ...fields }
  if (note) body.changeNote = note
  try {
    const saved =
      node.kind === 'requirement'
        ? await saveRequirement(projectId, node.requirementId, body)
        : node.kind === 'testItem'
          ? await saveTestCase(projectId, node.testCaseId, body)
          : await patchNode(projectId, docId, node.id, body)
    return done('ok', saved?.version)
  } catch (err) {
    try {
      await releaseLock(projectId, target.kind, target.id, docId)
    } catch {
      /* kilit zaman aşımıyla düşer */
    }
    return done(outcomeOf(err))
  }
}

/** Yalnız sonuç sözcüğü (toplu biçimlendirme bunu kullanır). */
export const saveReplaced = async (...args) => (await saveVersioned(...args)).outcome

/**
 * env: { projectId, docId, doc, nodes, byId, query, hitList, hitIndex, canEditNode, lockOf, docLocked,
 *        reqOf, writing (releaseForOther, editingId), load({silent}), refreshApp(), notePolicy,
 *        reasonNeeded (gözden geçirmeye gönderilmiş doküman: neden bir kez, bu pencerede sorulur), t,
 *        onAfterOne(), onBeforeDialog(),
 *        onReplaced(items, { text, note }) — yazılan maddeler tek geri alma adımıdır, bildirimi sayfa verir }
 *  onBeforeDialog: bir pencere ya da uyarı çıkmadan hemen önce çağrılır (K1-F1: dar ekranda Değiştir
 *  çekmecesi z-80'dedir; onay penceresi arkasında kalmasın diye çağıran çekmeceyi kapatır).
 */
export default function useDocReplace(env) {
  const envRef = useRef(env)
  envRef.current = env
  const [dlg, setDlg] = useState(null)
  const [note, setNote] = useState('')
  const [progress, setProgress] = useState(null) // { i, n }
  const running = useRef(false)

  const toast = (text, kind = 'info') => emitNotice('toast.raw', kind, { text })

  /** Açık yerinde düzenleyici kirliyse dur; temizse kapat (kilidi bırak). */
  const freeEditor = async () => {
    const w = envRef.current.writing
    if (!w?.editingId) return true
    const r = w.releaseForOther?.()
    if (r === false) {
      envRef.current.onBeforeDialog?.()
      toast(envRef.current.t('ep.replace.editorOpen'), 'error')
      return false
    }
    await r
    return true
  }

  const summarize = (res, skippedBefore = 0, inApproval = 0) => {
    const t = envRef.current.t
    const parts = []
    const undoable = res.ok > 0 && Boolean(envRef.current.onReplaced)
    if (res.ok) parts.push(t('ep.replace.done', { n: res.ok }))
    const lockedN = res.locked + skippedBefore
    if (lockedN) parts.push(t('ep.replace.skipped', { n: lockedN }))
    if (inApproval) parts.push(t('ep.replace.skippedApproval', { n: inApproval }))
    if (res.note) parts.push(t('ep.replace.noteMissing', { n: res.note }))
    if (res.failed) parts.push(t('ep.replace.failed', { n: res.failed }))
    if (undoable) {
      envRef.current.onReplaced(res.saved, { text: parts.join(' '), note: res.changeNote })
      return
    }
    toast(parts.join(' ') || t('ep.replace.none'), res.failed || res.note ? 'error' : 'info')
  }

  const run = useCallback(async (items, typed, { query, replacement }) => {
    const e = envRef.current
    // Kişiye sorulmayan yerde geçmişe hangi işin yazdığı düşülür.
    const changeNote =
      typed || e.t('ep.replace.autoNote', { from: query.trim(), to: replacement }).slice(0, 500)
    running.current = true
    const res = { ok: 0, locked: 0, note: 0, failed: 0, saved: [], changeNote }
    try {
      for (let i = 0; i < items.length; i += 1) {
        setProgress({ i: i + 1, n: items.length })
        const out = await saveVersioned(e, items[i].node, items[i].fields, changeNote)
        res[out.outcome] += 1
        if (out.outcome === 'ok') {
          const { kind, id, from, to } = out
          res.saved.push({ kind, id, from, to })
        }
      }
      // Keep live polling paused until the final document revision has been read.
      await Promise.resolve(e.load?.({ silent: true })).catch(() => {})
      void Promise.resolve(e.refreshApp?.()).catch(() => {})
      return res
    } finally {
      running.current = false
      setProgress(null)
    }
  }, [])

  const showPlan = (e, query, options) => {
    const { projectId, docId } = e
    if (envRef.current.projectId !== projectId || envRef.current.docId !== docId) return
    e.onBeforeDialog?.()
    setNote('')
    setDlg({
      ...options,
      projectId,
      docId,
      query,
      skipped: new Set(),
      examples: new Map(
        options.plan.ok.map((c) => [c.node.id, replacementExample(c, query, options.replacement)]),
      ),
    })
  }

  const replaceOne = useCallback(
    async (replacement) => {
      const e = envRef.current
      const q = String(e.query || '')
      if (!q.trim() || running.current) return
      const id = e.hitList?.[e.hitIndex]
      const node = id ? e.byId?.get(id) : null
      if (!node) return
      if (!(await freeEditor())) return
      const plan = await prepareReplace([node], q, replacement, e)
      if (!plan.items) {
        toast(e.t('ep.replace.none'))
        e.onAfterOne?.()
        return
      }
      // Onay sürecindeki madde: değiştirmek verilmiş oyları sıfırlar; önce uyarılır, onayla yapılır.
      if (plan.approval.length) {
        const items = plan.approval
        showPlan(e, q, {
          mode: 'one',
          replacement,
          warnApproval: true,
          plan: {
            ...plan,
            ok: items,
            approval: [],
            inApproval: 0,
            count: items.reduce((n, c) => n + c.count, 0),
          },
        })
        return
      }
      if (!plan.ok.length) {
        toast(e.t(plan.noPerm ? 'ep.replace.nothingEditable' : 'ep.replace.locked'), 'error')
        return
      }
      if (needsNote(e)) {
        showPlan(e, q, { mode: 'one', replacement, plan })
        return
      }
      const res = await run(plan.ok, '', { query: q, replacement })
      summarize(res)
      if (res.ok) e.onAfterOne?.()
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run],
  )

  const replaceAll = useCallback(
    async (replacement) => {
      const e = envRef.current
      const q = String(e.query || '')
      if (!q.trim() || running.current) return
      if (!(await freeEditor())) return
      // Güncel sürümler: madde başına `expectedVersion` belgenin son okumasından gelir.
      const fresh = await Promise.resolve(e.load?.({ silent: true })).catch(() => null)
      const plan = await prepareReplace(fresh?.nodes || e.nodes, q, replacement, e)
      if (!plan.items) {
        toast(e.t('ep.replace.none'))
        return
      }
      showPlan(e, q, { mode: 'all', replacement, plan })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  const t = env.t
  const noteNeeded = needsNote(env)
  const plan = dlg?.projectId === env.projectId && dlg?.docId === env.docId ? dlg?.plan : null
  const all = dlg?.mode === 'all'
  const picked = plan ? plan.ok.filter((c) => !dlg.skipped.has(c.node.id)) : []
  // Açık pencere sırasında yetkisi ya da kilidi değişen maddenin metni gösterilmez.
  const exampleOf = (c) => (localBlock(c.node, env) ? null : dlg.examples.get(c.node.id))
  const example = plan && !all && plan.ok.length ? exampleOf(plan.ok[0]) : null
  const canConfirm = picked.length > 0 && !progress && (!noteNeeded || note.trim().length >= 3)
  const togglePick = (id) =>
    setDlg((d) => {
      const skipped = new Set(d.skipped)
      if (!skipped.delete(id)) skipped.add(id)
      return { ...d, skipped }
    })
  const confirm = async () => {
    if (!canConfirm) return
    const { mode } = dlg
    const res = await run(picked, note.trim(), dlg)
    setDlg(null)
    summarize(res, plan.locked, plan.inApproval)
    if (mode === 'one' && res.ok) envRef.current.onAfterOne?.()
  }

  const dialog = plan ? (
    <Modal
      open
      persistent
      onClose={progress ? () => {} : () => setDlg(null)}
      title={t(dlg.mode === 'all' ? 'ep.replace.title' : 'ep.replace.titleOne')}
      maxWidth="max-w-xl"
      footer={
        <>
          <Button
            variant="primary"
            onClick={confirm}
            disabled={!canConfirm}
            loading={Boolean(progress)}
            data-testid="replace-confirm"
          >
            {t('ep.replace.confirm')}
          </Button>
          <Button onClick={() => setDlg(null)} disabled={Boolean(progress)}>
            {t('common.cancel')}
          </Button>
        </>
      }
    >
      <div className="space-y-2 text-[13px] text-ui-text" data-testid="replace-dialog">
        <p>{t('ep.replace.pair', { find: dlg.query, replace: dlg.replacement })}</p>
        <p className="font-semibold" data-testid="replace-preview">
          {t('ep.replace.preview', {
            items: picked.length,
            count: picked.reduce((n, c) => n + c.count, 0),
          })}
        </p>
        {all && plan.ok.length > 0 && (
          <>
            <p className="text-ui-text-2">{t('ep.replace.pick')}</p>
            <ul
              className="max-h-72 divide-y divide-ui-line overflow-auto rounded-md border border-ui-line"
              data-testid="replace-list"
            >
              {plan.ok.slice(0, LIST_LIMIT).map((c) => {
                const row = exampleOf(c)
                return (
                  <li key={c.node.id}>
                    <label className="flex gap-2 px-2 py-1.5">
                      <input
                        type="checkbox"
                        className="mt-0.5 shrink-0"
                        checked={!dlg.skipped.has(c.node.id)}
                        disabled={Boolean(progress)}
                        onChange={() => togglePick(c.node.id)}
                        data-testid={`replace-pick-${c.node.id}`}
                      />
                      <span className="min-w-0 [overflow-wrap:anywhere]">
                        <b>{labelOfNode(c.node, t(`spec.kind.${c.node.kind}`))}</b>
                        {row && (
                          <>
                            <span className="block whitespace-pre-wrap text-ui-text-2">
                              {t('review.redline.before')}: {row.before}
                            </span>
                            <span className="block whitespace-pre-wrap">
                              {t('review.redline.after')}: {row.after || '—'}
                            </span>
                          </>
                        )}
                      </span>
                    </label>
                  </li>
                )
              })}
            </ul>
            {plan.ok.length > LIST_LIMIT && (
              <p className="text-ui-text-2">{t('ep.replace.more', { n: LIST_LIMIT })}</p>
            )}
          </>
        )}
        {example && (
          <dl
            className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 rounded-md border border-ui-line bg-ui-surface p-3"
            data-testid="replace-example"
          >
            <dt className="font-semibold text-ui-text-2">{t('review.redline.before')}</dt>
            <dd className="whitespace-pre-wrap [overflow-wrap:anywhere]">{example.before}</dd>
            <dt className="font-semibold text-ui-text-2">{t('review.redline.after')}</dt>
            <dd className="whitespace-pre-wrap [overflow-wrap:anywhere]">{example.after || '—'}</dd>
          </dl>
        )}
        {plan.locked > 0 && (
          <p className="text-ui-warn" data-testid="replace-skipped">
            {t('ep.replace.skipped', { n: plan.locked })}
          </p>
        )}
        {plan.inApproval > 0 && (
          <p className="text-ui-warn" data-testid="replace-approval">
            {t('ep.replace.skippedApproval', { n: plan.inApproval })}
          </p>
        )}
        {dlg.warnApproval && (
          <p
            className="font-semibold text-ui-warn"
            role="alert"
            data-testid="replace-approval-warn"
          >
            {t('ep.replace.approvalWarn')}
          </p>
        )}
        {plan.noPerm > 0 && (
          <p className="text-ui-text-2" data-testid="replace-noperm">
            {t('ep.replace.noPerm', { n: plan.noPerm })}
          </p>
        )}
        <p className="text-xs text-ui-text-3">{t('ep.replace.rich')}</p>
        <ChangeNoteField value={note} onChange={setNote} variant="ui" required={noteNeeded} />
        {progress && (
          <p role="status" className="text-xs text-ui-text-2" data-testid="replace-progress">
            {t('ep.replace.progress', { i: progress.i, n: progress.n })}
          </p>
        )}
      </div>
    </Modal>
  ) : null

  return { replaceOne, replaceAll, dialog, busy: Boolean(progress) }
}
