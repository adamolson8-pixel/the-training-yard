<template>
  <dialog ref="dialog" aria-label="Team document review" class="m-auto w-[min(94vw,46rem)] max-h-[92dvh] rounded-2xl p-0 shadow-2xl backdrop:bg-black/60" @cancel="saving && $event.preventDefault()" @close="emit('close')">
    <form class="space-y-4 p-5 sm:p-6" @submit.prevent="save">
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div class="min-w-0">
          <h2 class="text-xl font-bold text-gray-900">{{ pending ? 'Review upload' : 'Transcript' }} · {{ team.name }}</h2>
          <div class="mt-1 break-all text-sm text-gray-500">{{ record.original_filename || record.title }}</div>
        </div>
        <button type="button" class="text-sm font-bold text-blue-700 underline" @click="emit('original')">Open original</button>
      </div>
      <p v-if="loading" role="status" class="text-sm text-gray-500">Loading transcript…</p>
      <template v-else-if="version">
        <div v-if="pending && warnings.length" class="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          <p v-for="warning in warnings" :key="warning">{{ warning }}</p>
        </div>
        <label class="field">Transcript
          <textarea v-model="form.notes" :readonly="!pending" :maxlength="MAX_TRANSCRIPT" rows="7" />
        </label>
        <template v-if="pending">
          <div class="grid gap-3 sm:grid-cols-2">
            <label class="field">Document type
              <select v-model="form.document_type" @change="resetSubject"><option value="waiver">Waiver</option><option value="contract">Team contract</option><option value="other">Other</option></select>
            </label>
            <label class="field">File under
              <select v-model="subject" required>
                <option v-if="form.document_type === 'waiver'" value="">Choose player</option>
                <option v-else :value="team.id">{{ team.name }}</option>
                <template v-if="form.document_type !== 'contract'">
                  <option v-for="p in team.participants" :key="p.id" :value="p.id">{{ p.full_name }}{{ p.guardian_email ? ' · ' + p.guardian_email : '' }}</option>
                </template>
              </select>
            </label>
            <p v-if="form.document_type === 'waiver' && !team.participants?.length" class="text-sm text-amber-800 sm:col-span-2">Add this player to the roster in Teams first. The upload will stay pending.</p>
            <label class="field sm:col-span-2">Title<input v-model="form.title" required maxlength="255" /></label>
            <template v-if="needsSignature">
              <label class="field">Printed signer name<input v-model="form.signer_name" required minlength="2" maxlength="180" /></label>
              <label class="field">Signed date<input v-model="form.signed_at" required type="date" /></label>
            </template>
            <label class="field">Expiration date<input v-model="form.expires_at" type="date" :min="needsSignature ? form.signed_at : ''" />
              <span v-if="form.document_type === 'waiver'" class="font-normal text-gray-500">Defaults to 365 days after signing.</span>
            </label>
            <label v-if="form.document_type === 'waiver'" class="field">Signer relationship<input v-model="form.guardian_relationship" placeholder="Parent, guardian, self" /></label>
          </div>
          <p v-if="form.document_type === 'waiver' && !waiver" class="text-sm text-red-700">The current waiver version is unavailable. Leave this pending and try again later.</p>
          <label class="flex items-start gap-2 text-sm text-gray-800"><input v-model="confirmed" required type="checkbox" class="mt-1 accent-red-500" />
            <span v-if="form.document_type === 'waiver' && waiver">I checked the original against {{ waiver.title }} (version {{ waiver.version }}) and confirmed the player, authorized signature, agreement and dates.</span>
            <span v-else>{{ needsSignature ? 'I checked the original and confirmed the subject, signature, dates and agreement. This will record signed evidence.' : 'I checked the original and confirmed the filing details.' }}</span>
          </label>
        </template>
      </template>
      <p v-if="error" role="alert" class="rounded-lg bg-red-50 p-3 text-sm text-red-700">{{ error }}</p>
      <div class="flex flex-wrap justify-end gap-3">
        <button type="button" class="rounded-xl border border-gray-200 px-4 py-2 text-sm font-bold" :disabled="saving" @click="dialog?.close()">{{ pending ? 'Review later' : 'Close' }}</button>
        <button v-if="pending && version" type="submit" class="rounded-xl bg-red-500 px-4 py-2 text-sm font-bold text-white hover:bg-red-600 disabled:opacity-50" :disabled="saving || !confirmed || (form.document_type === 'waiver' && !waiver)">{{ saving ? 'Saving…' : needsSignature ? 'Confirm signed document' : 'Confirm filing' }}</button>
      </div>
    </form>
  </dialog>
</template>

<script setup lang="ts">
import { suggestTeamDocument } from '~~/lib/teamDocumentSuggestions.mjs'
import { MAX_TRANSCRIPT } from '~~/lib/teamDocumentFiles.mjs'

const props = defineProps<{ team: any; record: any }>()
const emit = defineEmits(['close', 'saved', 'original'])
const dialog = ref<HTMLDialogElement>()
const pending = computed(() => props.record.status === 'pending')
const confirmed = ref(false), saving = ref(false), loading = ref(true)
const error = ref(''), subject = ref(''), version = ref('')
const warnings = ref<string[]>([])
const waiver = ref<{ id: string; title: string; version: number } | null>(null)
const form = reactive({ notes: '', title: props.record.title, document_type: props.record.document_type, signed_at: '', expires_at: '', signer_name: '', guardian_relationship: '' })
watch([form, subject], () => { confirmed.value = false })
const needsSignature = computed(() => form.document_type !== 'other')
function resetSubject() {
  if (form.document_type === 'contract') subject.value = props.team.id
  if (form.document_type === 'waiver' && subject.value === props.team.id) subject.value = ''
  confirmed.value = false
}

onMounted(async () => {
  dialog.value?.showModal()
  const { record, team } = props
  try {
    const info = await $fetch<any>('/api/admin/documents/' + record.intake_id + '/intake', { query: { team: team.id } })
    if (pending.value && info.status !== 'pending') throw new Error()
    waiver.value = info.waiver
    form.notes = info.transcript
    const guess = suggestTeamDocument({ text: info.transcript, filename: info.filename, teamName: team.name, participants: team.participants })
    warnings.value = guess.warnings
    if (/\[(?:Transcription unavailable|Transcript truncated|No readable text|Low confidence)/i.test(form.notes)) warnings.value.push('Check transcription against the original and correct missing or unclear text.')
    form.signer_name = guess.signerName
    form.signed_at = guess.signedAt
    form.expires_at = guess.expiresAt
    subject.value = record.participant_id || guess.participantId || (form.document_type === 'waiver' ? '' : team.id)
    version.value = info.updatedAt
  } catch { error.value = 'Could not load the current document. Close this window and refresh the list.' }
  finally { loading.value = false }
})
async function save() {
  if (!pending.value || !confirmed.value || saving.value || !version.value) return
  const { team, record } = props
  saving.value = true
  error.value = ''
  try {
    const data = new FormData()
    const fields = {
      ...form, entity_type: subject.value === team.id ? 'team' : 'participant', entity_id: subject.value,
      signed_at: needsSignature.value ? form.signed_at : '', signer_name: needsSignature.value ? form.signer_name : '',
      waiver_document_id: waiver.value?.id || '',
      status: needsSignature.value ? 'signed' : 'active', intake_id: record.intake_id, updated_at: version.value, confirmed: 'true',
    }
    for (const [key, value] of Object.entries(fields)) data.append(key, String(value))
    await $fetch('/api/admin/documents', { method: 'POST', query: { team: team.id }, body: data })
    emit('saved')
  } catch (e: any) { error.value = e?.data?.statusMessage || 'Could not save this review. Please try again.' }
  finally { saving.value = false }
}
</script>

<style scoped>
.field { @apply block text-xs font-bold text-gray-600; }
.field input, .field select, .field textarea { @apply mt-1 w-full border border-gray-200 rounded-xl px-3 py-2 text-sm text-gray-900 font-normal focus:outline-none focus:ring-2 focus:ring-red-400; }
</style>
