import { Entry, component, each } from '../lib/component.js'
import { computed, ref, watch } from '../lib/state.js'
import { manualBatch, parseBatch, searchBrief, routes } from '../domain/jobHunter.js'
import { jobHunterRepository as api } from '../repositories/jobHunterRepository.js'

export const JobExchange = component(
  (props, { emit }) => {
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

    return () => (
      <>
        <section>
          <h3>匯入搜尋結果</h3>
          <p>從 ChatGPT 每日回覆或 Page 複製 JSON v1。若沒有完整快照，可用職缺原文補登線索。</p>
          <fieldset disabled={props.busy || inspecting.value}>
            <div className="choices">
              <button
                aria-pressed={!single.value}
                onClick={() => {
                  single.value = false
                }}
              >
                每日 JSON
              </button>
              <button
                aria-pressed={single.value}
                onClick={() => {
                  single.value = true
                }}
              >
                補登一筆
              </button>
            </div>
            {single.value ? (
              <>
                <label>
                  路線
                  <select
                    value={entry.value.track ?? ''}
                    onChange={(event) => {
                      entry.value.track = event.target.value
                    }}
                  >
                    {each(routes, (v, k) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  英文職稱
                  <Entry
                    value={entry.value.title}
                    read={(text) => text.trim()}
                    onValue={(value) => {
                      entry.value.title = value
                    }}
                    maxLength={160}
                  />
                </label>
                <label>
                  雇主
                  <Entry
                    value={entry.value.employer}
                    read={(text) => text.trim()}
                    onValue={(value) => {
                      entry.value.employer = value
                    }}
                    maxLength={160}
                  />
                </label>
                <label>
                  獨立職缺網址
                  <Entry
                    value={entry.value.url}
                    read={(text) => text.trim()}
                    onValue={(value) => {
                      entry.value.url = value
                    }}
                    placeholder="https://"
                    type="url"
                    maxLength={2048}
                  />
                </label>
                <label>
                  職缺原文
                  <Entry
                    as="textarea"
                    value={entry.value.description}
                    read={(text) => text.trim()}
                    onValue={(value) => {
                      entry.value.description = value
                    }}
                    rows={6}
                    maxLength={12000}
                  />
                </label>
              </>
            ) : (
              <>
                <label>
                  選擇 JSON 檔案
                  <input type="file" accept=".json,application/json" onChange={upload} />
                </label>
                <label>
                  或貼上批次
                  <textarea
                    value={text.value ?? ''}
                    onChange={(event) => {
                      text.value = event.target.value
                    }}
                    rows={6}
                    maxLength={500000}
                    placeholder="包含 run_id、searched_at、source_runs、jobs…"
                  />
                </label>
              </>
            )}
            <button onClick={inspect}>預覽匯入</button>
            {Boolean(preview.value) && (
              <div role="status" className="notice">
                {preview.value.replay ? (
                  <strong>此批次已匯入，不會重複寫入。</strong>
                ) : (
                  <>
                    <b>{preview.value.summary.runId}</b>
                    <p>
                      新增 {preview.value.summary.added} · 更新 {preview.value.summary.updated} ·
                      未變 {preview.value.summary.unchanged}
                    </p>
                    {Boolean(preview.value.summary.partial) && (
                      <p>僅有部分來源完成。沒有收到的職缺會保留上次資料。</p>
                    )}
                    {Boolean(preview.value.summary.ignored) && (
                      <p>保留人工進度，略過 {preview.value.summary.ignored} 筆申請或事件。</p>
                    )}
                    <ol>
                      {each(preview.value.batch.jobs, (job) => (
                        <li key={job.job_id}>
                          {job.title} · {job.employer || '雇主未公開'}
                        </li>
                      ))}
                    </ol>
                    <button onClick={() => emit('import', preview.value.batch)} className="primary">
                      確認匯入
                    </button>
                  </>
                )}
              </div>
            )}
          </fieldset>
        </section>
        <section>
          <h3>更新 ChatGPT 搜尋條件</h3>
          <p>App 使用手動交換。請檢查摘要後，貼到原本的求職工作流並確認排程採用新版條件。</p>
          {brief.value ? (
            <>
              <textarea aria-label="搜尋摘要" readOnly value={brief.value} rows={7} />
              <button onClick={copy}>
                {copied.value ? '已複製，請貼到 ChatGPT' : '複製搜尋摘要'}
              </button>
            </>
          ) : (
            <p>儲存我的條件後就能產生摘要。</p>
          )}
          <a href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">
            開啟 ChatGPT ↗
          </a>
        </section>
        <section>
          <h3>最近 30 次匯入</h3>
          {!props.history.length && <p>尚未收到批次</p>}
          {each(props.history, (run) => (
            <details key={run.runId}>
              <summary>
                {run.searchedAt.slice(0, 10)} · {run.partial ? '部分完成' : '已完成'} · 新增{' '}
                {run.added} 筆
              </summary>
              <p>
                {run.runId} · 更新 {run.updated} · 未變 {run.unchanged}
              </p>
              {each(run.sources, (source, i) => (
                <p key={i}>
                  {source.platform} · {source.status} {source.error}
                </p>
              ))}
            </details>
          ))}
        </section>
      </>
    )
  },
  { name: 'JobExchange', props: ['preferences', 'history', 'busy'] },
)
