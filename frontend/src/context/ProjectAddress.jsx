import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Route, Routes, useLocation } from 'react-router-dom'
import {
  addressParts,
  addressText,
  needsDocuments,
  addressDocument,
  projectName,
} from '../utils/readableAddress.js'
import { listSpecDocuments, getSpecDocument } from '../services/specDocumentsService.js'
import BootScreen from '../components/common/BootScreen.jsx'
import { useLangOptional } from './LanguageContext.jsx'

const ShareContext = createContext(null)
export const useProjectAddress = () => useContext(ShareContext)
const directory = (scope) => {
  const { pid } = scope
  let listing
  const nodes = new Map()
  // Back/forward returns the translated URL. Resolve an address already
  // emitted by this project and actor synchronously so the loading screen
  // doesn't unmount the editor and shelf for a single render.
  const historyEntries = new Map()
  async function convert(location, project, reverse = false) {
    let docs = [],
      items = []
    if (needsDocuments(location.search)) {
      listing ??= listSpecDocuments(pid)
        .then((r) => r?.data || [])
        .catch((err) => {
          listing = null
          throw err
        })
      docs = await listing
      const docId = addressDocument(location.search, docs, reverse)
      if (docId) {
        if (!nodes.has(docId))
          nodes.set(
            docId,
            getSpecDocument(pid, docId)
              .then((r) => r?.nodes || [])
              .catch((err) => {
                nodes.delete(docId)
                throw err
              }),
          )
        items = await nodes.get(docId)
      }
    }
    return addressParts(location, project, docs, items, reverse)
  }
  return {
    scope,
    convert,
    rememberRoute(key, display, { pathname, search, hash }) {
      if (!key) return
      historyEntries.set(key, { address: addressText(display), path: { pathname, search, hash } })
      if (historyEntries.size > 64) historyEntries.delete(historyEntries.keys().next().value)
    },
    recalledRoute(location) {
      const hit = historyEntries.get(location.key)
      return hit?.address === addressText(location) ? hit : null
    },
    remember(doc, list) {
      nodes.set(doc, Promise.resolve(list))
    },
    invalidate() {
      listing = null
      nodes.clear()
      historyEntries.clear()
    },
  }
}

// Keep a single internal route contract for existing page components. Only the
// address bar and shared links carry the translated path and selection.
export default function ProjectAddress({
  children,
  project,
  actor,
  ready,
  external,
  onRetryProjects,
}) {
  const location = useLocation()
  const t = useLangOptional()?.t || ((key) => key)
  const [resolved, setResolved] = useState(null)
  const [retry, setRetry] = useState(0)
  const pid = project?.id
  const cache = useMemo(() => directory({ pid, actor, retry }), [pid, actor, retry])
  const current = useRef()
  current.current = location
  const incoming = Boolean(actor && external)
  const internal = location.pathname.startsWith('/p/')
  const label = project && projectName(project)
  const remembered = incoming && cache.recalledRoute(location)
  const active =
    remembered ||
    (resolved?.location === location && resolved.scope === cache.scope ? resolved : null)
  useEffect(() => {
    if (!incoming || !pid || remembered) return
    let alive = true
    cache.convert(location, project, true).then(
      async (path) => {
        // Older shared links may already use a readable project name but still
        // have internal row ids. Canonicalize the address without navigating.
        if (!alive) return
        const display = await cache.convert(path, project).catch(() => location)
        if (alive) setResolved({ location, scope: cache.scope, path, display })
      },
      () => {
        if (alive) setResolved({ location, scope: cache.scope, error: true })
      },
    )
    return () => {
      alive = false
    }
  }, [incoming, location, pid, cache, project, remembered])
  const share = useCallback(
    async (search) => {
      if (!project || !label) throw Error('missing project')
      const source = incoming ? active?.path : location
      if (!source) throw Error('missing address')
      const addr = await cache.convert({ ...source, search }, project)
      return new URL(addressText(addr), window.location.origin).href
    },
    [project, label, incoming, active, location, cache],
  )
  const virtual = incoming && active?.path ? { ...location, ...active.path } : location
  // The readable row name can change on save without a router navigation.
  // Update only the already resolved, active entry. Never resolve a missing
  // address from a cached id or let a parked document replace this URL.
  const refreshId = useRef(0)
  useLayoutEffect(
    () => () => {
      refreshId.current += 1
    },
    [cache, location],
  )
  const remember = useCallback(
    (doc, list) => {
      cache.remember(doc, list)
      const source = incoming ? active?.path : location
      if (!source || !project || !actor || !source.pathname.startsWith('/p/' + pid + '/')) return
      const params = new URLSearchParams(source.search)
      if (params.get('doc') !== doc || !params.has('node')) return
      const path = addressText(source)
      const before = addressText(window.location)
      const state = window.history.state
      if (state?.gitsisPath !== path || state.gitsisDisplay !== before) return
      const ticket = ++refreshId.current
      cache
        .convert(source, project)
        .then((display) => {
          const next = addressText(display)
          if (
            ticket !== refreshId.current ||
            current.current !== location ||
            before === next ||
            addressText(window.location) !== before ||
            window.history.state?.gitsisPath !== path
          )
            return
          window.history.replaceState({ ...window.history.state, gitsisDisplay: next }, '', next)
          if (!incoming) cache.rememberRoute(location.key, display, source)
        })
        .catch(() => {
          // Leave the existing entry untouched if the descriptor cannot be refreshed.
        })
    },
    [cache, incoming, active?.path, location, project, actor, pid],
  )
  useLayoutEffect(() => {
    if (!incoming || remembered || !active?.path || current.current !== location) return
    const display = addressText(active.display || location)
    const currentAddress = addressText(window.location)
    if (currentAddress !== addressText(location) && currentAddress !== display) return
    cache.rememberRoute(location.key, active.display || location, active.path)
    window.history.replaceState(
      {
        ...window.history.state,
        gitsisPath: addressText(active.path),
        gitsisDisplay: display,
      },
      '',
      display,
    )
  }, [incoming, active, location, cache, remembered])
  const tools = useMemo(
    () => ({ share, remember, invalidate: cache.invalidate }),
    [cache, share, remember],
  )
  useLayoutEffect(() => {
    if (
      !internal ||
      !actor ||
      !project ||
      !label ||
      !location.pathname.startsWith('/p/' + pid + '/')
    )
      return
    if (
      window.location.pathname !== location.pathname ||
      window.location.search !== location.search
    )
      return
    let alive = true
    const original = window.location.href
    cache
      .convert(location, project)
      .then((display) => {
        if (!alive || current.current !== location || original !== window.location.href) return
        cache.rememberRoute(location.key, display, location)
        window.history.replaceState(
          {
            ...window.history.state,
            gitsisPath: addressText(location),
            gitsisDisplay: addressText(display),
          },
          '',
          addressText(display),
        )
      })
      .catch(() => {
        /* A legacy URL remains fully usable if lookup fails. */
      })
    return () => {
      alive = false
    }
  }, [internal, actor, pid, label, project, location, cache])
  if (incoming && !active?.path) {
    if (active?.error || (ready && !project))
      return (
        <main className="mx-auto max-w-xl p-8 text-ui-text" role="alert">
          <p>{t(onRetryProjects ? 'proj.loadError' : 'address.unavailable')}</p>
          <div className="mt-3 flex gap-4">
            <a href="/">{t('address.projects')}</a>
            {(project || onRetryProjects) && (
              <button type="button" onClick={onRetryProjects || (() => setRetry((v) => v + 1))}>
                {t('address.retry')}
              </button>
            )}
          </div>
        </main>
      )
    return <BootScreen>{t('address.loading')}</BootScreen>
  }
  return (
    <ShareContext.Provider value={tools}>
      <Routes location={virtual}>
        <Route path="*" element={children} />
      </Routes>
    </ShareContext.Provider>
  )
}
