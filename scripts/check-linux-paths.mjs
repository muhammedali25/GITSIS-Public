#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { dirname, join, posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cssReferences, javascriptReferences } from './linux-paths/references.mjs'

const help = `Usage: node scripts/check-linux-paths.mjs [options]

  --root DIR            Source root (default: parent of this script's directory)
  --git auto|off|required
                        Compare git ls-files with the source tree (default: auto)
  --archive-root DIR    Also check a TAR extracted at its repository root
  --archive-list FILE   Also check UTF-8 archive paths, LF/CRLF or NUL separated
                        Use - to read the list from stdin
  --archive-prefix DIR  Strip this exact wrapper from archive list entries
  --include-tests       Scan JS/CSS in test paths as source files too
  --strict-inventory    Fail when compared inventories have different paths
  --json                Emit a JSON report to stdout
  -h, --help            Show this help

Checks local literal JS imports, re-exports, dynamic import(), require(),
require.resolve(), new URL(..., import.meta.url), CSS @import and url().
Frontend and generic JS trees support Vite-style extensions and index files;
backend and operational ESM require explicit paths, as on Node. Bare packages
and computed paths are skipped. Generated output, dependencies and test
evidence are excluded. Symlinks are never followed.

Use --archive-root for the packaged source bytes. A list checks its path closure
using matching source files from --archive-root, or --root without extraction.
Case collisions within any inventory fail. Cross-inventory path differences are
reported separately and fail with --strict-inventory. Git is optional.

Exit codes: 0 passed, 1 path findings (or strict inventory drift), 2 usage/I/O error.
`

const optionNames = new Set(['--root', '--archive-root', '--archive-list', '--archive-prefix', '--git'])
const switches = new Set(['--include-tests', '--strict-inventory', '--json', '--help', '-h'])
const ignored = new Set([
  '.git', '.hg', '.svn', '.codegraph', '.vite', '.cache', '.pytest_cache', '__pycache__',
  'node_modules', 'dist', 'dist-ssr', 'test-results', 'test-evidence',
  'playwright-report', 'playwright-results', 'backups',
])
const coverageOutputs = new Set(['coverage', 'backend/coverage', 'frontend/coverage'])
const testDirectories = new Set(['__tests__', '__mocks__', 'test', 'tests', 'fixtures'])
const javascript = /\.(?:js|jsx|mjs|cjs)$/u
const relative = /^\.{1,2}(?:[/\\]|$)/u
const cjsExtensions = ['.js', '.json', '.node']
const viteExtensions = ['.mjs', '.js', '.mts', '.ts', '.jsx', '.tsx', '.json']
const decoder = new TextDecoder('utf-8', { fatal: true })
const fold = (name) => name.toLowerCase()

function options(args) {
  const parsed = new Map()
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    if (parsed.has(arg)) throw new Error(`Repeated option: ${arg}`)
    if (switches.has(arg)) parsed.set(arg, true)
    else if (optionNames.has(arg)) {
      const value = args[++index]
      if (!value || value.startsWith('--')) throw new Error(`Expected a value for ${arg}`)
      parsed.set(arg, value)
    } else throw new Error(`Unknown option: ${arg}`)
  }
  const git = parsed.get('--git') ?? 'auto'
  if (!['auto', 'off', 'required'].includes(git)) throw new Error(`Unknown Git mode: ${git}`)
  if (parsed.has('--archive-prefix') && !parsed.has('--archive-list')) {
    throw new Error('--archive-prefix requires --archive-list')
  }
  return parsed
}

function excluded(path) {
  const parts = fold(path).split('/')
  const [top, second] = parts
  // Nested source directories named coverage are application code.
  return top === 'denetim' || coverageOutputs.has(top) || coverageOutputs.has(`${top}/${second}`) ||
    parts.some((part) => ignored.has(part))
}

class Inventory {
  directories = new Map([['', new Map()]])
  files = new Set()

  constructor(name, root) {
    this.name = name
    this.root = root
  }

  add(path, type) {
    const parent = posix.dirname(path) === '.' ? '' : posix.dirname(path)
    if (!this.directories.has(parent)) this.add(parent, 'directory')
    const entries = this.directories.get(parent)
    const name = posix.basename(path)
    const existing = entries.get(name)
    if (existing && existing !== type) throw new Error(`${this.name}: path is both a file and directory: ${path}`)
    entries.set(name, type)
    if (type === 'directory') {
      if (!this.directories.has(path)) this.directories.set(path, new Map())
    } else this.files.add(path)
  }

  lookup(path, allowFolded = false) {
    if (!path) return { path: '', type: 'directory' }
    let current = ''
    let type
    for (const part of path.split('/')) {
      const entries = this.directories.get(current)
      if (!entries) return type === 'symlink' ? { path: current, type } : undefined
      const matches = entries.has(part) ? [part] : allowFolded
        ? [...entries.keys()].filter((name) => fold(name) === fold(part)) : []
      if (matches.length !== 1) return undefined
      const [name] = matches
      type = entries.get(name)
      current = current ? `${current}/${name}` : name
    }
    return { path: current, type }
  }

  collisions() {
    const findings = []
    for (const [dir, entries] of this.directories) {
      for (const names of byCase(entries.keys()).values()) {
        if (names.length > 1) {
          findings.push({ code: 'case-collision', source: this.name, paths: names.map((name) => dir ? `${dir}/${name}` : name) })
        }
      }
    }
    return findings
  }

  read(path) {
    return decoder.decode(readFileSync(join(this.root, path)))
  }
}

function byCase(paths) {
  const grouped = new Map()
  for (const path of [...paths].sort()) {
    const key = fold(path)
    if (!grouped.has(key)) grouped.set(key, [])
    grouped.get(key).push(path)
  }
  return grouped
}

function fromDirectory(name, path) {
  const inventory = new Inventory(name, realpathSync(path))
  function walk(directory) {
    const entries = readdirSync(join(inventory.root, directory), { withFileTypes: true })
    for (const entry of entries) {
      const path = directory ? `${directory}/${entry.name}` : entry.name
      if (excluded(path)) continue
      if (entry.isDirectory()) {
        inventory.add(path, 'directory')
        walk(path)
      } else if (entry.isSymbolicLink()) inventory.add(path, 'symlink')
      else if (entry.isFile()) inventory.add(path, 'file')
    }
  }
  walk('')
  return inventory
}

function repositoryPath(raw) {
  if (raw.startsWith('/')) throw new Error(`Invalid inventory path: ${JSON.stringify(raw)}`)
  let path = raw.replace(/^(?:\.\/)+/u, '').replace(/\/+$/u, '')
  if (path === '.') path = ''
  if (path && (path.includes('\\') || path.includes('\0') || /^[A-Za-z]:/u.test(path) ||
      path.split('/').some((part) => !part || part === '.' || part === '..'))) {
    throw new Error(`Invalid inventory path: ${JSON.stringify(raw)}`)
  }
  return path
}

function fromPaths(name, paths, prefix = '') {
  const inventory = new Inventory(name)
  let matched = false
  for (const raw of paths) {
    if (!raw) continue
    let path = repositoryPath(raw)
    if (prefix) {
      if (path === prefix) continue
      if (!path.startsWith(`${prefix}/`)) continue
      path = path.slice(prefix.length + 1)
    }
    if (!path) continue
    matched = true
    if (!excluded(path)) inventory.add(path, raw.endsWith('/') ? 'directory' : 'file')
  }
  if (name === 'archive-list' && !matched) throw new Error('Archive list contains no paths under the selected root')
  return inventory
}

function gitInventory(root, mode) {
  if (mode === 'off') return
  // An extracted tree may sit inside a Git worktree. Only use its own Git index.
  if (!lstatSync(join(root, '.git'), { throwIfNoEntry: false })) {
    if (mode === 'required') throw new Error(`Git index required at ${root}`)
    return
  }
  const result = execFileSync('git', ['-C', root, 'ls-files', '--cached', '-z', '--full-name'], {
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  return fromPaths('git', decoder.decode(result).split('\0'))
}

function compare(left, right) {
  const onlyLeft = [...left.files].filter((path) => !right.files.has(path)).sort()
  const onlyRight = [...right.files].filter((path) => !left.files.has(path)).sort()
  const leftByCase = byCase(onlyLeft)
  const rightByCase = byCase(onlyRight)
  const caseChanges = []
  const changed = new Set()
  for (const [key, paths] of leftByCase) {
    const other = rightByCase.get(key)
    if (paths.length === 1 && other?.length === 1) {
      caseChanges.push({ left: paths[0], right: other[0] })
      changed.add(key)
    }
  }
  return {
    left: left.name,
    right: right.name,
    onlyLeft: onlyLeft.filter((path) => !changed.has(fold(path))),
    onlyRight: onlyRight.filter((path) => !changed.has(fold(path))),
    caseChanges,
  }
}

function localPath(file, { kind, specifier, urlSyntax }) {
  const pkg = file.split('/')[0]
  const url = kind === 'url' || kind === 'css-url'
  const css = kind.startsWith('css-')
  const require = kind.startsWith('require')
  const vite = !require && !file.endsWith('.cjs') &&
    (pkg === 'frontend' || (!['backend', 'ai-bridge', 'scripts'].includes(pkg) && !file.endsWith('.mjs')))
  const explicitRelative = relative.test(specifier)
  const rooted = specifier.startsWith('/')
  if (/^(?:file:|[A-Za-z]:[/\\]|\\\\)/iu.test(specifier)) return { code: 'outside-root' }
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/iu.test(specifier)) return
  // In CSS, a bare import name can be a package. A filename or url() is a local reference.
  if (!rooted && !explicitRelative && !url && !urlSyntax && !(css && /\.[^/?#]+(?:[?#]|$)/u.test(specifier))) return
  if (rooted && pkg !== 'frontend') return { code: 'outside-root' }

  let path = require ? specifier : specifier.split(/[?#]/u, 1)[0]
  if (!path) return
  if (!require && path.includes('%')) {
    if (/%(?:2f|5c)/iu.test(path)) return { code: 'invalid-path' }
    try {
      path = decodeURIComponent(path)
    } catch {
      return { code: 'invalid-path' }
    }
  }
  if (/[\\\0]/u.test(path)) return { code: 'invalid-path' }
  const parent = posix.dirname(file)
  const assets = css || url
  const fromPublic = rooted && assets
  const bases = fromPublic ? ['frontend', 'frontend/public'] : [rooted ? 'frontend' : parent]
  const paths = []
  for (const base of bases) {
    const parts = base === '.' ? [] : base.split('/')
    const boundary = rooted ? parts.length : 0
    for (const part of path.split('/')) {
      if (part === '..') {
        if (parts.length === boundary) return { code: 'outside-root' }
        parts.pop()
      } else if (part && part !== '.') parts.push(part)
    }
    paths.push(parts.join('/'))
  }
  return {
    paths,
    allowDirectory: kind === 'url',
    trailingSlash: path.endsWith('/'),
    extensions: kind === 'css-import' && vite ? ['.css'] : assets ? [] : require ? cjsExtensions : vite ? viteExtensions : [],
    allowIndex: !assets && (vite || require),
    require,
  }
}

function locate(inventory, source, request, allowFolded) {
  const look = (path) => inventory.lookup(path, allowFolded)
  const usable = (match, type) => match?.type === type || match?.type === 'symlink'
  const file = (path) => {
    for (const candidate of [path, ...request.extensions.map((ext) => `${path}${ext}`)]) {
      const match = look(candidate)
      if (usable(match, 'file')) return { ...match, expected: candidate }
    }
  }
  const index = (path) => {
    for (const ext of request.extensions) {
      const candidate = `${path ? `${path}/` : ''}index${ext}`
      const match = look(candidate)
      if (usable(match, 'file')) return { ...match, expected: candidate }
    }
  }
  for (const path of request.paths) {
    const match = look(path)
    if (match?.type === 'symlink' || (request.allowDirectory && match?.type === 'directory')) {
      return { ...match, expected: path }
    }
    if (!request.trailingSlash) {
      const target = file(path)
      if (target) return target
    }
    if (match?.type !== 'directory' || !request.allowIndex) continue
    if (request.require) {
      const entry = look(`${path ? `${path}/` : ''}package.json`)
      if (entry?.type === 'file' && source.lookup(entry.path)?.type === 'file') {
        const { main } = JSON.parse(source.read(entry.path))
        if (typeof main === 'string' && main) {
          const mainPath = posix.join(path, main)
          if (mainPath === '..' || mainPath.startsWith('../') || /^[\\/]|^[A-Za-z]:/u.test(main)) {
            return { type: 'outside-root', expected: main }
          }
          const target = file(mainPath) ?? index(mainPath)
          if (target) {
            if (match.path !== path) return { ...match, expected: path }
            const expectedEntry = `${path ? `${path}/` : ''}package.json`
            if (entry.path !== expectedEntry) return { ...entry, expected: expectedEntry }
            return target
          }
        }
      }
    }
    const target = index(path)
    if (target) return target
  }
}

function lineStarts(source) {
  return [0, ...Array.from(source.matchAll(/\r\n|[\n\r\u2028\u2029]/gu), (match) => match.index + match[0].length)]
}

function position(starts, offset) {
  let first = 0
  let last = starts.length
  while (last - first > 1) {
    const middle = (first + last) >>> 1
    if (starts[middle] <= offset) first = middle
    else last = middle
  }
  return { line: first + 1, column: offset - starts[first] + 1 }
}

function scan(inventory, source, includeTests, findings) {
  const counts = { files: 0, references: 0 }
  for (const file of [...inventory.files].sort()) {
    const css = file.endsWith('.css')
    if (!css && !javascript.test(file)) continue
    if (!includeTests && (file.split('/').some((part) => testDirectories.has(part)) || /\.(?:test|spec)\.[^.]+$/u.test(file))) continue
    const where = { source: inventory.name, file }
    if (source.lookup(file)?.type !== 'file') {
      findings.push({ ...where, code: 'source-unavailable' })
      continue
    }
    const contents = source.read(file)
    counts.files++
    const references = css ? cssReferences(contents) : javascriptReferences(contents, /\.jsx?$/u.test(file))
    const starts = lineStarts(contents)
    for (const { offset, ...reference } of references) {
      const request = localPath(file, reference)
      if (!request) continue
      counts.references++
      const location = { ...where, ...position(starts, offset), ...reference }
      if (request.code) {
        findings.push({ ...location, code: request.code })
        continue
      }
      const actual = locate(inventory, source, request, false) ?? locate(inventory, source, request, true)
      if (!actual) findings.push({ ...location, code: 'missing-path', expected: request.paths })
      else if (actual.type === 'outside-root') findings.push({ ...location, code: 'outside-root', expected: actual.expected })
      else if (actual.type === 'symlink') findings.push({ ...location, code: 'symlink-path', actual: actual.path })
      else if (actual.path !== actual.expected) {
        findings.push({ ...location, code: 'wrong-case', expected: actual.expected, actual: actual.path })
      }
    }
  }
  return counts
}

function report(parsed) {
  const root = parsed.get('--root') ?? fileURLToPath(new URL('..', import.meta.url))
  const worktree = fromDirectory('worktree', root)
  const git = gitInventory(worktree.root, parsed.get('--git') ?? 'auto')
  const archive = parsed.has('--archive-root') ? fromDirectory('archive', parsed.get('--archive-root')) : undefined
  let archiveList
  if (parsed.has('--archive-list')) {
    const list = parsed.get('--archive-list')
    const raw = decoder.decode(readFileSync(list === '-' ? 0 : list))
    const prefix = repositoryPath(parsed.get('--archive-prefix') ?? '')
    archiveList = fromPaths('archive-list', raw.split(raw.includes('\0') ? '\0' : /\r?\n/u), prefix)
  }

  const inventories = [worktree, git, archive, archiveList].filter(Boolean)
  const findings = inventories.flatMap((inventory) => inventory.collisions())
  const scans = {}
  const includeTests = parsed.has('--include-tests')
  for (const inventory of [worktree, archive, archiveList].filter(Boolean)) {
    scans[inventory.name] = scan(inventory, inventory.root ? inventory : archive ?? worktree, includeTests, findings)
  }
  const differences = []
  for (const left of inventories) {
    for (const right of inventories.slice(inventories.indexOf(left) + 1)) {
      differences.push(compare(left, right))
    }
  }
  const drift = differences.some(({ onlyLeft, onlyRight, caseChanges }) => onlyLeft.length || onlyRight.length || caseChanges.length)
  return {
    version: 1,
    ok: findings.length === 0 && !(parsed.has('--strict-inventory') && drift),
    root: worktree.root,
    inventories: Object.fromEntries(inventories.map(({ name, files }) => [name, files.size])),
    scans,
    findings,
    differences,
  }
}

function printReport(result) {
  for (const finding of result.findings) {
    const { source, file, line, column, code, specifier, actual, paths, expected } = finding
    const where = line ? `${file}:${line}:${column}` : file
    const detail = actual ?? paths?.join(', ') ?? (code === 'outside-root' ? expected : undefined)
    console.log(`${source}${where ? ` ${where}` : ''} ${code}${specifier === undefined ? '' : ` ${JSON.stringify(specifier)}`}${detail ? ` -> ${detail}` : ''}`)
  }
  for (const { left, right, onlyLeft, onlyRight, caseChanges } of result.differences) {
    console.log(`${left} vs ${right}: ${onlyLeft.length} only in ${left}, ${onlyRight.length} only in ${right}, ${caseChanges.length} case changes`)
    for (const path of onlyLeft) console.log(`  ${left} only: ${path}`)
    for (const path of onlyRight) console.log(`  ${right} only: ${path}`)
    for (const change of caseChanges) console.log(`  case: ${change.left} -> ${change.right}`)
  }
  for (const [source, { files, references }] of Object.entries(result.scans)) {
    console.log(`${source}: checked ${references} local references in ${files} source files`)
  }
  console.log(`Linux paths: ${result.ok ? 'passed' : 'failed'} (${result.findings.length} path findings)`)
}

const args = process.argv.slice(2)
try {
  const parsed = options(args)
  if (parsed.has('--help') || parsed.has('-h')) console.log(help.trimEnd())
  else {
    const result = report(parsed)
    if (parsed.has('--json')) console.log(JSON.stringify(result, null, 2))
    else printReport(result)
    process.exitCode = result.ok ? 0 : 1
  }
} catch (error) {
  const message = error.message
  if (args.includes('--json')) console.log(JSON.stringify({ version: 1, ok: false, error: message }))
  else console.error(`check-linux-paths: ${message}\nRun with --help for usage.`)
  process.exitCode = 2
}
