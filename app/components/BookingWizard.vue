<template>
  <div class="glass-card overflow-hidden">
    <!-- Team accounts book team time at team rates in the portal (the server enforces it too) -->
    <div v-if="profileData?.is_team_account" class="p-8 text-center">
      <div class="text-4xl mb-3">🗓️</div>
      <h2 class="text-xl font-bold text-white">Book team time in your portal</h2>
      <p class="text-gray-400 mt-2">Your team account books turf and cages at your team rate.</p>
      <NuxtLink to="/portal/book" class="btn-primary mt-5 inline-block text-sm">Book Team Time</NuxtLink>
    </div>
    <template v-else>
    <!-- Progress Bar -->
    <div class="px-6 py-4 border-b border-white/10">
      <div class="flex items-center justify-between mb-3">
        <span class="text-white font-semibold text-sm">Step {{ store.step }} of 5</span>
        <span class="text-amber-400 text-sm font-medium">{{ stepLabels[store.step - 1] }}</span>
      </div>
      <div class="w-full bg-white/10 rounded-full h-1.5">
        <div
          class="bg-amber-500 h-1.5 rounded-full transition-all duration-500"
          :style="{ width: `${(store.step / 5) * 100}%` }"
        />
      </div>
    </div>

    <div class="p-6 md:p-8">
      <!-- Step 1: Service Selection -->
      <div v-if="store.step === 1">
        <h2 class="text-2xl font-bold text-white mb-2">Choose Your Session</h2>
        <p class="text-gray-400 mb-4">Pick the rental option that fits your training needs.</p>


        <h3 class="text-lg font-bold text-white mb-3 mt-4">Individual & Family</h3>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8">
          <template v-for="service in SERVICES.filter(s => !s.isTeam)" :key="service.id">
            <button
              class="text-left p-4 rounded-xl border-2 transition-all focus:outline-none focus:ring-2 focus:ring-amber-500"
              :class="store.service?.id === service.id
                ? 'border-amber-500 bg-amber-500/10'
                : 'border-white/10 bg-white/5 hover:border-white/20 hover:bg-white/10'"
              @click="store.setService(service)"
            >
              <div class="text-3xl mb-2">{{ service.emoji }}</div>
              <div class="font-bold text-white text-sm mb-1">{{ service.label }}</div>
              
              <div class="mb-3 space-y-1.5">
                <div class="flex items-center gap-2">
                  <span class="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold tracking-wide bg-white/10 text-gray-400 uppercase">Non-Member</span>
                  <span class="flex items-baseline gap-0.5 text-gray-400">
                    <span class="text-base font-semibold line-through">{{ formatPrice(service.priceCents) }}</span>
                    <span class="text-xs font-normal">{{ getPriceUnit(service.durationMinutes) }}</span>
                  </span>
                </div>
                <div class="flex items-center gap-2">
                  <span class="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold tracking-wide bg-green-500/20 text-green-400 uppercase">Member 🌟</span>
                  <span class="flex items-baseline gap-0.5 text-green-400">
                    <template v-if="memberTextFor(service)">
                      <span class="text-sm font-bold">{{ memberTextFor(service) }}</span>
                    </template>
                    <template v-else>
                      <span class="text-xl font-bold">{{ formatPrice(service.memberPriceCents) }}</span>
                      <span class="text-xs font-normal text-green-500/80">{{ getPriceUnit(service.durationMinutes) }}</span>
                    </template>
                  </span>
                </div>
              </div>

              <div v-if="memberNoteFor(service)" class="mb-3 rounded-lg bg-green-500/15 border border-green-500/30 px-2.5 py-1.5 text-xs font-bold text-green-400">
                ✓ {{ memberNoteFor(service) }}
              </div>
              <div class="text-gray-400 text-xs mb-3">{{ service.description }}</div>
              <div class="flex gap-3 text-xs text-gray-500">
                <span>⏱ {{ service.durationMinutes }} min</span>
                <span>👥 Up to {{ service.maxPlayers }}</span>
              </div>
            </button>
          </template>
        </div>

        <h3 class="text-lg font-bold text-white mb-1">Team Rentals</h3>
        <p class="mb-3 text-xs text-gray-400">Already have team hours? Book below. New team? Ask us for pricing built around your season.</p>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <template v-for="service in SERVICES.filter(s => s.isTeam)" :key="service.id">
            <!-- Allow selection if they have hours for it -->
            <button
              v-if="canRedeem(service)"
              class="text-left p-4 rounded-xl border-2 transition-all focus:outline-none focus:ring-2 focus:ring-amber-500"
              :class="store.service?.id === service.id
                ? 'border-amber-500 bg-amber-500/10'
                : 'border-white/10 bg-white/5 hover:border-white/20 hover:bg-white/10'"
              @click="store.setService(service)"
            >
              <div class="text-3xl mb-2">{{ service.emoji }}</div>
              <div class="font-bold text-white text-sm mb-1">{{ service.label }}</div>
              
              <div class="mb-3 space-y-1.5">
                <div class="flex items-center gap-2">
                  <span class="inline-block px-2 py-1 rounded text-xs font-bold tracking-wide bg-amber-500/20 text-amber-400 uppercase border border-amber-500/50">
                    Redeem {{ service.durationMinutes / 60 }} {{ service.durationMinutes === 60 ? 'Hour' : 'Hours' }}
                  </span>
                </div>
                <div class="text-xs text-gray-400">
                  You have {{ remainingHoursForService(service) }} hours remaining.
                </div>
              </div>

              <div class="text-gray-400 text-xs mb-3">{{ service.description }}</div>
              <div class="flex gap-3 text-xs text-gray-500">
                <span>⏱ {{ service.durationMinutes }} min</span>
                <span>👥 Up to {{ service.maxPlayers }}</span>
              </div>
            </button>

            <!-- Render the link to /teams ONLY if they don't have hours -->
            <NuxtLink
              v-else
              to="/teams"
              class="text-left p-4 rounded-xl border-2 border-white/10 bg-white/5 hover:border-amber-500/50 hover:bg-amber-500/5 transition-all block"
            >
              <div class="text-3xl mb-2">{{ service.emoji }}</div>
              <div class="font-bold text-white text-sm mb-1 flex items-center gap-2">
                {{ service.label }}
                <span class="text-[10px] font-bold text-amber-400 bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 rounded-full">Custom Team Pricing →</span>
              </div>
              <div class="text-gray-400 text-xs mb-3">{{ service.description }}</div>
              <div class="text-amber-400 text-xs mb-3 font-medium">{{ service.teamNote }}</div>
              <div class="flex gap-3 text-xs text-gray-500">
                <span>⏱ 60–120 min</span>
                <span>👥 Up to {{ service.maxPlayers }}</span>
              </div>
            </NuxtLink>
          </template>
        </div>

      </div>

      <!-- Step 2: Date & Time -->
      <div v-if="store.step === 2">
        <h2 class="text-2xl font-bold text-white mb-2">Pick a Date & Time</h2>
        <p class="text-gray-400 mb-6">We're open 7 days a week. Select your preferred session.</p>

        <div class="mb-6">
          <label class="block text-sm font-semibold text-gray-300 mb-2">Date</label>
          <input
            v-model="selectedDate"
            type="date"
            :min="minDate"
            :max="maxDate"
            class="form-input max-w-xs"
            @change="onDateChange"
          />
          <p v-if="!store.service?.isTeam" class="text-gray-500 text-xs mt-2">Bookings open up to {{ BOOKING_HORIZON_DAYS }} days in advance.</p>
          <p v-if="selectedDate && !isOpenDaySelected" class="text-red-400 text-sm mt-2">
            Sorry, we're closed on this day. Please pick another day.
          </p>
        </div>

        <div v-if="availabilityLoading" class="text-gray-300 text-sm" role="status">Checking live availability…</div>
        <p v-else-if="availabilityError" class="text-red-300 text-sm bg-red-950/30 border border-red-500/30 rounded-lg p-3" role="alert">
          {{ availabilityError }}
          <button class="underline ml-1" @click="loadAvailability">Try again</button>
        </p>
        <div v-else-if="availableSlots.length > 0">
          <label class="block text-sm font-semibold text-gray-300 mb-3">Available Times</label>
          <div class="grid grid-cols-3 sm:grid-cols-4 gap-2">
            <button
              v-for="slot in availableSlots"
              :key="slot"
              class="py-2 px-3 text-sm rounded-lg border-2 transition-all font-medium"
              :class="selectedTime === slot
                ? 'bg-amber-500 text-black border-amber-500 font-bold'
                : 'border-white/10 text-gray-300 hover:border-amber-500/50 hover:text-white bg-white/5'"
              @click="selectedTime = slot"
            >
              {{ slot }}
            </button>
          </div>
        </div>
        <p v-else-if="selectedDate && isOpenDaySelected" class="text-gray-400 text-sm">
          No slots available for this date. Please select a future date.
        </p>

        <div class="flex gap-3 mt-8">
          <button class="btn-back" @click="store.prevStep()">← Back</button>
          <button
            class="btn-primary flex-1"
            :disabled="!selectedDate || !selectedTime || !isOpenDaySelected"
            @click="confirmDateTime"
          >
            Continue →
          </button>
        </div>
      </div>

      <!-- Step 3: Customer Info -->
      <div v-if="store.step === 3">
        <h2 class="text-2xl font-bold text-white mb-2">Your Information</h2>
        <p class="text-gray-400 mb-6">Tell us who's coming to train.</p>

        <form class="space-y-4" @submit.prevent="submitCustomerInfo">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label class="form-label">Full Name <span class="text-red-400">*</span></label>
              <input v-model="form.customerName" type="text" required class="form-input" placeholder="Jane Smith" />
            </div>
            <div>
              <label class="form-label">Email <span class="text-red-400">*</span></label>
              <input v-model="form.customerEmail" type="email" required class="form-input" placeholder="jane@example.com" />
            </div>
            <div>
              <label class="form-label">Phone <span class="text-red-400">*</span></label>
              <input v-model="form.customerPhone" type="tel" required class="form-input" placeholder="(515) 555-0100" />
            </div>
            <div>
              <label class="form-label">Player Name <span class="text-xs text-gray-500 font-normal">(Who is training?)</span></label>
              <template v-if="profileData">
                <select v-model="form.playerName" class="form-input" @change="onPlayerSelect">
                  <option value="">Select a covered participant...</option>
                  <option v-for="opt in playerOptions" :key="opt.name" :value="opt.name">
                    {{ opt.name }} {{ opt.relation ? `(${opt.relation})` : '(Self)' }}
                  </option>
                </select>
                <p class="text-xs text-gray-500 mt-1">
                  Need to book for someone else? <NuxtLink to="/portal/profile" class="text-amber-400 hover:underline" target="_blank">Add them to your dependents</NuxtLink>.
                </p>
              </template>
              <input v-else v-model="form.playerName" type="text" class="form-input" placeholder="If different from above" />
            </div>
            <div>
              <label class="form-label">Player Age</label>
              <input v-model="form.playerAge" type="number" min="4" max="99" class="form-input" placeholder="e.g. 14" />
            </div>
            <div>
              <label class="form-label">Primary Sport</label>
              <select v-model="form.sport" class="form-input">
                <option value="">Select sport...</option>
                <option value="baseball">Baseball</option>
                <option value="softball">Softball</option>
                <option value="soccer">Soccer</option>
                <option value="football">Football</option>
                <option value="lacrosse">Lacrosse</option>
                <option value="multi-sport">Multi-Sport</option>
                <option value="other">Other</option>
              </select>
            </div>
          </div>
          <div>
            <label class="form-label">Additional Notes</label>
            <textarea v-model="form.notes" class="form-input" rows="3" placeholder="Equipment requests, accessibility needs, etc." />
          </div>

          <div class="flex gap-3 mt-4">
            <button type="button" class="btn-back" @click="store.prevStep()">← Back</button>
            <button type="submit" class="btn-primary flex-1">Continue →</button>
          </div>
        </form>
      </div>

      <!-- Step 4: Waiver -->
      <div v-if="store.step === 4">
        <h2 class="text-2xl font-bold text-white mb-2">Liability Waiver</h2>
        <p class="text-gray-400 mb-4">Please read and sign the waiver before proceeding.</p>

        <div v-if="profileData && profileData.waiver_signed" class="border border-green-500/30 bg-green-500/5 rounded-xl p-6 mb-6 text-center">
          <div class="text-4xl mb-3">✅</div>
          <h3 class="text-green-400 font-bold text-lg mb-1">Global Waiver Active</h3>
          <p class="text-gray-400 text-sm">
            Your account's liability waiver is signed and active. It covers you and all dependents listed on your account.
          </p>
        </div>

        <div v-else-if="profileData && !profileData.waiver_signed" class="border border-red-500/30 bg-red-500/5 rounded-xl p-6 mb-6 text-center">
          <div class="text-4xl mb-3">⚠️</div>
          <h3 class="text-red-400 font-bold text-lg mb-1">Account Waiver Required</h3>
          <p class="text-gray-400 text-sm mb-4">
            You must sign your global account waiver before you can complete this booking.
          </p>
          <NuxtLink to="/portal/waiver" class="btn-primary inline-block text-sm py-2" target="_blank">
            Sign Waiver in Portal →
          </NuxtLink>
        </div>

        <div v-else class="border border-white/10 rounded-xl p-5 h-64 overflow-y-auto text-sm text-gray-300 leading-relaxed mb-6 bg-white/5">
          <p class="font-bold text-white mb-3">TRAINING YARD DSM — LIABILITY WAIVER & RELEASE</p>

          <p class="font-semibold text-gray-200 mb-1">1. ASSUMPTION OF RISK</p>
          <p class="mb-3">I understand and acknowledge that participation in athletic activities at Training Yard DSM ("Facility"), including but not limited to use of batting cages, pitching machines, synthetic turf, agility equipment, and any other equipment or spaces within the Facility, involves inherent risks of injury or death. These risks include, but are not limited to, sprains, strains, fractures, contusions, concussions, eye injuries, and other serious bodily harm. I voluntarily assume all such risks.</p>

          <p class="font-semibold text-gray-200 mb-1">2. RELEASE OF LIABILITY</p>
          <p class="mb-3">In consideration for being permitted to use the Facility, I, on behalf of myself, my heirs, executors, administrators, legal representatives, and assigns, hereby RELEASE, WAIVE, DISCHARGE, AND COVENANT NOT TO SUE Training Yard DSM, its owners, operators, employees, agents, volunteers, and affiliates (collectively "Released Parties") from any and all liability, claims, demands, actions, or causes of action arising from any loss, damage, or injury — including death — that may be sustained by me or any participant I accompany, whether caused by the negligence of the Released Parties or otherwise.</p>

          <p class="font-semibold text-gray-200 mb-1">3. MEDICAL AUTHORIZATION</p>
          <p class="mb-3">I authorize the Released Parties to obtain emergency medical treatment if I or the participant I am accompanying becomes injured or incapacitated and I am unable to consent to treatment. I accept full financial responsibility for any medical care rendered.</p>

          <p class="font-semibold text-gray-200 mb-1">4. FACILITY RULES ACKNOWLEDGMENT</p>
          <p class="mb-3">I agree to comply with all Facility rules and safety guidelines, including: wearing appropriate athletic footwear; following staff instructions at all times; not using equipment without proper authorization; not bringing food, beverages, or outside equipment without permission; and immediately reporting any injury or unsafe condition to Facility staff.</p>

          <p class="font-semibold text-gray-200 mb-1">5. PHOTO & VIDEO CONSENT</p>
          <p class="mb-3">I grant Training Yard DSM permission to photograph or video-record sessions for promotional, marketing, or instructional purposes. Images or footage may be shared on social media, the Facility website, or other marketing materials. I waive any right to compensation or approval over such use.</p>

          <p class="font-semibold text-gray-200 mb-1">6. MINOR PARTICIPANT</p>
          <p class="mb-3">If I am signing on behalf of a minor participant, I represent that I am the parent or legal guardian of said minor and I consent on their behalf to all terms above. I accept full responsibility for the minor's compliance with Facility rules and for any injury or damage they may cause or sustain.</p>

          <p class="text-gray-500 text-xs mt-4">By signing below, I acknowledge that I have read this waiver, understand its contents, and agree to be bound by its terms.</p>
        </div>

        <div v-if="!profileData" class="space-y-4">
          <div>
            <label class="form-label">Signature (Type Full Name) <span class="text-red-400">*</span></label>
            <input
              v-model="waiverName"
              type="text"
              class="form-input max-w-sm"
              placeholder="Type your full name"
              required
            />
          </div>
          <label class="flex items-start gap-3 cursor-pointer">
            <input v-model="waiverChecked" type="checkbox" class="mt-0.5 w-5 h-5 rounded accent-amber-500 flex-shrink-0" />
            <span class="text-sm text-gray-300">
              I have read and agree to the Liability Waiver & Release above. I understand this is a binding legal agreement.
            </span>
          </label>
        </div>

        <div class="flex gap-3 mt-6">
          <button class="btn-back" @click="store.prevStep()">← Back</button>
          <button
            class="btn-primary flex-1"
            :disabled="profileData ? !profileData.waiver_signed : (!waiverChecked || !waiverName.trim())"
            @click="submitWaiver"
          >
            Continue →
          </button>
        </div>
      </div>

      <!-- Step 5: Review & Pay -->
      <div v-if="store.step === 5">
        <h2 class="text-2xl font-bold text-white mb-2">Review & Pay</h2>
        <p class="text-gray-400 mb-6">Double-check your booking, then proceed to secure checkout.</p>

        <div class="bg-white/5 border border-white/10 rounded-xl p-5 mb-6 space-y-3 text-sm">
          <div class="flex justify-between">
            <span class="text-gray-400">Service</span>
            <span class="font-semibold text-white">{{ store.service?.label }}</span>
          </div>
          <div class="flex justify-between">
            <span class="text-gray-400">Date & Time</span>
            <span class="font-semibold text-white">{{ formatBookingDate(store.date) }} at {{ store.time }}</span>
          </div>
          <div class="flex justify-between">
            <span class="text-gray-400">Duration</span>
            <span class="font-semibold text-white">{{ store.service?.durationMinutes }} minutes</span>
          </div>
          <div class="flex justify-between">
            <span class="text-gray-400">Name</span>
            <span class="font-semibold text-white">{{ store.customerName }}</span>
          </div>
          <div class="flex justify-between">
            <span class="text-gray-400">Email</span>
            <span class="font-semibold text-white">{{ store.customerEmail }}</span>
          </div>
          <div v-if="store.playerName" class="flex justify-between">
            <span class="text-gray-400">Player</span>
            <span class="font-semibold text-white">{{ store.playerName }}</span>
          </div>
          <div class="border-t border-white/10 pt-3 flex justify-between items-center">
            <span class="font-bold text-white text-base">Total Due</span>
            <!-- Member's included cage or turf time (from the server quote) -->
            <span v-if="quoteLoading" class="text-sm text-gray-400">Checking your membership…</span>
            <template v-else-if="quote && quote.includedMinutes > 0">
              <div class="text-right">
                <span class="text-3xl font-bold text-green-400">{{ quote.amountCents === 0 ? 'Included' : formatPrice(quote.amountCents) }}</span>
                <div class="text-xs text-gray-500 mt-0.5">{{ quote.includedMinutes }} min included with your membership {{ quote.includedPeriod === 'week' ? 'this week' : 'that day' }} ✓</div>
              </div>
            </template>
            <template v-else-if="memberRateApplies">
              <div class="text-right">
                <span class="text-3xl font-bold text-green-400">{{ formatPrice(store.service.memberPriceCents) }}</span>
                <div class="text-xs text-gray-500 mt-0.5"><span class="line-through">{{ formatPrice(store.service.priceCents) }}</span> · Member discount applied ✓</div>
              </div>
            </template>
            <span v-else class="text-3xl font-bold text-amber-400">{{ formatPrice(store.service?.priceCents ?? 0) }}</span>
          </div>
        </div>

        <p v-if="checkoutError" class="text-red-400 text-sm mb-4 bg-red-900/20 border border-red-500/20 rounded-lg px-4 py-3">
          {{ checkoutError }}
        </p>

        <div class="flex gap-3">
          <button class="btn-back" @click="store.prevStep()">← Back</button>
          
          <button
            v-if="store.service?.isTeam"
            class="btn-primary flex-1 bg-green-500 hover:bg-green-400 border-green-500 text-black shadow-[0_0_20px_rgba(34,197,94,0.3)]"
            :disabled="isCheckingOut"
            @click="redeemHours"
          >
            <span v-if="isCheckingOut" class="flex items-center justify-center gap-2">
              <svg class="animate-spin h-4 w-4" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4" /><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>
              Confirming Booking...
            </span>
            <span v-else>Confirm & Deduct {{ (store.service?.durationMinutes || 60) / 60 }} {{ store.service?.durationMinutes === 60 ? 'Hour' : 'Hours' }}</span>
          </button>

          <button
            v-else
            class="btn-primary flex-1"
            :disabled="isCheckingOut || quoteLoading"
            @click="startCheckout"
          >
            <span v-if="isCheckingOut" class="flex items-center justify-center gap-2">
              <svg class="animate-spin h-4 w-4" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4" /><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>
              Processing...
            </span>
            <span v-else-if="quote && quote.amountCents === 0">✓ Confirm Booking — Included with Membership</span>
            <span v-else>🔒 Secure Checkout — {{ formatPrice(quote ? quote.amountCents : memberRateApplies ? (store.service?.memberPriceCents ?? 0) : (store.service?.priceCents ?? 0)) }}</span>
          </button>
        </div>
        <p v-if="quote?.includedLimitReached" class="text-xs text-amber-400 mt-3 text-center">You already have {{ quote.maxUpcomingIncludedBookings }} upcoming included bookings, so this one is at the member rate. Your included cage time is available again once one of those sessions has happened or is cancelled.</p>
        <p v-else-if="quote?.includedAllowanceUsed" class="text-xs text-amber-400 mt-3 text-center">{{ quote.includedPeriod === 'week' ? 'Your included turf hour for that week (Monday to Sunday) is already booked' : store.service?.facilityType === 'turf' ? 'Your included turf hour for that day is already booked' : 'Your included cage time for that day is already booked' }}, so this one is at the member rate.</p>
        <p v-if="quote && quote.amountCents === 0" class="text-xs text-green-400 mt-3 text-center">No payment needed. This time is included with your membership and confirms right away.</p>
        <p v-else-if="!store.service?.isTeam" class="text-xs text-gray-500 mt-3 text-center">Payments processed securely by Stripe. You'll be redirected to complete payment.</p>
        <p v-else class="text-xs text-gray-500 mt-3 text-center">Package hours are deducted atomically when the booking is confirmed.</p>
      </div>
    </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { SERVICES, formatPrice, type Service } from '~/utils/services'
import { benefitsFor, isFamilyMembership } from '~/utils/memberBenefits'
import { isOpenDay } from '~/utils/timeSlots'
import { useBookingStore } from '~/stores/booking'

const store = useBookingStore()
const user = useSupabaseUser()
const profileData = ref<any>(null)

const isMember = computed(() => profileData.value?.membership_status === 'active')
// Cage-only team members (no turf benefits) get the member rate on cages only
// Server quote for the selected service + date (logged-in members): includes their free cage or turf time
const quote = ref<any>(null)
const quoteLoading = ref(false)
watch(() => [store.step, store.service?.id, store.date, user.value?.id], async () => {
  quote.value = null
  if (store.step !== 5 || !store.service || store.service.isTeam || !store.date || !user.value) return
  quoteLoading.value = true
  try {
    quote.value = await $fetch('/api/portal/booking-quote', { query: { service_id: store.service.id, date: store.date } })
  } catch {
    quote.value = null
  } finally {
    quoteLoading.value = false
  }
}, { immediate: true })

const memberRateApplies = computed(() => isMember.value && Boolean(store.service?.memberPriceCents)
  && (profileData.value?.membership_includes_turf !== false || store.service?.facilityType === 'cage'))
// What the membership includes for a session type, matching the server's rules (server/utils/includedTime.ts)
const isFamily = computed(() => isFamilyMembership(profileData.value?.membership_type))
const isCageOnlyMember = computed(() => isMember.value && profileData.value?.membership_includes_turf === false)
function memberTextFor(service: Service) {
  if (!isMember.value) return service.memberText
  if (service.facilityType === 'cage') return isFamily.value ? 'Included (2 hrs/day)' : 'Included (1 hr/day)'
  if (service.facilityType === 'turf' && isCageOnlyMember.value) return `Not included, ${formatPrice(service.priceCents)}`
  if (service.facilityType === 'turf' && profileData.value?.turf_included_daily) return 'Included (1 hr/day)'
  return service.memberText
}
function memberNoteFor(service: Service) {
  if (!isMember.value) return ''
  if (service.facilityType === 'cage') {
    const max = benefitsFor(profileData.value?.membership_type).maxUpcomingCageBookings
    return isFamily.value
      ? `Your family gets two cages for an hour each every day. Book each cage hour separately, at the same time or different times (up to ${max} included bookings at a time)`
      : `Your first hour of cage time each day is included with your membership (up to ${max} included bookings at a time)`
  }
  if (service.facilityType === 'turf' && !isCageOnlyMember.value) {
    return profileData.value?.turf_included_daily
      ? 'One hour of turf each day is included with your membership'
      : 'One hour of turf each week (Monday to Sunday) is included with your membership'
  }
  return ''
}
function remainingHoursForService(service: { id: string }) {
  return Number(service.id.startsWith('full_buyout') ? profileData.value?.team_buyout_hours || 0 : profileData.value?.team_standard_hours || 0)
}
function canRedeem(service: { id: string; durationMinutes: number }) {
  return remainingHoursForService(service) >= service.durationMinutes / 60
}

// Step 3 (form data)
const form = reactive({
  customerName: store.customerName,
  customerEmail: store.customerEmail,
  customerPhone: store.customerPhone,
  playerName: store.playerName,
  playerAge: store.playerAge,
  sport: store.sport,
  notes: store.notes,
})
function submitCustomerInfo() {
  if (!form.customerName || !form.customerEmail || !form.customerPhone) return
  store.setCustomerInfo(form)
  store.nextStep()
}

const profileResponse = ref<any>(null)

watch(user, async (currentUser) => {
  if (!currentUser) {
    profileResponse.value = null
    profileData.value = null
    return
  }
  try {
    profileResponse.value = await $fetch('/api/portal/me')
  } catch (error) {
    console.error('Unable to load booking profile:', error)
  }
}, { immediate: true })

watch(profileResponse, (newVal) => {
  if (newVal) {
    const data = newVal
    profileData.value = data
    if (!store.customerName) {
      store.setCustomerInfo({ ...form, customerName: data.full_name || '' })
      form.customerName = data.full_name || ''
    }
    if (!store.customerEmail) {
      store.setCustomerInfo({ ...form, customerEmail: data.email || '' })
      form.customerEmail = data.email || ''
    }
    if (!store.customerPhone) {
      store.setCustomerInfo({ ...form, customerPhone: data.phone || '' })
      form.customerPhone = data.phone || ''
    }
  }
}, { immediate: true })

const playerOptions = computed(() => {
  if (!profileData.value) return []
  const opts = []
  if (profileData.value.full_name) {
    opts.push({ name: profileData.value.full_name, relation: '', age: '' })
  }
  if (profileData.value.dependents && Array.isArray(profileData.value.dependents)) {
    opts.push(...profileData.value.dependents)
  }
  return opts
})

function onPlayerSelect() {
  const selected = playerOptions.value.find(o => o.name === form.playerName)
  if (selected && selected.age) {
    form.playerAge = parseInt(selected.age)
  }
}

const stepLabels = ['Select Service', 'Date & Time', 'Your Info', 'Sign Waiver', 'Review & Pay']

// Step 2
const selectedDate = ref('')
const selectedTime = ref('')
const minDate = computed(() => new Date().toISOString().split('T')[0])
// Customers book up to 7 days out (same limit as BOOKING_HORIZON_DAYS on the server);
// team hour bookings can be scheduled further ahead.
const BOOKING_HORIZON_DAYS = 7
const maxDate = computed(() => {
  const d = new Date()
  if (store.service?.isTeam) d.setMonth(d.getMonth() + 3)
  else d.setDate(d.getDate() + BOOKING_HORIZON_DAYS)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
})
const isOpenDaySelected = computed(() => {
  if (!selectedDate.value) return true
  return isOpenDay(new Date(selectedDate.value + 'T12:00:00'))
})
const availableSlots = ref<string[]>([])
const availabilityLoading = ref(false)
const availabilityError = ref('')
async function loadAvailability() {
  selectedTime.value = ''
  availableSlots.value = []
  availabilityError.value = ''
  if (!selectedDate.value || !store.service || !isOpenDaySelected.value) return
  availabilityLoading.value = true
  try {
    const result = await $fetch<{ slots: Array<{ time: string; available: boolean }> }>('/api/availability', {
      query: { date: selectedDate.value, service_id: store.service.id },
    })
    availableSlots.value = result.slots.filter(slot => slot.available).map(slot => slot.time)
  } catch (error: any) {
    availabilityError.value = error?.data?.statusMessage || error?.data?.message || 'Live availability is temporarily unavailable.'
  } finally {
    availabilityLoading.value = false
  }
}
function onDateChange() {
  void loadAvailability()
}
function confirmDateTime() {
  if (!selectedDate.value || !selectedTime.value) return
  store.setDateTime(selectedDate.value, selectedTime.value)
  store.nextStep()
}

// Step 4
const waiverName = ref(store.waiverSignerName)
const waiverChecked = ref(store.waiverAccepted)
function submitWaiver() {
  if (profileData.value) {
    if (!profileData.value.waiver_signed) return
    store.setWaiver(true, profileData.value.full_name)
    store.nextStep()
    return
  }
  
  if (!waiverChecked.value || !waiverName.value.trim()) return
  store.setWaiver(true, waiverName.value.trim())
  store.nextStep()
}

// Step 5
const isCheckingOut = ref(false)
const checkoutError = ref('')
async function startCheckout() {
  if (!store.service) return
  isCheckingOut.value = true
  checkoutError.value = ''
  try {
    const res = await $fetch<{ url?: string; included?: boolean; bookingId?: string }>('/api/stripe/create-checkout', {
      method: 'POST',
      body: {
        serviceId: store.service.id,
        date: store.date,
        time: store.time,
        customerName: store.customerName,
        customerEmail: store.customerEmail,
        customerPhone: store.customerPhone,
        playerName: store.playerName,
        playerAge: store.playerAge,
        sport: store.sport,
        notes: store.notes,
        waiverAccepted: store.waiverAccepted,
        waiverSignerName: store.waiverSignerName,
      },
    })
    // Fully covered by the member's included time: already confirmed, no payment page
    if (res.included && res.bookingId) window.location.assign(`/booking-success?session_id=included_${res.bookingId}`)
    else if (res.url) window.location.assign(res.url)
  } catch (err: unknown) {
    const e = err as { data?: { message?: string } }
    checkoutError.value = e?.data?.message || 'Something went wrong. Please try again.'
    isCheckingOut.value = false
  }
}

async function redeemHours() {
  if (!store.service) return
  isCheckingOut.value = true
  checkoutError.value = ''
  try {
    const res = await $fetch<{ success: boolean; bookingId: string }>('/api/portal/redeem-hours', {
      method: 'POST',
      body: {
        serviceId: store.service.id,
        date: store.date,
        time: store.time,
        customerName: store.customerName,
        customerEmail: store.customerEmail,
        customerPhone: store.customerPhone,
        playerName: store.playerName,
        playerAge: store.playerAge,
        sport: store.sport,
        notes: store.notes,
        waiverAccepted: store.waiverAccepted,
        waiverSignerName: store.waiverSignerName,
      },
    })
    
    if (res.success) {
      window.location.href = `/booking-success?session_id=redeemed_${res.bookingId}`
    }
  } catch (err: unknown) {
    const e = err as { data?: { message?: string } }
    checkoutError.value = e?.data?.message || 'Something went wrong. Please try again.'
    isCheckingOut.value = false
  }
}

function formatBookingDate(dateStr: string): string {
  if (!dateStr) return ''
  const d = new Date(dateStr + 'T12:00:00')
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' })
}

function getPriceUnit(durationMinutes: number): string {
  return durationMinutes === 30 ? '/half hr' : '/hr'
}
</script>

<style scoped>
.form-label {
  @apply block text-sm font-semibold text-gray-300 mb-1;
}
.form-input {
  @apply w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2.5 text-sm text-white placeholder-gray-500
    focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500 transition-colors;
}
.form-input option {
  @apply bg-gray-900 text-white;
}

/* Make the native date picker calendar icon visible on dark backgrounds */
.form-input[type="date"]::-webkit-calendar-picker-indicator {
  filter: invert(1) brightness(1.5);
  opacity: 0.8;
  cursor: pointer;
  padding: 2px;
}
.form-input[type="date"]::-webkit-calendar-picker-indicator:hover {
  opacity: 1;
}
.btn-back {
  @apply border border-white/20 text-gray-300 font-medium px-5 py-2.5 rounded-lg hover:bg-white/5 transition-colors;
}
</style>
