<script setup lang="ts">
import { ModalExample, LazyModalExample, TestBundled } from '#components'
</script>

<template>
  <div>
    <ModalExample />
    <ContentDocument
      :value="{ nodes: [['modal-example', {}]] }"
      :components="{ 'modal-example': LazyModalExample }"
    />
    <TestBundled />
  </div>
</template>
