<script setup lang="ts">
const { data: navigation } = await useAsyncData('navigation', () => content.navigation())
</script>

<template>
  <div>
    <nav>{{ navigation?.map(item => item.title).join(', ') }}</nav>
    <NuxtPage />
  </div>
</template>
