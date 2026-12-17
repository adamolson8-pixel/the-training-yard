<template>
  <div class="min-h-screen pt-6 sm:pt-12 pb-16 px-4 bg-dark">
    <div class="max-w-2xl mx-auto glass-card p-5 sm:p-8 md:p-10">
      <p class="text-xs font-bold uppercase tracking-widest text-amber-400 mb-3">The Training Yard · Team roster</p>
      <div v-if="loading" class="text-gray-300 py-12" role="status">Finding your team…</div>
      <div v-else-if="loadError" class="py-8">
        <h1 class="text-2xl font-bold text-white">Registration Link Unavailable</h1>
        <p class="text-red-300 mt-3" role="alert">{{ loadError }}</p>
        <p class="text-gray-400 text-sm mt-4">Ask your coach or team manager for a current registration link.</p>
      </div>
      <section v-else-if="completed" aria-labelledby="success-heading" class="py-6">
        <span class="inline-flex rounded-full bg-amber-400/10 text-amber-300 px-3 py-1 text-sm font-bold mb-4">{{ result.alreadyCurrent ? 'Already up to date' : 'Registration complete' }}</span>
        <h1 id="success-heading" class="text-2xl sm:text-3xl font-bold text-white">{{ form.playerName }} is ready for {{ details?.teamName }}.</h1>
        <p class="text-gray-300 mt-3">{{ result.alreadyCurrent ? 'This player already has a current waiver on the team roster.' : 'Your player and signed waiver have been added to the team roster.' }}</p>
        <p v-if="result.copyEmailed" class="text-gray-400 mt-3 text-sm">We emailed a waiver copy to {{ form.email }} for your records.</p>
        <p v-else-if="!result.alreadyCurrent" class="text-gray-400 mt-3 text-sm">An email copy was not confirmed. Your registration is complete.</p>
        <button type="button" class="btn-primary w-full mt-7" @click="addAnother">Add another player</button>
      </section>
      <template v-else-if="details">
        <h1 class="text-2xl sm:text-3xl font-bold text-white">Join {{ details.teamName }}</h1>
        <p class="text-gray-400 mt-2">Add your player and sign their waiver. No account or payment needed.</p>
        <p v-if="details.readOnly" role="status" class="mt-4 rounded-lg border border-amber-400/30 bg-amber-400/10 p-3 text-sm text-amber-200">
          You’re previewing this page as another account. Exit View as to register a player. Families can use the shared link normally.
        </p>
        <ol class="flex gap-3 mt-6 mb-7 text-sm" aria-label="Registration progress">
          <li :aria-current="step === 'details' ? 'step' : undefined" class="flex-1 rounded-lg border px-3 py-2" :class="step === 'details' ? 'border-amber-400/60 text-amber-300 bg-amber-400/5' : 'border-white/10 text-gray-400'">1. Player details</li>
          <li :aria-current="step === 'verify' ? 'step' : undefined" class="flex-1 rounded-lg border px-3 py-2" :class="step === 'verify' ? 'border-amber-400/60 text-amber-300 bg-amber-400/5' : 'border-white/10 text-gray-400'">2. Verify & sign</li>
        </ol>
        <form v-if="step === 'details'" class="space-y-5" @submit.prevent="requestCode">
          <fieldset :disabled="busy || details.readOnly" class="space-y-5 min-w-0">
            <div><label for="player-name" class="form-label">Player’s full legal name</label><input id="player-name" v-model="form.playerName" required maxlength="120" autocomplete="section-player name" class="form-input"></div>
            <div><label for="birth-date" class="form-label">Player’s date of birth</label><input id="birth-date" v-model="form.dateOfBirth" required type="date" :max="details.today" autocomplete="section-player bday" class="form-input" aria-describedby="birth-help"><p id="birth-help" class="text-gray-400 text-xs mt-2">Players under 18 need a parent or legal guardian to sign.</p></div>
            <div><label for="signing-as" class="form-label">I am signing as</label><select id="signing-as" v-model="form.relationship" required class="form-input"><option value="parent">Parent or legal guardian</option><option value="self" :disabled="isMinor">Adult player (18 or older)</option></select></div>
            <div><label for="signer-email" class="form-label">Adult signer’s email</label><input id="signer-email" v-model="form.email" required type="email" maxlength="254" autocomplete="email" inputmode="email" class="form-input" aria-describedby="email-help"><p id="email-help" class="text-gray-400 text-xs mt-2">We’ll send a code here. If your coach already added you, use the email they have on file.</p></div>
          </fieldset>
          <p v-if="error" class="text-red-300 text-sm" role="alert">{{ error }}</p>
          <button :disabled="busy || details.readOnly" class="btn-primary w-full disabled:opacity-60">{{ busy ? 'Sending code…' : 'Email verification code' }}</button>
        </form>
        <form v-else class="space-y-5" @submit.prevent="join">
          <div class="rounded-xl border border-white/10 bg-black/20 p-4">
            <p class="font-bold text-white break-words">{{ form.playerName }} · {{ details.teamName }}</p>
            <p class="text-gray-300 text-sm mt-2 break-words">Check {{ form.email }} for your 8-digit code. It is valid for 10 minutes.</p>
            <div class="flex flex-wrap gap-x-5 gap-y-2 mt-3 text-sm"><button type="button" class="text-amber-300 underline underline-offset-4" :disabled="busy" @click="changeDetails">Change details</button><button type="button" class="text-amber-300 underline underline-offset-4 disabled:opacity-60" :disabled="busy" @click="requestCode">Resend code</button></div>
            <p v-if="codeNotice" class="text-amber-200 text-sm mt-3" role="status">{{ codeNotice }}</p>
          </div>
          <div><label for="verification-code" class="form-label">Email verification code</label><input id="verification-code" v-model="code" required type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{8}" minlength="8" maxlength="8" class="form-input text-xl tracking-widest" placeholder="12345678"></div>
          <section aria-labelledby="waiver-heading">
            <h2 id="waiver-heading" class="text-lg font-bold text-white mb-3">Participant Liability Waiver</h2>
            <div tabindex="0" role="region" aria-label="Participant liability waiver text" class="max-h-80 overflow-y-auto rounded-xl border border-white/10 bg-black/30 p-5 text-sm text-gray-300 leading-relaxed focus:outline-none focus:ring-2 focus:ring-amber-500"><ParticipantWaiverText /></div>
          </section>
          <div><label for="signer-name" class="form-label">Signer’s full legal name</label><input id="signer-name" v-model="signerName" required maxlength="120" autocomplete="name" class="form-input" :aria-describedby="form.relationship === 'self' ? 'self-name-help' : undefined"><p v-if="form.relationship === 'self'" id="self-name-help" class="text-gray-400 text-xs mt-2">Your full name must match the player’s name.</p></div>
          <label class="flex items-start gap-3 text-sm text-gray-300"><input v-model="liabilityAccepted" required type="checkbox" class="mt-1 accent-amber-500 h-4 w-4 shrink-0"><span>{{ participantAcceptance }}</span></label>
          <label class="flex items-start gap-3 text-sm text-gray-300"><input v-model="photoConsent" type="checkbox" class="mt-1 accent-amber-500 h-4 w-4 shrink-0"><span>{{ participantPhotoConsent }}</span></label>
          <p v-if="error" class="text-red-300 text-sm" role="alert">{{ error }}</p>
          <button :disabled="busy || details.readOnly" class="btn-primary w-full disabled:opacity-60">{{ busy ? 'Recording registration…' : 'Sign waiver & join team' }}</button>
        </form>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { participantAcceptance, participantPhotoConsent } from '~~/lib/participantWaiver.mjs'

useHead({ title: 'Join Your Team | The Training Yard', meta: [{ name: 'robots', content: 'noindex,nofollow' }, { name: 'referrer', content: 'no-referrer' }] })
const route = useRoute()
type Details = { teamName: string; today: string; readOnly?: boolean }
const details = ref<Details | null>(null)
const invite = ref<{ slug: string } | { token: string }>({ token: '' })
const loading = ref(true), loadError = ref(''), error = ref(''), busy = ref(false)
const step = ref<'details' | 'verify'>('details'), completed = ref(false)
const challenge = ref(''), code = ref(''), signerName = ref(''), liabilityAccepted = ref(false), photoConsent = ref(false), codeNotice = ref('')
const result = ref({ alreadyCurrent: false, copyEmailed: false })
const emptyForm = () => ({ playerName: '', dateOfBirth: '', email: '', relationship: 'parent' })
const form = reactive(emptyForm())
let generation = 0
let observedLink: string | null = null
const isMinor = computed(() => {
  if (!details.value || !form.dateOfBirth) return false
  const today = details.value.today
  const age = Number(today.slice(0, 4)) - Number(form.dateOfBirth.slice(0, 4)) - (today.slice(5) < form.dateOfBirth.slice(5) ? 1 : 0)
  return age < 18
})
watch(isMinor, minor => { if (minor) form.relationship = 'parent' })
function resetSignature() { challenge.value = ''; code.value = ''; signerName.value = ''; liabilityAccepted.value = false; photoConsent.value = false; codeNotice.value = '' }
function addAnother() { Object.assign(form, emptyForm()); resetSignature(); completed.value = false; step.value = 'details'; error.value = '' }
watch([step, completed], () => window.scrollTo({ top: 0, behavior: 'instant' }))
function changeDetails() { resetSignature(); step.value = 'details'; error.value = '' }
function message(e: any) { return e?.data?.message || e?.data?.statusMessage || 'We couldn’t complete that request. Please try again.' }
function validateDetails() {
  const birth = form.dateOfBirth
  if (!form.playerName.trim() || !form.email.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(birth) || !Number.isFinite(Date.parse(`${birth}T12:00:00Z`)) || new Date(`${birth}T12:00:00Z`).toISOString().slice(0, 10) !== birth || birth > (details.value?.today || '')) throw new Error('Enter the player’s name, a valid birth date, and the adult signer’s email.')
  if (isMinor.value && form.relationship !== 'parent') throw new Error('A parent or legal guardian must sign for a player under 18.')
}
async function loadTeam() {
  const slug = typeof route.params.team === 'string' ? route.params.team : ''
  const hash = window.location.hash.slice(1)
  const link = slug ? '/' + slug : '#' + hash
  if (observedLink === link) return
  observedLink = link
  const current = ++generation
  invite.value = slug ? { slug } : { token: hash }
  details.value = null; loadError.value = ''; error.value = ''; loading.value = true; busy.value = false; addAnother()
  if (!slug && !hash) { loadError.value = 'This link is missing the team name.'; loading.value = false; return }
  try {
    const data = await $fetch<Details>('/api/team-registration', slug
      ? { query: { slug } }
      : { headers: { 'x-team-invite': hash } })
    if (current === generation) details.value = data
  } catch (e: any) { if (current === generation) loadError.value = message(e) }
  finally { if (current === generation) loading.value = false }
}
async function requestCode() {
  if (busy.value || !details.value || details.value.readOnly) return
  error.value = ''; codeNotice.value = ''
  try { validateDetails() } catch (e: any) { error.value = e.message; return }
  const current = generation
  busy.value = true
  try {
    const data = await $fetch<{ challenge: string }>('/api/team-registration', { method: 'POST', body: { action: 'code', ...invite.value, ...form } })
    if (current !== generation) return
    challenge.value = data.challenge; code.value = ''; step.value = 'verify'; codeNotice.value = 'Code sent. Check your inbox and spam folder.'
  } catch (e: any) { if (current === generation) error.value = message(e) }
  finally { if (current === generation) busy.value = false }
}
async function join() {
  if (busy.value || !details.value || details.value.readOnly) return
  error.value = ''
  try { validateDetails() } catch (e: any) { error.value = e.message; return }
  if (!challenge.value || !/^\d{8}$/.test(code.value) || !signerName.value.trim() || !liabilityAccepted.value) { error.value = 'Enter your 8-digit code, full legal name, and accept the liability waiver.'; return }
  const normalizeName = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase()
  if (form.relationship === 'self' && normalizeName(signerName.value) !== normalizeName(form.playerName)) { error.value = 'When signing for yourself, your full legal name must match the player’s name.'; return }
  const current = generation
  busy.value = true
  try {
    const data = await $fetch<{ success: boolean; alreadyCurrent: boolean; copyEmailed: boolean }>('/api/team-registration', { method: 'POST', body: { action: 'join', ...invite.value, ...form, challenge: challenge.value, code: code.value, signerName: signerName.value, liabilityAccepted: liabilityAccepted.value, photoConsent: photoConsent.value } })
    if (current !== generation) return
    if (!data.success) throw new Error('Registration was not confirmed.')
    result.value = { alreadyCurrent: data.alreadyCurrent === true, copyEmailed: data.copyEmailed === true }; completed.value = true
  } catch (e: any) { if (current === generation) error.value = message(e) }
  finally { if (current === generation) busy.value = false }
}
watch(() => [route.params.team, route.hash], () => { if (import.meta.client) void loadTeam() })
onMounted(() => { void loadTeam(); window.addEventListener('hashchange', loadTeam) })
onBeforeUnmount(() => { generation++; window.removeEventListener('hashchange', loadTeam) })
</script>

<style scoped>
.form-label { @apply block text-sm font-semibold text-gray-300 mb-2; }
.form-input { @apply w-full bg-white/5 border border-white/10 rounded-xl px-3 py-3 text-white focus:outline-none focus:ring-2 focus:ring-amber-500; color-scheme: dark; }
select option { @apply bg-gray-900 text-white; }
button:focus-visible { @apply outline-none ring-2 ring-amber-400 ring-offset-2 ring-offset-gray-900; }
</style>
