/** Where the content API, manifests and snapshots are served. */
export const CONTENT_BASE_PATH = '/__nuxt_content'

/** Dev only: where the module process serves its own instance, the one watching the sources. */
export const DEV_BASE_PATH = '/__NCDEV__'

/** Marks a content created with a `live` option. A registered symbol, since the module process imports its own copy of the runtime. */
export const LIVE = Symbol.for('nuxt-content:live')
