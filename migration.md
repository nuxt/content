# Migrating to comark-content

Nuxt Content 4 is built on [comark-content](https://content.comark.dev). Several names from the earlier `@comark/cms` package were renamed upstream — update your app accordingly.

## Renames

| Old | New |
| --- | --- |
| `createCMS` | `createContent` |
| `createCMSClient` | `createContentClient` |
| `createNuxtContentCMS` | `createNuxtContent` |
| `ComarkCMS` | `ComarkContent` |
| `CMSClient` | `ContentClient` |
| `CMSOptions` | `ContentOptions` |
| `CMSFile` / `CMSListFile` | `ContentFile` / `ContentListFile` |
| `CMSPlugin` / `CMSClientPlugin` | `ContentPlugin` / `ContentClientPlugin` |
| `ComarkRegistry` | `ContentRegistry` |
| `sources: { … }` on one instance | one `source` per instance, compose with `createContentHub([...])` |
| `cache: { loadManifest, loadSnapshot }` | `withSnapshot(source, snapshotLoader, manifestLoader?)` |
| `generateNavigationTree` | `generateNavigation` |
| `comark-content/plugins/sql-query.client` | `comark-content/plugins/sql-query/client` |
| `server/cms.ts` | `server/content.ts` |
| `export const cms` | `export const content` |
| auto-imported `cms` | auto-imported `content` |
| `@nuxt/content/cms` | `@nuxt/content/server` |

## `<ContentRenderer>` is now `<ContentDocument>`

Render a document with `<ContentDocument>`. It's Comark's `<MarkdownDocument>` with your content components built in, so it takes the same props (`value`, `components`, `data`, `transformNode`, ...). It accepts a document returned by `content.get()` or by `queryCollection()`:

```diff
- <ContentRenderer v-if="page" :value="page" />
+ <ContentDocument v-if="page" :value="page" />
```

Compared to v3's `<ContentRenderer>`:

- There's no `empty` slot: render the fallback with `v-if`/`v-else`.
- `components` values are components: names (`{ p: 'MyParagraph' }`) aren't resolved, import the component instead.
- `value` is a Comark document (`{ nodes, frontmatter, meta }`). `queryCollection()` documents also carry `nodes` and `frontmatter`, but a hand-built v3 document with only `body` doesn't render.

`<ContentRenderer>` still works as a deprecated alias, as part of the v3 compatibility layer, and keeps the `empty` slot, component names and `body`-only documents. It's registered while `content.compatibilityVersion` is `3` (the default), its generated type is marked `@deprecated`, and in development it logs a warning once. With `compatibilityVersion: 4`, only `<ContentDocument>` is registered.

## Reading component bindings

If you only render documents with `<ContentRenderer>` or `<ContentDocument>`, you don't need to change how you pass bindings.

If you read `body.value` directly, Nuxt Content v4 exposes object and array bindings as JavaScript values, even with `compatibilityVersion: 3`. For example, Comark parses `:props='{"color":"neutral"}'` as an object, while `:collapse="true"` remains a string.

To support both v3 and v4, check the type before parsing a JSON binding:

```diff
- const props = JSON.parse(attributes[':props'])
+ const value = attributes[':props']
+ const props = typeof value === 'string' ? JSON.parse(value) : value
```

## Server config

```ts
// server/content.ts
import { createNuxtContent } from '@nuxt/content/server'
import fs from 'comark-content/sources/fs'
import media from 'comark-content/plugins/media'

export const content = createNuxtContent({
  // single source
  name: 'content',
  source: fs('content', { cwd: import.meta.rootDir }),
  plugins: [media()],
})
```

For several sources in v4, replace the v3 `sources` option with a hub:

```ts
import { createNuxtContent, createNuxtContentHub } from '@nuxt/content/server'
import fs from 'comark-content/sources/fs'

export const content = createNuxtContentHub([
  createNuxtContent({ name: 'docs', source: fs('content/docs', { cwd: import.meta.rootDir, prefix: '/docs' }) }),
  createNuxtContent({ name: 'blog', source: fs('content/blog', { cwd: import.meta.rootDir, prefix: '/blog' }) }),
])
```

### SQLite connector

Remove `content.experimental.sqliteConnector: 'native'` from `nuxt.config.ts`. With `content.compatibilityVersion: 3` (the default), Nuxt Content v4 already uses `node:sqlite` on the server and SQLite WebAssembly in the browser. You don't need a replacement option.

### `nuxt-llms`

Nuxt Content v4 no longer provides the `nuxt-llms` bridge, even with `compatibilityVersion: 3`. Install `nuxt-agent-discovery@0.9.0` alongside `nuxt-llms`. It serves `/raw/**.md` and supplies content to `nuxt-llms` for `/llms.txt` and, if enabled, `/llms-full.txt`.

For sections that match a navigation subtree, replace `contentCollection` and `contentFilters` with the subtree's `navigation` path:

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ['@nuxt/content', 'nuxt-llms', 'nuxt-agent-discovery'],
  llms: {
    domain: 'https://example.com',
    sections: [{ title: 'Guides', navigation: '/guides' }],
  },
})
```

`navigation` selects pages in that subtree. It can't express field filters such as `to IS NULL`. Use explicit `links` for sections that need a different set of pages.

### v3 server composables

`queryCollection`, `queryCollectionNavigation`, `queryCollectionItemSurroundings` and `queryCollectionSearchSections` are auto-imported while `content.compatibilityVersion` is `3`. To import them by hand, use `@nuxt/content/v3/server`: `@nuxt/content/server` now exports `createNuxtContent()`.

### Sources provided by a layer

A layer's `server/content.ts` is used when the project has none: the project's file comes first, then each layer's by priority. Without any `server/content.ts`, the v3 `content.config.ts` files of every layer are merged as before. With `content.compatibilityVersion: 4`, `content.config.ts` files are ignored, with a warning.

## App config

With `compatibilityVersion: 4`, the app reads content through the server: in the browser, `content.get()` requests the `/__nuxt_content` API. On a page prerendered with `nuxt generate`, a read inside `useAsyncData` doesn't request it on client-side navigation, because Nuxt loads the prerendered payload. A read outside `useAsyncData`, such as in `onMounted`, still requests the API, which a static host can't answer.

### Read content in the browser

A single-page app (`ssr: false`) on a static host has no server to request. To read content in the browser, create the `content` the app reads in `app/content.ts`:

```ts
// app/content.ts
import { createNuxtContent } from '@nuxt/content/app'

export const content = createNuxtContent()
```

The auto-imported `content` is then this one. In the browser, it reads its own content instances, which load the snapshots prerendered at build time. With an `app/content.ts`, the module publishes these snapshots under `/__nuxt_content/`. Without one, they stay in the server assets and aren't published.

Plugins passed to `server/content.ts` only run on the server. Pass the plugins of the browser instances to `createNuxtContent()`:

```ts
// app/content.ts
import { createNuxtContent } from '@nuxt/content/app'
import livePreview from 'comark-content/plugins/live-preview'

export const content = createNuxtContent({
  // Every instance of a hub gets them.
  plugins: [livePreview()],
})
```

With `compatibilityVersion: 3`, the compatibility layer creates its own browser instances, as v3 did, so `app/content.ts` isn't used.

A layer can ship `app/content.ts`. When the project has its own, the project's file wins.

### Search in a web worker

v3's `queryCollectionSearchSections()` and `useSearchCollection()` ran in the browser. With `compatibilityVersion: 4`, declare the instances to search in `app/content.worker.ts`. They run in a web worker, which loads the prerendered snapshots, so search works on a static host:

```ts
// app/content.worker.ts
import { createNuxtContentWorker, sqliteFullTextSearch, sqliteWasm } from '@nuxt/content/worker'

export default createNuxtContentWorker({
  // One database for every instance, so a search ranks them together.
  plugins: [sqliteFullTextSearch({ database: sqliteWasm() })],
})
```

The module only evaluates this file in the worker, so sqlite-wasm stays out of the app's bundle. Read the worker with the auto-imported `useNuxtContentWorker()`:

```vue
<script setup lang="ts">
const { locale } = useI18n()
// The instances to load: here, one per locale.
const { status, warmup, search } = useNuxtContentWorker({ instances: () => [`docs_${locale.value}`] })

// Load the snapshots once the page is ready, so the first search is fast.
onNuxtReady(warmup)
</script>

<template>
  <UContentSearch :search="search" :search-status="status" />
</template>
```

`status` is `idle`, `loading`, `ready`, or `error`. When `instances` changes, the worker loads the new instances. `get()` and `list()` read the same instances. With an `app/content.worker.ts`, the module publishes the snapshots under `/__nuxt_content/`, as it does for `app/content.ts`. A layer can ship this file too.

### The `mode` option is removed

`content.mode` and the `mode` option of `createNuxtContent()` no longer exist. Remove them from `nuxt.config.ts` and `server/content.ts`:

- `mode: 'server-only'` is the behavior with `compatibilityVersion: 4`.
- `mode: 'hybrid'` with `compatibilityVersion: 4` becomes an `app/content.ts`, as shown in "Read content in the browser."
- With `compatibilityVersion: 3`, the browser always reads its own instances, and the snapshots are always published.

## Code highlighting

The v3 `content.build.markdown.highlight` option keeps working, but `shiki` is no longer bundled. Install it in your project to enable highlighting:

```bash
npx nypm add shiki
```

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  content: {
    build: {
      markdown: {
        highlight: {
          theme: { default: 'github-light', dark: 'github-dark' },
          langs: ['python'], // added on top of the v3 defaults
        },
      },
    },
  },
})
```

- If `shiki` is missing, the module logs a warning (and offers to install it in interactive dev) and code blocks render unhighlighted.
- Supported theme keys are `default` (or `light`) and `dark`. Dark colors apply under `html.dark`, as in v3.
- The plugin is injected into every instance created with `createNuxtContent()`. If you register your own `shiki` plugin under `markdown.plugins`, yours is used instead.

## Table of contents and headings

Every instance created with `createNuxtContent()` registers the Comark `toc`, `title-description` and `heading-links` plugins by default:

- `toc` writes the table of contents to `meta.toc`. It collects `h2` and `h3` headings, like v3 did.
- `title-description` (formerly `headings`) writes the text of a leading `h1` to `meta.title` and the paragraph that follows it to `meta.description`. The nodes stay in the rendered body.
- `heading-links` links `h2` to `h4` headings to themselves, as v3's `content.renderer.anchorLinks` did: `<h2 id="setup"><a href="#setup">Setup</a></h2>`. `content.renderer.anchorLinks` keeps working.

To change their options, register your own plugin with the same name under `markdown.plugins`:

```ts
// server/content.ts
import { createNuxtContent } from '@nuxt/content/server'
import fs from 'comark-content/sources/fs'
import toc from 'comark/plugins/toc'

export const content = createNuxtContent({
  source: fs('content', { cwd: import.meta.rootDir }),
  markdown: {
    plugins: [toc({ depth: 3 })],
  },
})
```

The `footnotes`, `emoji` and `binding` plugins are registered too, so `[^1]` footnotes, `:rocket:` shortcodes and `{{ }}` bindings render. Bindings use Comark's namespaced paths: replace v3's `{{ $doc.title }}` with `{{ frontmatter.title }}`, and values from the `data` prop with `{{ data.name }}`.

With Nuxt UI, `heading-links` isn't registered: Nuxt UI's `Prose*` heading components add the links themselves, as in v3, and both would nest a link inside another. `content.renderer.anchorLinks` still picks the levels, through `runtimeConfig.public.mdc.headings.anchorLinks`, which Nuxt UI reads. If your own `ProseH2` (or `H2`) component adds a link, set `content.renderer.anchorLinks` to `false`:

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  content: {
    renderer: {
      anchorLinks: false, // or { h2: true, h3: false } to pick levels
    },
  },
})
```

## Direct comark-content usage

```diff
- import { createCMS } from 'comark-content'
+ import { createContent } from 'comark-content'
  import fs from 'comark-content/sources/fs'

- export const content = createCMS({
-   sources: { content: fs('./content') },
- })
+ export const content = createContent({
+   source: fs('./content'),
+ })
```

Several sources:

```ts
import { createContent, createContentHub } from 'comark-content'
import fs from 'comark-content/sources/fs'

const docs = createContent('docs', { source: fs('./docs', { prefix: '/docs' }) })
const blog = createContent('blog', { source: fs('./blog', { prefix: '/blog' }) })
export const content = createContentHub([docs, blog])
```

## Queries with simple path filtering

```diff
- const doc = queryCollection(version.value.collection).path(path.value).first()
+ const doc = content.get(path.value)
```
