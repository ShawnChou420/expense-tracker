import { Entry, component, each, prevent, toNumber } from '../lib/component.js'
import { computed, ref, watch } from '../lib/state.js'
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

export const JobPreferences = component(
  (props, { emit }) => {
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
        if (
          kind !== 'whv-profile-v1' ||
          !Array.isArray(profile.regions) ||
          !profile.whv ||
          !profile.it
        )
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

    return () => (
      <form onSubmit={prevent(submit)}>
        <fieldset disabled={checking.value || props.busy}>
          <section>
            {!props.preferences.version && (
              <details>
                <summary>從檔案帶入個人條件</summary>
                <label>
                  選擇條件草稿 JSON
                  <input type="file" accept=".json,application/json" onChange={loadDraft} />
                </label>
                {Boolean(loaded.value) && (
                  <p role="status">已載入草稿。請確認兩條路線的經驗與偏好，儲存後才會生效。</p>
                )}
              </details>
            )}
            <h3>這次找工作，最重視什麼？</h3>
            <div className="choices">
              {each(goals, (label, key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={draft.value.goal === key}
                  onClick={() => {
                    draft.value.goal = key
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="line">
              {each(routes, (label, key) => (
                <label key={key} className="check">
                  <input
                    checked={Boolean(draft.value[key].enabled)}
                    onChange={(event) => {
                      draft.value[key].enabled = event.target.checked
                    }}
                    type="checkbox"
                  />
                  {label}
                </label>
              ))}
            </div>
          </section>
          <section>
            <h3>生活與工作權</h3>
            <div className="line">
              <label>
                目前城市
                <Entry
                  value={draft.value.currentCity}
                  read={(text) => text.trim()}
                  onValue={(value) => {
                    draft.value.currentCity = value
                  }}
                  placeholder="Griffith"
                  maxLength={80}
                />
              </label>
              <label>
                簽證類別
                <Entry
                  value={draft.value.visa}
                  read={(text) => text.trim()}
                  onValue={(value) => {
                    draft.value.visa = value
                  }}
                  placeholder="例如 417"
                  maxLength={30}
                />
              </label>
            </div>
            <label>
              目標城市或州（英文，逗號分隔）
              <textarea
                value={regions.value ?? ''}
                onChange={(event) => {
                  regions.value = event.target.value
                }}
                rows={2}
                maxLength={1200}
              />
            </label>
            <label>
              地區限制
              <select
                value={draft.value.regionMode ?? ''}
                onChange={(event) => {
                  draft.value.regionMode = event.target.value
                }}
              >
                {each(modes, (v, k) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <div className="line">
              <label>
                最早到職
                <input
                  value={draft.value.available ?? ''}
                  onChange={(event) => {
                    draft.value.available = event.target.value
                  }}
                  type="date"
                />
              </label>
              <label>
                可搬遷日
                <input
                  value={draft.value.relocate ?? ''}
                  onChange={(event) => {
                    draft.value.relocate = event.target.value
                  }}
                  type="date"
                />
              </label>
            </div>
            <div className="line">
              <label>
                每週房租上限 AUD
                <Entry
                  value={amounts.value.rent}
                  read={toNumber}
                  onValue={(value) => {
                    amounts.value.rent = value
                  }}
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  step="0.01"
                  placeholder="不限"
                />
              </label>
              <label>
                房租限制
                <select
                  value={draft.value.rentMode ?? ''}
                  onChange={(event) => {
                    draft.value.rentMode = event.target.value
                  }}
                >
                  {each(modes, (v, k) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              交通與住宿
              <Entry
                value={draft.value.transport}
                read={(text) => text.trim()}
                onValue={(value) => {
                  draft.value.transport = value
                }}
                placeholder="有車、通勤上限或需要住宿"
                maxLength={1200}
              />
            </label>
            <label>
              英文溝通能力
              <Entry
                value={draft.value.english}
                read={(text) => text.trim()}
                onValue={(value) => {
                  draft.value.english = value
                }}
                placeholder="例如可以用英文電話排班"
                maxLength={1200}
              />
            </label>
          </section>
          <section>
            <h3>分別設定兩條路線</h3>
            <div className="choices">
              {each(routes, (label, key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={route.value === key}
                  onClick={() => {
                    route.value = key
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            {!track.value.enabled && <p>此路線已暫停，仍可編輯條件。</p>}
            <label>
              想找的工作
              <Entry
                as="textarea"
                value={track.value.roles}
                read={(text) => text.trim()}
                onValue={(value) => {
                  track.value.roles = value
                }}
                rows={3}
                maxLength={1200}
              />
            </label>
            <label>
              實際經驗、技能及證照
              <Entry
                as="textarea"
                value={track.value.skills}
                read={(text) => text.trim()}
                onValue={(value) => {
                  track.value.skills = value
                }}
                rows={3}
                maxLength={1200}
                placeholder={
                  route.value === 'it'
                    ? '做過哪些系統？用過哪些技術？'
                    : '做過哪些產線、機台、倉儲工作？'
                }
              />
            </label>
            <label>
              最低薪資 AUD（不含 super）
              <Entry
                value={amounts.value[route.value]}
                read={toNumber}
                onValue={(value) => {
                  amounts.value[route.value] = value
                }}
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                placeholder="不限"
              />
            </label>
            <div className="line">
              <label>
                計薪單位
                <select
                  value={track.value.period ?? ''}
                  onChange={(event) => {
                    track.value.period = event.target.value
                  }}
                >
                  {each(periods, (v, k) => (
                    <option key={k} value={k}>
                      每{v}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                薪資限制
                <select
                  value={track.value.payMode ?? ''}
                  onChange={(event) => {
                    track.value.payMode = event.target.value
                  }}
                >
                  {each(modes, (v, k) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="line">
              <label>
                最低週工時
                <Entry
                  value={track.value.hours}
                  read={toNumber}
                  onValue={(value) => {
                    track.value.hours = value
                  }}
                  type="number"
                  min="1"
                  max="168"
                  placeholder="不限"
                />
              </label>
              <label>
                工時限制
                <select
                  value={track.value.hoursMode ?? ''}
                  onChange={(event) => {
                    track.value.hoursMode = event.target.value
                  }}
                >
                  {each(modes, (v, k) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              可接受班別
              <Entry
                value={track.value.shifts}
                read={(text) => text.trim()}
                onValue={(value) => {
                  track.value.shifts = value
                }}
                maxLength={1200}
                placeholder="例如只接受日班"
              />
            </label>
            <label>
              合約類型與期間
              <Entry
                value={track.value.contract}
                read={(text) => text.trim()}
                onValue={(value) => {
                  track.value.contract = value
                }}
                maxLength={1200}
                placeholder="例如 3–6 個月短約"
              />
            </label>
          </section>
          <section>
            <h3>其他條件</h3>
            <label>
              排除職稱或雇主（逗號分隔）
              <Entry
                value={draft.value.exclude}
                read={(text) => text.trim()}
                onValue={(value) => {
                  draft.value.exclude = value
                }}
                maxLength={1200}
                placeholder="符合任一關鍵字就排除"
              />
            </label>
            <label>
              給 AI 的補充
              <Entry
                as="textarea"
                value={draft.value.notes}
                read={(text) => text.trim()}
                onValue={(value) => {
                  draft.value.notes = value
                }}
                rows={3}
                maxLength={1200}
                placeholder="請勿填入聯絡方式、證件或帳務資料"
              />
            </label>
            <p>
              必要條件明確不符才排除，未知先待核實。日期與文字偏好會收進搜尋摘要，請自行確認雇主要求。
            </p>
            {Boolean(changes.value) && (
              <div role="status">
                <strong>{changes.value.length} 筆職缺的推薦等級會改變</strong>
                {each(changes.value, (line, i) => (
                  <p key={i}>{line}</p>
                ))}
              </div>
            )}
            <div className="line">
              <button type="submit" value="preview">
                {checking.value ? '比對中…' : '預覽影響'}
              </button>
              <button type="submit" value="save" className="primary">
                儲存並重排
              </button>
            </div>
          </section>
        </fieldset>
      </form>
    )
  },
  { name: 'JobPreferences', props: ['preferences', 'jobs', 'busy'] },
)
