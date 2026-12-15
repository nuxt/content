import { createHash } from 'node:crypto'
import { repoSlug, type RepoRef } from 'forges'
import { fake } from 'forges/fake'

const commits: Record<string, Record<string, Record<string, string>>> = {
  'acme/docs': {
    d1: { 'docs/index.md': '# Docs at d1', 'docs/old.md': '# Old' },
    d3: { 'docs/index.md': '# Docs at d3', 'docs/new.md': '# New' },
  },
  'acme/blog': {
    b1: { 'blog/index.md': '# Blog at b1' },
  },
}

/** Head commit of each repository, moved by `/api/push`. */
export const heads: Record<string, string> = { 'acme/docs': 'd1', 'acme/blog': 'b1' }

const fakeForge = fake({
  seed: {
    repos: Object.keys(commits).map(repo => ({ repo })),
    files: Object.entries(commits).flatMap(([repo, refs]) => Object.entries(refs).flatMap(([ref, files]) => Object.entries(files).map(([path, content]) => ({ repo, ref, path, content })))),
  },
})

const gitBlobId = (content: string) => createHash('sha1').update(`blob ${Buffer.byteLength(content)}\0${content}`).digest('hex')

/** Fake forge that answers as GitHub where `forges/fake` differs: blob IDs in trees, and `commits.list()` returning the head. */
export const provider = new Proxy(fakeForge, {
  get: (target, key) => {
    if (key === 'contents') {
      return {
        ...target.contents,
        tree: (repo: RepoRef, options: { ref: string }) => Object.assign((async function* () {
          yield* Object.entries(commits[repoSlug(repo)]![options.ref]!).map(([path, content]) => ({ path, type: 'file', sha: gitBlobId(content) }))
        })(), { warnings: [] }),
      }
    }
    if (key === 'commits') {
      return { list: (repo: RepoRef) => ({ page: async () => ({ items: [{ sha: heads[repoSlug(repo)] }] }) }) }
    }
    return Reflect.get(target, key)
  },
})
