---
title: Nuxt Content
description: Turn the Markdown, YAML, and JSON files of your Nuxt app into a typed content API.
navigation:
  title: Quick Start
---

## Introduction

Nuxt Content reads the Markdown, YAML, and JSON files of your project and gives you an auto-imported `content` to read them. You read a page with `content.get()`, list pages with `content.list()`, and render a page with `<ContentDocument>`.

Nuxt Content is the Nuxt integration of [Comark Content](https://content.comark.dev). Comark Content reads, parses, and stores your files, and [Comark](https://comark.dev) parses the Markdown. Nuxt Content adds:

- An auto-imported [`content`](/modules/content/guide/reading) in pages, components, and server routes.
- A [`<ContentDocument>`](/modules/content/guide/rendering) component that renders Markdown with your Vue components.
- TypeScript types generated from your files.
- Hot reload of your content in development.
- Snapshots built at build time, so your content [deploys](/modules/content/guide/deployment) to any host.

v4 keeps the v3 APIs, such as `queryCollection()` and `<ContentRenderer>`, behind a compatibility layer that is on by default. See [Migration](/modules/content/migration).

## Installation

You need Nuxt 4.6 or later. Add `@nuxt/content` to your project:

::code-group

```bash [pnpm]
pnpm add @nuxt/content
```

```bash [npm]
npm install @nuxt/content
```

```bash [yarn]
yarn add @nuxt/content
```

```bash [bun]
bun add @nuxt/content
```

::

Then add it to the `modules` in your `nuxt.config`, and set `compatibilityVersion` to `4` to use the v4 APIs only:

```ts [nuxt.config.ts]
export default defineNuxtConfig({
  modules: ['@nuxt/content'],
  content: {
    compatibilityVersion: 4,
  },
})
```

## Write a page

Create a Markdown file in the `content/` directory:

```md [content/index.md]
---
title: Home
---

# Hello from Markdown

This page is rendered by Nuxt Content.
```

## Render the page

Create a catch-all page that reads the page matching the current route and renders it:

```vue [app/pages/[...slug\\].vue]
<script setup lang="ts">
const route = useRoute()
const { data: page } = await useAsyncData(route.path, () => content.get(route.path))

if (!page.value) {
  throw createError({ statusCode: 404, statusMessage: 'Page not found' })
}
</script>

<template>
  <ContentDocument :value="page" />
</template>
```

Start the dev server with `npx nuxt dev` and open `http://localhost:3000`. When you edit `content/index.md`, the page updates without a reload.

## Next steps

- [Write content](/modules/content/guide/writing) with Markdown, YAML, and JSON files.
- [Read content](/modules/content/guide/reading) to list pages and build navigation.
- [Configure](/modules/content/configuration) the module.
- Browse the [API](/modules/content/api) of every `@nuxt/content` entry.
