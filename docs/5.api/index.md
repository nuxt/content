---
title: API
description: Every entry point of the @nuxt/content package, what it exports, and where it runs.
navigation:
  title: Overview
---

`@nuxt/content` has one entry point per place your code runs. Import from the entry that matches the file you write: a server entry in browser code adds the parser to your bundle, and the module entry only runs in `nuxt.config.ts`.

| Entry | Exports | Runs in |
| --- | --- | --- |
| [`@nuxt/content`](/modules/content/api/module) | The Nuxt module and shared types | `nuxt.config.ts`, types everywhere |
| [`@nuxt/content/server`](/modules/content/api/server) | `createNuxtContent()`, `createNuxtContentHub()`, `createRefRegistry()` | `server/content.ts` and server routes |
| [`@nuxt/content/app`](/modules/content/api/app) | `createNuxtContent()` | `app/content.ts` |
| [`@nuxt/content/worker`](/modules/content/api/worker) | `createNuxtContentWorker()`, `sqliteFullTextSearch()`, `sqliteWasm()` | `app/content.worker.ts` |
| [`@nuxt/content/utils`](/modules/content/api/utils) | Navigation helpers, `generateNavigation()`, `defineContentPlugin()` | App, server, and worker |
| [`@nuxt/content/sources/*`](/modules/content/api/sources) | `fs`, `forge`, `http`, and `unstorage` sources | `server/content.ts` |
| [`@nuxt/content/plugins/*`](/modules/content/api/plugins) | Content plugins and their `/client` entries | `server/content.ts`, `app/content.ts`, `app/content.worker.ts` |
| [`@nuxt/content/database/*`](/modules/content/api/database) | `sqlite-node` and `sqlite-wasm` databases | Server, or browser and worker |
| [`@nuxt/content/v3`](/modules/content/api/v3) | `readContentConfigSources()` | Node, at build time |
| [`@nuxt/content/v3/server`](/modules/content/api/v3#nuxtcontentv3server) | The `queryCollection*()` composables | Server routes |

Nuxt Content also auto-imports `content` in your app and server routes, `useNuxtContentWorker()` in your app when you [declare a worker](/modules/content/guide/search), and registers the `<ContentDocument>` component. You don't import these.

Nuxt Content re-exports the sources, plugins, databases, and types of [Comark Content](https://content.comark.dev) that apps use, so you don't install `comark-content` yourself.
