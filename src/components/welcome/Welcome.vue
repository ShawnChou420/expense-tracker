<script setup>
import { computed, ref, watch, nextTick } from 'vue'
import { LOCALE_OPTIONS, LOCALE_STORAGE_KEY, resolveInitialLocale } from '../../domain/locale.js'
import { weeklyEstimate } from '../../domain/landing.js'
import {
  guestVolatile,
  readGuest,
  writeGuest,
  clearGuestData,
  hasGuestData,
} from '../../services/guestData.js'
import { guestDraftStore } from '../../services/guestDraftStore.js'
import { CONTACT_EMAIL } from '../../config/beta.js'
import { welcomeCopy } from './copy.js'
import './welcome.css'

const emit = defineEmits(['enter'])
const locale = ref(
  resolveInitialLocale({ saved: readLocale(), browserLanguages: navigator.languages }),
)
const l = computed(() => welcomeCopy(locale.value))
const example = { rate: '30', hours: '38', spending: '185' }
function readLocale() {
  try {
    return localStorage.getItem(LOCALE_STORAGE_KEY)
  } catch {
    return null
  }
}
const saved = readGuest('landing')[0]
const old = guestDraftStore.draft.value?.planner
const fields = ref(
  saved && weeklyEstimate(saved)
    ? saved
    : old
      ? {
          rate: String(old.rateCents / 100),
          hours: String(old.hoursHundredths / 100),
          spending: String((old.rentCents + old.livingCents) / 100),
        }
      : { ...example },
)
const result = computed(() => weeklyEstimate(fields.value))
const demo = ref(false)
const touched = ref(Boolean(saved || old))
const night = ref(false)
const rateInput = ref()
const calculator = ref()
const clearing = ref(false)
const hasDraft = computed(() => hasGuestData() || !!guestDraftStore.draft.value)
const money = (cents) =>
  cents == null
    ? '—'
    : new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' }).format(cents / 100)
watch(
  locale,
  (value) => {
    document.documentElement.lang = value
  },
  { immediate: true },
)
function changeLanguage() {
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale.value)
  } catch {
    guestVolatile.value = true
  }
}
function update() {
  night.value = false
  touched.value = true
  if (result.value) writeGuest('landing', [fields.value])
}
function reveal(overnight = false) {
  if (overnight) {
    night.value = true
    fields.value = { rate: '31', hours: '9.25', spending: '0' }
    touched.value = false
  }
  nextTick(() => {
    calculator.value.scrollIntoView({
      block: 'start',
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
    if (!overnight) rateInput.value?.focus({ preventScroll: true })
  })
}
function clear() {
  if (!window.confirm(l.value.clearAsk)) return
  clearing.value = true
  guestDraftStore.clear()
  clearGuestData()
  try {
    for (const key of [
      'et.guest.theme',
      'et.guest.zone',
      'et.guest.journey',
      'et.guest.profile',
      'et.guest.entered',
    ])
      localStorage.removeItem(key)
  } catch {
    guestVolatile.value = true
  }
  fields.value = { ...example }
  touched.value = false
  night.value = false
  clearing.value = false
}
function enter(view) {
  if ((view === 'register' || view === 'rates') && result.value) {
    writeGuest('landing', [fields.value])
  }
  emit('enter', view, locale.value)
}
</script>
<template>
  <div class="et-welcome">
    <header class="wl-head">
      <a class="wl-brand" href="/"
        ><img src="/waypoint.svg" width="36" height="36" alt="" />Expense Tracker</a
      >
      <div class="wl-account">
        <label class="wl-lang">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <ellipse cx="12" cy="12" rx="4" ry="9" />
            <path d="M3 12h18" />
          </svg>
          <span>{{ { 'zh-TW': '繁中', 'en-AU': 'EN', ja: '日本語', ko: '한국어' }[locale] }}</span>
          <select v-model="locale" :aria-label="l.language" @change="changeLanguage">
            <option v-for="item in LOCALE_OPTIONS" :key="item.value" :value="item.value">
              {{ item.label }}
            </option>
          </select>
        </label>
        <button class="wl-signin home-header__account" @click="enter('login')">
          {{ l.login }}
        </button>
      </div>
    </header>
    <main>
      <section class="wl-hero">
        <div class="wl-intro">
          <p class="wl-kicker"><i></i> AUSTRALIA <span>✦</span> WORKING HOLIDAY</p>
          <h1>{{ l.title }}<br /><em>{{ l.titleEnd }}</em></h1>
          <p class="wl-lede">{{ l.intro }}</p>
          <div class="wl-actions">
            <button class="wl-primary" @click="reveal()">
              {{ l.start }} <span aria-hidden="true">↓</span>
            </button>
            <button class="wl-text" @click="reveal(true)">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M19 15A8.5 8.5 0 0 1 9 4a8.4 8.4 0 1 0 10 11Z" />
                <path d="m17 3 1 3 3 1-3 1-1 3-1-3-3-1 3-1Z" /></svg
              >{{ l.night }}
            </button>
          </div>
        </div>
        <article class="wl-postcard">
          <div class="wl-art">
            <img
              src="/scenery/passport.webp"
              width="1100"
              height="367"
              fetchpriority="high"
              alt=""
            />
            <div class="wl-place" aria-hidden="true">
              <b>Griffith</b><small>NEW SOUTH WALES</small>
            </div>
            <div class="wl-postmark" aria-hidden="true">
              <svg viewBox="0 0 135 68">
                <path
                  d="M2 22Q14 16 26 22T50 22T74 22M2 30Q14 24 26 30T50 30T74 30M2 38Q14 32 26 38T50 38T74 38M2 46Q14 40 26 46T50 46T74 46"
                />
                <circle cx="98" cy="34" r="31" />
                <circle cx="98" cy="34" r="26" />
                <path d="M76 28h44M76 40h44" />
                <text x="98" y="24">A U S</text>
                <text x="98" y="37">WHV</text>
                <text x="98" y="50">N S W</text>
              </svg>
            </div>
          </div>
          <div class="wl-ticket" aria-live="polite">
            <div class="wl-ticket-title">
              <span>{{ l.remaining }}</span
              ><small>{{ touched ? l.personalised : l.example }}</small>
            </div>
            <strong>{{ money(result?.balance) }} <small>AUD</small></strong>
            <div class="wl-split">
              <div>{{ l.gross }}<b>{{ money(result?.gross) }}</b></div>
              <div>{{ l.spending }}<b>{{ money(result?.spending) }}</b></div>
            </div>
          </div>
        </article>
        <button class="wl-explore wl-text" @click="enter('guest')">
          {{ l.explore }} <span aria-hidden="true">↗</span>
        </button>
      </section>
      <section
        ref="calculator"
        class="wl-calculator"
        id="estimate"
        aria-labelledby="estimate-label"
      >
        <div>
          <p class="wl-kicker">01 <i></i> PAY</p>
          <h2 id="estimate-label">{{ l.calc }}</h2>
          <p>{{ l.rule }}</p>
          <p v-if="night" role="status" class="wl-night">{{ l.overnight }}</p>
        </div>
        <form @submit.prevent="enter('register')">
          <div class="wl-inputs">
            <label v-for="key of ['rate', 'hours', 'spending']" :key="key">
              {{ l[key] }}
              <span
                ><small v-if="key !== 'hours'">A$</small
                ><input
                  v-model="fields[key]"
                  :ref="
                    (el) => {
                      if (key === 'rate') rateInput = el
                    }
                  "
                  :aria-label="l[key]"
                  autocomplete="off"
                  inputmode="decimal"
                  maxlength="12"
                  :name="key"
                  @input="update"
                /><small v-if="key === 'hours'">{{ l.hoursUnit }}</small></span
              >
            </label>
          </div>
          <p v-if="!result" role="alert" class="wl-error">{{ l.invalid }}</p>
          <div class="wl-results" aria-live="polite">
            <div><span>{{ l.gross }}</span><b>{{ money(result?.gross) }}</b></div>
            <div><span>{{ l.remaining }} · AUD</span><b>{{ money(result?.balance) }}</b></div>
          </div>
          <button class="wl-primary" :disabled="!result">
            {{ l.save }} <span aria-hidden="true">→</span>
          </button>
          <div class="wl-actions">
            <button class="wl-text" type="button" @click="enter('rates')">{{ l.rates }}</button>
            <button class="wl-text" type="button" @click="enter('guest')">{{ l.explore }} ↗</button>
          </div>
          <p :class="['wl-small', { 'wl-error': guestVolatile }]" role="status">
            {{ guestVolatile ? l.volatile : l.stored }}
            <button
              v-if="hasDraft"
              type="button"
              class="wl-clear"
              :disabled="clearing"
              @click="clear"
            >
              {{ l.clear }}
            </button>
          </p>
        </form>
      </section>
      <section class="wl-demo">
        <div>
          <p class="wl-kicker">02 <i></i> ET AUTOPAY</p>
          <h2>{{ l.spendTitle }}</h2>
          <p>{{ l.demoRule }}</p>
        </div>
        <div class="wl-wallet">
          <div aria-live="polite">
            <span>{{ l.budget }} · {{ l.example }}</span
            ><strong>{{ money(demo ? 26750 : 30000) }}</strong>
          </div>
          <progress max="30000" :value="demo ? 26750 : 30000" :aria-label="l.budget"></progress>
          <div v-if="demo" class="wl-merchant">Woolworths <b>−$32.50</b></div>
          <button class="wl-primary" @click="demo = !demo">
            {{ demo ? l.reset : l.tap }}<span aria-hidden="true">{{ demo ? '↺' : '→' }}</span>
          </button>
        </div>
      </section>
    </main>
    <footer class="wl-footer">
      <p>{{ l.trust }}</p>
      <nav>
        <b>Expense Tracker</b><a href="/privacy">{{ l.privacy }}</a
        ><a href="/terms">{{ l.terms }}</a
        ><a v-if="CONTACT_EMAIL" :href="'mailto:' + CONTACT_EMAIL">{{ l.contact }}</a>
        <select v-model="locale" :aria-label="l.language" @change="changeLanguage">
          <option v-for="item in LOCALE_OPTIONS" :key="item.value" :value="item.value">
            {{ item.label }}
          </option>
        </select>
      </nav>
    </footer>
  </div>
</template>
