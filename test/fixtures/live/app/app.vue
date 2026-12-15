<script setup lang="ts">
const worker = useNuxtContentWorker()
const titles = ref<string>()

onMounted(async () => {
  Object.assign(window, { __content: content, __worker: worker })
  // `?idle` leaves the first read to the test.
  titles.value = location.search === '?idle' ? '[]' : JSON.stringify([(await worker.get('/'))?.meta.title, (await content.get('/'))?.meta.title])
})
</script>

<template>
  <pre
    v-if="titles"
    id="titles"
  >{{ titles }}</pre>
</template>
