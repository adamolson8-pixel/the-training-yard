<template>
  <div class="p-4 md:p-8">
    <div class="flex flex-wrap items-start justify-between gap-4 mb-6">
      <div><h1 class="text-2xl font-bold text-gray-900">Documents & Compliance</h1><p class="text-sm text-gray-500 mt-1">Waiver evidence, team contracts, expirations, and private files.</p></div>
      <button class="bg-red-500 hover:bg-red-600 text-white px-4 py-2 rounded-xl text-sm font-bold" :disabled="loading || !!error" @click="openForm()">+ Record Document</button>
    </div>

    <div v-if="teamScoped" class="bg-blue-50 border border-blue-200 rounded-xl p-4 mb-5">
      <h2 class="font-bold text-blue-900">{{ selectedTeam?.name || 'Team documents' }}</h2>
      <p v-if="selectedTeam?.organization_name" class="text-sm text-blue-800">{{ selectedTeam.organization_name }}</p>
      <p class="text-sm text-blue-800">Contracts and waiver evidence for this team. Participant selections use its active roster.</p>
      <NuxtLink v-if="selectedTeam" :to="{ path: '/admin/teams', query: { open: selectedTeam.id } }" class="text-sm font-bold text-blue-700 underline">Return to {{ selectedTeam.name }}</NuxtLink>
    </div>

    <TeamDocumentReview v-if="review && reviewTeam" :team="reviewTeam" :record="review" @original="download(review)" @close="review = null" @saved="review = null; fetchRecords()" />
    <div v-if="pendingCount" class="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
      <div><h2 class="font-bold text-amber-900">{{ pendingCount }} {{ pendingCount === 1 ? 'upload needs' : 'uploads need' }} review</h2>
        <p class="text-sm text-amber-800">Open the original and check the transcript. Pending files do not clear a waiver or contract.</p>
      </div>
      <button class="rounded-xl border border-amber-300 bg-white px-3 py-2 text-sm font-bold text-amber-900" @click="review = pendingUploads[0]">Review next upload</button>
    </div>

    <div class="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
      <div v-for="stat in stats" :key="stat.label" class="bg-white border border-gray-200 rounded-xl p-4"><div class="text-xs uppercase font-bold text-gray-400">{{ stat.label }}</div><div class="text-2xl font-bold" :class="stat.color">{{ stat.value }}</div></div>
    </div>

    <div v-if="requirements.length" class="bg-amber-50 border border-amber-200 rounded-xl p-4 mb-5">
      <div class="flex items-center justify-between gap-3 mb-3"><div><h2 class="font-bold text-amber-900">Missing Requirements</h2><p class="text-xs text-amber-700">{{ teamScoped ? 'Select a missing contract or player waiver to record it.' : 'These accounts, participants, or teams are not cleared for their related online activity.' }}</p></div><span class="bg-amber-200 text-amber-900 rounded-full px-3 py-1 text-xs font-bold">{{ requirements.length }}</span></div>
      <div class="grid md:grid-cols-2 xl:grid-cols-3 gap-2 max-h-64 overflow-auto">
        <button v-for="item in requirements" :key="`${item.kind}-${item.entity_id}`" class="bg-white border border-amber-200 rounded-lg p-3 text-left hover:border-amber-400" @click="openForm(item)"><div class="text-xs uppercase font-bold text-amber-600">{{ item.kind.replaceAll('_', ' ') }}</div><div class="font-semibold text-gray-800">{{ item.subject }}</div><div class="text-xs text-gray-500">{{ item.detail }}</div></button>
      </div>
    </div>

    <div class="bg-white border border-gray-200 rounded-xl p-4 mb-5 flex flex-wrap gap-3">
      <input v-model="search" placeholder="Search person, team, signer, or document" class="flex-1 min-w-64 border border-gray-200 rounded-lg px-3 py-2 text-sm" />
      <select v-model="typeFilter" class="border border-gray-200 rounded-lg px-3 py-2 text-sm"><option value="">All documents</option><option value="waiver">Waivers</option><option value="contract">Contracts</option><option value="other">Other</option></select>
      <select v-model="statusFilter" class="border border-gray-200 rounded-lg px-3 py-2 text-sm"><option value="">All statuses</option><option v-for="status in ['signed','active','pending','expired','revoked']" :key="status" :value="status">{{ status }}</option></select>
      <button class="px-3 py-2 text-sm font-bold border border-gray-200 rounded-lg" @click="fetchRecords">Refresh</button>
    </div>

    <div v-if="error" class="bg-red-50 border border-red-200 text-red-700 rounded-xl p-4 mb-4">{{ error }}</div>
    <div class="bg-white border border-gray-200 rounded-xl shadow-sm overflow-hidden">
      <div class="overflow-x-auto"><table class="w-full text-sm min-w-[900px]">
        <thead class="bg-gray-50 border-b border-gray-200"><tr><th class="th">Subject</th><th class="th">Document</th><th class="th">Signer</th><th class="th">Signed</th><th class="th">Expires</th><th class="th">Status</th><th class="th text-right">Actions</th></tr></thead>
        <tbody class="divide-y divide-gray-100">
          <tr v-if="loading"><td colspan="7" class="p-10 text-center text-gray-400">Loading…</td></tr>
          <tr v-else-if="!filtered.length"><td colspan="7" class="p-10 text-center text-gray-400">No compliance records match these filters.</td></tr>
          <tr v-for="record in filtered" :key="`${record.source}-${record.id}`" class="hover:bg-gray-50">
            <td class="td"><div class="font-semibold text-gray-800">{{ subjectName(record) }}</div><div class="text-xs text-gray-400">{{ record.entity_type || (record.participant_id ? 'participant' : record.team_id ? 'team' : 'account') }}</div></td>
            <td class="td"><div class="font-semibold text-gray-800">{{ record.title }}</div><div class="text-xs text-gray-400">{{ record.document_type }}<span v-if="record.document_version"> · version {{ record.document_version }}</span></div></td>
            <td class="td text-gray-600">{{ record.signer_name || '—' }}</td>
            <td class="td text-gray-600">{{ dateOnly(record.signed_at) }}</td>
            <td class="td" :class="record.status === 'expired' ? 'text-red-600 font-bold' : 'text-gray-600'">{{ record.expires_at ? dateOnly(record.expires_at) : 'No expiry' }}</td>
            <td class="td"><span class="px-2 py-1 rounded-full text-xs font-bold capitalize" :class="statusClass(record.status)">{{ record.status }}</span></td>
            <td class="td text-right whitespace-nowrap">
              <button v-if="record.intake_id" class="action" @click="review = record">{{ record.status === 'pending' ? 'Review' : 'Transcript' }}</button>
              <button v-if="record.has_file || (record.source === 'signature' && record.provider_envelope_id)" class="action" @click="download(record)">Download</button>
              <button v-if="record.source === 'upload' && record.status !== 'revoked'" class="action text-red-600" @click="setStatus(record, 'revoked')">Revoke</button>
            </td>
          </tr>
        </tbody>
      </table></div>
    </div>

    <div v-if="showForm" class="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
      <form class="bg-white rounded-2xl shadow-2xl p-6 w-full max-w-2xl max-h-[92vh] overflow-y-auto" @submit.prevent="submitDocument">
        <h2 class="text-xl font-bold text-gray-900">Record Waiver or Contract</h2><p class="text-sm text-gray-500 mb-5">Files are private and downloads expire after 60 seconds.</p>
        <p v-if="teamScoped && form.entity_type === 'participant' && !participants.length" class="mb-4 text-sm text-amber-800">This team has no active players. Add a player in Teams or share the roster link first.</p>
        <div class="grid sm:grid-cols-2 gap-4">
          <label class="field">Document type *<select v-model="form.document_type" required><option value="waiver">Waiver</option><option value="contract">Contract</option><option value="other">Other</option></select></label>
          <label class="field">Subject type *<select v-model="form.entity_type" required><option v-if="!teamScoped" value="user">Account</option><option v-if="form.document_type !== 'waiver'" value="team">Team</option><option value="participant">Team participant</option></select></label>
          <label class="field sm:col-span-2">Subject *<select v-model="form.entity_id" required><option value="">Select subject</option><option v-for="subject in subjectOptions" :key="subject.id" :value="subject.id">{{ subject.label }}</option></select></label>
          <label class="field">Title *<input v-model="form.title" required /></label>
          <label class="field">Signer name <span v-if="form.document_type === 'waiver'">*</span><input v-model="form.signer_name" :required="form.document_type === 'waiver'" /></label>
          <label class="field">Signed date *<input v-model="form.signed_at" type="date" required /></label>
          <label class="field">Expiration date<input v-model="form.expires_at" type="date" /></label>
          <label class="field">Status<select v-model="form.status"><option value="signed">Signed</option><option value="active">Active</option><option value="pending">Pending</option></select></label>
          <label class="field">Signed file<input ref="fileInput" type="file" accept="application/pdf,image/jpeg,image/png" /></label>
          <label v-if="form.document_type === 'waiver'" class="field">Guardian relationship<input v-model="form.guardian_relationship" placeholder="Parent, guardian, self" /></label>
        </div>
        <label class="field mt-4">Notes<textarea v-model="form.notes" rows="3" /></label>
        <div v-if="formError" class="mt-4 bg-red-50 border border-red-200 text-red-700 rounded-lg p-3 text-sm">{{ formError }}</div>
        <div class="flex gap-3 mt-6"><button type="button" class="flex-1 py-2.5 border border-gray-200 rounded-xl font-bold" @click="showForm = false">Cancel</button><button :disabled="saving" class="flex-1 py-2.5 bg-red-500 text-white rounded-xl font-bold disabled:opacity-50">{{ saving ? 'Saving…' : 'Save Record' }}</button></div>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
definePageMeta({ layout: 'admin', middleware: ['admin'] })
useHead({ title: 'Documents & Compliance — Admin' })

const route = useRoute()
const teamScoped = computed(() => route.query.team !== undefined)
const records = ref<any[]>([]), requirements = ref<any[]>([]), users = ref<any[]>([]), teams = ref<any[]>([])
const review = ref<any>(null)
const reviewTeam = computed(() => teams.value.find(t => t.id === review.value?.team_id))
const pendingUploads = computed(() => records.value.filter(r => r.status === 'pending' && r.intake_id))
const pendingCount = computed(() => pendingUploads.value.length)
const selectedTeam = computed(() => teamScoped.value ? teams.value[0] : null)
const loading = ref(false), error = ref(''), search = ref(''), typeFilter = ref(''), statusFilter = ref('')
const showForm = ref(false), saving = ref(false), formError = ref('')
const fileInput = ref<HTMLInputElement | null>(null)
const today = new Date().toISOString().slice(0, 10)
const form = reactive({ document_type: 'waiver', entity_type: 'user', entity_id: '', title: 'Paper Liability Waiver', signer_name: '', signed_at: today, expires_at: '', status: 'signed', guardian_relationship: '', notes: '' })

function documentTitle(type: string) { return type === 'waiver' ? 'Paper Liability Waiver' : type === 'contract' ? 'Signed Team Contract' : 'Compliance Document' }
watch(() => form.document_type, type => {
  form.title = documentTitle(type)
  if (type === 'waiver' && form.entity_type === 'team') form.entity_type = 'participant'
  if (type === 'contract' && teamScoped.value) form.entity_type = 'team'
}, { flush: 'sync' })
watch(() => form.entity_type, () => { form.entity_id = teamScoped.value && form.entity_type === 'team' ? selectedTeam.value?.id || '' : '' }, { flush: 'sync' })
const participants = computed(() => teams.value.flatMap(team => (team.participants || []).map((participant: any) => ({ ...participant, teamName: team.name }))))
const subjectOptions = computed(() => form.entity_type === 'user' ? users.value.map(user => ({ id: user.id, label: `${user.full_name || user.email} — ${user.email}` })) : form.entity_type === 'team' ? teams.value.map(team => ({ id: team.id, label: team.name })) : participants.value.map(participant => ({ id: participant.id, label: `${participant.full_name} — ${participant.teamName}` })))
const filtered = computed(() => records.value.filter(record => {
  const haystack = `${record.original_filename || ''} ${subjectName(record)} ${record.title} ${record.signer_name || ''}`.toLowerCase()
  return (!search.value || haystack.includes(search.value.toLowerCase())) && (!typeFilter.value || record.document_type === typeFilter.value) && (!statusFilter.value || record.status === statusFilter.value)
}))
const stats = computed(() => [
  { label: 'Current waivers', value: records.value.filter(r => r.document_type === 'waiver' && ['signed','active'].includes(r.status)).length, color: 'text-green-600' },
  { label: 'Current contracts', value: records.value.filter(r => r.document_type === 'contract' && ['signed','active'].includes(r.status)).length, color: 'text-blue-600' },
  { label: 'Expired', value: records.value.filter(r => r.status === 'expired').length, color: 'text-red-600' },
  { label: 'Missing / pending', value: requirements.value.length + records.value.filter(r => r.status === 'pending').length, color: 'text-amber-600' },
])

let requestVersion = 0
async function fetchRecords() {
  const version = ++requestVersion
  const scoped = teamScoped.value
  const team = route.query.team
  review.value = null; loading.value = true; error.value = ''
  records.value = []; requirements.value = []; users.value = []; teams.value = []
  try {
    const [docData, userData, teamData] = await Promise.all([
      $fetch<any>('/api/admin/documents', { query: scoped ? { team } : {} }),
      scoped ? null : $fetch<any>('/api/admin/users', { query: { limit: 1000 } }),
      scoped ? null : $fetch<any>('/api/admin/teams'),
    ])
    if (version !== requestVersion) return
    if (scoped && docData.team?.id !== team) throw new Error('Unexpected team')
    records.value = docData.records || []; requirements.value = docData.requirements || []
    users.value = userData?.users || []; teams.value = scoped ? [docData.team] : teamData?.teams || []
  }
  catch (e: any) { if (version === requestVersion) error.value = e?.data?.statusMessage || 'Unable to load compliance records.' }
  finally { if (version === requestVersion) loading.value = false }
}
function openForm(item?: any) {
  formError.value = ''
  form.document_type = (item ? item.kind === 'team_contract' : teamScoped.value) ? 'contract' : 'waiver'
  form.entity_type = item?.entity_type || (teamScoped.value ? 'team' : 'user')
  form.entity_id = item?.entity_id || selectedTeam.value?.id || ''
  form.title = documentTitle(form.document_type)
  form.signer_name = ''; form.signed_at = today; form.expires_at = ''; form.status = 'signed'; form.guardian_relationship = ''; form.notes = ''
  showForm.value = true
}
function subjectName(record: any) { return record.subject?.full_name || record.subject?.name || record.participant_name || record.subject?.email || 'Unknown subject' }
function dateOnly(value: string) { return value ? new Date(value).toLocaleDateString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', year: 'numeric' }) : '—' }
function statusClass(status: string) { return status === 'expired' || status === 'revoked' ? 'bg-red-100 text-red-700' : status === 'pending' ? 'bg-amber-100 text-amber-700' : 'bg-green-100 text-green-700' }
async function submitDocument() {
  saving.value = true; formError.value = ''
  try {
    const data = new FormData(); Object.entries(form).forEach(([key, value]) => data.append(key, String(value)))
    const file = fileInput.value?.files?.[0]; if (file) data.append('file', file)
    await $fetch('/api/admin/documents', { method: 'POST', body: data, query: teamScoped.value ? { team: route.query.team } : {} }); showForm.value = false; await fetchRecords()
  } catch (e: any) { formError.value = e?.data?.statusMessage || 'Unable to save the document.' }
  finally { saving.value = false }
}
async function download(record: any) { const id = record.source === 'signature' ? record.provider_envelope_id : record.id; if (!id) return; const data = await $fetch<any>(`/api/admin/documents/${id}/download`, { query: teamScoped.value ? { team: route.query.team } : {} }); window.open(data.url, '_blank', 'noopener') }
async function setStatus(record: any, status: string) { if (!confirm(`Mark this document ${status}?`)) return; await $fetch(`/api/admin/documents/${record.id}`, { method: 'PATCH', body: { status }, query: teamScoped.value ? { team: route.query.team } : {} }); await fetchRecords() }

onMounted(() => { if (route.query.review === 'pending' && pendingCount.value) review.value = pendingUploads.value[0] })
watch(() => route.query.team, () => { showForm.value = false; search.value = ''; typeFilter.value = ''; statusFilter.value = ''; void fetchRecords() }, { flush: 'sync' })
await fetchRecords()
</script>

<style scoped>
.th { @apply text-left px-4 py-3 font-semibold text-gray-600; }
.td { @apply px-4 py-3; }
.action { @apply text-xs font-bold text-blue-600 hover:underline ml-3; }
.field { @apply block text-xs font-bold text-gray-600; }
.field input, .field select, .field textarea { @apply mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm text-gray-900 font-normal focus:outline-none focus:ring-2 focus:ring-red-400; }
</style>
