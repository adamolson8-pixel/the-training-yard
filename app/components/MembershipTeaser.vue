<template>
  <section id="membership-teaser" class="section-spacing bg-dark relative overflow-hidden">
    <!-- Background accents -->
    <div class="absolute bottom-0 left-0 w-72 h-72 bg-primary/5 rounded-full blur-3xl translate-y-1/2 -translate-x-1/2"></div>
    <div class="absolute top-0 right-0 w-72 h-72 bg-accent/5 rounded-full blur-3xl -translate-y-1/2 translate-x-1/2"></div>

    <div class="section-container relative">
      <div class="text-center mb-16">
        <span class="badge-primary mb-4 inline-block">Memberships</span>
        <h2 class="heading-lg text-white mb-4">Train Consistently. Save Significantly.</h2>
        <p class="text-gray-400 max-w-2xl mx-auto text-lg">
          Stop paying per visit. Memberships include daily cage time, a weekly turf hour, and 25% off additional rentals.
        </p>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-5xl mx-auto">
        <div
          v-for="(tier, index) in tiers"
          :key="tier.name"
          class="relative group"
        >
          <!-- Popular badge -->
          <div
            v-if="tier.popular"
            class="absolute -top-3 left-1/2 -translate-x-1/2 z-10 px-4 py-1 bg-red-gradient rounded-full text-xs font-bold text-white shadow-glow-red"
          >
            Most Popular
          </div>

          <div
            class="h-full p-8 rounded-2xl border transition-all duration-500 group-hover:-translate-y-2"
            :class="tier.popular
              ? 'bg-gradient-to-b from-primary/10 to-dark-card border-primary/30 shadow-glow-red'
              : 'glass-card border-white/10 hover:border-white/20'"
          >
            <h3 class="font-display font-bold text-xl text-white mb-1">{{ tier.name }}</h3>
            <p class="text-gray-400 text-sm mb-6">{{ tier.target }}</p>

            <div v-if="tier.isTeam" class="mb-6">
              <div class="font-display text-2xl font-bold text-white">Custom Team Pricing</div>
              <div class="mt-1 text-sm text-amber-400">Built around your season</div>
            </div>
            <div v-else class="flex items-baseline gap-1 mb-6">
              <span class="font-display text-4xl font-bold text-white">${{ tier.price }}</span>
              <span class="text-gray-400">/{{ tier.period }}</span>
            </div>

            <ul class="space-y-3 mb-8">
              <li v-for="feature in tier.features" :key="feature" class="flex items-start gap-2 text-sm text-gray-300">
                <svg class="w-5 h-5 text-turf shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" />
                </svg>
                <span>{{ feature }}</span>
              </li>
            </ul>

            <NuxtLink
              :id="`membership-cta-${tier.name.toLowerCase().replace(/\s/g, '-')}`"
              :to="tier.isTeam ? '/teams' : tier.cta === 'Join Now' ? '/login?signup=true' : '/training'"
              :class="tier.popular ? 'btn-primary w-full text-center' : 'btn-secondary w-full text-center'"
            >
              {{ tier.cta }}
            </NuxtLink>
          </div>
        </div>
      </div>

      <div class="text-center mt-10">
        <NuxtLink to="/training" class="text-gray-400 hover:text-white transition-colors duration-300 text-sm underline underline-offset-4">
          View full membership comparison →
        </NuxtLink>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { PLAN_CAGE_TEXT, PLAN_TURF_TEXT } from '~/utils/memberBenefits'
import { TEAM_PRICING } from '~/utils/teamPricing'

const tiers = [
  {
    name: 'Individual Monthly',
    target: 'One athlete',
    price: 89,
    period: 'mo',
    popular: false,
    cta: 'Get Started',
    features: [
      PLAN_CAGE_TEXT.individual,
      PLAN_TURF_TEXT,
      'Walk-On Access to unreserved turf',
      '25% off additional rentals',
      'Parent/coach helpers are free',
      'Annual Billing: $890/yr (Save $178)',
    ],
  },
  {
    name: 'Family Pass',
    target: 'Household members',
    price: 129,
    period: 'mo',
    popular: true,
    cta: 'Join Now',
    features: [
      PLAN_CAGE_TEXT.family,
      PLAN_TURF_TEXT,
      'Walk-On Access to unreserved turf',
      '25% off additional rentals',
      'Parent/coach helpers are free',
      'Annual Billing: $1,290/yr (Save $258)',
    ],
  },
  {
    name: 'Team Partnerships',
    target: 'Club & Travel Teams',
    price: '',
    period: '',
    popular: false,
    cta: TEAM_PRICING.callCta,
    isTeam: true,
    features: [
      'Pricing tailored to your team',
      'Standard or full-facility setups',
      'One-time or recurring practices',
      'Flexible season planning',
      'Direct scheduling support',
    ],
  },
]
</script>
