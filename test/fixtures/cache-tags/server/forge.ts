import { createHash } from 'node:crypto'
import { fake } from 'forges/fake'

/** Files of each commit of `acme/docs`: `c2` edits the body of `guide.md` after its description, `c3` adds `missing.md`. */
const c1 = { 'docs/index.md': '# Home', 'docs/guide.md': '# Guide\n\nThe guide.\n\nFirst version.', 'docs/other.md': '# Other' }
const c2 = { ...c1, 'docs/guide.md': '# Guide\n\nThe guide.\n\nSecond version.' }
const c3 = { ...c2, 'docs/missing.md': '# Missing' }
const commits: Record<string, Record<string, string>> = { c1, c2, c3 }

/** Head commit of `acme/docs`, moved by `/api/push`. */
export const head = { sha: 'c1' }

const fakeForge = fake({
  seed: {
    repos: [{ repo: 'acme/docs' }],
    files: Object.entries(commits).flatMap(([ref, files]) => Object.entries(files).map(([path, content]) => ({ repo: 'acme/docs', ref, path, content }))),
  },
})

const gitBlobId = (content: string) => createHash('sha1').update(`blob ${Buffer.byteLength(content)}\0${content}`).digest('hex')

/** Fake forge that answers as GitHub where `forges/fake` differs: blob IDs in trees, and `commits.list()` returning the head. */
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
