import { component, cx, each, lazyComponent, onMounted, prevent } from '../lib/component.js'
import { computed, ref, watch } from '../lib/state.js'
import { Button, Field, Icon, Popup, Search, showToast } from '../ui/index.js'
import { UsagePanel } from './UsagePanel.jsx'
import { adminRepository } from '../repositories/adminRepository.js'
import { authEmail } from '../services/authSession.js'
import { SupermarketImportPanel } from './SupermarketImportPanel.jsx'
import './AdminPage.scoped.css'

const JobHunterPanel = lazyComponent(() =>
  import('./JobHunterPanel.jsx').then((module) => module.JobHunterPanel),
)
const AdminThemes = lazyComponent(() =>
  import('./life/v22/AdminThemes.jsx').then((module) => module.AdminThemes),
)

export const AdminPage = component(
  (props, { emit }) => {
    // 管理後台（只有 SUPER_ADMIN 看得到入口；每個 API 都由後端重新驗證權限）。
    // 只顯示非敏感資訊：事件摘要、錯誤代碼與 request id，不顯示密碼、token、薪資單內容或完整請求。

    const TABS = [
      { id: 'themes', label: '主題' },
      { id: 'overview', label: '總覽' },
      { id: 'users', label: '會員' },
      { id: 'logs', label: '紀錄' },
      { id: 'audit', label: '稽核' },
      { id: 'specials', label: '特價' },
      { id: 'jobs', label: '求職' },
    ]
    const tab = ref('overview')

    const EVENT_LABELS = {
      REGISTER_SUCCESS: '註冊成功',
      LOGIN_SUCCESS: '登入成功',
      LOGIN_FAILED: '登入失敗',
      LOGOUT: '登出',
      PAYSLIP_IMPORT_SUCCESS: '薪資單匯入成功',
      PAYSLIP_IMPORT_FAILED: '薪資單匯入失敗',
      WORK_SETUP_COMPLETED: '完成工作設定',
      SHIFT_CREATED: '新增班表',
      SHIFT_UPDATED: '修改班表',
      FILL_MONTH_COMPLETED: '填滿班表',
      EXPENSE_CREATED: '新增支出',
      EXPENSE_UPDATED: '修改支出',
      FINANCE_ENTRY_CREATED: '新增收支紀錄',
      FINANCE_ENTRY_UPDATED: '修改收支紀錄',
      VISA_TRACKING_ENABLED: '開始集簽追蹤',
      VISA_HISTORY_IMPORTED: '補登歷史班表',
      ACCOUNT_DELETED: '刪除帳號',
      API_ERROR: 'API 錯誤',
      DB_ERROR: '資料庫錯誤',
      DB_CONSTRAINT_VIOLATION: '資料限制衝突',
      ADMIN_ACCESS_DENIED: '無權限存取管理 API',
    }
    const CATEGORY_LABELS = {
      USER: '使用者操作',
      API_ERROR: 'API 錯誤',
      PAYSLIP: '薪資單',
      DATABASE: '資料庫',
      ADMIN_SECURITY: '管理安全',
    }
    const AUDIT_LABELS = {
      EDIT_PROFILE: '編輯基本資料',
      DISABLE_USER: '停用會員',
      ENABLE_USER: '恢復會員',
      GRANT_SUPER_ADMIN: '授予管理員',
      REVOKE_SUPER_ADMIN: '移除管理員',
      DELETE_USER: '刪除會員',
    }
    const eventLabel = (type) => EVENT_LABELS[type] || type
    const formatTime = (value) => {
      if (!value) return '—'
      const date = new Date(value)
      return Number.isNaN(date.getTime())
        ? value
        : date.toLocaleString('zh-TW', {
            month: 'numeric',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          })
    }
    const who = (email, seq) => (email ? `${email}（#${seq}）` : seq ? `#${seq}（已刪除）` : '—')

    async function guard(task) {
      try {
        return await task()
      } catch (error) {
        showToast(error.message || '讀取失敗')
        return null
      }
    }

    // ---------- 總覽 ----------
    const overview = ref(null)
    async function loadOverview() {
      overview.value = await guard(() => adminRepository.overview())
    }

    // ---------- 會員列表 ----------
    const userQuery = ref('')
    const userStatus = ref('')
    const users = ref({ items: [], total: 0, page: 0, size: 20 })
    const usersLoading = ref(false)
    async function loadUsers(page = 0) {
      usersLoading.value = true
      const result = await guard(() =>
        adminRepository.users({ q: userQuery.value.trim(), status: userStatus.value, page }),
      )
      usersLoading.value = false
      if (result)
        users.value =
          page === 0 ? result : { ...result, items: [...users.value.items, ...result.items] }
    }
    const hasMoreUsers = computed(() => users.value.items.length < users.value.total)

    // ---------- 會員詳細 ----------
    const detail = ref({
      show: false,
      tab: 'info',
      user: null,
      events: { items: [], total: 0, page: 0 },
      audit: { items: [] },
    })
    async function openUser(seq) {
      detail.value = {
        show: true,
        tab: 'info',
        user: null,
        events: { items: [], total: 0, page: 0 },
        audit: { items: [] },
      }
      const user = await guard(() => adminRepository.user(seq))
      if (!user) {
        detail.value.show = false
        return
      }
      detail.value.user = user
      await Promise.all([loadUserEvents(0), loadUserAudit()])
    }
    async function loadUserEvents(page) {
      const seq = detail.value.user?.seq
      if (!seq) return
      const result = await guard(() => adminRepository.userEvents(seq, page))
      if (result)
        detail.value.events =
          page === 0
            ? result
            : { ...result, items: [...detail.value.events.items, ...result.items] }
    }
    async function loadUserAudit() {
      const seq = detail.value.user?.seq
      if (!seq) return
      const result = await guard(() => adminRepository.audit({ targetSeq: seq }))
      if (result) detail.value.audit = result
    }
    const isSelf = computed(() => detail.value.user?.email === authEmail.value)

    // ---------- 管理操作（需要原因；敏感操作需要再次輸入密碼） ----------
    const action = ref({
      show: false,
      kind: '',
      title: '',
      description: '',
      reason: '',
      password: '',
      nickname: '',
      confirmEmail: '',
      busy: false,
      error: '',
    })
    const ACTIONS = {
      profile: {
        title: '編輯顯示名稱',
        description: '只修改顯示名稱，不會改到登入 Email。',
        password: false,
      },
      disable: {
        title: '停用會員',
        description: '停用後會立即登出，且無法再登入；資料會保留，可以恢復。',
        password: true,
      },
      enable: { title: '恢復會員', description: '恢復後會員可以重新登入。', password: true },
      grant: {
        title: '授予管理員',
        description: '這位會員將可以看到管理後台並管理所有會員。',
        password: true,
      },
      revoke: { title: '移除管理員', description: '最後一位管理員不能移除。', password: true },
      delete: {
        title: '刪除會員',
        description: '會永久刪除這位會員的所有私人資料，無法復原。稽核紀錄會保留。',
        password: true,
      },
    }
    function openAction(kind) {
      const config = ACTIONS[kind]
      action.value = {
        show: true,
        kind,
        title: config.title,
        description: config.description,
        reason: '',
        password: '',
        nickname: kind === 'profile' ? detail.value.user?.nickname || '' : '',
        confirmEmail: '',
        busy: false,
        error: '',
      }
    }
    const actionNeedsPassword = computed(() => ACTIONS[action.value.kind]?.password === true)
    async function submitAction() {
      const value = action.value
      const user = detail.value.user
      if (!user) return
      if (value.reason.trim().length < 5) {
        value.error = '請填寫原因（至少 5 個字）'
        return
      }
      if (actionNeedsPassword.value && !value.password) {
        value.error = '請輸入你的密碼確認'
        return
      }
      value.busy = true
      value.error = ''
      try {
        const reason = value.reason.trim()
        if (value.kind === 'profile')
          await adminRepository.updateProfile(user.seq, {
            nickname: value.nickname.trim() || null,
            reason,
          })
        else if (value.kind === 'disable' || value.kind === 'enable')
          await adminRepository.setActive(user.seq, value.kind === 'enable', {
            reason,
            password: value.password,
          })
        else if (value.kind === 'grant' || value.kind === 'revoke')
          await adminRepository.setRole(user.seq, {
            superAdmin: value.kind === 'grant',
            reason,
            password: value.password,
          })
        else if (value.kind === 'delete')
          await adminRepository.remove(user.seq, {
            reason,
            password: value.password,
            confirmEmail: value.confirmEmail,
          })
        action.value.show = false
        showToast(`${value.title}完成`)
        if (value.kind === 'delete') {
          detail.value.show = false
          users.value.items = users.value.items.filter((item) => item.seq !== user.seq)
          users.value.total = Math.max(0, users.value.total - 1)
        } else {
          await openUser(user.seq)
          detail.value.tab = 'info'
          loadUsers(0)
        }
      } catch (error) {
        value.error = error.message || '操作失敗'
      } finally {
        value.busy = false
      }
    }

    // ---------- 事件紀錄 ----------
    const logFilter = ref({ from: '', to: '', userSeq: '', type: '', status: '', category: '' })
    const logs = ref({ items: [], total: 0, page: 0, size: 20 })
    async function loadLogs(page = 0) {
      const result = await guard(() => adminRepository.events({ ...logFilter.value, page }))
      if (result) logs.value = result
    }
    const logPages = computed(() =>
      Math.max(1, Math.ceil(logs.value.total / (logs.value.size || 20))),
    )
    function showRecentErrors() {
      logFilter.value = { from: '', to: '', userSeq: '', type: '', status: 'FAILURE', category: '' }
      tab.value = 'logs'
    }
    const eventDetail = ref(null)

    // ---------- 稽核紀錄 ----------
    const audit = ref({ items: [], total: 0, page: 0, size: 20 })
    async function loadAudit(page = 0) {
      const result = await guard(() => adminRepository.audit({ page }))
      if (result) audit.value = result
    }
    const auditPages = computed(() =>
      Math.max(1, Math.ceil(audit.value.total / (audit.value.size || 20))),
    )

    watch(tab, (next) => {
      if (next === 'overview') loadOverview()
      if (next === 'users') loadUsers(0)
      if (next === 'logs') loadLogs(0)
      if (next === 'audit') loadAudit(0)
    })
    onMounted(loadOverview)

    return () => (
      <main className="admin-page app-page">
        <header className="admin-header">
          <button
            type="button"
            aria-label="返回更多"
            onClick={() => emit('back')}
            className="admin-header__back"
          >
            <Icon name="arrow-left" />
          </button>
          <div>
            <p className="admin-header__eyebrow">SUPER ADMIN</p>
            <h1>管理後台</h1>
          </div>
        </header>
        <nav role="tablist" aria-label="管理後台" className="admin-tabs">
          {each(TABS, (item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab.value === item.id}
              onClick={() => {
                tab.value = item.id
              }}
              className={cx('admin-tabs__tab', { 'is-active': tab.value === item.id })}
            >
              {item.label}
            </button>
          ))}
        </nav>
        {/* 總覽 */}
        {tab.value === 'overview' ? (
          <section className="admin-section">
            {Boolean(overview.value) && (
              <div className="admin-stats">
                <div>
                  <strong>{overview.value.users.total}</strong>
                  <span>會員總數</span>
                </div>
                <div>
                  <strong>{overview.value.users.active}</strong>
                  <span>啟用中</span>
                </div>
                <div>
                  <strong>{overview.value.users.disabled}</strong>
                  <span>已停用</span>
                </div>
                <div>
                  <strong>{overview.value.users.newLast7Days}</strong>
                  <span>7 天新註冊</span>
                </div>
                <div>
                  <strong>{overview.value.users.activeLast7Days}</strong>
                  <span>7 天有登入</span>
                </div>
                <div>
                  <strong>{overview.value.users.admins}</strong>
                  <span>管理員</span>
                </div>
                <div>
                  <strong>{overview.value.events.last24h}</strong>
                  <span>24 小時事件</span>
                </div>
                <div className={cx({ 'is-alert': overview.value.events.failures24h > 0 })}>
                  <strong>{overview.value.events.failures24h}</strong>
                  <span>24 小時失敗</span>
                </div>
                <div className={cx({ 'is-alert': overview.value.events.payslipFailures7d > 0 })}>
                  <strong>{overview.value.events.payslipFailures7d}</strong>
                  <span>7 天薪資單失敗</span>
                </div>
                <div className={cx({ 'is-alert': overview.value.events.systemErrors7d > 0 })}>
                  <strong>{overview.value.events.systemErrors7d}</strong>
                  <span>7 天系統錯誤</span>
                </div>
              </div>
            )}
            <UsagePanel />
            <div className="admin-section__head">
              <h2>最近的錯誤</h2>
              <Button size="small" plain type="primary" onClick={showRecentErrors}>
                查看全部
              </Button>
            </div>
            {Boolean(overview.value && !overview.value.recentErrors.length) && (
              <p className="admin-empty">目前沒有錯誤。</p>
            )}
            {each(overview.value?.recentErrors || [], (event) => (
              <button
                key={event.eventId}
                type="button"
                onClick={() => {
                  eventDetail.value = event
                }}
                className="admin-row"
              >
                <span className="admin-row__main">
                  <strong>{eventLabel(event.type)}</strong>
                  <small>
                    {formatTime(event.occurredAt)} · {who(event.email, event.userSeq)}
                  </small>
                </span>
                <span className="admin-tag is-failure">{event.errorCode || '失敗'}</span>
              </button>
            ))}
          </section>
        ) : tab.value === 'users' ? (
          <section className="admin-section">
            <form onSubmit={prevent(() => loadUsers(0))} className="admin-search">
              <Search
                modelValue={userQuery.value}
                onUpdateModelValue={(value) => {
                  userQuery.value = value
                }}
                placeholder="搜尋 Email 或會員 ID"
                shape="round"
                onSearch={() => loadUsers(0)}
                onClear={() => loadUsers(0)}
              />
              <div role="group" aria-label="帳號狀態" className="admin-chips">
                {each(
                  [
                    { id: '', label: '全部' },
                    { id: 'ACTIVE', label: '啟用' },
                    { id: 'DISABLED', label: '停用' },
                  ],
                  (option) => (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => {
                        userStatus.value = option.id
                        loadUsers(0)
                      }}
                      className={cx('admin-chip', { 'is-active': userStatus.value === option.id })}
                    >
                      {option.label}
                    </button>
                  ),
                )}
              </div>
            </form>
            <p className="admin-count">共 {users.value.total} 位會員</p>
            {each(users.value.items, (user) => (
              <button
                key={user.seq}
                type="button"
                onClick={() => openUser(user.seq)}
                className="admin-row"
              >
                <span className="admin-row__main">
                  <strong>{user.email}</strong>
                  <small>
                    #{user.seq}
                    {user.nickname ? ` · ${user.nickname}` : ''} · 最後登入{' '}
                    {formatTime(user.lastLoginAt)}
                  </small>
                </span>
                <span className="admin-row__tags">
                  {Boolean(user.superAdmin) && <span className="admin-tag is-admin">管理員</span>}
                  <span
                    className={cx(
                      'admin-tag',
                      user.status === 'ACTIVE' ? 'is-success' : 'is-failure',
                    )}
                  >
                    {user.status === 'ACTIVE' ? '啟用' : '停用'}
                  </span>
                </span>
              </button>
            ))}
            {Boolean(hasMoreUsers.value) && (
              <Button
                block
                plain
                loading={usersLoading.value}
                onClick={() => loadUsers(users.value.page + 1)}
              >
                載入更多
              </Button>
            )}
          </section>
        ) : tab.value === 'logs' ? (
          <section className="admin-section">
            <form onSubmit={prevent(() => loadLogs(0))} className="admin-filters">
              <label>
                <span>開始日</span>
                <input
                  value={logFilter.value.from ?? ''}
                  onChange={(event) => {
                    logFilter.value.from = event.target.value
                  }}
                  type="date"
                />
              </label>
              <label>
                <span>結束日</span>
                <input
                  value={logFilter.value.to ?? ''}
                  onChange={(event) => {
                    logFilter.value.to = event.target.value
                  }}
                  type="date"
                />
              </label>
              <label>
                <span>會員 ID</span>
                <input
                  value={logFilter.value.userSeq ?? ''}
                  onChange={(event) => {
                    logFilter.value.userSeq = event.target.value
                  }}
                  inputMode="numeric"
                  placeholder="例如 12"
                />
              </label>
              <label>
                <span>事件類型</span>
                <select
                  value={logFilter.value.type ?? ''}
                  onChange={(event) => {
                    logFilter.value.type = event.target.value
                  }}
                >
                  <option value="">全部</option>
                  {each(EVENT_LABELS, (label, type) => (
                    <option key={type} value={type}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>結果</span>
                <select
                  value={logFilter.value.status ?? ''}
                  onChange={(event) => {
                    logFilter.value.status = event.target.value
                  }}
                >
                  <option value="">全部</option>
                  <option value="SUCCESS">成功</option>
                  <option value="FAILURE">失敗</option>
                </select>
              </label>
              <label>
                <span>分類</span>
                <select
                  value={logFilter.value.category ?? ''}
                  onChange={(event) => {
                    logFilter.value.category = event.target.value
                  }}
                >
                  <option value="">全部</option>
                  {each(CATEGORY_LABELS, (label, category) => (
                    <option key={category} value={category}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <Button nativeType="submit" type="primary" block className="admin-filters__submit">
                搜尋
              </Button>
            </form>
            <p className="admin-count">共 {logs.value.total} 筆，依時間由新到舊</p>
            {each(logs.value.items, (event) => (
              <button
                key={event.eventId}
                type="button"
                onClick={() => {
                  eventDetail.value = event
                }}
                className="admin-row"
              >
                <span className="admin-row__main">
                  <strong>{eventLabel(event.type)}</strong>
                  <small>
                    {formatTime(event.occurredAt)} · {who(event.email, event.userSeq)}
                  </small>
                </span>
                <span
                  className={cx(
                    'admin-tag',
                    event.status === 'SUCCESS' ? 'is-success' : 'is-failure',
                  )}
                >
                  {event.status === 'SUCCESS' ? '成功' : event.errorCode || '失敗'}
                </span>
              </button>
            ))}
            <div className="admin-pager">
              <Button
                size="small"
                disabled={logs.value.page <= 0}
                onClick={() => loadLogs(logs.value.page - 1)}
              >
                上一頁
              </Button>
              <span>
                {logs.value.page + 1} / {logPages.value}
              </span>
              <Button
                size="small"
                disabled={logs.value.page + 1 >= logPages.value}
                onClick={() => loadLogs(logs.value.page + 1)}
              >
                下一頁
              </Button>
            </div>
          </section>
        ) : tab.value === 'specials' ? (
          <section className="admin-section">
            <SupermarketImportPanel />
          </section>
        ) : tab.value === 'themes' ? (
          <AdminThemes />
        ) : tab.value === 'jobs' ? (
          <JobHunterPanel />
        ) : (
          <section className="admin-section">
            <p className="admin-count">
              共 {audit.value.total} 筆管理員操作（只能新增，不能修改或刪除）
            </p>
            {each(audit.value.items, (entry) => (
              <article key={entry.auditId} className="admin-audit">
                <div className="admin-audit__head">
                  <strong>{AUDIT_LABELS[entry.action] || entry.action}</strong>
                  <span
                    className={cx(
                      'admin-tag',
                      entry.result === 'SUCCESS' ? 'is-success' : 'is-failure',
                    )}
                  >
                    {entry.result === 'SUCCESS' ? '成功' : '失敗'}
                  </span>
                </div>
                <p>對象：{who(entry.targetEmail, entry.targetSeq)}</p>
                <p>
                  管理員：
                  {entry.adminSeq ? who(entry.adminEmail, entry.adminSeq) : '初始化工具（CLI）'}
                </p>
                <p>原因：{entry.reason}</p>
                <small>
                  {formatTime(entry.occurredAt)}
                  {entry.requestId ? ` · ${entry.requestId}` : ''}
                </small>
              </article>
            ))}
            <div className="admin-pager">
              <Button
                size="small"
                disabled={audit.value.page <= 0}
                onClick={() => loadAudit(audit.value.page - 1)}
              >
                上一頁
              </Button>
              <span>
                {audit.value.page + 1} / {auditPages.value}
              </span>
              <Button
                size="small"
                disabled={audit.value.page + 1 >= auditPages.value}
                onClick={() => loadAudit(audit.value.page + 1)}
              >
                下一頁
              </Button>
            </div>
          </section>
        )}
        {/* 會員詳細 */}
        <Popup
          show={detail.value.show}
          onUpdateShow={(value) => {
            detail.value.show = value
          }}
          position="bottom"
          round
          closeable
          teleport="body"
          className="admin-detail"
          style={{ height: '92dvh' }}
        >
          {Boolean(detail.value.user) && (
            <div className="admin-detail__body">
              <h2>{detail.value.user.email}</h2>
              <p className="admin-detail__sub">
                #{detail.value.user.seq} ·{' '}
                <span
                  className={cx(
                    detail.value.user.status === 'ACTIVE' ? 'is-success-text' : 'is-failure-text',
                  )}
                >
                  {detail.value.user.status === 'ACTIVE' ? '啟用中' : '已停用'}
                </span>
                {Boolean(detail.value.user.superAdmin) && <>· 管理員</>}
              </p>
              <nav role="tablist" className="admin-tabs admin-tabs--small">
                {each(
                  [
                    { id: 'info', label: '資料' },
                    { id: 'events', label: '操作紀錄' },
                    { id: 'audit', label: '稽核' },
                  ],
                  (item) => (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={detail.value.tab === item.id}
                      onClick={() => {
                        detail.value.tab = item.id
                      }}
                      className={cx('admin-tabs__tab', {
                        'is-active': detail.value.tab === item.id,
                      })}
                    >
                      {item.label}
                    </button>
                  ),
                )}
              </nav>
              {detail.value.tab === 'info' ? (
                <>
                  <dl className="admin-fields">
                    <div>
                      <dt>顯示名稱</dt>
                      <dd>{detail.value.user.nickname || '—'}</dd>
                    </div>
                    <div>
                      <dt>註冊時間</dt>
                      <dd>{formatTime(detail.value.user.createdAt)}</dd>
                    </div>
                    <div>
                      <dt>最後登入</dt>
                      <dd>{formatTime(detail.value.user.lastLoginAt)}</dd>
                    </div>
                    <div>
                      <dt>Email 驗證</dt>
                      <dd>{detail.value.user.emailVerified ? '已驗證' : '未驗證'}</dd>
                    </div>
                    <div>
                      <dt>工作設定</dt>
                      <dd>{detail.value.user.workSetup ? '已完成' : '未完成'}</dd>
                    </div>
                    <div>
                      <dt>集簽目標</dt>
                      <dd>
                        {{ SECOND: '集二簽', THIRD: '集三簽', NONE: '不集簽' }[
                          detail.value.user.visaGoal
                        ] || '未設定'}
                      </dd>
                    </div>
                    <div>
                      <dt>班表／支出／薪資單</dt>
                      <dd>
                        {detail.value.user.shiftCount}／{detail.value.user.expenseCount}／
                        {detail.value.user.payslipCount} 筆
                      </dd>
                    </div>
                  </dl>
                  <div className="admin-actions">
                    <Button block plain type="primary" onClick={() => openAction('profile')}>
                      編輯顯示名稱
                    </Button>
                    {detail.value.user.status === 'ACTIVE' ? (
                      <Button
                        block
                        plain
                        type="warning"
                        disabled={isSelf.value}
                        onClick={() => openAction('disable')}
                      >
                        停用會員
                      </Button>
                    ) : (
                      <Button block plain type="success" onClick={() => openAction('enable')}>
                        恢復會員
                      </Button>
                    )}
                    {!detail.value.user.superAdmin ? (
                      <Button
                        block
                        plain
                        type="primary"
                        disabled={detail.value.user.status !== 'ACTIVE'}
                        onClick={() => openAction('grant')}
                      >
                        授予管理員
                      </Button>
                    ) : (
                      <Button block plain type="warning" onClick={() => openAction('revoke')}>
                        移除管理員
                      </Button>
                    )}
                    <Button
                      block
                      plain
                      type="danger"
                      disabled={isSelf.value}
                      onClick={() => openAction('delete')}
                    >
                      刪除會員
                    </Button>
                  </div>
                  {Boolean(isSelf.value) && (
                    <p className="admin-note">這是你自己的帳號：不能在後台停用或刪除自己。</p>
                  )}
                </>
              ) : detail.value.tab === 'events' ? (
                <>
                  <p className="admin-count">
                    共 {detail.value.events.total} 筆（只顯示非敏感摘要，依時間由新到舊）
                  </p>
                  {each(detail.value.events.items, (event) => (
                    <button
                      key={event.eventId}
                      type="button"
                      onClick={() => {
                        eventDetail.value = event
                      }}
                      className="admin-row"
                    >
                      <span className="admin-row__main">
                        <strong>{eventLabel(event.type)}</strong>
                        <small>{formatTime(event.occurredAt)}</small>
                      </span>
                      <span
                        className={cx(
                          'admin-tag',
                          event.status === 'SUCCESS' ? 'is-success' : 'is-failure',
                        )}
                      >
                        {event.status === 'SUCCESS' ? '成功' : event.errorCode || '失敗'}
                      </span>
                    </button>
                  ))}
                  {detail.value.events.items.length < detail.value.events.total && (
                    <Button
                      block
                      plain
                      onClick={() => loadUserEvents(detail.value.events.page + 1)}
                    >
                      載入更多
                    </Button>
                  )}
                </>
              ) : (
                <>
                  {!detail.value.audit.items.length && (
                    <p className="admin-empty">沒有管理員操作紀錄。</p>
                  )}
                  {each(detail.value.audit.items, (entry) => (
                    <article key={entry.auditId} className="admin-audit">
                      <div className="admin-audit__head">
                        <strong>{AUDIT_LABELS[entry.action] || entry.action}</strong>
                        <span
                          className={cx(
                            'admin-tag',
                            entry.result === 'SUCCESS' ? 'is-success' : 'is-failure',
                          )}
                        >
                          {entry.result === 'SUCCESS' ? '成功' : '失敗'}
                        </span>
                      </div>
                      <p>
                        管理員：
                        {entry.adminSeq
                          ? who(entry.adminEmail, entry.adminSeq)
                          : '初始化工具（CLI）'}
                      </p>
                      <p>原因：{entry.reason}</p>
                      <small>{formatTime(entry.occurredAt)}</small>
                    </article>
                  ))}
                </>
              )}
            </div>
          )}
        </Popup>
        {/* 事件詳細 */}
        <Popup
          show={Boolean(eventDetail.value)}
          position="bottom"
          round
          closeable
          teleport="body"
          onUpdateShow={(event) => !event && (eventDetail.value = null)}
          className="admin-event"
        >
          {Boolean(eventDetail.value) && (
            <div className="admin-detail__body">
              <h2>{eventLabel(eventDetail.value.type)}</h2>
              <dl className="admin-fields">
                <div>
                  <dt>時間</dt>
                  <dd>{formatTime(eventDetail.value.occurredAt)}</dd>
                </div>
                <div>
                  <dt>會員</dt>
                  <dd>{who(eventDetail.value.email, eventDetail.value.userSeq)}</dd>
                </div>
                <div>
                  <dt>分類</dt>
                  <dd>
                    {CATEGORY_LABELS[eventDetail.value.category] || eventDetail.value.category}
                  </dd>
                </div>
                <div>
                  <dt>結果</dt>
                  <dd>{eventDetail.value.status === 'SUCCESS' ? '成功' : '失敗'}</dd>
                </div>
                {Boolean(eventDetail.value.errorCode) && (
                  <div>
                    <dt>錯誤代碼</dt>
                    <dd>{eventDetail.value.errorCode}</dd>
                  </div>
                )}
                {Boolean(eventDetail.value.requestId) && (
                  <div>
                    <dt>Request ID</dt>
                    <dd className="admin-mono">{eventDetail.value.requestId}</dd>
                  </div>
                )}
                {each(eventDetail.value.details, (value, key) => (
                  <div key={key}>
                    <dt>{key}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
                <div>
                  <dt>事件類型</dt>
                  <dd className="admin-mono">{eventDetail.value.type}</dd>
                </div>
              </dl>
              <p className="admin-note">
                技術細節（例如 stack trace）只在受保護的伺服器 log，可用 Request ID 搜尋。
              </p>
            </div>
          )}
        </Popup>
        {/* 管理操作 */}
        <Popup
          show={action.value.show}
          onUpdateShow={(value) => {
            action.value.show = value
          }}
          position="bottom"
          round
          closeable
          teleport="body"
          className="admin-action"
        >
          <form onSubmit={prevent(submitAction)} className="admin-detail__body">
            <h2>{action.value.title}</h2>
            <p className="admin-note">{action.value.description}</p>
            <p className="admin-note">
              對象：{detail.value.user?.email}（#{detail.value.user?.seq}）
            </p>
            {action.value.kind === 'profile' && (
              <Field
                modelValue={action.value.nickname}
                onUpdateModelValue={(value) => {
                  action.value.nickname = value
                }}
                label="顯示名稱"
                maxlength="50"
                placeholder="留白＝清除"
              />
            )}
            <Field
              modelValue={action.value.reason}
              onUpdateModelValue={(value) => {
                action.value.reason = value
              }}
              type="textarea"
              rows={2}
              autosize
              label="原因"
              maxlength="500"
              placeholder="必填，例如：會員要求修改"
            />
            {action.value.kind === 'delete' && (
              <Field
                modelValue={action.value.confirmEmail}
                onUpdateModelValue={(value) => {
                  action.value.confirmEmail = value
                }}
                label="會員 Email"
                placeholder="輸入對方 Email 確認刪除"
                autocomplete="off"
              />
            )}
            {Boolean(actionNeedsPassword.value) && (
              <Field
                modelValue={action.value.password}
                onUpdateModelValue={(value) => {
                  action.value.password = value
                }}
                type="password"
                label="你的密碼"
                placeholder="再次輸入你的密碼確認"
                autocomplete="current-password"
              />
            )}
            {Boolean(action.value.error) && (
              <p role="alert" className="admin-error">
                {action.value.error}
              </p>
            )}
            <Button
              block
              nativeType="submit"
              type={action.value.kind === 'delete' ? 'danger' : 'primary'}
              loading={action.value.busy}
              className="admin-action__submit"
            >
              確認{action.value.title}
            </Button>
          </form>
        </Popup>
      </main>
    )
  },
  { name: 'AdminPage' },
)
