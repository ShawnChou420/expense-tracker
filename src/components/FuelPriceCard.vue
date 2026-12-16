<script setup>
import { computed, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { FUEL_TYPE_OPTIONS, describeFuelFreshness, fuelFigures } from '../domain/fuel.js'
import { buildDirectionsUrl, stationDestination } from '../domain/navigation.js'
import { useFuelPrices } from '../composables/useFuelPrices.js'
import HomeDisclosure from './life/v22/HomeDisclosure.vue'

const props = defineProps({
  now: { type: Date, required: true },
  historical: Boolean,
  hidden: Boolean,
  preview: Boolean,
  expanded: Boolean,
  home: Boolean,
})
defineEmits(['toggle'])
const { t } = useI18n()
const {
  prefs,
  editing,
  postcodeDraft,
  loading,
  locating,
  temporary,
  result,
  error,
  load,
  chooseFuel,
  editLocation,
  usePostcode,
  useCurrentLocation,
} = useFuelPrices({ preview: props.preview })
const stations = computed(() => result.value?.stations ?? [])
const figures = computed(() => fuelFigures(stations.value, props.hidden))
const freshness = computed(() => {
  const text = describeFuelFreshness(result.value?.fetchedAt, props.now)
  if (!text) return ''
  const minutes = /^(\d+) 分鐘前更新$/.exec(text)
  const hours = /^(\d+) 小時前更新$/.exec(text)
  if (minutes) return t('fuel.minutesAgo', { minutes: minutes[1] })
  if (hours) return t('fuel.hoursAgo', { hours: hours[1] })
  return t('fuel.justUpdated')
})
const locationLabel = computed(() =>
  prefs.value.mode === 'GPS'
    ? t('fuel.nearby5km')
    : t('fuel.postcodeLabel', { postcode: prefs.value.postcode }),
)

const grade = computed(() =>
  prefs.value.fuelType === 'DL' ? t('fuel.diesel') : prefs.value.fuelType,
)
const title = computed(() => (props.historical ? t('fuel.current') : t('fuel.title')))
const summary = computed(() => {
  if (props.preview) return '2680 · U91 · ' + t('fuel.lowest', { price: '179.9' })
  if (locating.value) return t('common.loading')
  if (editing.value) return t('fuel.setup')
  const place = prefs.value.mode === 'GPS' ? locationLabel.value : prefs.value.postcode
  const status = error.value
    ? t('fuel.' + error.value)
    : loading.value
      ? t('common.loading')
      : !stations.value.length
        ? t('fuel.noResults')
        : t('fuel.lowest', { price: figures.value.prices[0] })
  return [place, grade.value, status, result.value?.stale ? t('fuel.old') : '']
    .filter(Boolean)
    .join(' · ')
})
onMounted(() => {
  if (!props.preview) load()
})
</script>

<template>
  <HomeDisclosure
    class="fuel-section"
    :class="{ 'app-page__card': !home }"
    :fixed="!home"
    icon="fuel"
    :title="title"
    :expanded="expanded"
    @toggle="$emit('toggle')"
  >
    <template #summary><span class="fuel-summary">{{ summary }}</span></template>
    <div v-if="!preview" class="fuel-card">
      <div class="fuel-card__head">
        <div class="fuel-card__titles">
          <p v-if="!editing">
            {{ locationLabel }} · {{ grade
            }}<template v-if="freshness"> · {{ freshness }}</template>
          </p>
          <p v-else>{{ t('fuel.subtitle') }}</p>
          <p>{{ t('fuel.device') }}</p>
        </div>
      </div>
      <div class="fuel-card__fuels" role="group" :aria-label="t('fuel.fuelType')">
        <button
          v-for="option in FUEL_TYPE_OPTIONS"
          :key="option.id"
          type="button"
          class="fuel-card__fuel"
          :class="{ 'is-active': prefs.fuelType === option.id }"
          :aria-pressed="prefs.fuelType === option.id"
          @click="chooseFuel(option.id)"
        >
          {{ option.id === 'DL' ? t('fuel.diesel') : option.label }}
        </button>
      </div>

      <form v-if="editing" class="fuel-card__setup" @submit.prevent="usePostcode">
        <input
          v-model="postcodeDraft"
          type="text"
          inputmode="numeric"
          maxlength="4"
          :placeholder="t('fuel.postcodeHint')"
          :aria-label="t('fuel.postcode')"
        />
        <van-button native-type="submit" size="small" type="primary">{{
          t('fuel.searchShort')
        }}</van-button>
        <van-button
          size="small"
          plain
          type="primary"
          icon="aim"
          :loading="locating"
          native-type="button"
          @click="useCurrentLocation"
        >
          {{ t('fuel.useMyLocation') }}
        </van-button>
      </form>

      <p v-if="error" class="fuel-card__error" role="alert">{{ t('fuel.' + error) }}</p>

      <template v-if="!editing && !error">
        <van-skeleton v-if="loading && !result" :row="3" />
        <p v-else-if="result && stations.length === 0" class="fuel-card__empty">
          {{ t('fuel.noPricesNearby') }}
        </p>
        <ol v-else-if="stations.length" class="fuel-card__list">
          <li v-for="(station, index) in stations" :key="`${station.name}-${station.address}`">
            <span class="fuel-card__rank" :class="{ 'is-best': index === 0 }">{{ index + 1 }}</span>
            <span class="fuel-card__station">
              <strong>{{ station.name }}</strong>
              <small>
                <template v-if="Number.isFinite(station.distanceKm) && station.distanceKm >= 0"
                  >{{ station.distanceKm }} km ·
                </template>
                {{ station.address }}
              </small>
            </span>
            <span class="fuel-card__price">
              <strong>{{ figures.prices[index] }}</strong>
              <small>¢/L</small>
            </span>
            <a
              v-if="buildDirectionsUrl(stationDestination(station))"
              class="fuel-card__nav"
              :href="buildDirectionsUrl(stationDestination(station))"
              target="_blank"
              rel="noopener noreferrer"
              :aria-label="t('fuel.navigateTo', { name: station.name })"
            >
              <van-icon name="guide-o" aria-hidden="true" />
            </a>
          </li>
        </ol>
        <button
          v-if="prefs.mode !== 'GPS' && stations.length"
          type="button"
          class="fuel-card__distance"
          :disabled="locating"
          @click="useCurrentLocation"
        >
          <van-icon name="aim" aria-hidden="true" />{{ t('fuel.showDistance') }}
        </button>
        <p v-if="figures.gap" class="fuel-card__hint">
          {{ t('fuel.cheaperBy', { gap: figures.gap }) }}
        </p>
        <p v-if="result?.stale" class="fuel-card__hint">{{ t('fuel.stale') }}</p>
      </template>

      <div class="fuel-card__buttons" v-if="!editing">
        <button type="button" class="et-link" :disabled="loading || locating" @click="load">
          {{ t(error || !stations.length || result?.stale ? 'common.retry' : 'common.refresh') }}
        </button>
        <button type="button" class="et-link" @click="editLocation">
          {{ t('fuel.changeLocation') }}
        </button>
      </div>
      <p v-if="temporary" class="et-note" role="status">{{ t('home.temporary') }}</p>
      <p class="fuel-card__source">{{ t('fuel.source') }}</p>
    </div>
  </HomeDisclosure>
</template>

<style scoped>
.fuel-card {
  display: grid;
  /* 欄寬不被長店名或地址撐開 */
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  --touch-target: 44px;
}
.fuel-card__head {
  display: flex;
  align-items: center;
  gap: 12px;
}
.fuel-card__titles {
  flex: 1;
  min-width: 0;
}
.fuel-card__titles p {
  margin: 2px 0 0;
  color: var(--color-muted);
  font-size: var(--font-caption);
}
.fuel-card__fuels {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.fuel-card__fuel {
  flex: 1;
  min-width: 44px;
  min-height: var(--touch-target);
  padding: 0 3px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background: var(--color-surface);
  color: var(--color-heading);
  font: inherit;
  font-size: 14px;
  font-weight: 700;
}
.fuel-card__fuel.is-active {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
  color: var(--color-primary);
}
.fuel-card__setup {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.fuel-card__setup input {
  flex: 1 1 140px;
  min-width: 0;
  min-height: 44px;
  padding: 0 12px;
  border: 1px solid var(--color-border);
  border-radius: 10px;
  font: inherit;
  font-size: 16px;
  color: var(--et-text);
  background: var(--et-bg);
}
.fuel-card__error {
  margin: 0;
  color: var(--color-danger);
  font-size: 13px;
}
.fuel-card__empty,
.fuel-card__hint,
.fuel-card__source {
  margin: 0;
  color: var(--color-muted);
  font-size: 13px;
  line-height: 1.5;
}
.fuel-card__source {
  font-size: var(--font-caption);
}
.fuel-card__list {
  display: grid;
  margin: 0;
  padding: 0;
  list-style: none;
}
.fuel-card__list li {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 0;
  border-bottom: 1px solid var(--color-border);
}
.fuel-card__list li:last-child {
  border-bottom: 0;
}
.fuel-card__rank {
  display: grid;
  flex: none;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--color-background);
  color: var(--color-muted);
  font-size: 13px;
  font-weight: 800;
}
.fuel-card__rank.is-best {
  background: var(--color-income-soft);
  color: var(--color-income);
}
.fuel-card__station {
  display: grid;
  flex: 1;
  min-width: 0;
  gap: 2px;
}
.fuel-card__station strong {
  color: var(--color-heading);
  font-size: 15px;
  overflow-wrap: anywhere;
}
.fuel-card__station small {
  color: var(--color-muted);
  font-size: var(--font-caption);
  overflow-wrap: anywhere;
}
.fuel-card__price {
  display: grid;
  flex: none;
  justify-items: end;
}
.fuel-card__price strong {
  color: var(--color-heading);
  font-size: 20px;
  font-variant-numeric: tabular-nums;
}
.fuel-card__nav {
  display: grid;
  flex: none;
  place-items: center;
  width: var(--touch-target);
  height: var(--touch-target);
  margin-right: -6px;
  border-radius: 12px;
  color: var(--color-primary);
  font-size: 22px;
  text-decoration: none;
}
.fuel-card__nav:focus-visible {
  outline: 3px solid rgba(18, 104, 218, 0.28);
}
.fuel-card__distance {
  display: inline-flex;
  align-items: center;
  justify-self: start;
  gap: 6px;
  min-height: var(--touch-target);
  padding: 0;
  border: 0;
  background: none;
  color: var(--color-primary);
  font: inherit;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
}
.fuel-card__price small {
  color: var(--color-muted);
  font-size: var(--font-caption);
}
.fuel-card__buttons {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 6px;
}
.fuel-card__buttons button {
  min-height: 44px;
  min-width: 44px;
  background: none;
  border: 0;
  cursor: pointer;
}
.fuel-card__setup .van-button {
  min-height: 44px;
  border-radius: var(--et-button);
}
.fuel-card__nav {
  color: var(--et-primary);
  min-height: 44px;
  min-width: 44px;
}
.fuel-summary {
  font-variant-numeric: tabular-nums;
}
.fuel-card__price strong {
  font-family: var(--et-nums);
}
.fuel-card__list li:first-child .fuel-card__price strong {
  color: var(--et-positive);
}
.fuel-card__list li {
  gap: 7px;
}
.fuel-section.app-page__card {
  margin-top: 14px;
}
@media (max-width: 370px) {
  .fuel-card__rank {
    width: 21px;
    height: 21px;
    font-size: 12px;
  }
  .fuel-card__price strong {
    font-size: 17px;
  }
  .fuel-card__list li {
    gap: 5px;
  }
}
</style>
