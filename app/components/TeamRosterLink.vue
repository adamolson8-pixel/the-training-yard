<template>
  <section class="min-w-0 rounded-xl border p-4 sm:p-5" :class="dark ? 'border-white/15 bg-white/5 text-white' : 'border-gray-200 bg-white text-gray-900'">
    <div class="flex flex-col xl:flex-row xl:items-center gap-4">
      <div class="flex-1">
        <h3 class="font-bold">Roster &amp; waiver link</h3>
        <p class="mt-1 text-sm" :class="dark ? 'text-gray-300' : 'text-gray-600'">
          Send this link to {{ team.name }} families. Parents and adult players can join the roster and sign the waiver. No account or payment required.
        </p>
      </div>
      <div class="flex flex-wrap gap-2 xl:w-[26rem]">
        <input ref="field" readonly :aria-label="`Roster and waiver link for ${team.name}`" :value="link"
          class="min-w-0 w-full rounded-lg border px-3 py-2 text-xs" :class="dark ? 'bg-black/25 border-white/15' : 'bg-gray-50 border-gray-200'"
          @focus="field?.select()" />
        <button type="button" class="rounded-lg bg-red-500 hover:bg-red-600 px-4 py-2 text-sm font-bold text-white" @click="copy">Copy link</button>
        <button v-if="canShare" type="button" class="rounded-lg border px-4 py-2 text-sm font-bold" :class="dark ? 'border-white/25' : 'border-gray-200'" @click="share">Share</button>
        <a :href="mailLink" class="rounded-lg border px-4 py-2 text-sm font-bold" :class="dark ? 'border-white/25' : 'border-gray-200'">Email link</a>
        <span role="status" class="self-center text-xs">{{ notice }}</span>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
const props = defineProps<{ team: { name: string; rosterToken: string }; dark?: boolean }>()
const origin = useRequestURL().origin
// A fragment keeps the reusable invite out of request URLs and referrers.
const link = computed(() => `${origin}/join-team#${props.team.rosterToken}`)
const title = computed(() => `Join the ${props.team.name} roster at The Training Yard`)
const message = computed(() => `Please join the ${props.team.name} roster and sign the Training Yard waiver. A parent or legal guardian must sign for anyone under 18.`)
const mailLink = computed(() => `mailto:?subject=${encodeURIComponent(title.value)}&body=${encodeURIComponent(message.value + '\n\n' + link.value)}`)
const field = ref<HTMLInputElement | null>(null)
const notice = ref('')
const canShare = import.meta.client && typeof navigator.share === 'function'
async function copy() {
  try {
    await navigator.clipboard.writeText(link.value)
    notice.value = 'Link copied'
  } catch {
    field.value?.select()
    notice.value = 'Copy the selected link.'
  }
}
async function share() {
  try {
    await navigator.share({ title: title.value, text: message.value, url: link.value })
  } catch (e: any) {
    if (e.name !== 'AbortError') await copy()
  }
}
</script>
