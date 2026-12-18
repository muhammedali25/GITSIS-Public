// ============================================================================
//  BatchRun.jsx — Toplu koşum: seçilen testler TEK pencerede sırayla koşulur.
//  Sunucuya her test için ayrı koşum gider (toplu uç yok). Liste açılışta
//  sabitlenir; satır her adımda canlı koleksiyondan okunur (silinmişse atlanır).
//  Ortam ve yapı sürümü bir sonraki teste taşınır; hata olan testte kalınır.
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import TestRunModal from './TestRunModal.jsx'
import { useApp } from '../../context/AppContext.jsx'
import { useLang } from '../../context/LanguageContext.jsx'
import { emitNotice } from '../../utils/notify.js'

/**
 * `ids`: koşulacak test kimlikleri (sıralı). `onClose(kaydedilen sayısı, işi biten kimlikler)` bitince
 * ya da vazgeçilince. Sıra tamamlandıysa tüm testlerin, yarıda kesildiyse yalnız kaydedilenlerin işi
 * bitmiştir (kalanlar seçili kalır).
 */
export default function BatchRun({ ids, onClose }) {
  const { testCases } = useApp()
  const { t } = useLang()
  const [queue] = useState(() => [...ids])
  const [pos, setPos] = useState(0)
  const [defaults, setDefaults] = useState(null)
  const savedRef = useRef(new Set())
  const doneRef = useRef(false)
  const id = queue[pos]
  const row = id ? testCases.find((x) => x.id === id && !x.deletedAt) || null : null

  // Özet: kaydedilen koşum ve kaydedilmeden geçilen test sayısı (vazgeçilince kalanlar sayılmaz).
  const finish = useCallback(
    (passed) => {
      if (doneRef.current) return
      doneRef.current = true
      const saved = savedRef.current.size
      const skipped = queue.slice(0, passed).filter((x) => !savedRef.current.has(x)).length
      if (saved || skipped)
        emitNotice('toast.raw', 'success', { text: t('tf.batch.done', { saved, skipped }) })
      const complete = saved > 0 && passed >= queue.length
      onClose(saved, complete ? queue : [...savedRef.current])
    },
    [queue, onClose, t],
  )

  useEffect(() => {
    if (pos >= queue.length) finish(queue.length)
    else if (!row) setPos(pos + 1)
  }, [pos, row, queue, finish])

  if (!row) return null
  const next = () => setPos(pos + 1)
  return (
    <TestRunModal
      key={row.id}
      open
      testCase={row}
      defaults={defaults}
      queue={{ index: pos + 1, total: queue.length, onSkip: next, onNext: next }}
      onSaved={(_res, used) => {
        savedRef.current.add(row.id)
        setDefaults(used)
      }}
      onClose={() => finish(pos)}
    />
  )
}
