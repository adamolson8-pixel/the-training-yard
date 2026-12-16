<template>
  <div class="text-sm" :class="dark ? 'text-gray-300' : 'text-gray-700'">
    <div class="flex flex-wrap items-center gap-3">
      <label class="cursor-pointer font-bold underline" :class="dark ? 'text-amber-400' : 'text-red-600'">
        Upload roster (CSV)
        <input type="file" accept=".csv,text/csv,.txt" class="sr-only" :disabled="busy" @change="onFile">
      </label>
      <button type="button" class="underline" :class="dark ? 'text-gray-400' : 'text-gray-500'" @click="downloadTemplate">Download template</button>
    </div>
    <p class="mt-1 text-xs" :class="dark ? 'text-gray-500' : 'text-gray-400'">Columns: Player name, Parent/guardian email, and optionally guardian name, date of birth, relationship. From Excel or Google Sheets, save or download as CSV.</p>
    <div v-if="parsed" class="mt-3 rounded-lg p-3" :class="dark ? 'bg-black/30 border border-white/10' : 'bg-gray-50 border border-gray-200'">
      <p class="font-bold">{{ parsed.rows.length }} player{{ parsed.rows.length === 1 ? '' : 's' }} found in {{ fileName }}<span v-if="withEmail < parsed.rows.length">, {{ withEmail }} with a guardian email</span>.</p>
      <ul v-if="parsed.problems.length" class="mt-2 list-disc pl-5 text-xs" :class="dark ? 'text-amber-300' : 'text-amber-700'">
        <li v-for="problem in parsed.problems.slice(0, 8)" :key="problem">{{ problem }}</li>
        <li v-if="parsed.problems.length > 8">and {{ parsed.problems.length - 8 }} more</li>
      </ul>
      <label v-if="parsed.rows.length" class="mt-3 flex items-start gap-2"><input v-model="sendWaivers" type="checkbox" class="mt-0.5"><span>Email the waiver to each guardian now</span></label>
      <div class="mt-3 flex gap-2">
        <button v-if="parsed.rows.length" type="button" class="rounded-lg px-3 py-2 font-bold text-white disabled:opacity-50" :class="dark ? 'bg-amber-600 hover:bg-amber-500' : 'bg-red-500 hover:bg-red-600'" :disabled="busy" @click="submit">{{ busy ? 'Adding…' : `Add ${parsed.rows.length} player${parsed.rows.length === 1 ? '' : 's'}` }}</button>
        <button type="button" class="rounded-lg px-3 py-2 font-bold" :class="dark ? 'text-gray-300 hover:bg-white/10' : 'text-gray-600 hover:bg-gray-100'" :disabled="busy" @click="reset">Cancel</button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { parseRosterCsv, ROSTER_TEMPLATE_CSV, type RosterRow } from '~/utils/rosterCsv'

defineProps<{ busy?: boolean; dark?: boolean }>()
const emit = defineEmits<{ upload: [rows: RosterRow[], sendWaivers: boolean] }>()
const parsed = ref<{ rows: RosterRow[]; problems: string[] } | null>(null)
const fileName = ref('')
const sendWaivers = ref(true)
const withEmail = computed(() => parsed.value?.rows.filter(r => r.guardian_email).length || 0)

async function onFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  fileName.value = file.name
  if (/\.xlsx?$/i.test(file.name)) { parsed.value = { rows: [], problems: ['That is an Excel file. Save it as CSV (File > Save As > CSV) and upload that.'] }; return }
  if (file.size > 1_000_000) { parsed.value = { rows: [], problems: ['That file is too large. Keep it under 1 MB.'] }; return }
  parsed.value = parseRosterCsv(await file.text())
  if (parsed.value.rows.length > 200) parsed.value.problems.unshift(`Only 200 players can be uploaded at a time; this file has ${parsed.value.rows.length}.`)
}
function submit() { if (parsed.value?.rows.length && parsed.value.rows.length <= 200) emit('upload', parsed.value.rows, sendWaivers.value) }
function reset() { parsed.value = null; fileName.value = ''; sendWaivers.value = true }
function downloadTemplate() {
  const url = URL.createObjectURL(new Blob([ROSTER_TEMPLATE_CSV], { type: 'text/csv' }))
  const a = document.createElement('a'); a.href = url; a.download = 'training-yard-roster-template.csv'; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
defineExpose({ reset })
</script>
