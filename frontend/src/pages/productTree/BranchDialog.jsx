import { useEffect, useMemo, useState } from 'react'
import Modal from '../../components/common/Modal.jsx'
import { Button, Input } from '../../components/ui/index.js'
import { useLang } from '../../context/LanguageContext.jsx'
import { listDeletedComponents } from '../../services/productTreeService.js'
import { MAX_TREE_DEPTH } from './listMoves.js'
import { descendantIds } from './treeModel.js'
import { errorText } from '../../utils/errors.js'
import { formatDateTime } from '../../utils/format.js'
import { foldLoose } from '../../utils/search.js'

const title = (x) => [x.partNo, x.name].filter(Boolean).join(' · ')
const selectStyle =
  'block w-full min-w-0 rounded-lg border border-ui-line bg-ui-surface px-2 py-2 text-sm text-ui-text ui-focus'

export default function BranchDialog({ tree, projectId, itemId, onClose, onDone }) {
  const { lang, t } = useLang()
  const en = lang === 'en'
  const item = tree.byId.get(itemId)
  const [parent, setParent] = useState(item?.parentId ?? '')
  const [place, setPlace] = useState(null)
  const [query, setQuery] = useState('')
  const [deleted, setDeleted] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const root = en ? 'Top level' : 'En üst seviye'
  const trail = (id) => tree.pathOf(id).map(title).join(' › ') || root
  const targets = useMemo(() => {
    if (!item) return []
    const exclude = descendantIds(tree.index, item.id)
    let height = 1
    for (const child of exclude)
      height = Math.max(height, 1 + tree.depthOf(child) - tree.depthOf(item.id))
    return tree.index.order.filter(
      (id) =>
        id !== item.id &&
        !exclude.has(id) &&
        !id.startsWith('tmp-') &&
        tree.depthOf(id) + height <= MAX_TREE_DEPTH,
    )
  }, [item, tree])
  const siblings = tree.childrenOf(parent || null)
  const old = siblings.findIndex((x) => x.id === itemId)
  const other = siblings.filter((x) => x.id !== itemId)
  const index = Math.min(place ?? (old < 0 ? other.length : old), other.length)
  const matches = (s) => foldLoose(s).includes(foldLoose(query).trim())
  useEffect(() => {
    if (itemId) return
    let active = true
    listDeletedComponents(projectId).then(
      (rows) => {
        if (active) setDeleted(rows)
      },
      (err) => {
        if (active) setError(errorText(err, t))
      },
    )
    return () => {
      active = false
    }
  }, [projectId, itemId, t])
  async function submit(row) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (row) {
        const result = await tree.restore(row.id)
        onDone(result.id, result.parentId)
      } else if (await tree.move(itemId, { parentId: parent || null, index })) {
        onDone(itemId, parent || null)
      }
    } catch (err) {
      setError(errorText(err, t))
    } finally {
      setBusy(false)
    }
  }
  const rows = deleted?.filter((d) => matches([d.title, d.code].join(' ')))
  return (
    <Modal
      open
      onClose={busy ? () => {} : onClose}
      title={
        itemId ? (en ? 'Move Branch' : 'Bileşeni Taşı') : en ? 'Deleted Parts' : 'Silinen Parçalar'
      }
      maxWidth="max-w-lg"
      footer={
        <>
          {itemId && (
            <Button
              variant="primary"
              disabled={!item || busy || index === old}
              onClick={() => submit()}
            >
              {en ? 'Move' : 'Taşı'}
            </Button>
          )}
          <Button onClick={onClose} disabled={busy}>
            {itemId ? t('form.cancel') : en ? 'Close' : 'Kapat'}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        {item && (
          <div className="break-words rounded-lg bg-ui-surface-2 p-3">
            <strong>{title(item)}</strong>
            <p className="mt-1 text-xs text-ui-text-2">
              {en ? 'Current parent' : 'Mevcut üst bileşen'} · {trail(item.parentId)}
            </p>
            <p className="mt-1 text-xs text-ui-text-2">
              {en
                ? 'All child parts and links move with this part.'
                : 'Tüm alt parçalar ve bağlantılar birlikte taşınır.'}
            </p>
          </div>
        )}
        <Input
          aria-label={en ? 'Search' : 'Ara'}
          placeholder={
            itemId
              ? en
                ? 'Find a parent by name or part number'
                : 'Üst bileşeni ad veya parça numarasıyla ara'
              : en
                ? 'Find a deleted part'
                : 'Silinen parça ara'
          }
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {itemId ? (
          <>
            <label className="block space-y-1">
              <span>{en ? 'New parent' : 'Yeni üst bileşen'}</span>
              <select
                className={selectStyle}
                value={parent}
                onChange={(e) => {
                  setParent(e.target.value)
                  setPlace(null)
                }}
                data-testid="pt-destination"
              >
                <option value="">{root}</option>
                {targets
                  .filter((id) => id === parent || matches(title(tree.byId.get(id))))
                  .map((id) => (
                    <option value={id} key={id}>
                      {trail(id)}
                    </option>
                  ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span>{en ? 'Position' : 'Sıra'}</span>
              <select
                className={selectStyle}
                value={index}
                onChange={(e) => setPlace(Number(e.target.value))}
                data-testid="pt-position"
              >
                <option value={0}>{en ? 'First' : 'İlk sıraya'}</option>
                {other.map((s, i) => (
                  <option value={i + 1} key={s.id}>
                    {i + 2}. {title(s)} {en ? '· After' : '· Sonrasına'}
                  </option>
                ))}
              </select>
            </label>
          </>
        ) : (
          <>
            {!rows && !error && <p role="status">{en ? 'Loading…' : 'Yükleniyor…'}</p>}
            {rows?.length === 0 && (
              <p>{en ? 'No matching deleted parts.' : 'Geri alınabilecek parça bulunamadı.'}</p>
            )}
            {rows?.map((row) => (
              <div
                key={row.id}
                className="flex items-center justify-between gap-3 border-b border-ui-line py-2"
              >
                <div className="min-w-0 break-words">
                  <strong>{[row.code, row.title].filter(Boolean).join(' · ')}</strong>
                  <div className="text-xs text-ui-text-2">
                    {formatDateTime(row.deletedAt)}
                    {row.deletedByName ? ` · ${row.deletedByName}` : ''} · {row.total}{' '}
                    {en ? 'parts' : 'parça'}
                  </div>
                </div>
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => submit(row)}>
                  {en ? 'Restore' : 'Geri al'}
                </Button>
              </div>
            ))}
          </>
        )}
        {error && (
          <p role="alert" className="text-ui-err">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
