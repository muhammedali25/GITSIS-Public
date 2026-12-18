// Kendi sunucu kopyasını tutan tablo (Bağ matrisi) için: proje koleksiyonlarındaki bir veri değişikliği
// (koşum, onay, bağ, yöntem ...) satırları yeniden okutur. İlk çizim ve koleksiyonların GELİŞİ değişiklik
// sayılmaz; art arda değişiklikler tek okumada birleşir; açık taslak varken okuma ertelenir.
import { useEffect, useMemo, useRef } from 'react'
import { useCollectionsLoading } from '../utils/collectionsStatus.js'
import { dataRev, linksRev } from '../utils/dataRev.js'

export default function useReloadOnDataChange(data, reload, { blocked = false, delay = 400 } = {}) {
  const { requirements, testCases, links } = data || {}
  const rev = useMemo(
    () => [dataRev(requirements), dataRev(testCases), linksRev(links)].join('|'),
    [requirements, testCases, links],
  )
  // useDocumentInsight'taki "geçici anahtar" deseni: yükleme sürerken hesaplanan imzadan geçiş sayılmaz.
  const loading = useCollectionsLoading()
  const seen = useRef({ rev, n: 0, provisional: loading })
  if (seen.current.rev !== rev) {
    const prev = seen.current
    seen.current = { rev, n: prev.provisional ? prev.n : prev.n + 1, provisional: loading }
  } else if (seen.current.provisional && !loading) {
    seen.current = { ...seen.current, provisional: false }
  }
  const { n } = seen.current
  const done = useRef(0)
  const reloadRef = useRef(reload)
  reloadRef.current = reload
  useEffect(() => {
    if (blocked || n === done.current) return undefined
    const timer = setTimeout(() => {
      done.current = n
      reloadRef.current()
    }, delay)
    return () => clearTimeout(timer)
  }, [n, blocked, delay])
}
