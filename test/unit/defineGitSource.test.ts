import { describe, expect, it, vi } from 'vitest'
import { defineGitSource } from '../../src/utils/source'
import { downloadGitRepository } from '../../src/utils/git'

vi.mock('../../src/utils/git', () => ({
  downloadGitRepository: vi.fn(),
}))

async function resolveCwd(repository: string | Record<string, unknown>) {
  const source = defineGitSource({ include: 'docs/**', repository } as never)
  await source.prepare!({ rootDir: '/root' } as never)
  return source.cwd
}

describe('defineGitSource', () => {
  it.each([
    ['https://git.example.com/repo.git', 'https://git.example.com/repo.git', 'main'],
    ['https://git.example.com/org/repo', 'https://git.example.com/org/repo', 'main'],
    ['https://host/scm/org/repo.git', 'https://host/scm/org/repo.git', 'main'],
    ['https://host/scm/org/repo', 'https://host/scm/org/repo', 'main'],
    ['https://host/org/re%23po.git', 'https://host/org/re%23po.git', 'main'],
    ['https://host/scm/org/re%3Fpo.git', 'https://host/scm/org/re%3Fpo.git', 'main'],
    ['https://host/projects/ORG/repos/re%70o/browse', 'https://host/ORG/re%70o', 'main'],
    ['https://host/users/org/repos/re%23po/browse?at=dev', 'https://host/~org/re%23po', 'dev'],
    ['https://host/scm/org/re%2523po/tree/dev', 'https://host/org/re%2523po', 'dev'],
    ['https://host/org/re%23po/tree/dev', 'https://host/org/re%23po', 'dev'],
    ['https://github.com/nuxt/cli/tree/dev/example.git', 'https://github.com/nuxt/cli', 'dev'],
  ])('preserves the repository suffix in %s', async (url, expected, branch) => {
    const cwd = await resolveCwd(url)
    expect(downloadGitRepository).toHaveBeenLastCalledWith(expected, cwd, undefined, { branch })
  })

  it('keys the checkout directory on the resolved ref', async () => {
    expect(await resolveCwd('https://github.com/nuxt/cli/tree/main'))
      .toBe('/root/.data/content/github.com-nuxt-cli-main')
    expect(await resolveCwd({ url: 'https://github.com/nuxt/cli', tag: 'v3.37.0' }))
      .toBe('/root/.data/content/github.com-nuxt-cli-tag-v3.37.0')
    expect(await resolveCwd({ url: 'https://github.com/nuxt/cli', branch: 'dev' }))
      .toBe('/root/.data/content/github.com-nuxt-cli-dev')
  })

  it('distinguishes a branch from a tag of the same name', async () => {
    const branch = await resolveCwd({ url: 'https://github.com/nuxt/cli', branch: 'v3.37.0' })
    const tag = await resolveCwd({ url: 'https://github.com/nuxt/cli', tag: 'v3.37.0' })
    expect(branch).not.toBe(tag)
  })

  it('sanitises slashes in the ref without collapsing distinct refs', async () => {
    const slashed = await resolveCwd({ url: 'https://github.com/nuxt/cli', branch: 'release/v4.0.0' })
    const dashed = await resolveCwd({ url: 'https://github.com/nuxt/cli', branch: 'release-v4.0.0' })

    expect(slashed).toMatch(/^\/root\/\.data\/content\/github\.com-nuxt-cli-release-v4\.0\.0-/)
    expect(dashed).toBe('/root/.data/content/github.com-nuxt-cli-release-v4.0.0')
    expect(slashed).not.toBe(dashed)

    const escaped = await resolveCwd({ url: 'https://github.com/nuxt/cli', branch: '../../escape' })
    expect(escaped.split('/').slice(0, -1).join('/')).toBe('/root/.data/content')
  })

  it('defaults to main when no ref is given', async () => {
    expect(await resolveCwd('https://github.com/nuxt/cli'))
      .toBe('/root/.data/content/github.com-nuxt-cli-main')
  })
})
