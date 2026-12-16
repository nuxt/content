import { createHash } from 'node:crypto'
import { fake } from 'forges/fake'

const c1 = { 'docs/index.md': '# Home', 'docs/guide.md': '# Guide\n\nThe guide.\n\nFirst version.', 'docs/other.md': '# Other', 'docs/café.md': '# Café', 'docs/_partial.md': '# Partial\n\nThe partial.\n\nFirst version.', 'docs/.navigation.yml': 'title: Docs' }
const c2 = { ...c1, 'docs/guide.md': '# Guide\n\nThe guide.\n\nSecond version.', 'docs/_partial.md': '# Partial\n\nThe partial.\n\nSecond version.' }
const c3 = { ...c2, 'docs/missing.md': '# Missing' }
const commits: Record<string, Record<string, string>> = { c1, c2, c3 }

export const head = { sha: 'c1' }

const fakeForge = fake({
  seed: {
    repos: [{ repo: 'acme/docs' }],
    files: Object.entries(commits).flatMap(([ref, files]) => Object.entries(files).map(([path, content]) => ({ repo: 'acme/docs', ref, path, content }))),
  },
})

const gitBlobId = (content: string) => createHash('sha1').update(`blob ${Buffer.byteLength(content)}\0${content}`).digest('hex')

// Fill in tree blob SHAs and `commits.list()` missing from `forges/fake`.
export const provider = new Proxy(fakeForge, {
  get: (target, key) => {
    if (key === 'contents') {
      return {
        ...target.contents,
        tree: (_repo: unknown, options: { ref: string }) => Object.assign((async function* () {
          yield* Object.entries(commits[options.ref]!).map(([path, content]) => ({ path, type: 'file', sha: gitBlobId(content) }))
        })(), { warnings: [] }),
      }
    }
    if (key === 'commits') {
      return { list: () => ({ page: async () => ({ items: [{ sha: head.sha }] }) }) }
    }
    return Reflect.get(target, key)
  },
})
