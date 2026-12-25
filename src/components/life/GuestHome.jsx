import { bind, component, cx, onMounted } from '../../lib/component.js'
import { computed, nextTick, ref } from '../../lib/state.js'
import { Button, Icon, showConfirmDialog } from '../../ui/index.js'
import { QuickPayEstimator } from '../QuickPayEstimator.jsx'
import { SavingGoalPlanner } from './SavingGoalPlanner.jsx'
import { JourneyForm } from './JourneyForm.jsx'
import { TimelinePreview } from './TimelinePreview.jsx'
import { useGuestEstimate } from '../../composables/useGuestEstimate.js'
import { guestDraftStore } from '../../services/guestDraftStore.js'
import { privateText } from '../../services/amountPrivacy.js'
import { track } from '../../services/analytics.js'
import { projectSavingGoal, summarizePlanner } from '../../domain/guestPlanner.js'
import { getJourneyDay } from '../../domain/lifeJourney.js'
import { formatFullDate } from '../../i18n/format.js'
import { dashboardSettingsRepository } from '../../repositories/inMemoryDashboardSettingsRepository.js'
import { BRAND } from '../../config/brand.js'
import { t } from '../../i18n/index.js'
import './GuestHome.scoped.css'

export const GuestHome = component(
  (props, { emit }) => {
    // 訪客首頁（3.0）：A＝首次訪客（Hero＋試算＋存款目標＋旅程＋Timeline Demo），
    // B＝已個人化訪客（先顯示我的計畫摘要與「已保存在這台裝置」，不再顯示首次 Hero）。
    // 全部只存在這台裝置；登入或註冊後經使用者同意匯入帳號。

    const { state: plannerInput } = useGuestEstimate()
    const draft = guestDraftStore.draft
    const planner = computed(() => summarizePlanner(plannerInput.value, props.today))
    const goal = computed(() => draft.value?.savingGoal ?? null)
    const journey = computed(() => draft.value?.journey ?? null)
    const journeyDay = computed(() => getJourneyDay(journey.value?.arrivalDate, props.today))
    const goalProjection = computed(() =>
      goal.value
        ? projectSavingGoal(
            {
              targetCents: goal.value.targetCents,
              currentCents: goal.value.initialCents,
              weeklySavingCents: planner.value.weeklyBalanceCents,
            },
            props.today,
          )
        : null,
    )
    const formatMoney = (/** @type {number} */ cents) => {
      const text = `A$${(Math.abs(cents) / 100).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      return privateText(cents < 0 ? `-${text}` : text).replace(/^-/, '−')
    }

    // 這次開啟才完成的設定：在該區塊下方顯示「保存我的生活計畫」（不跳彈窗）
    const savedNow = ref(/** @type {Set<'goal' | 'journey'>} */ (new Set()))
    async function saveGoal(/** @type {any} */ next) {
      await dashboardSettingsRepository.saveSavingGoal(next)
      savedNow.value = new Set([...savedNow.value, 'goal'])
      track('saving_goal_configured')
    }
    const journeyOpen = ref(false)
    function saveJourney(/** @type {any} */ next) {
      guestDraftStore.update({ journey: next })
      journeyOpen.value = false
      if (next) {
        savedNow.value = new Set([...savedNow.value, 'journey'])
        track('journey_configured')
      }
    }
    // Landing 的主要行動：直接捲到試算（不需要帳號），並把焦點移到第一個輸入框
    const estimatorAnchor = ref(/** @type {HTMLElement | null} */ (null))
    async function startEstimate() {
      track('landing_cta_clicked', { target: 'estimate' })
      await nextTick()
      const anchor = estimatorAnchor.value
      if (!anchor) return
      const reduceMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      anchor.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' })
      anchor.querySelector('input')?.focus({ preventScroll: true })
    }
    function setupApplePay() {
      track('landing_cta_clicked', { target: 'apple-pay' })
      emit('apple-pay')
    }
    function signup(/** @type {string} */ source) {
      track('signup_cta_clicked', { source, state: props.state })
      emit('signup', source)
    }
    async function clearLocal() {
      try {
        await showConfirmDialog({
          title: t('life.guest.clearTitle'),
          message: t('life.guest.clearMessage'),
        })
      } catch {
        return
      }
      emit('cleared')
    }

    /** 固定範例，不含任何真實會員資料或照片；照片拼貼只是色塊 */
    const demoDays = computed(() => [
      {
        date: 'demo-3',
        dayNumber: 32,
        title: t('life.demo.day3.title'),
        mood: 'GREAT',
        excerpt: t('life.demo.day3.excerpt'),
        tiles: 3,
        hasMoney: true,
        incomeCents: 0,
        expenseCents: 4_850,
        balanceCents: -4_850,
        shiftCount: 0,
        estimatedGrossCents: 0,
        kind: 'journal',
      },
      {
        date: 'demo-2',
        dayNumber: 31,
        title: t('life.demo.day2.title'),
        mood: 'TIRED',
        excerpt: t('life.demo.day2.excerpt'),
        tiles: 0,
        hasMoney: false,
        incomeCents: 0,
        expenseCents: 0,
        balanceCents: 0,
        shiftCount: 1,
        estimatedGrossCents: 24_600,
        kind: 'journal',
      },
      {
        date: 'demo-1',
        dayNumber: 18,
        title: t('life.demo.day1.title'),
        mood: 'GREAT',
        excerpt: '',
        milestone: t('life.demo.day1.milestone'),
        tiles: 6,
        hasMoney: true,
        incomeCents: 98_000,
        expenseCents: 3_200,
        balanceCents: 94_800,
        shiftCount: 0,
        estimatedGrossCents: 0,
        kind: 'journal',
      },
    ])
    onMounted(() => {
      track('guest_home_view', { state: props.state }, { once: true })
      track('timeline_demo_viewed', {}, { once: true })
    })

    return () => (
      <div className="guest-home">
        {props.state === 'A' ? (
          <section aria-labelledby="landing-title" className="landing">
            <h1 id="landing-title" className="landing__title">
              {t('landing.title')}
            </h1>
            <p className="landing__lede">{t('landing.lede')}</p>
            <div className="landing__actions">
              <Button type="primary" round onClick={startEstimate} className="landing__primary">
                {t('landing.primary')}
              </Button>
              <button type="button" onClick={() => emit('login')} className="guest-home__link">
                {t('landing.login')}
              </button>
            </div>
            <ol aria-label={t('landing.routeAria')} className="landing__route">
              <li>
                <strong>{t('landing.route.shifts.title')}</strong>
                <span>{t('landing.route.shifts.body')}</span>
              </li>
              <li>
                <strong>{t('landing.route.pay.title')}</strong>
                <span>{t('landing.route.pay.body')}</span>
              </li>
              <li>
                <strong>{t('landing.route.save.title')}</strong>
                <span>{t('landing.route.save.body')}</span>
              </li>
            </ol>
            <p className="landing__autopay">
              <span>{t('landing.autopay')}</span>
              <button type="button" onClick={setupApplePay} className="guest-home__link">
                {t('landing.autopayAction')}
              </button>
            </p>
            <p className="landing__trust">{t('landing.trust')}</p>
          </section>
        ) : (
          <section aria-labelledby="guest-plan-title" className="guest-plan">
            <span className="life-hero__eyebrow">{BRAND.theme}</span>
            <h1 id="guest-plan-title">{t('life.guest.planTitle')}</h1>
            <dl className="guest-plan__stats">
              <div>
                <dt>{t('life.guest.weeklyBalance')}</dt>
                <dd className={cx({ 'is-negative': planner.value.weeklyBalanceCents < 0 })}>
                  {formatMoney(planner.value.weeklyBalanceCents)}
                </dd>
              </div>
              {Boolean(goal.value && goalProjection.value) && (
                <div>
                  <dt>{goal.value.name}</dt>
                  <dd>
                    {goalProjection.value.status === 'on-track' && goalProjection.value.date ? (
                      <>{formatFullDate(goalProjection.value.date)}</>
                    ) : goalProjection.value.status === 'reached' ? (
                      <>{t('life.goal.reachedShort')}</>
                    ) : (
                      <>{t('life.goal.adjustShort')}</>
                    )}
                  </dd>
                </div>
              )}
              {journeyDay.value.status !== 'unset' && (
                <div>
                  <dt>{t('life.guest.daysInAu')}</dt>
                  <dd>
                    {journeyDay.value.status === 'in'
                      ? t('life.dayN', { day: journeyDay.value.day })
                      : t('life.journey.countdown', { days: journeyDay.value.daysUntil })}
                  </dd>
                </div>
              )}
            </dl>
            <div className="guest-plan__device">
              <p>{t('life.guest.savedOnDevice')}</p>
              <small>{t('life.guest.deviceCaveat')}</small>
              <Button type="primary" round size="small" onClick={() => signup('MANUAL_SIGNUP')}>
                {t('life.guest.sync')}
              </Button>
              <button
                type="button"
                onClick={clearLocal}
                className="guest-home__link guest-home__link--muted"
              >
                {t('life.guest.clear')}
              </button>
            </div>
          </section>
        )}
        <div ref={bind(estimatorAnchor)} className="guest-home__estimator">
          <QuickPayEstimator
            inHome
            payReady={props.payReady}
            onUseLivingBudget={(event) => emit('use-living-budget', event)}
            onStart={() => emit('start')}
            onImportPayslip={() => emit('import-payslip')}
          />
        </div>
        <SavingGoalPlanner
          key={goal.value ? 'saved' : 'new'}
          today={props.today}
          weeklyBalanceCents={planner.value.weeklyBalanceCents}
          goal={goal.value}
          formatMoney={formatMoney}
          onSave={saveGoal}
        />
        {Boolean(savedNow.value.has('goal')) && (
          <div className="inline-cta">
            <strong>{t('life.inlineCta.title')}</strong>
            <span>{t('life.inlineCta.body')}</span>
            <button
              type="button"
              onClick={() => signup('SAVING_GOAL_SAVE')}
              className="guest-home__link"
            >
              {t('life.inlineCta.action')}
            </button>
          </div>
        )}
        <section aria-labelledby="guest-journey-title" className="guest-journey">
          <button
            type="button"
            aria-expanded={journeyOpen.value}
            aria-controls="guest-journey-form"
            onClick={() => {
              journeyOpen.value = !journeyOpen.value
            }}
            className="guest-journey__toggle"
          >
            <span>
              <strong id="guest-journey-title">{t('life.journey.setupTitle')}</strong>
              <small>
                {journey.value
                  ? journeyDay.value.status === 'in'
                    ? t('life.dayN', { day: journeyDay.value.day })
                    : journeyDay.value.status === 'before'
                      ? t('life.journey.countdown', { days: journeyDay.value.daysUntil })
                      : t('life.journey.saved')
                  : t('life.journey.setupHint')}
              </small>
            </span>
            <Icon name={journeyOpen.value ? 'arrow-up' : 'arrow-down'} aria-hidden="true" />
          </button>
          {Boolean(journeyOpen.value) && (
            <JourneyForm
              id="guest-journey-form"
              initial={journey.value}
              onSave={saveJourney}
              onCancel={() => {
                journeyOpen.value = false
              }}
            />
          )}
        </section>
        {Boolean(savedNow.value.has('journey')) && (
          <div className="inline-cta">
            <strong>{t('life.inlineCta.title')}</strong>
            <span>{t('life.inlineCta.body')}</span>
            <button
              type="button"
              onClick={() => signup('JOURNEY_SAVE')}
              className="guest-home__link"
            >
              {t('life.inlineCta.action')}
            </button>
          </div>
        )}
        <TimelinePreview demo days={demoDays.value} money={formatMoney} />
        {props.state === 'A' && (
          <section aria-label="account" className="guest-home__account">
            <p>{t('life.guest.accountPrompt')}</p>
            <Button type="primary" round block onClick={() => signup('MANUAL_SIGNUP')}>
              {t('life.guest.signupFree')}
            </Button>
            <button type="button" onClick={() => emit('login')} className="guest-home__link">
              {t('life.softSignup.login')}
            </button>
          </section>
        )}
      </div>
    )
  },
  { name: 'GuestHome', props: { state: undefined, payReady: false, today: undefined } },
)
