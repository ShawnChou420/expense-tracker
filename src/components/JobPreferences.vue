<script setup>
import { computed, ref, watch } from 'vue'
import {
  emptyProfile,
  fromAud,
  modes,
  periods,
  goals,
  routes,
  priorities,
} from '../domain/jobHunter.js'
import { jobHunterRepository as api } from '../repositories/jobHunterRepository.js'

const props = defineProps(['preferences', 'jobs', 'busy'])
const emit = defineEmits(['save', 'error'])
const draft = ref(JSON.parse(JSON.stringify(props.preferences.profile ?? emptyProfile())))
const route = ref('whv')
const track = computed(() => draft.value[route.value])
const regions = ref(draft.value.regions.join(', '))
const aud = (cents) => (cents == null ? '' : cents / 100)
const amounts = ref({
  rent: aud(draft.value.rentCents),
  whv: aud(draft.value.whv.payCents),
  it: aud(draft.value.it.payCents),
})
const changes = ref(null)
const checking = ref(false)
watch(
  [draft, amounts, regions],
  () => {
    changes.value = null
  },
  { deep: true },
)

// 只在尚無條件的帳號載入草稿。由本人檢查及按下儲存後才提交。
async function loadDraft(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return
  try {
    if (file.size > 40000) throw new Error()
    const { kind, profile } = JSON.parse(await file.text())
    if (kind !== 'whv-profile-v1' || !Array.isArray(profile.regions) || !profile.whv || !profile.it)
      throw new Error()
    const defaults = emptyProfile()
    const filtered = (fields, source) =>
      Object.fromEntries(
        Object.entries(fields).map(([name, value]) => {
          const input = source[name]
          if (value !== null && typeof input !== typeof value) throw new Error()
          if (
            value === null &&
            input != null &&
            !Number.isInteger(input) &&
            !['available', 'relocate'].includes(name)
          )
            throw new Error()
          return [name, input]
        }),
      )
    const next = filtered(defaults, profile)
    for (const key of Object.keys(routes)) next[key] = filtered(defaults[key], profile[key])
    if (!next.regions.every((region) => typeof region === 'string')) throw new Error()
    draft.value = next
    regions.value = next.regions.join(', ')
    amounts.value = {
      rent: aud(next.rentCents),
      whv: aud(next.whv.payCents),
      it: aud(next.it.payCents),
    }
    loaded.value = true
  } catch {
    emit('error', new Error('條件檔案無效，請選擇 WHV 個人條件 JSON。職缺請到資料交換匯入。'))
  }
}
const loaded = ref(false)
function payload() {
  const p = JSON.parse(JSON.stringify(draft.value))
  p.regions = [
    ...new Set(
      regions.value
        .split(/[,，、\n]/)
        .map((r) => r.trim())
        .filter(Boolean),
    ),
  ]
  p.available ||= null
  p.relocate ||= null
  p.rentCents = fromAud(amounts.value.rent)
  for (const key of Object.keys(routes)) {
    p[key].payCents = fromAud(amounts.value[key])
    p[key].hours = p[key].hours === '' ? null : p[key].hours
  }
  if (!p.whv.enabled && !p.it.enabled) throw new Error('至少選擇一條求職路線')
  return p
}
async function submit(event) {
  try {
    const p = payload()
    if (event.submitter?.value !== 'preview') return emit('save', p)
    checking.value = true
    const fits = await api.preview(p)
    changes.value = props.jobs
      .filter((j) => fits[j.key] && j.fit?.priority !== fits[j.key].priority)
      .map((j) => j.job.title + ' → ' + priorities[fits[j.key].priority])
  } catch (error) {
    emit('error', error)
  } finally {
    checking.value = false
  }
}
</script>
<template>
  <form @submit.prevent="submit">
    <fieldset :disabled="checking || busy">
      <section>
        <details v-if="!preferences.version">
          <summary>從檔案帶入個人條件</summary>
          <label
            >選擇條件草稿 JSON<input
              type="file"
              accept=".json,application/json"
              @change="loadDraft"
          /></label>
          <p v-if="loaded" role="status">
            已載入草稿。請確認兩條路線的經驗與偏好，儲存後才會生效。
          </p>
        </details>
        <h3>這次找工作，最重視什麼？</h3>
        <div class="choices">
          <button
            v-for="(label, key) in goals"
            :key="key"
            type="button"
            :aria-pressed="draft.goal === key"
            @click="draft.goal = key"
          >
            {{ label }}
          </button>
        </div>
        <div class="line">
          <label v-for="(label, key) in routes" :key="key" class="check"
            ><input v-model="draft[key].enabled" type="checkbox" />{{ label }}</label
          >
        </div>
      </section>
      <section>
        <h3>生活與工作權</h3>
        <div class="line">
          <label
            >目前城市<input v-model.trim="draft.currentCity" placeholder="Griffith" maxlength="80"
          /></label>
          <label
            >簽證類別<input v-model.trim="draft.visa" placeholder="例如 417" maxlength="30"
          /></label>
        </div>
        <label
          >目標城市或州（英文，逗號分隔）<textarea v-model="regions" rows="2" maxlength="1200" />
        </label>
        <label
          >地區限制<select v-model="draft.regionMode">
            <option v-for="(v, k) in modes" :key="k" :value="k">{{ v }}</option>
          </select></label
        >
        <div class="line">
          <label>最早到職<input v-model="draft.available" type="date" /></label>
          <label>可搬遷日<input v-model="draft.relocate" type="date" /></label>
        </div>
        <div class="line">
          <label
            >每週房租上限 AUD<input
              v-model="amounts.rent"
              type="number"
              inputmode="decimal"
              min="0.01"
              step="0.01"
              placeholder="不限"
          /></label>
          <label
            >房租限制<select v-model="draft.rentMode">
              <option v-for="(v, k) in modes" :key="k" :value="k">{{ v }}</option>
            </select></label
          >
        </div>
        <label
          >交通與住宿<input
            v-model.trim="draft.transport"
            placeholder="有車、通勤上限或需要住宿"
            maxlength="1200"
        /></label>
        <label
          >英文溝通能力<input
            v-model.trim="draft.english"
            placeholder="例如可以用英文電話排班"
            maxlength="1200"
        /></label>
      </section>
      <section>
        <h3>分別設定兩條路線</h3>
        <div class="choices">
          <button
            v-for="(label, key) in routes"
            :key="key"
            type="button"
            :aria-pressed="route === key"
            @click="route = key"
          >
            {{ label }}
          </button>
        </div>
        <p v-if="!track.enabled">此路線已暫停，仍可編輯條件。</p>
        <label>想找的工作<textarea v-model.trim="track.roles" rows="3" maxlength="1200" /></label>
        <label
          >實際經驗、技能及證照<textarea
            v-model.trim="track.skills"
            rows="3"
            maxlength="1200"
            :placeholder="
              route === 'it' ? '做過哪些系統？用過哪些技術？' : '做過哪些產線、機台、倉儲工作？'
            "
          />
        </label>
        <label
          >最低薪資 AUD（不含 super）<input
            v-model="amounts[route]"
            type="number"
            inputmode="decimal"
            min="0.01"
            step="0.01"
            placeholder="不限"
        /></label>
        <div class="line">
          <label
            >計薪單位<select v-model="track.period">
              <option v-for="(v, k) in periods" :key="k" :value="k">每{{ v }}</option>
            </select></label
          >
          <label
            >薪資限制<select v-model="track.payMode">
              <option v-for="(v, k) in modes" :key="k" :value="k">{{ v }}</option>
            </select></label
          >
        </div>
        <div class="line">
          <label
            >最低週工時<input
              v-model.number="track.hours"
              type="number"
              min="1"
              max="168"
              placeholder="不限"
          /></label>
          <label
            >工時限制<select v-model="track.hoursMode">
              <option v-for="(v, k) in modes" :key="k" :value="k">{{ v }}</option>
            </select></label
          >
        </div>
        <label
          >可接受班別<input
            v-model.trim="track.shifts"
            maxlength="1200"
            placeholder="例如只接受日班"
        /></label>
        <label
          >合約類型與期間<input
            v-model.trim="track.contract"
            maxlength="1200"
            placeholder="例如 3–6 個月短約"
        /></label>
      </section>
      <section>
        <h3>其他條件</h3>
        <label
          >排除職稱或雇主（逗號分隔）<input
            v-model.trim="draft.exclude"
            maxlength="1200"
            placeholder="符合任一關鍵字就排除"
        /></label>
        <label
          >給 AI 的補充<textarea
            v-model.trim="draft.notes"
            rows="3"
            maxlength="1200"
            placeholder="請勿填入聯絡方式、證件或帳務資料"
          />
        </label>
        <p>
          必要條件明確不符才排除，未知先待核實。日期與文字偏好會收進搜尋摘要，請自行確認雇主要求。
        </p>
        <div v-if="changes" role="status">
          <strong>{{ changes.length }} 筆職缺的推薦等級會改變</strong>
          <p v-for="(line, i) in changes" :key="i">{{ line }}</p>
        </div>
        <div class="line">
          <button type="submit" value="preview">{{ checking ? '比對中…' : '預覽影響' }}</button>
          <button type="submit" value="save" class="primary">儲存並重排</button>
        </div>
      </section>
    </fieldset>
  </form>
</template>
