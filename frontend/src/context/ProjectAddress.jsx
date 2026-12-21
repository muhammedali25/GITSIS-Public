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
import { useLangOptional } from './LanguageContext.jsx'

const ShareContext = createContext(null)
export const useProjectAddress = () => useContext(ShareContext)
const directory = (pid) => {
  let listing
  const nodes = new Map()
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
    convert,
    remember(doc, list) {
      nodes.set(doc, Promise.resolve(list))
    },
    invalidate() {
      listing = null
      nodes.clear()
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
  const cache = useMemo(() => directory(pid), [pid, actor, retry])
  const current = useRef()
  current.current = location
  const incoming = Boolean(actor && external)
  const internal = location.pathname.startsWith('/p/')
  const label = project && projectName(project)
  useEffect(() => {
    if (!incoming || !pid) return
    let alive = true
    cache.convert(location, project, true).then(
      async (path) => {
        // Older shared links may already use a readable project name but still
        // have internal row ids. Canonicalize the address without navigating.
        if (!alive) return
        const display = await cache.convert(path, project).catch(() => location)
        if (alive) setResolved({ location, cache, path, display })
      },
      () => {
        if (alive) setResolved({ location, cache, error: true })
      },
    )
    return () => {
      alive = false
    }
  }, [incoming, location, pid, cache, project])
  const share = useCallback(
    async (search) => {
      if (!project || !label) throw Error('missing project')
      const source = incoming ? resolved?.path : location
      if (!source) throw Error('missing address')
      const addr = await cache.convert({ ...source, search }, project)
      return new URL(addressText(addr), window.location.origin).href
    },
    [project, label, incoming, resolved, location, cache],
  )
  const active = resolved?.location === location && resolved.cache === cache ? resolved : null
  const virtual = incoming && active?.path ? { ...location, ...active.path } : location
  useLayoutEffect(() => {
    if (!incoming || !active?.path || current.current !== location) return
    const display = addressText(active.display || location)
    const currentAddress = addressText(window.location)
    if (currentAddress !== addressText(location) && currentAddress !== display) return
    window.history.replaceState(
      {
        ...window.history.state,
        gitsisPath: addressText(active.path),
        gitsisDisplay: display,
      },
      '',
      display,
    )
  }, [incoming, active, location])
  const tools = useMemo(
    () => ({ share, remember: cache.remember, invalidate: cache.invalidate }),
    [cache, share],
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
    return (
      <p role="status" className="p-6 text-ui-text">
        {t('address.loading')}
      </p>
    )
  }
  return (
    <ShareContext.Provider value={tools}>
      <Routes location={virtual}>
        <Route path="*" element={children} />
      </Routes>
    </ShareContext.Provider>
  )
}
