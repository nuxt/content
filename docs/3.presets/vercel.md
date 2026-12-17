---
title: Vercel
description: How Nuxt Content tags cached responses and lists the pages to warm after a refresh on Vercel.
---

Nuxt Content uses the Vercel preset when Nitro targets Vercel, or when the build runs on Vercel without a Nitro preset. The preset tags each response with the content it read, so a [`refresh()`](/modules/content/guide/sources#refresh-content) can purge exactly the responses it made stale.

## Pages to warm after a refresh

For an instance that [follows a branch](/modules/content/guide/sources#follow-a-branch), `refresh()` adds the pages it changed, and their payloads, to `urls.warm`. ISR serves these pages stale until a request renders them again, so you can request each URL to render it before your visitors do.

When the navigation of the instance changes, `urls.warm` lists every page of that instance, since each of its pages renders the navigation.

## Pages that render another instance's navigation

In a hub, `urls.warm` only lists pages of the refreshed instance. A page that renders the navigation of another instance, such as a landing page that lists every instance, is still purged by its cache tags, but it isn't warmed.

To warm these pages too, add them to the result that `refresh()` returns:

```ts [server/api/webhook.post.ts]
import { defineEventHandler } from 'nuxt/server'
import { content } from '../content'

export default defineEventHandler(async () => {
  const result = await content.from('cli').refresh()
  // The home page renders the navigation of every instance.
  if (result.navigation) result.urls.warm.push('/')
  return result
})
```

URLs in `urls.warm` include the app's `baseURL`, so add it to the pages you push when your app sets one.
