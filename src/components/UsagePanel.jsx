import { component, cx, each, onMounted } from '../lib/component.js'
import { computed, ref } from '../lib/state.js'
import { showToast } from '../ui/index.js'
import { adminRepository } from '../repositories/adminRepository.js'
import { USAGE_LABELS, usageFunnel } from '../domain/usageEvents.js'
import './UsagePanel.scoped.css'

const GROUPS = [
  ['page', '看了哪些頁面'],
  ['tool', '用了哪些功能'],
]

/** 管理後台：各功能使用次數。只有次數，沒有會員編號或內容。 */
export const UsagePanel = component(
  () => {
    const days = ref(30)
    const data = ref(null)
    const failed = ref(false)
    const opens = computed(() =>
      (data.value?.daily ?? []).reduce(
        (sum, row) => ({ guest: sum.guest + row.guest, member: sum.member + row.member }),
        { guest: 0, member: 0 },
      ),
    )
    const groups = computed(() =>
      GROUPS.map(([event, title]) => {
        const rows = (data.value?.items ?? []).filter((row) => row.event === event)
        const top = Math.max(1, ...rows.map((row) => row.guest + row.member))
        return { event, title, rows: rows.map((row) => ({ ...row, top })) }
      }),
    )
    const platforms = computed(() => {
      const uses = (detail) => {
        const row = data.value?.items.find(
          (item) => item.event === 'open' && item.detail === detail,
        )
        return row ? row.guest + row.member : 0
      }
      return `網頁 ${uses('web')}・iPhone ${uses('ios')}・Android ${uses('android')}`
    })
    const funnel = computed(() => {
      const rows = usageFunnel(data.value?.items ?? [])
      const top = Math.max(1, ...rows.map((row) => row.uses))
      return rows.map((row) => ({ ...row, top }))
    })
    async function load(next = days.value) {
      days.value = next
      failed.value = false
      try {
        const result = await adminRepository.usage(next)
        if (days.value === next) data.value = result
      } catch (error) {
        failed.value = true
        showToast(error.message || '讀取失敗')
      }
    }
    onMounted(() => load())

    return () => (
      <section className="usage" aria-labelledby="usage-title">
        <div className="usage__head">
          <h2 id="usage-title">功能使用</h2>
          <div role="group" aria-label="期間">
            {each([7, 30, 90], (count) => (
              <button
                key={count}
                type="button"
                aria-pressed={days.value === count}
                className={cx('usage__range', { 'is-active': days.value === count })}
                onClick={() => load(count)}
              >
                {count} 天
              </button>
            ))}
          </div>
        </div>
        {failed.value ? (
          <button type="button" className="usage__retry" onClick={() => load()}>
            讀取失敗，再試一次
          </button>
        ) : !data.value ? (
          <p role="status">讀取中…</p>
        ) : (
          <>
            <p className="usage__opens">
              開啟 App：訪客 <strong>{opens.value.guest}</strong> 次、會員{' '}
              <strong>{opens.value.member}</strong> 次
              <span className="usage__count">{platforms.value}</span>
            </p>
            {each(groups.value, (group) => (
              <div key={group.event} className="usage__group">
                <h3>{group.title}</h3>
                {!group.rows.length && <p className="usage__empty">這段期間沒有紀錄</p>}
                {each(group.rows, (row) => (
                  <div key={row.detail} className="usage__row">
                    <span>{USAGE_LABELS[`${row.event}/${row.detail}`] ?? row.detail}</span>
                    <span className="usage__count">
                      訪客 {row.guest}・會員 {row.member}
                    </span>
                    <i aria-hidden="true" className="usage__bar">
                      <i
                        style={{ width: `${(row.guest / row.top) * 100}%` }}
                        className="is-guest"
                      />
                      <i
                        style={{ width: `${(row.member / row.top) * 100}%` }}
                        className="is-member"
                      />
                    </i>
                  </div>
                ))}
              </div>
            ))}
            <div className="usage__group">
              <h3>訪客到註冊</h3>
              {each(funnel.value, (row) => (
                <div key={row.detail} className="usage__row">
                  <span>{row.label}</span>
                  <span className="usage__count">{row.uses} 次</span>
                  <i aria-hidden="true" className="usage__bar">
                    <i style={{ width: `${(row.uses / row.top) * 100}%` }} className="is-guest" />
                  </i>
                </div>
              ))}
            </div>
            <p className="usage__note">
              只統計次數，看不出是哪一個人；次數約每小時更新。管理員自己的操作，以及要求不要追蹤的瀏覽器不計入。
            </p>
          </>
        )}
      </section>
    )
  },
  { name: 'UsagePanel' },
)
