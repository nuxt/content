import { createHash } from 'node:crypto'
import { fake } from 'forges/fake'

/** Files of each commit of `acme/docs`. */
const commits: Record<string, Record<string, string>> = {
  d1: { 'docs/index.md': '# Docs at d1', 'docs/old.md': '# Old' },
  d3: { 'docs/index.md': '# Docs at d3', 'docs/new.md': '# New' },
}

/** Head commit of `acme/docs`, moved by `/api/push`. */
export const head = { sha: 'd1' }

const fakeForge = fake({
  seed: {
    repos: [{ repo: 'acme/docs' }],
    files: Object.entries(commits).flatMap(([ref, files]) => Object.entries(files).map(([path, content]) => ({ repo: 'acme/docs', ref, path, content }))),
  },
})

const gitBlobId = (content: string) => createHash('sha1').update(`blob ${Buffer.byteLength(content)}\0${content}`).digest('hex')

/**
 * Set by the fixture's `nitro:build:before` hook: the head a push moved to, and the tree listings since.
 * On `globalThis`, as the module process and the prerender load their own copy of this file.
 */
const prerender = () => (globalThis as { __livePrerender?: { head: string, listings: number } }).__livePrerender

/** Fake forge that answers as GitHub where `forges/fake` differs: blob IDs in trees, and `commits.list()` returning the head. */
export const provider = new Proxy(fakeForge, {
  get: (target, key) => {
    if (key === 'contents') {
      return {
        ...target.contents,
        tree: (_repo: unknown, options: { ref: string }) => {
          if (prerender()) prerender()!.listings++
          return Object.assign((async function* () {
            yield* Object.entries(commits[options.ref]!).map(([path, content]) => ({ path, type: 'file', sha: gitBlobId(content) }))
          })(), { warnings: [] })
        },
      }
    }
    if (key === 'commits') {
      return { list: () => ({ page: async () => ({ items: [{ sha: prerender()?.head ?? head.sha }] }) }) }
    }
    return Reflect.get(target, key)
  },
})
