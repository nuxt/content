<script setup lang="ts">
const worker = useNuxtContentWorker()
const mounted = ref(false)
onMounted(() => {
  Object.assign(window, { __worker: worker, __content: content })
  mounted.value = true
})
</script>

<template>
  <div
    v-if="mounted"
    id="mounted"
  >
    mounted
  </div>
</template>
