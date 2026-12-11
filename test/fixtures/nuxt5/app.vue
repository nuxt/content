<script setup lang="ts">
const { data: page } = await useAsyncData('index', () => queryCollection('content').path('/').first())
</script>

<template>
  <div>nuxt5: {{ page?.title }}</div>
</template>
