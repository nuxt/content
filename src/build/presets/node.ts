import type { Preset } from '.'

// No CDN integration: a source following a branch reaches browsers once their cached responses expire.
export default { name: 'node' } satisfies Preset
