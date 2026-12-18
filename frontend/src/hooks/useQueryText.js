// ============================================================================
//  useQueryText — kusur ve belge listelerinin sorgu metni; kayıtlı görünüm uygulamasıyla da paylaşılır.
//  Metin adres çubuğunda `?query=` (paylaşılabilir bağlantı) ve sekme oturumunda (sessionStorage) tutulur; URL öncelikli.
//  Router dışında (bileşen testleri) yalnız bellek + oturum deposu kullanılır.
// ============================================================================
import { useCallback, useEffect, useRef, useState } from 'react'
import { useInRouterContext, useSearchParams } from 'react-router-dom'

const PREFIX = 'gitsis_query:'
const NO_PARAMS = new URLSearchParams()
const noopSet = () => {}

function useMaybeSearchParams() {
  const inRouter = useInRouterContext()
  // Router bağlamı bir bileşenin ömrü boyunca değişmez; kanca sırası kararlıdır.
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return inRouter ? useSearchParams() : [NO_PARAMS, noopSet]
}

export default function useQueryText(storageKey) {
  const [params, setParams] = useMaybeSearchParams()
  const [text, setTextState] = useState(() => {
    const fromUrl = params.get('query')
    if (params.has('query')) return fromUrl || ''
    try {
      return sessionStorage.getItem(PREFIX + storageKey) || ''
    } catch {
      return ''
    }
  })
  const urlQuery = params.get('query')
  const lastUrlQuery = useRef(urlQuery)
  useEffect(() => {
    if (lastUrlQuery.current === urlQuery) return
    lastUrlQuery.current = urlQuery
    const next = urlQuery || ''
    setTextState(next)
    try {
      if (next) sessionStorage.setItem(PREFIX + storageKey, next)
      else sessionStorage.removeItem(PREFIX + storageKey)
    } catch {
      /* depo isteğe bağlı */
    }
  }, [urlQuery, storageKey])
  const setText = useCallback(
    (next, paramsPatch = {}) => {
      const v = String(next ?? '')
      setTextState(v)
      try {
        if (v) sessionStorage.setItem(PREFIX + storageKey, v)
        else sessionStorage.removeItem(PREFIX + storageKey)
      } catch {
        /* depo yok: oturum boyunca bellekte kalır */
      }
      setParams(
        (p) => {
          const n = new URLSearchParams(p)
          if (v) n.set('query', v)
          else n.delete('query')
          for (const [key, value] of Object.entries(paramsPatch)) {
            if (value) n.set(key, String(value))
            else n.delete(key)
          }
          return n
        },
        { replace: true },
      )
    },
    [storageKey, setParams],
  )
  return [text, setText, params]
}
