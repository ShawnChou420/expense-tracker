import { bind, component, cx, each, prevent } from '../../lib/component.js'
import { computed, nextTick, ref, watch } from '../../lib/state.js'
import { LOCALE_OPTIONS, LOCALE_STORAGE_KEY, resolveInitialLocale } from '../../domain/locale.js'
import { weeklyEstimate } from '../../domain/landing.js'
import {
  guestVolatile,
  readGuest,
  writeGuest,
  clearGuestData,
  hasGuestData,
} from '../../services/guestData.js'
import { guestDraftStore } from '../../services/guestDraftStore.js'
import { CONTACT_EMAIL } from '../../config/beta.js'
import { welcomeCopy } from './copy.js'
import './welcome.css'

export const Welcome = component(
  (props, { emit }) => {
    const locale = ref(
      resolveInitialLocale({ saved: readLocale(), browserLanguages: navigator.languages }),
    )
    const l = computed(() => welcomeCopy(locale.value))
    const example = { rate: '30', hours: '38', spending: '185' }
    function readLocale() {
      try {
        return localStorage.getItem(LOCALE_STORAGE_KEY)
      } catch {
        return null
      }
    }
    const saved = readGuest('landing')[0]
    const old = guestDraftStore.draft.value?.planner
    const fields = ref(
      saved && weeklyEstimate(saved)
        ? saved
        : old
          ? {
              rate: String(old.rateCents / 100),
              hours: String(old.hoursHundredths / 100),
              spending: String((old.rentCents + old.livingCents) / 100),
            }
          : { ...example },
    )
    const result = computed(() => weeklyEstimate(fields.value))
    const demo = ref(false)
    const touched = ref(Boolean(saved || old))
    const night = ref(false)
    const rateInput = ref()
    const calculator = ref()
    const clearing = ref(false)
    const hasDraft = computed(() => hasGuestData() || !!guestDraftStore.draft.value)
    const money = (cents) =>
      cents == null
        ? '—'
        : new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' }).format(cents / 100)
    watch(
      locale,
      (value) => {
        document.documentElement.lang = value
      },
      { immediate: true },
    )
    function changeLanguage() {
      try {
        localStorage.setItem(LOCALE_STORAGE_KEY, locale.value)
      } catch {
        guestVolatile.value = true
      }
    }
    function update() {
      night.value = false
      touched.value = true
      if (result.value) writeGuest('landing', [fields.value])
    }
    function reveal(overnight = false) {
      if (overnight) {
        night.value = true
        fields.value = { rate: '31', hours: '9.25', spending: '0' }
        touched.value = false
      }
      nextTick(() => {
        calculator.value.scrollIntoView({
          block: 'start',
          behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        })
        if (!overnight) rateInput.value?.focus({ preventScroll: true })
      })
    }
    function clear() {
      if (!window.confirm(l.value.clearAsk)) return
      clearing.value = true
      guestDraftStore.clear()
      clearGuestData()
      try {
        for (const key of [
          'et.guest.theme',
          'et.guest.zone',
          'et.guest.journey',
          'et.guest.profile',
          'et.guest.entered',
        ])
          localStorage.removeItem(key)
      } catch {
        guestVolatile.value = true
      }
      fields.value = { ...example }
      touched.value = false
      night.value = false
      clearing.value = false
    }
    function enter(view) {
      if ((view === 'register' || view === 'rates') && result.value) {
        writeGuest('landing', [fields.value])
      }
      emit('enter', view, locale.value)
    }

    return () => (
      <div className="et-welcome">
        <header className="wl-head">
          <a href="/" className="wl-brand">
            <img src="/waypoint.svg" width="36" height="36" alt="" />
            Expense Tracker
          </a>
          <div className="wl-account">
            <label className="wl-lang">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <ellipse cx="12" cy="12" rx="4" ry="9" />
                <path d="M3 12h18" />
              </svg>
              <span>
                {{ 'zh-TW': '繁中', 'en-AU': 'EN', ja: '日本語', ko: '한국어' }[locale.value]}
              </span>
              <select
                value={locale.value ?? ''}
                onChange={(event) => {
                  locale.value = event.target.value
                  changeLanguage(event)
                }}
                aria-label={l.value.language}
              >
                {each(LOCALE_OPTIONS, (item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <button onClick={() => enter('login')} className="wl-signin home-header__account">
              {l.value.login}
            </button>
          </div>
        </header>
        <main>
          <section className="wl-hero">
            <div className="wl-intro">
              <p className="wl-kicker">
                <i /> AUSTRALIA <span>✦</span> WORKING HOLIDAY
              </p>
              <h1>
                {l.value.title}
                <br />
                <em>{l.value.titleEnd}</em>
              </h1>
              <p className="wl-lede">{l.value.intro}</p>
              <div className="wl-actions">
                <button onClick={() => reveal()} className="wl-primary">
                  {l.value.start} <span aria-hidden="true">↓</span>
                </button>
                <button onClick={() => reveal(true)} className="wl-text">
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M19 15A8.5 8.5 0 0 1 9 4a8.4 8.4 0 1 0 10 11Z" />
                    <path d="m17 3 1 3 3 1-3 1-1 3-1-3-3-1 3-1Z" />
                  </svg>
                  {l.value.night}
                </button>
              </div>
            </div>
            <article className="wl-postcard">
              <div className="wl-art">
                <img
                  src="/scenery/passport.webp"
                  width="1100"
                  height="367"
                  fetchPriority="high"
                  alt=""
                />
                <div aria-hidden="true" className="wl-place">
                  <b>Griffith</b>
                  <small>NEW SOUTH WALES</small>
                </div>
                <div aria-hidden="true" className="wl-postmark">
                  <svg viewBox="0 0 135 68">
                    <path d="M2 22Q14 16 26 22T50 22T74 22M2 30Q14 24 26 30T50 30T74 30M2 38Q14 32 26 38T50 38T74 38M2 46Q14 40 26 46T50 46T74 46" />
                    <circle cx="98" cy="34" r="31" />
                    <circle cx="98" cy="34" r="26" />
                    <path d="M76 28h44M76 40h44" />
                    <text x="98" y="24">
                      A U S
                    </text>
                    <text x="98" y="37">
                      WHV
                    </text>
                    <text x="98" y="50">
                      N S W
                    </text>
                  </svg>
                </div>
              </div>
              <div aria-live="polite" className="wl-ticket">
                <div className="wl-ticket-title">
                  <span>{l.value.remaining}</span>
                  <small>{touched.value ? l.value.personalised : l.value.example}</small>
                </div>
                <strong>
                  {money(result.value?.balance)} <small>AUD</small>
                </strong>
                <div className="wl-split">
                  <div>
                    {l.value.gross}
                    <b>{money(result.value?.gross)}</b>
                  </div>
                  <div>
                    {l.value.spending}
                    <b>{money(result.value?.spending)}</b>
                  </div>
                </div>
              </div>
            </article>
            <button onClick={() => enter('guest')} className="wl-explore wl-text">
              {l.value.explore} <span aria-hidden="true">↗</span>
            </button>
          </section>
          <section
            ref={bind(calculator)}
            id="estimate"
            aria-labelledby="estimate-label"
            className="wl-calculator"
          >
            <div>
              <p className="wl-kicker">
                01 <i /> PAY
              </p>
              <h2 id="estimate-label">{l.value.calc}</h2>
              <p>{l.value.rule}</p>
              {Boolean(night.value) && (
                <p role="status" className="wl-night">
                  {l.value.overnight}
                </p>
              )}
            </div>
            <form onSubmit={prevent(() => enter('register'))}>
              <div className="wl-inputs">
                {each(['rate', 'hours', 'spending'], (key) => (
                  <label key={key}>
                    {l.value[key]}{' '}
                    <span>
                      {key !== 'hours' && <small>A$</small>}
                      <input
                        value={fields.value[key] ?? ''}
                        onChange={(event) => {
                          fields.value[key] = event.target.value
                          update(event)
                        }}
                        ref={(el) => {
                          if (key === 'rate') rateInput.value = el
                        }}
                        aria-label={l.value[key]}
                        autoComplete="off"
                        inputMode="decimal"
                        maxLength={12}
                        name={key}
                      />
                      {key === 'hours' && <small>{l.value.hoursUnit}</small>}
                    </span>
                  </label>
                ))}
              </div>
              {!result.value && (
                <p role="alert" className="wl-error">
                  {l.value.invalid}
                </p>
              )}
              <div aria-live="polite" className="wl-results">
                <div>
                  <span>{l.value.gross}</span>
                  <b>{money(result.value?.gross)}</b>
                </div>
                <div>
                  <span>{l.value.remaining} · AUD</span>
                  <b>{money(result.value?.balance)}</b>
                </div>
              </div>
              <button disabled={!result.value} className="wl-primary">
                {l.value.save} <span aria-hidden="true">→</span>
              </button>
              <div className="wl-actions">
                <button type="button" onClick={() => enter('rates')} className="wl-text">
                  {l.value.rates}
                </button>
                <button type="button" onClick={() => enter('guest')} className="wl-text">
                  {l.value.explore} ↗
                </button>
              </div>
              <p role="status" className={cx(['wl-small', { 'wl-error': guestVolatile.value }])}>
                {guestVolatile.value ? l.value.volatile : l.value.stored}{' '}
                {Boolean(hasDraft.value) && (
                  <button
                    type="button"
                    disabled={clearing.value}
                    onClick={clear}
                    className="wl-clear"
                  >
                    {l.value.clear}
                  </button>
                )}
              </p>
            </form>
          </section>
          <section className="wl-demo">
            <div>
              <p className="wl-kicker">
                02 <i /> ET AUTOPAY
              </p>
              <h2>{l.value.spendTitle}</h2>
              <p>{l.value.demoRule}</p>
            </div>
            <div className="wl-wallet">
              <div aria-live="polite">
                <span>
                  {l.value.budget} · {l.value.example}
                </span>
                <strong>{money(demo.value ? 26750 : 30000)}</strong>
              </div>
              <progress
                max="30000"
                value={demo.value ? 26750 : 30000}
                aria-label={l.value.budget}
              />
              {Boolean(demo.value) && (
                <div className="wl-merchant">
                  Woolworths <b>−$32.50</b>
                </div>
              )}
              <button
                onClick={() => {
                  demo.value = !demo.value
                }}
                className="wl-primary"
              >
                {demo.value ? l.value.reset : l.value.tap}
                <span aria-hidden="true">{demo.value ? '↺' : '→'}</span>
              </button>
            </div>
          </section>
        </main>
        <footer className="wl-footer">
          <p>{l.value.trust}</p>
          <nav>
            <b>Expense Tracker</b>
            <a href="/privacy">{l.value.privacy}</a>
            <a href="/terms">{l.value.terms}</a>
            {Boolean(CONTACT_EMAIL) && <a href={'mailto:' + CONTACT_EMAIL}>{l.value.contact}</a>}
            <select
              value={locale.value ?? ''}
              onChange={(event) => {
                locale.value = event.target.value
                changeLanguage(event)
              }}
              aria-label={l.value.language}
            >
              {each(LOCALE_OPTIONS, (item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </nav>
        </footer>
      </div>
    )
  },
  { name: 'Welcome' },
)
