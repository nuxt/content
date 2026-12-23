import { readFile } from 'node:fs/promises'
import { join, normalize } from 'pathe'
import { withLeadingSlash, withoutTrailingSlash } from 'ufo'
import { glob } from 'tinyglobby'
import { hash } from 'ohash'
import type { CollectionSource, ResolvedCollectionSource } from '../types/collection'
import { downloadGitRepository } from './git'
import { logger } from './dev'
import gitUrlParse from 'git-url-parse'

export function getExcludedSourcePaths(source: CollectionSource) {
  return [
    ...(source!.exclude || []),
    // Ignore OS files
    '**/.DS_Store',
    // Ignore temporary files created by editors and tools during non-atomic writes
    '**/*.tmp',
    '**/*.tmp.*',
    '**/*~',
    '**/.#*',
    '**/~*',
  ]
}

export function defineLocalSource(source: CollectionSource | ResolvedCollectionSource): ResolvedCollectionSource {
  if (source.include.startsWith('./') || source.include.startsWith('../')) {
    logger.warn('Collection source should not start with `./` or `../`.')
    source.include = source.include.replace(/^(\.\/|\.\.\/|\/)*/, '')
  }

  // If source is a CSV file, define a CSV source
  if (source.include.endsWith('.csv') && !source.include.includes('*')) {
    return defineCSVSource(source)
  }

  const { fixed } = parseSourceBase(source)
  const resolvedSource: ResolvedCollectionSource = {
    _resolved: true,
    prefix: withoutTrailingSlash(withLeadingSlash(fixed)),
    prepare: async ({ rootDir }) => {
      resolvedSource.cwd = source.cwd
        ? String(normalize(source.cwd)).replace(/^~~\//, rootDir)
        : join(rootDir, 'content')
    },
    getKeys: async () => {
      const _keys = await glob(source.include, { cwd: resolvedSource.cwd, ignore: getExcludedSourcePaths(source), dot: true, expandDirectories: false })
        .catch((): [] => [])
      return _keys.map(key => key.substring(fixed.length))
    },
    getItem: async (key) => {
      const fullPath = join(resolvedSource.cwd, fixed, key)
      const content = await readFile(fullPath, 'utf8')
      return content
    },
    ...source,
    include: source.include,
    cwd: '',
  }
  return resolvedSource
}

export function defineGitSource(source: CollectionSource): ResolvedCollectionSource {
  const resolvedSource = defineLocalSource(source)
  const prepareLocalSource = resolvedSource.prepare
  resolvedSource.prepare = async (opts) => {
    const { rootDir } = opts
    await prepareLocalSource?.(opts)
    if (typeof (source.repository) === 'string') {
      const repository = source?.repository && gitUrlParse(source.repository)
      if (repository) {
        const { protocol, host, full_name, ref } = repository
        source = {
          ...source,
          repository: {
            url: `${protocol}://${host}/${full_name}`,
            branch: ref || 'main',
          },
        }
      }
    }

    if (typeof (source.repository) === 'object') {
      const repository = source?.repository && gitUrlParse(source.repository.url)
      if (repository) {
        const { source: gitSource, owner, name } = repository

        let ref: object | undefined

        if (source.repository.branch && source.repository.tag) {
          throw new Error('Cannot specify both branch and tag for git repository. Please specify one of `branch` or `tag`.')
        }

        const resolvedRef = source.repository.branch || source.repository.tag || repository.ref || 'main'
        // refs may contain `/` (`release/v1`), which would nest or escape the cache directory;
        // a hash suffix keeps escaped refs distinct from each other
        const refKey = /^[\w.-]+$/.test(resolvedRef)
          ? resolvedRef
          : `${resolvedRef.replace(/[^\w.-]+/g, '-')}-${hash(resolvedRef).slice(0, 8)}`
        const refPrefix = source.repository.tag ? 'tag-' : ''
        resolvedSource.cwd = join(rootDir, '.data', 'content', `${gitSource}-${owner}-${name}-${refPrefix}${refKey}`)

        if (source.repository.branch) ref = { branch: source.repository.branch }
        if (source.repository.tag) ref = { tag: source.repository.tag }

        if (!source.repository?.auth && source.authBasic) {
          source.repository.auth = {
            username: source.authBasic.username,
            password: source.authBasic.password,
          }
        }
        if (!source.repository?.auth && source.authToken) {
          source.repository.auth = {
            token: source.authToken,
          }
        }

        await downloadGitRepository(source.repository.url!, resolvedSource.cwd!, source.repository.auth, ref)
      }
    }
  }
  return resolvedSource
}

export function defineCSVSource(source: CollectionSource): ResolvedCollectionSource {
  const { fixed } = parseSourceBase(source)

  let delimiter: string | undefined

  // `getItem` reads the file for each row, split it only when it has changed
  let split = { content: '', rows: [] as string[] }
  const getRows = (content: string) => {
    if (content !== split.content) {
      split = { content, rows: splitCSVRows(content, delimiter) }
    }
    return split.rows
  }

  const resolvedSource: ResolvedCollectionSource = {
    _resolved: true,
    prefix: withoutTrailingSlash(withLeadingSlash(fixed)),
    prepare: async ({ rootDir, csvDelimiter }) => {
      delimiter = csvDelimiter
      resolvedSource.cwd = source.cwd
        ? String(normalize(source.cwd)).replace(/^~~\//, rootDir)
        : join(rootDir, 'content')
    },
    getKeys: async () => {
      const _keys = await glob(source.include, { cwd: resolvedSource.cwd, ignore: getExcludedSourcePaths(source), dot: true, expandDirectories: false })
        .catch((): [] => [])
      const keys = _keys.map(key => key.substring(fixed.length))
      if (keys.length !== 1) {
        return keys
      }

      const content = await readFile(join(resolvedSource.cwd, fixed, keys[0]!), 'utf8')
      // The first row is the header and should not be included
      return getRows(content).slice(1).map((_, index) => `${keys[0]}#${index + 1}`)
    },
    getItem: async (key) => {
      const [csvKey, csvIndex] = key.split('#')
      const fullPath = join(resolvedSource.cwd, fixed, csvKey!)
      const content = await readFile(fullPath, 'utf8')

      if (key.includes('#')) {
        const rows = getRows(content)
        return rows[0] + '\n' + rows[+(csvIndex || 0)]!
      }

      return content
    },
    ...source,
    include: source.include,
    cwd: '',
  }
  return resolvedSource
}

/**
 * Split CSV content into rows. Line breaks inside quoted fields are part of the row.
 * The delimiter must be the one that the CSV transformer uses.
 */
function splitCSVRows(content: string, delimiter?: string): string[] {
  const delimiterChar = (delimiter || ',').charAt(0)
  const rows: string[] = []
  let row = ''
  let quoted = false

  for (const line of content.replace(/^\uFEFF/, '').split('\n')) {
    row = quoted ? `${row}\n${line}` : line

    let closingQuote = -1
    for (let i = line.indexOf('"'); i !== -1; i = line.indexOf('"', i + 1)) {
      if (quoted) {
        quoted = false
        closingQuote = i
      }
      else {
        // A quote opens a field at its start, or continues it when the quote is escaped (`""`)
        quoted = i === 0 || closingQuote === i - 1 || line[i - 1] === delimiterChar
      }
    }

    if (!quoted) {
      rows.push(row)
    }
  }

  // Keep the rest of the file when a quoted field is never closed
  if (quoted) {
    rows.push(row)
  }

  // A line break at the end of the file does not start a new row
  if (rows[rows.length - 1] === '') {
    rows.pop()
  }

  return rows
}

export function parseSourceBase(source: CollectionSource) {
  const [fixPart, ...rest] = source.include.includes('*') ? source.include.split('*') : ['', source.include]
  return {
    fixed: fixPart || '',
    dynamic: '*' + rest.join('*'),
  }
}
