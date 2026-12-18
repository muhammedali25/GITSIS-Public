#!/usr/bin/env node
// Run after COPY, before generators or compilers change the builder tree.
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const manifest = 'SOURCE-MANIFEST.json'
const hash = (data) => createHash('sha256').update(data).digest('hex')
const digest = /^[a-f0-9]{64}$/u
const critical = [
  '.npmrc', 'package.json', 'pnpm-workspace.yaml', 'pnpm-lock.yaml',
  'backend/package.json', 'backend/healthcheck.js', 'backend/src/server.js',
  'backend/prisma/schema.prisma', 'backend/scripts/db-migrate.mjs', 'backend/scripts/docker-entrypoint.sh',
  'frontend/package.json', 'frontend/index.html', 'frontend/src/main.jsx',
  'frontend/vite.config.js', 'frontend/postcss.config.js', 'frontend/tailwind.config.js',
  'frontend/nginx/default.conf', 'frontend/nginx/proxy-api.conf', 'frontend/nginx/security-headers.conf',
  'frontend/nginx/realip.conf.example', 'scripts/check-linux-paths.mjs', 'scripts/linux-paths/references.mjs',
]
const installed = new Set(['node_modules', 'backend/node_modules', 'frontend/node_modules'])

function inventory(files) {
  if (!Array.isArray(files) || !files.length) throw new Error('Empty source inventory')
  const rows = new Map()
  const paths = new Map()
  for (const row of files) {
    const name = row?.path
    if (typeof name !== 'string' || /[\\:\p{C}]/u.test(name)) throw new Error('Unsafe source path')
    const parts = name.split('/')
    if (parts.some(part => !part || part === '.' || part === '..' || part.toLowerCase() === 'node_modules')) {
      throw new Error('Unsafe source path')
    }
    if (typeof row.sha256 !== 'string' || !digest.test(row.sha256) || !Number.isSafeInteger(row.bytes) || row.bytes < 0) {
      throw new Error(`Invalid size or digest for ${name}`)
    }
    let prefix = ''
    for (const part of parts) {
      prefix = prefix ? `${prefix}/${part}` : part
      const key = prefix.normalize('NFC').toUpperCase()
      const prior = paths.get(key)
      if (key === manifest.toUpperCase() || (prior && (prior !== prefix || rows.has(prior) || prefix === name))) {
        throw new Error(`Conflicting source path: ${prefix}`)
      }
      paths.set(key, prefix)
    }
    rows.set(name, row)
  }
  return rows
}

function runtime(name) {
  if (name.startsWith('frontend/src/')) {
    return !name.includes('/__tests__/') && !/\/[^/]*\.test\.[^/]*$/u.test(name)
  }
  return /^(?:backend\/(?:src|prisma|scripts)|frontend\/(?:public|nginx)|scripts\/(?:lib|linux-paths))\//u.test(name)
    || /^scripts\/[^/]+\.(?:mjs|sh)$/u.test(name)
    || /^(?:(?:frontend|backend)\/)?[^/]+$/u.test(name) && !(/\.(?:md|pdf)$/iu.test(name) ||
      /(?:^|\/)(?:Dockerfile|\.dockerignore|\.gitignore|\.gitattributes|\.env\.example|compose[^/]*\.yaml)$/u.test(name))
}

function verify(root, expected) {
  for (let dir = root; ; dir = dirname(dir)) {
    if (!lstatSync(dir).isDirectory()) throw new Error('Source root contains a link or non-directory')
    if (dir === dirname(dir)) break
  }
  const manifestPath = join(root, manifest)
  const stat = lstatSync(manifestPath, { throwIfNoEntry: false })
  if (!stat && expected === undefined) {
    console.log('UNBOUND build: no source manifest or expected digest supplied')
    return
  }
  if (!stat?.isFile()) throw new Error('Missing or non-regular SOURCE-MANIFEST.json')
  if (expected === undefined || !digest.test(expected)) throw new Error('Require --expected with a lowercase SHA-256')
  const raw = readFileSync(manifestPath)
  if (hash(raw) !== expected) throw new Error('External SHA-256 differs from SOURCE-MANIFEST.json')
  const rows = inventory(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)).files)
  const checked = new Set()
  function walk(parent) {
    for (const entry of readdirSync(join(root, parent), { withFileTypes: true })) {
      const name = parent ? `${parent}/${entry.name}` : entry.name
      if (name === manifest) continue
      if (entry.isDirectory()) {
        if (rows.has(name)) throw new Error(`Expected file: ${name}`)
        if (!installed.has(name)) walk(name)
        continue
      }
      if (!entry.isFile()) throw new Error(`Symlink or special file: ${name}`)
      const row = rows.get(name)
      if (!row) {
        if (runtime(name)) throw new Error(`Unlisted build input: ${name}`)
        continue
      }
      const data = readFileSync(join(root, name))
      if (data.length !== row.bytes || hash(data) !== row.sha256) throw new Error(`Source bytes differ: ${name}`)
      checked.add(name)
    }
  }
  walk('')
  for (const name of critical) {
    if (!rows.has(name)) throw new Error(`Missing critical manifest entry: ${name}`)
  }
  if (![...rows.keys()].some(name => /^backend\/prisma\/migrations\/[^/]+\/migration\.sql$/u.test(name))) {
    throw new Error('Missing Prisma migration inventory')
  }
  for (const name of rows.keys()) {
    if (runtime(name) && !checked.has(name)) throw new Error(`Missing build input: ${name}`)
  }
  console.log(`Verified ${checked.size} source files against external SHA-256 ${expected}`)
}

try {
  const { values } = parseArgs({ options: { root: { type: 'string', default: '.' }, expected: { type: 'string' } } })
  verify(resolve(values.root), values.expected)
} catch (error) {
  console.error(`Build source verification failed: ${error.message}`)
  process.exitCode = 1
}
