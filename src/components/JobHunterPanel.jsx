import { bind, component, cx, each, onMounted, shown } from '../lib/component.js'
import { computed, nextTick, ref } from '../lib/state.js'
import { showConfirmDialog, showToast } from '../ui/index.js'
import { jobHunterRepository as api } from '../repositories/jobHunterRepository.js'
import { priorities, routes, salaryLabel, sortedJobs } from '../domain/jobHunter.js'
import { JobPreferences } from './JobPreferences.jsx'
import { JobExchange } from './JobExchange.jsx'
import './JobHunterPanel.css'

export const JobHunterPanel = component(
  () => {
    const panel = ref(null)
    function revealPanel() {
      nextTick(() => panel.value?.scrollIntoView({ block: 'start' }))
    }
    const data = ref(null)
    const busy = ref(false)
    const error = ref('')
    const denied = ref(false)
    const tab = ref('jobs')
    const track = ref('')
    const status = ref('')
    const query = ref('')
    const tabs = { jobs: '職缺清單', profile: '我的條件', exchange: '資料交換' }
    const weights = {
      visa: '工作權',
      skills: '技能',
      pay: '薪資工時',
      location: '地點',
      career: '職涯',
    }
    const latest = computed(() => data.value?.history[0])
    const filtered = computed(() =>
      sortedJobs(
        (data.value?.jobs ?? []).filter(
          ({ job, fit }) =>
            (!track.value || track.value === job.track) &&
            (status.value ? fit?.priority === status.value : fit?.priority !== 'excluded') &&
            [job.title, job.employer, job.location?.city, job.location?.state]
              .join(' ')
              .toLowerCase()
              .includes(query.value.trim().toLowerCase()),
        ),
        data.value?.preferences.profile?.goal,
      ),
    )
    const day = (value) =>
      value
        ? new Date(value).toLocaleDateString('zh-TW', { timeZone: 'Australia/Melbourne' })
        : '未知'
    function switchTab(key) {
      tab.value = key
      error.value = ''
    }
    function fail(err) {
      error.value = err.message || '操作失敗'
      if (err.status === 403 || err.status === 401) {
        data.value = null
        denied.value = true
      }
      showToast(error.value)
    }
    async function run(action) {
      if (busy.value) return
      busy.value = true
      error.value = ''
      try {
        await action()
      } catch (err) {
        fail(err)
      } finally {
        busy.value = false
      }
    }
    async function load() {
      data.value = await api.load()
      if (!data.value.preferences.profile) tab.value = 'profile'
    }
    function save(profile) {
      run(async () => {
        await api.save(data.value.preferences.version, profile)
        await load()
        tab.value = data.value.jobs.length ? 'jobs' : 'exchange'
        revealPanel()
        showToast('已儲存，ChatGPT 搜尋條件需手動同步')
      })
    }
    function ingest(batch) {
      run(async () => {
        const { summary } = await api.ingest(batch)
        await load()
        if (data.value.preferences.profile) tab.value = 'jobs'
        revealPanel()
        showToast('已匯入，新增 ' + summary.added + ' 筆')
      })
    }
    function analysisHint(row) {
      if (!data.value.aiEnabled) return '後端尚未啟用 Spring AI，目前只使用條件比對。'
      if (!data.value.preferences.profile?.[row.job.track]?.skills?.trim())
        return '請先在「我的條件」填寫並儲存這條路線的實際經驗與技能。'
      const description = row.job.description?.trim?.() || row.job.fit?.reasons?.join('\n') || ''
      return description.length < 20 ? '資料不足，請補登至少 20 字的職缺描述。' : ''
    }
    async function analyze(row) {
      try {
        await showConfirmDialog({
          title: '分析這份職缺？',
          message:
            '會將職稱、描述或比對理由，以及你的技能、英文、工作偏好、交通與補充文字送至 OpenAI API。可能產生費用，請先移除個資。',
          confirmButtonText: '開始分析',
          cancelButtonText: '取消',
        })
      } catch {
        return
      }
      run(async () => {
        await api.analyze(row.id)
        await load()
      })
    }
    onMounted(() => run(load))

    return () => (
      <div ref={bind(panel)} aria-busy={busy.value} className="hunter">
        <header>
          <div>
            <small>WHV JOB HUNTER</small>
            <h2>澳洲求職助手</h2>
          </div>
          {Boolean(data.value) && (
            <span>{data.value.aiEnabled ? 'Spring AI 可用' : 'Spring AI 未啟用'}</span>
          )}
        </header>
        <nav aria-label="求職助手">
          {each(tabs, (label, key) => (
            <button key={key} aria-pressed={tab.value === key} onClick={() => switchTab(key)}>
              {label}
            </button>
          ))}
        </nav>
        {Boolean(busy.value) && <p role="status">處理中…</p>}
        {Boolean(error.value) && <p role="alert">{error.value}</p>}
        {Boolean(!data.value && !busy.value && !denied.value) && (
          <button onClick={() => run(load)}>重新載入</button>
        )}
        {Boolean(data.value) && (
          <>
            {!data.value.aiEnabled && (
              <details className="notice">
                <summary>如何啟用 Spring AI？</summary>
                <p>
                  請在後端設定
                  JOB_HUNTER_OPENAI_KEY，確認每日上限大於零，再重啟後端並重新載入。請勿把金鑰填在求職條件裡。
                </p>
                <p>儲存技能並匯入職缺後，前往「職缺清單」選擇「用 Spring AI 比對技能」。</p>
              </details>
            )}
            <div style={shown(tab.value === 'profile')}>
              <JobPreferences
                key={data.value.preferences.version}
                preferences={data.value.preferences}
                jobs={data.value.jobs}
                busy={busy.value}
                onSave={save}
                onError={fail}
              />
            </div>
            <div style={shown(tab.value === 'exchange')}>
              <JobExchange
                key={data.value.history.map((r) => r.runId).join('|')}
                preferences={data.value.preferences}
                history={data.value.history}
                busy={busy.value}
                onImport={ingest}
                onError={fail}
              />
            </div>
            <div style={shown(tab.value === 'jobs')}>
              <button
                onClick={() => {
                  tab.value = 'exchange'
                }}
                className="summary"
              >
                {latest.value ? (
                  <span>
                    {day(latest.value.searchedAt)} ·{' '}
                    {latest.value.partial
                      ? '部分來源未完成'
                      : latest.value.added
                        ? '新增 ' + latest.value.added + ' 筆'
                        : '本批無新增'}
                  </span>
                ) : (
                  <span>尚未匯入職缺</span>
                )}
                <b>手動交換 ›</b>
              </button>
              {!data.value.jobs.length ? (
                <section>
                  <h3>{latest.value?.partial ? '這批資料不完整' : '先匯入搜尋結果'}</h3>
                  <p>
                    從 ChatGPT 複製每日 JSON，或貼上一份職缺原文。儲存條件後可依照你的偏好比對。
                  </p>
                  <button
                    onClick={() => {
                      tab.value = 'exchange'
                    }}
                    className="primary"
                  >
                    前往資料交換
                  </button>
                </section>
              ) : (
                <>
                  <section>
                    <div className="line">
                      <select
                        value={track.value ?? ''}
                        onChange={(event) => {
                          track.value = event.target.value
                        }}
                        aria-label="路線"
                      >
                        <option value="">全部路線</option>
                        {each(routes, (label, key) => (
                          <option key={key} value={key}>
                            {label}
                          </option>
                        ))}
                      </select>
                      <select
                        value={status.value ?? ''}
                        onChange={(event) => {
                          status.value = event.target.value
                        }}
                        aria-label="推薦等級"
                      >
                        <option value="">未排除</option>
                        {each(priorities, (label, key) => (
                          <option key={key} value={key}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <input
                      value={query.value ?? ''}
                      onChange={(event) => {
                        query.value = event.target.value
                      }}
                      type="search"
                      aria-label="搜尋職缺"
                      placeholder="搜尋職稱、公司、地區"
                    />
                    <p>
                      顯示 {filtered.value.length} / {data.value.jobs.length} 筆 ·{' '}
                      {data.value.preferences.version
                        ? '條件 v' + data.value.preferences.version
                        : '請先儲存條件'}
                    </p>
                  </section>
                  {each(filtered.value, (row) => (
                    <section key={row.key}>
                      <div className="meta">
                        <small>
                          {routes[row.job.track]} · {day(row.searched)}
                        </small>
                        {Boolean(row.fit) && (
                          <strong className={cx(row.fit.priority)}>
                            {priorities[row.fit.priority]}
                          </strong>
                        )}
                      </div>
                      <h3>{row.job.title}</h3>
                      <p>
                        {[
                          row.job.employer,
                          row.job.location?.city,
                          row.job.location?.state,
                          row.job.employment_type,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      <b>
                        {salaryLabel(row.job.salary)}{' '}
                        {row.job.hours_per_week
                          ? ' · 每週 ' + row.job.hours_per_week + ' 小時'
                          : ''}
                      </b>
                      {Boolean(row.fit) && (
                        <>
                          <p>
                            {row.fit.score == null ? '尚無評分' : '暫定 ' + row.fit.score + ' 分'} ·
                            證據覆蓋 {row.fit.coverage}%
                          </p>
                          {Boolean(row.fit.reasons.length) && <p>{row.fit.reasons.join('、')}</p>}
                        </>
                      )}
                      {!row.review && (
                        <>
                          <button
                            disabled={busy.value || !!analysisHint(row)}
                            onClick={() => analyze(row)}
                          >
                            用 Spring AI 比對技能
                          </button>
                          {Boolean(data.value.aiEnabled && analysisHint(row)) && (
                            <p>{analysisHint(row)}</p>
                          )}
                        </>
                      )}
                      <details open={!!row.review}>
                        <summary>查看依據與申請建議</summary>
                        {Boolean(row.fit) && (
                          <p>
                            來源分項{row.review?.skills != null ? '，技能由 AI 重評' : ''} ·{' '}
                            {Object.entries(row.fit.components)
                              .map(([k, v]) => weights[k] + ' ' + v)
                              .join(' / ') || '未知'}
                          </p>
                        )}
                        <p>工作權原文 · {row.job.visa?.requirement_text || '尚未核實'}</p>
                        {Boolean(row.job.visa?.evidence_url) && (
                          <a
                            href={row.job.visa.evidence_url}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            查閱工作權依據 ↗
                          </a>
                        )}
                        {row.job.fit?.score != null && (
                          <p>原報告評分 {row.job.fit.score} 分，僅供對照</p>
                        )}
                        {Boolean(row.job.description) && <p>{row.job.description}</p>}
                        {each(row.job.fit?.reasons, (r, i) => (
                          <p key={i}>{r}</p>
                        ))}
                        {Boolean(row.job.recommendation?.next_action) && (
                          <p>{row.job.recommendation.next_action}</p>
                        )}
                        {Boolean(row.review) && (
                          <div className="notice">
                            <strong>AI 技能比對</strong>
                            <p>{row.review.match}</p>
                            <p>待加強 · {row.review.gap}</p>
                            <p>履歷建議 · {row.review.cv}</p>
                            <p>可詢問雇主 · {row.review.question}</p>
                            <p>依據 · {row.review.evidence}</p>
                          </div>
                        )}
                      </details>
                      {each(row.job.sources, (source) => (
                        <a
                          key={source.url}
                          href={source.url}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {source.platform} ↗ · 刊登 {day(source.posted_at)} · 查證{' '}
                          {day(source.checked_at)}
                        </a>
                      ))}
                    </section>
                  ))}
                </>
              )}
            </div>
          </>
        )}
      </div>
    )
  },
  { name: 'JobHunterPanel' },
)
