---
title: Presets
description: How Nuxt Content adapts to the platform your app is deployed to.
navigation:
  title: Introduction
---

A preset adapts Nuxt Content to the platform your app runs on. Nuxt Content picks it at build time, with no configuration:

- `vercel` when the Nitro preset targets Vercel, or when the build runs on Vercel without a Nitro preset. See [Vercel](/modules/content/presets/vercel).
- `node` everywhere else.

The `node` preset adds nothing to the [default deployment](/modules/content/guide/deployment). When a source [follows a branch](/modules/content/guide/sources#follow-a-branch), browsers reach a new commit once their cached responses expire.
