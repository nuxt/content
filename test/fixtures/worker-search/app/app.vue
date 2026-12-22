<script setup lang="ts">
const { data: page } = await useAsyncData('install', () => content.get('/docs/en/install'))
// As Docus does with the current locale's source.
const instances = ref(['docs'])
// Base path of each instance's snapshot, set by the tests.
const basePaths = ref<Record<string, string>>({})
const { status, warmup, search, get, navigation } = useNuxtContentWorker({ instances, basePath: source => basePaths.value[source] })
// Another component on the page, reading `docs` at another commit.
const other = useNuxtContentWorker({ instances: ['docs'], basePath: '/commits/b' })

// Every value `status` takes: `<UContentSearch>` searches again each time it turns `ready`.
const statuses: string[] = []
watch(status, value => statuses.push(value))

// Hydrate the worker once the page is idle, so the first query is answered from a ready index.
onNuxtReady(warmup)
onMounted(() => Object.assign(window, {
  __worker: { search, get, navigation, warmup, instances, statuses, basePaths },
  __cold: useNuxtContentWorker(),
  __other: { warmup: other.warmup },
  // Never called: Vite bundles it all the same.
  __otherWorker: () => new Worker(new URL('./other.worker.ts', import.meta.url), { type: 'module' }),
}))
</script>

<template>
  <div>
    <ContentDocument
      v-if="page"
      :value="page"
    />
    <p id="status">
      {{ status }}
    </p>
  </div>
</template>
