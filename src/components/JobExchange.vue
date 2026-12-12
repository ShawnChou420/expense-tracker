<script setup>
import { computed, ref, watch } from 'vue'
import { manualBatch, parseBatch, searchBrief, routes } from '../domain/jobHunter.js'
import { jobHunterRepository as api } from '../repositories/jobHunterRepository.js'
const props = defineProps(['preferences', 'history', 'busy'])
const emit = defineEmits(['error', 'import'])
const text = ref('')
const single = ref(false)
const entry = ref({ title: '', employer: '', url: '', track: 'whv', description: '' })
const preview = ref(null)
const inspecting = ref(false)
const copied = ref(false)
const brief = computed(() =>
  props.preferences.profile
    ? searchBrief(props.preferences.profile, props.preferences.version)
    : '',
)
watch(
  [text, entry, single],
  () => {
    preview.value = null
  },
  { deep: true },
)
watch(brief, () => {
  copied.value = false
})
async function inspect() {
  try {
    inspecting.value = true
    preview.value = null
    const batch = single.value ? manualBatch(entry.value) : parseBatch(text.value)
    const result = await api.inspect(batch)
    preview.value = { ...result, batch }
  } catch (err) {
    emit('error', err)
  } finally {
    inspecting.value = false
  }
}
async function upload(event) {
  const file = event.target.files?.[0]
  if (!file) return
  event.target.value = ''
  try {
    if (file.size > 1500000) throw new Error('檔案過大，請拆成小批次')
    text.value = await file.text()
  } catch (err) {
    emit('error', err)
  }
}
async function copy() {
  try {
    await navigator.clipboard.writeText(brief.value)
    copied.value = true
  } catch {
    emit('error', new Error('請選取下方摘要，手動複製'))
  }
}
</script>
<template>
  <section>
    <h3>匯入搜尋結果</h3>
    <p>從 ChatGPT 每日回覆或 Page 複製 JSON v1。若沒有完整快照，可用職缺原文補登線索。</p>
    <fieldset :disabled="busy || inspecting">
      <div class="choices">
        <button :aria-pressed="!single" @click="single = false">每日 JSON</button>
        <button :aria-pressed="single" @click="single = true">補登一筆</button>
      </div>
      <template v-if="single">
        <label
          >路線<select v-model="entry.track">
            <option v-for="(v, k) in routes" :key="k" :value="k">{{ v }}</option>
          </select></label
        >
        <label>英文職稱<input v-model.trim="entry.title" maxlength="160" /></label>
        <label>雇主<input v-model.trim="entry.employer" maxlength="160" /></label>
        <label
          >獨立職缺網址<input
            v-model.trim="entry.url"
            placeholder="https://"
            type="url"
            maxlength="2048"
        /></label>
        <label
          >職缺原文<textarea v-model.trim="entry.description" rows="6" maxlength="12000" />
        </label>
      </template>
      <template v-else>
        <label
          >選擇 JSON 檔案<input type="file" accept=".json,application/json" @change="upload"
        /></label>
        <label
          >或貼上批次<textarea
            v-model="text"
            rows="6"
            maxlength="500000"
            placeholder="包含 run_id、searched_at、source_runs、jobs…"
          />
        </label>
      </template>
      <button @click="inspect">預覽匯入</button>
      <div v-if="preview" class="notice" role="status">
        <strong v-if="preview.replay">此批次已匯入，不會重複寫入。</strong>
        <template v-else>
          <b>{{ preview.summary.runId }}</b>
          <p>
            新增 {{ preview.summary.added }} · 更新 {{ preview.summary.updated }} · 未變
            {{ preview.summary.unchanged }}
          </p>
          <p v-if="preview.summary.partial">僅有部分來源完成。沒有收到的職缺會保留上次資料。</p>
          <p v-if="preview.summary.ignored">
            保留人工進度，略過 {{ preview.summary.ignored }} 筆申請或事件。
          </p>
          <ol>
            <li v-for="job in preview.batch.jobs" :key="job.job_id">
              {{ job.title }} · {{ job.employer || '雇主未公開' }}
            </li>
          </ol>
          <button class="primary" @click="emit('import', preview.batch)">確認匯入</button>
        </template>
      </div>
    </fieldset>
  </section>
  <section>
    <h3>更新 ChatGPT 搜尋條件</h3>
    <p>App 使用手動交換。請檢查摘要後，貼到原本的求職工作流並確認排程採用新版條件。</p>
    <template v-if="brief">
      <textarea aria-label="搜尋摘要" readonly :value="brief" rows="7" />
      <button @click="copy">{{ copied ? '已複製，請貼到 ChatGPT' : '複製搜尋摘要' }}</button>
    </template>
    <p v-else>儲存我的條件後就能產生摘要。</p>
    <a href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">開啟 ChatGPT ↗</a>
  </section>
  <section>
    <h3>最近 30 次匯入</h3>
    <p v-if="!history.length">尚未收到批次</p>
    <details v-for="run in history" :key="run.runId">
      <summary>
        {{ run.searchedAt.slice(0, 10) }} · {{ run.partial ? '部分完成' : '已完成' }} · 新增
        {{ run.added }} 筆
      </summary>
      <p>{{ run.runId }} · 更新 {{ run.updated }} · 未變 {{ run.unchanged }}</p>
      <p v-for="(source, i) in run.sources" :key="i">
        {{ source.platform }} · {{ source.status }} {{ source.error }}
      </p>
    </details>
  </section>
</template>
