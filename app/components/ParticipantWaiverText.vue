<template>
  <div class="space-y-3">
    <p class="font-bold text-white">{{ participantTitle }}</p>
    <p v-for="paragraph in participantParagraphs" :key="paragraph">{{ paragraph }}</p>
  </div>
</template>

<script setup lang="ts">
import { participantParagraphs, participantTitle } from '~~/lib/participantWaiver.mjs'
</script>
