<script setup lang="ts">
const route = useRoute()
const { data: page } = await useAsyncData(route.path, () => content.get(route.path))
if (!page.value) {
  throw createError({ status: 404, fatal: true })
}
</script>

<template>
  <main>{{ page?.data.title }}</main>
</template>
