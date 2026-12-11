<script setup lang="ts">
const { data: page } = await useAsyncData('index', () => queryCollection('content').path('/').first())
</script>

<template>
  <div>nuxt4-nitro3: {{ page?.title }}</div>
</template>
