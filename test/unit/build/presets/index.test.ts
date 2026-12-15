import type { Nuxt } from 'nuxt/schema'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resolvePreset } from '../../../../src/build/presets'

const nuxt = (preset?: string) => ({ options: { nitro: { preset } } }) as unknown as Nuxt

describe('resolvePreset', () => {
  beforeEach(() => {
    vi.stubEnv('VERCEL', '')
    vi.stubEnv('NITRO_PRESET', '')
  })
  afterEach(() => vi.unstubAllEnvs())

  it('defaults to node', () => {
    expect(resolvePreset(nuxt()).name).toBe('node')
    expect(resolvePreset(nuxt('node-server')).name).toBe('node')
  })

  it('switches to vercel when Nitro targets Vercel or the build runs on Vercel', () => {
    expect(resolvePreset(nuxt('vercel')).name).toBe('vercel')
    vi.stubEnv('NITRO_PRESET', 'vercel_edge')
    expect(resolvePreset(nuxt()).name).toBe('vercel')
    vi.stubEnv('NITRO_PRESET', '')
    vi.stubEnv('VERCEL', '1')
    expect(resolvePreset(nuxt()).name).toBe('vercel')
  })

  it('prefers an explicit Nitro preset to the Vercel environment', () => {
    vi.stubEnv('VERCEL', '1')
    expect(resolvePreset(nuxt('node-server')).name).toBe('node')
  })

  it('prefers `nitro.preset` to `NITRO_PRESET`, as Nitro does', () => {
    vi.stubEnv('NITRO_PRESET', 'node-server')
    expect(resolvePreset(nuxt('vercel')).name).toBe('vercel')
    vi.stubEnv('NITRO_PRESET', 'vercel')
    expect(resolvePreset(nuxt('node-server')).name).toBe('node')
  })

  it('prefers `content.preset` to detection', () => {
    expect(resolvePreset(nuxt('vercel'), 'node').name).toBe('node')
    expect(resolvePreset(nuxt(), 'vercel').name).toBe('vercel')
  })
})
