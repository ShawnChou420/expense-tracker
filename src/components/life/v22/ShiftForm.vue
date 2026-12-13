<script setup>
import { computed, ref } from 'vue'
import { showConfirmDialog } from 'vant'
import { useWords } from './words.js'
import { timeZone, toolState, now } from '../../../services/lifePreferences.js'
import { amountsHidden } from '../../../services/amountPrivacy.js'
import { nextRecordId } from '../../../utils/scheduleRecords.js'
import { normalizeWorkRecord } from '../../../utils/workRecord.js'
import {
  shiftClock,
  flatShift,
  overlaps,
  intervalFor,
  confirmedWork,
  moveDate,
} from '../../../domain/shiftClock.js'
import { weekCopyCandidates } from '../../../domain/lifeDashboard.js'
import { toHundredths } from '../../../domain/landing.js'
import { getWeekRange } from '../../../domain/date.js'
import { formatAud } from '../../../domain/money.js'
import Glyph from './Glyph.vue'
const props = defineProps({
  date: String,
  row: Object,
  rows: Array,
  copying: Boolean,
  busy: Boolean,
  baseRate: Number,
  planned: Object,
  build: Function,
})
const emit = defineEmits(['save', 'cancel', 'action'])
const w = useWords()
const jobs = computed(() => toolState.value.jobs)
const original = props.row
const savedJob = jobs.value.find((j) => j.id === original?.jobId)
const plan = props.planned?.shiftType === 'normal' ? props.planned : null
const firstJob = !original && !plan ? jobs.value[0] : null
const preset = original || plan || firstJob
const mode = ref(
  original
    ? original.flatRateCents
      ? savedJob?.id || 'simple'
      : 'advancedJob'
    : firstJob?.id || (props.baseRate ? 'advancedJob' : 'simple'),
)
const job = computed(() => jobs.value.find((row) => row.id === mode.value))
const advanced = computed(() => mode.value === 'advancedJob')
const id = original?.id ?? nextRecordId(props.rows)
const date = ref(original?.workDate || props.date)
const start = ref(preset?.startTime || ''),
  end = ref(preset?.endTime || '')
const unpaid = ref(original?.smokoDeductMinutes ?? firstJob?.breakMinutes ?? 0)
const rate = ref(
  original?.flatRateCents
    ? String(original.flatRateCents / 100)
    : firstJob
      ? String(firstJob.rateCents / 100)
      : '',
)
const name = ref(original?.jobName || firstJob?.name || '')
const remark = ref(original?.remark || '')
const secondStart = ref(!!original?.secondStart),
  secondEnd = ref(!!original?.secondEnd)
const zone = original?.timeZone || timeZone.value
const confirmed = ref(original ? confirmedWork(original) : false)
const auto = ref(!original || !original.flatRateCents)
const cash = (n) => (amountsHidden.value ? '••••' : formatAud(n))
function chooseJob() {
  if (job.value) {
    const next = job.value
    rate.value = String(next.rateCents / 100)
    name.value = next.name
    start.value = next.startTime
    end.value = next.endTime
    unpaid.value = next.breakMinutes
  } else name.value = ''
}
const clock = computed(() =>
  shiftClock({
    workDate: date.value,
    startTime: start.value,
    endTime: end.value,
    timeZone: zone,
    secondStart: secondStart.value,
    secondEnd: secondEnd.value,
    smokoCount: 0,
  }),
)
const sameTime = computed(
  () =>
    original &&
    date.value === original.workDate &&
    start.value === original.startTime &&
    end.value === original.endTime &&
    secondStart.value === !!original.secondStart &&
    secondEnd.value === !!original.secondEnd,
)
const unchangedPay = computed(
  () =>
    sameTime.value &&
    (advanced.value
      ? !original.flatRateCents && auto.value
      : toHundredths(rate.value) === original.flatRateCents &&
        unpaid.value === original.smokoDeductMinutes),
)
const preview = computed(() => {
  if (!clock.value) return null
  const input = {
    id,
    workDate: date.value,
    startTime: start.value,
    endTime: end.value,
    timeZone: zone,
    secondStart: secondStart.value,
    secondEnd: secondEnd.value,
    remark: remark.value,
    designatedWork: !!original?.designatedWork,
  }
  if (unchangedPay.value)
    return {
      ...original,
      remark: remark.value,
      ...(!advanced.value ? { jobName: name.value.trim(), jobId: job.value?.id } : {}),
    }
  if (advanced.value) {
    if (!props.baseRate) return null
    return props.build({
      ...input,
      prepMinutes: original?.prepMinutes || 0,
      isCleaningDay: original?.isCleaningDay,
      ...(auto.value
        ? {}
        : { smokoCountOverride: unpaid.value ? 1 : 0, smokoMinutes: unpaid.value }),
    })
  }
  if (!Number.isInteger(unpaid.value) || unpaid.value < 0 || unpaid.value > 240) return null
  const flat = flatShift({
    ...input,
    rateCents: toHundredths(rate.value, 100000),
    breakMinutes: unpaid.value,
    jobName: name.value.trim(),
    jobId: job.value?.id,
  })
  return flat ? { ...flat, designatedWork: input.designatedWork } : null
})
const conflict = computed(() => preview.value && overlaps(preview.value, props.rows, zone))
const ended = computed(() => preview.value && intervalFor(preview.value, zone)?.end <= now.value)
function submit() {
  if (!preview.value || props.busy || conflict.value) return
  const record = normalizeWorkRecord({
    ...preview.value,
    confirmed: !!ended.value && confirmed.value,
  })
  emit(
    'save',
    original ? props.rows.map((r) => (r.id === record.id ? record : r)) : [...props.rows, record],
  )
}
async function remove() {
  try {
    await showConfirmDialog({
      message: w('confirmDelete'),
      confirmButtonText: w('delete'),
      cancelButtonText: w('cancel'),
    })
  } catch {
    return
  }
  emit(
    'save',
    props.rows.filter((r) => r.id !== id),
  )
}
const range = getWeekRange(props.date)
const copies = computed(() => {
  let next = nextRecordId(props.rows)
  return weekCopyCandidates(
    props.rows,
    props.date,
    (row, workDate) => {
      const input = {
        id: next++,
        workDate,
        startTime: row.startTime,
        endTime: row.endTime,
        timeZone: row.timeZone || zone,
        secondStart: row.secondStart,
        secondEnd: row.secondEnd,
      }
      const r = row.flatRateCents
        ? flatShift({
            ...input,
            jobName: row.jobName,
            jobId: row.jobId,
            rateCents: row.flatRateCents,
            breakMinutes: row.smokoDeductMinutes,
          })
        : props.baseRate &&
          props.build({
            ...input,
            isCleaningDay: row.isCleaningDay,
            prepMinutes: row.prepMinutes || 0,
            smokoCountOverride: row.smokoCount,
            smokoMinutes: row.smokoCount ? row.smokoDeductMinutes / row.smokoCount : 0,
          })
      return r ? normalizeWorkRecord({ ...r, confirmed: false }) : null
    },
    (candidate, all) => overlaps(candidate, all, zone),
  )
})
const accepted = computed(() => copies.value.filter((c) => !c.blocked).map((c) => c.next))
</script>
<template>
  <div v-if="copying" class="et-stack">
    <strong>{{ range.start }} – {{ range.end }}</strong>
    <p class="et-note">{{ w(copies.length ? 'copyNote' : 'noneToCopy') }}</p>
    <div class="et-row" v-for="item in copies" :key="item.row.id">
      <div>
        <b>{{ item.workDate }}</b> · {{ item.row.jobName }}<br /><small
          >{{ item.row.startTime }}–{{ item.row.endTime }}</small
        >
      </div>
      <span>{{
        item.blocked
          ? w(item.next ? 'conflict' : 'copyMiss')
          : cash(Math.round(item.next.grossPay * 100))
      }}</span>
    </div>
    <div class="et-actions">
      <button class="et-secondary" @click="emit('cancel')">{{ w('cancel') }}</button
      ><button
        class="et-primary"
        :disabled="!accepted.length || busy"
        @click="emit('save', [...rows, ...accepted], accepted)"
      >
        {{ w('weekCopied') }} · {{ accepted.length }}
      </button>
    </div>
  </div>
  <form class="et-stack" v-else @submit.prevent="submit">
    <label
      >{{ w('jobs') }}
      <select v-model="mode" name="job" @change="chooseJob">
        <option v-for="j in jobs" :key="j.id" :value="j.id">{{ j.name }}</option>
        <option value="simple">{{ w('simple') }}</option>
        <option value="advancedJob">{{ w('advancedJob') }}</option>
      </select></label
    >
    <div class="et-fields" v-if="!advanced">
      <label>{{ w('jobName') }}<input v-model="name" name="jobName" maxlength="60" /></label>
      <label
        >{{ w('rate')
        }}<input inputmode="decimal" name="rate" v-model="rate" required placeholder="0.00"
      /></label>
    </div>
    <button
      class="et-link"
      v-if="advanced && !baseRate"
      type="button"
      @click="emit('action', 'rates')"
    >
      {{ w('rates') }} <Glyph name="right" />
    </button>
    <label
      >{{ w('pickDate') }} · {{ zone
      }}<input name="date" v-model="date" type="date" min="1900-01-01" max="9998-12-31" required
    /></label>
    <div class="et-fields">
      <label
        >{{ w('startShift') }}<input name="start" type="time" v-model="start" required
      /></label>
      <label>{{ w('endShift') }}<input name="end" type="time" v-model="end" required /></label>
    </div>
    <span v-if="clock?.crossesMidnight" class="et-note"
      >{{ w('overnight') }} · {{ moveDate(date, 1) }} · {{ w('workOn') }}</span
    >
    <label v-if="clock?.ambiguousStart" class="et-check"
      ><input type="checkbox" v-model="secondStart" />{{ w('laterHour') }} {{ start }}</label
    >
    <label v-if="clock?.ambiguousEnd" class="et-check"
      ><input type="checkbox" v-model="secondEnd" />{{ w('laterHour') }} {{ end }}</label
    >
    <label v-if="advanced" class="et-check"
      ><input type="checkbox" v-model="auto" />{{ w('rulesAuto') }}</label
    >
    <label v-if="!advanced || !auto"
      >{{ w('break')
      }}<input
        type="number"
        inputmode="numeric"
        min="0"
        max="240"
        step="1"
        name="break"
        required
        v-model.number="unpaid"
    /></label>
    <label>{{ w('memo') }}<input type="text" maxlength="300" v-model="remark" /></label>
    <p class="et-note" v-if="!advanced">{{ w('rateHint') }}</p>
    <div class="et-summary-strip" v-if="preview">
      <span
        >{{ w('hours')
        }}<b>{{ Math.floor(preview.paidMinutes / 60) }}h {{ preview.paidMinutes % 60 }}m</b></span
      >
      <span>{{ w('gross') }}<b>{{ cash(Math.round(preview.grossPay * 100)) }}</b></span>
    </div>
    <p v-if="conflict" role="alert" class="et-error">{{ w('overlap') }}</p>
    <p v-else-if="start && end && !preview" role="alert" class="et-error">
      {{ w(!clock ? 'invalidShift' : 'fieldError') }}
    </p>
    <label class="et-check" v-if="ended"
      ><input type="checkbox" v-model="confirmed" />{{ w('confirmHours') }}</label
    >
    <p v-else-if="preview" class="et-note">{{ w('awaitHours') }}</p>
    <button
      class="et-row"
      v-if="
        original && !original.flatRateCents && rows.filter((r) => r.workDate === date).length === 1
      "
      type="button"
      @click="emit('action', 'advanced-day')"
    >
      {{ w('advancedEdit') }}<Glyph name="right" />
    </button>
    <button v-if="!original" class="et-row" type="button" @click="emit('action', 'jobs')">
      {{ w('jobs') }}<Glyph name="right" />
    </button>
    <button v-else type="button" class="et-link et-error" :disabled="busy" @click="remove">
      {{ w('delete') }}
    </button>
    <div class="et-actions">
      <button type="button" class="et-secondary" :disabled="busy" @click="emit('cancel')">
        {{ w('cancel') }}
      </button>
      <button type="submit" class="et-primary" :disabled="!preview || conflict || busy">
        {{ w(busy ? 'loading' : 'save') }}
      </button>
    </div>
  </form>
</template>
