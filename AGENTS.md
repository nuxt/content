# Architecture

`@nuxt/content` v4 is an adapter: comark-content parses, stores, and queries content, and this module wires it into Nuxt. Don't add a parsing, query, or storage layer here. Fix those in comark-content.

## Layers

`pnpm lint` fails when a file imports from a layer it must not know (`no-restricted-imports` in `eslint.config.mjs`).

- `src/module.ts` is the composition root. It resolves the options and entry files, then calls one `setup*` function per concern. Keep the work out of it.
- `src/build/` runs in the module process and is bundled into `dist/module.mjs`. It imports `src/runtime/shared` only.
- `src/runtime/` is shipped file by file to `dist/runtime`, so it can't import `src/build`, `src/module.ts`, or `src/types.ts`.
  - `shared/` and `utils/` are plain TypeScript: no Nuxt, Vue, or Nitro import. `utils/` is the public `@nuxt/content/utils`.
  - `sources/`, `database/`, and `plugins/` re-export the comark-content entries users may import, one file per entry, with their runtime values and types listed by name. Add an entry there instead of telling users to install comark-content.
  - `server/` is bundled by Nitro. `app/` is bundled by Vite. Neither imports the other: put the code they share in `shared/`.
  - `v3/` is the Content v3 compatibility layer, with the same `app/`, `server/`, and `shared/` split.
- Only `src/module.ts`, `src/build/v3.ts`, and `src/runtime/v3` know v3. Removing the layer must stay a matter of deleting those two paths.

## Where a file goes

- Code that calls `@nuxt/kit`: `src/build/<concern>.ts`, exporting a `setup<Concern>(nuxt, …)` function.
- A Nitro route or middleware: `src/runtime/server/handlers/`. A Nitro plugin: `src/runtime/server/plugins/`, or `src/runtime/server/presets/<preset>/` when only that preset adds it.
- The `content` a project gets without its own entry file: `src/runtime/server/entries/default.ts` for the server and `src/runtime/app/entries/default.ts` for the app. With `compatibilityVersion: 3`, the app gets `src/runtime/v3/app/entry.ts` and the server one of `src/runtime/v3/server/entries/`.
- A v3 behavior: `src/runtime/v3`, plugged in through a virtual module or an option of a `setup*` function. Don't branch on `compatibilityVersion` outside `src/module.ts`.

## Tests

- A test that boots no Nuxt app goes in `test/unit`, at the path of the source file it tests: `src/build/entry.ts` is tested in `test/unit/build/entry.test.ts`. `pnpm test:unit` runs them.
- A test that boots a fixture from `test/fixtures` goes in `test/e2e`, and one that boots an app from `examples/` in `test/examples`.

## Code style

- Keep ternaries short. Don't nest them, and don't put several chained or nested calls in a branch: assign that value to a variable named for what it holds, then branch on it.

## Rules the code doesn't show

- Resolve a runtime file with the `resolve` of `src/module.ts` and pass the path down. A resolver created in `src/build` points at `src/build` in a stubbed build and at `dist` in a real one.
- A value the server files read as `import.meta.*` goes in `defines` in `src/module.ts`, and an alias they import goes in `alias`. Both are applied to Nitro and to the module process, which imports the server entry through jiti.
- Virtual modules are named `#content/<name>`.
- v3 extends v4 by calling it. With `compatibilityVersion: 3`, `@nuxt/content/server` resolves to `src/runtime/v3/server/content.ts`, whose `createNuxtContent()` calls the v4 one with the v3 plugins added.
- There is no `mode` option. The app reads through the server unless the project has an `app/content.ts`, and the snapshots are public only when the browser loads them, with an `app/content.ts` or an `app/content.worker.ts`: see `setupSnapshots()` in `src/module.ts`.
- The worker entry's alias is `@nuxt/content/worker-entry`, not `#content/<name>`: `new URL()` would read the `#` as a hash.
- Public entries are the `exports` of `package.json`. Update them when you move the file they point to.
