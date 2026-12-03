<script setup lang="ts">
const extension = ref<string>()

onMounted(async () => {
  extension.value = (await content.get('/guide'))?.meta.extension
})
</script>

<template>
  <div id="extension">
    {{ extension }}
  </div>
</template>
