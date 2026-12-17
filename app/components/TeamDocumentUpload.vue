<template>
  <button type="button" class="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-bold text-gray-700 hover:bg-gray-50" @click="dialog?.showModal()">
    <svg aria-hidden="true" class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5" /></svg>
    Upload documents
  </button>
  <dialog ref="dialog" class="m-auto w-[min(94vw,38rem)] max-h-[90dvh] rounded-2xl p-0 shadow-2xl backdrop:bg-black/60" aria-label="Upload team documents" @cancel="busy && $event.preventDefault()" @close="jobs = []">
    <div class="space-y-4 p-5 sm:p-6">
      <h2 class="text-xl font-bold text-gray-900">Upload documents for {{ team.name }}</h2>
      <p class="text-sm text-gray-600">Choose one or more files. We’ll read the text and file each original privately with this team or a matching player. Review signatures before they count toward clearance.</p>
      <input ref="input" type="file" class="hidden" multiple accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png" aria-label="Team document files" @change="selectFiles" />
      <button type="button" :disabled="busy" class="w-full rounded-xl border-2 border-dashed border-gray-300 bg-gray-50 p-6 text-center hover:border-red-400 disabled:opacity-60" @click="input?.click()" @dragover.prevent @drop.prevent="addFiles($event.dataTransfer?.files)">
        <span class="block font-bold text-red-600">{{ busy ? 'Processing files…' : 'Choose files or drop them here' }}</span>
        <span class="mt-1 block text-xs text-gray-500">PDF, JPG or PNG · Up to 10 MB each · One document per file</span>
      </button>
      <div v-if="jobs.length" aria-live="polite" class="space-y-2">
        <div v-for="(job, index) in jobs" :key="index" class="rounded-lg border border-gray-200 p-3 text-sm">
          <div class="break-all font-semibold text-gray-900">{{ job.file.name }}</div>
          <div :class="job.failed || job.mismatch ? 'text-red-700' : job.done ? 'text-green-700' : 'text-gray-600'">{{ job.message }}</div>
          <p v-if="job.warning" class="text-xs text-amber-800">Some text needs a manual check against the original.</p>
          <button v-if="(job.failed || job.mismatch) && !busy" class="mt-1 text-sm font-bold text-blue-700 underline" @click="run([job])">
            {{ job.mismatch ? 'I checked the team. File with ' + team.name : 'Retry' }}
          </button>
        </div>
        <p v-if="busy" class="text-xs text-gray-500">Keep this page open until the batch finishes.</p>
      </div>
      <div class="flex flex-wrap justify-end gap-3">
        <button type="button" class="rounded-xl border border-gray-200 px-4 py-2 text-sm font-bold disabled:opacity-50" :disabled="busy" @click="dialog?.close()">Close</button>
        <NuxtLink v-if="!busy && jobs.some(j => j.done)" class="rounded-xl bg-red-500 px-4 py-2 text-sm font-bold text-white hover:bg-red-600" :to="{ path: '/admin/waivers', query: { team: team.id, review: 'pending' } }">Review uploads</NuxtLink>
      </div>
    </div>
  </dialog>
</template>

<script setup lang="ts">
import { MAX_FILE_SIZE, teamFileType } from '~~/lib/teamDocumentFiles.mjs'

const props = defineProps<{ team: { id: string; name: string } }>()
const db = useSupabaseClient()
const dialog = ref<HTMLDialogElement>()
const input = ref<HTMLInputElement>()
type Job = { file: File; message: string; failed?: boolean; mismatch?: boolean; done?: boolean; warning?: boolean; text?: string }
const jobs = ref<Job[]>([])
const busy = ref(false)

function selectFiles() {
  addFiles(input.value?.files)
  if (input.value) input.value.value = ''
}
function addFiles(files?: FileList | null) {
  if (busy.value || !files?.length) return
  const batch = Array.from(files, file => reactive<Job>({ file, message: 'Waiting…' }))
  jobs.value.push(...batch)
  void run(batch)
}
async function run(batch: Job[]) {
  if (busy.value) return
  busy.value = true
  const team = props.team.id
  let reader: ReturnType<typeof import('~/utils/transcribeTeamDocument').createDocumentReader> | undefined
  try {
    for (const job of batch) {
      const { file } = job
      const confirmTeam = !!job.mismatch
      job.failed = job.mismatch = false
      try {
        if (!file.size || file.size > MAX_FILE_SIZE) { job.message = 'Skipped. Choose a nonempty file up to 10 MB.'; continue }
        const bytes = new Uint8Array(await file.arrayBuffer())
        const mime = teamFileType(bytes)
        if (!mime) { job.message = 'Skipped. Choose a PDF, JPG or PNG.'; continue }
        const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), n => n.toString(16).padStart(2, '0')).join('')
        const source = file.type === mime ? file : new File([bytes], file.name, { type: mime })
        reader ||= (await import('~/utils/transcribeTeamDocument')).createDocumentReader()
        job.text ??= await reader.transcribe(source, label => { job.message = label })
        job.warning = /\[(?:Transcription unavailable|Transcript truncated|No readable text|Low confidence)/i.test(job.text)
        const call = (action: string) => $fetch<any>('/api/admin/documents/intake', {
          method: 'POST', query: { team },
          body: { action, mime, hash, size: file.size, filename: file.name, text: job.text, confirmTeam },
        })
        job.message = 'Uploading privately…'
        let result = await call('prepare')
        if (result.teamMismatch) {
          job.mismatch = true
          job.message = 'The text names a different team. Check the original before uploading.'
          continue
        }
        if (!result.duplicate) {
          const { error } = await db.storage.from('compliance-documents').uploadToSignedUrl(result.path, result.token, source, { upsert: false, cacheControl: '0' })
          // A retry may already have uploaded this exact object. The server checks its hash and type.
          if (error && !/duplicate|already exists|conflict/i.test(error.message)) throw error
          job.message = 'Matching to roster…'
          result = await call('file')
        }
        job.message = result.duplicate ? 'Already filed with this team. No duplicate added.' : 'Filed for ' + result.subject + ' · ' + result.type + ' · Pending review'
        job.done = true
        job.text = undefined
      } catch (err: any) {
        job.failed = true
        job.message = err?.data?.statusMessage || 'Could not file this document. Please retry.'
      }
    }
  } finally {
    busy.value = false
    await reader?.close()
  }
}
onBeforeRouteLeave(() => !busy.value)
</script>
