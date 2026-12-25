import { component, cx, each, onMounted, onUnmounted, prevent } from '../lib/component.js'
import { computed, ref, watch } from '../lib/state.js'
import {
  Button,
  Cell,
  CellGroup,
  Checkbox,
  CheckboxGroup,
  Field,
  Icon,
  Popup,
  Radio,
  RadioGroup,
  Switch,
  showConfirmDialog,
  showToast,
} from '../ui/index.js'
import { formatMonthDay, joinList } from '../i18n/format.js'
import { localizeMessage } from '../i18n/messages.js'
import { formatLocalDate, getWeekRange, parseLocalDate } from '../domain/date.js'
import { dollarsToCents, formatCentsInput } from '../domain/money.js'
import { displayAud } from '../services/amountPrivacy.js'
import { getTripStats } from '../domain/tripStats.js'
import {
  applyFareBackfill,
  createPassenger,
  createTrip,
  getChargeReceivedCents,
  getFareBackfillCandidates,
  getPassengerDefaultFareCents,
} from '../domain/trips.js'
import {
  passengerRepository,
  tripRepository,
  subscribeToLedgerChanges,
} from '../repositories/appRepositories.js'
import { authToken } from '../services/authSession.js'
import { getTodayDate } from '../utils/time.js'
import { t, currentLocale } from '../i18n/index.js'
import './TripTracker.scoped.css'

export const TripTracker = component(
  (props, { expose }) => {
    const passengers = ref([])
    const trips = ref([])
    const showPaymentForm = ref(false)
    const paymentTripId = ref('')
    const paymentPassengerId = ref('')
    const paymentRemainingCents = ref(0)
    const paymentForm = ref({ paidAt: getTodayDate(), amount: '' })
    const selectedWeekDate = ref(getTodayDate())
    const showPassengerForm = ref(false)
    const showTripForm = ref(false)
    const showPassengerManager = ref(false)
    const editingPassengerId = ref(null)
    const editingTripId = ref(null)

    const passengerForm = ref({ name: '', oneWay: '', roundTrip: '', active: true })
    const tripForm = ref({ date: getTodayDate(), type: 'WORK', tripMode: 'ONE_WAY', note: '' })
    const selectedPassengerIds = ref([])
    const chargeForms = ref([])
    const selectedPassengerFilter = ref('all')

    const activePassengers = computed(() =>
      passengers.value.filter((passenger) => passenger.active),
    )
    const weekRange = computed(() => getWeekRange(selectedWeekDate.value))
    const weeklyTrips = computed(() =>
      trips.value
        .filter((trip) => trip.date >= weekRange.value.start && trip.date <= weekRange.value.end)
        .sort((a, b) => b.date.localeCompare(a.date)),
    )
    const filteredWeeklyTrips = computed(() =>
      selectedPassengerFilter.value === 'all'
        ? weeklyTrips.value
        : weeklyTrips.value.filter((trip) =>
            trip.charges.some((charge) => charge.passengerId === selectedPassengerFilter.value),
          ),
    )
    const stats = computed(() =>
      getTripStats({
        trips: trips.value,
        passengers: passengers.value,
        referenceDate: selectedWeekDate.value,
      }),
    )

    const typeLabel = (/** @type {string} */ type) => t(`trips.types.${type}`)
    const modeLabel = (/** @type {string} */ mode) => t(`trips.modes.${mode}`)
    const weekLabel = computed(() => {
      void currentLocale()
      if (!weekRange.value) return t('trips.chooseDate')
      return `${formatMonthDay(weekRange.value.start)} – ${formatMonthDay(weekRange.value.end)}`
    })

    function moveWeek(direction) {
      const date = parseLocalDate(selectedWeekDate.value)
      if (!date) return
      date.setDate(date.getDate() + direction * 7)
      selectedWeekDate.value = formatLocalDate(date)
    }

    function selectCurrentWeek() {
      selectedWeekDate.value = getTodayDate()
    }

    function startNewTrip(passengerId = null) {
      if (activePassengers.value.length === 0) {
        showPassengerManager.value = true
        openPassengerForm()
        return
      }
      openTripForm(null, passengerId)
    }

    async function refreshData() {
      const identity = authToken.value
      const [nextPassengers, nextTrips] = await Promise.all([
        passengerRepository.list(),
        tripRepository.list(),
      ])
      if (identity !== authToken.value) return
      passengers.value = nextPassengers
      trips.value = nextTrips
    }

    function resetPassengerForm() {
      editingPassengerId.value = null
      passengerForm.value = { name: '', oneWay: '', roundTrip: '', active: true }
    }

    function openPassengerForm(passenger) {
      if (passenger) {
        editingPassengerId.value = passenger.id
        passengerForm.value = {
          name: passenger.name,
          oneWay:
            passenger.defaultOneWayFareCents === null
              ? ''
              : formatCentsInput(passenger.defaultOneWayFareCents),
          roundTrip:
            passenger.defaultRoundTripFareCents === null
              ? ''
              : formatCentsInput(passenger.defaultRoundTripFareCents),
          active: passenger.active,
        }
      } else {
        resetPassengerForm()
      }
      showPassengerForm.value = true
    }

    async function savePassenger() {
      const name = passengerForm.value.name.trim()
      const oneWay = dollarsToCents(passengerForm.value.oneWay)
      const roundTrip = dollarsToCents(passengerForm.value.roundTrip)
      if (
        !name ||
        (passengerForm.value.oneWay !== '' && oneWay === null) ||
        (passengerForm.value.roundTrip !== '' && roundTrip === null)
      ) {
        showToast(t('trips.invalidPassenger'))
        return
      }

      const existing = passengers.value.find(
        (passenger) => passenger.id === editingPassengerId.value,
      )
      const saved = await passengerRepository.save(
        createPassenger({
          ...existing,
          id: editingPassengerId.value || undefined,
          name,
          active: passengerForm.value.active,
          defaultOneWayFareCents: oneWay,
          defaultRoundTripFareCents: roundTrip,
        }),
      )
      await refreshData()
      showPassengerForm.value = false
      resetPassengerForm()
      showToast(t('trips.passengerSaved'))

      const changedModes = [
        ['ONE_WAY', 'defaultOneWayFareCents'],
        ['ROUND_TRIP', 'defaultRoundTripFareCents'],
      ]
        .filter(([, field]) => existing?.[field] !== saved[field])
        .map(([mode]) => mode)
      const candidates = getFareBackfillCandidates(
        trips.value,
        saved,
        weekRange.value,
        changedModes,
      )
      if (!candidates.length) return
      const fareDetails = [
        ...new Set(
          candidates.map((item) => `${modeLabel(item.mode)} ${displayAud(item.fareCents)}`),
        ),
      ]
      try {
        await showConfirmDialog({
          title: t('trips.backfillTitle'),
          message: t('trips.backfillMessage', {
            start: weekRange.value.start,
            end: weekRange.value.end,
            count: candidates.length,
            fares: joinList(fareDetails),
          }),
          confirmButtonText: t('trips.backfillConfirm'),
        })
        const updated = applyFareBackfill(trips.value, saved.id, candidates)
        for (let index = 0; index < updated.length; index++) {
          if (updated[index] !== trips.value[index]) await tripRepository.save(updated[index])
        }
        await refreshData()
        showToast(t('trips.backfilled', { count: candidates.length }))
      } catch {
        // Cancelling leaves existing trips unchanged; the new passenger default remains saved.
      }
    }

    function resetTripForm() {
      editingTripId.value = null
      tripForm.value = { date: getTodayDate(), type: 'WORK', tripMode: 'ONE_WAY', note: '' }
      selectedPassengerIds.value = []
      chargeForms.value = []
    }

    function openTripForm(trip, passengerId = null, options = {}) {
      if (trip) {
        editingTripId.value = trip.id
        tripForm.value = {
          date: trip.date,
          type: trip.type,
          tripMode: trip.tripMode,
          note: trip.note || '',
        }
        selectedPassengerIds.value = trip.charges.map((charge) => charge.passengerId)
        chargeForms.value = trip.charges.map((charge) => ({
          passengerId: charge.passengerId,
          amount: formatCentsInput(charge.amountCents),
          amountStatus: charge.amountStatus,
          paymentStatus: charge.paymentStatus,
          paidAt: charge.paidAt || '',
        }))
      } else {
        resetTripForm()
        tripForm.value.date = options.date || selectedWeekDate.value
        if (passengerId) selectedPassengerIds.value = [passengerId]
      }
      showTripForm.value = true
    }

    function refreshChargeForms(useDefaults = true) {
      chargeForms.value = selectedPassengerIds.value.map((passengerId) => {
        const existing = chargeForms.value.find((charge) => charge.passengerId === passengerId)
        if (existing) return existing
        const passenger = passengers.value.find((item) => item.id === passengerId)
        const defaultFare = useDefaults
          ? getPassengerDefaultFareCents(passenger, tripForm.value.tripMode)
          : null
        return {
          passengerId,
          amount: defaultFare === null ? '' : formatCentsInput(defaultFare),
          amountStatus: defaultFare === null ? 'UNSET' : 'DEFAULT',
          paymentStatus: 'PENDING',
          paidAt: '',
        }
      })
    }

    function setChargeAmount(charge, value) {
      charge.amount = value
      const cents = dollarsToCents(value)
      charge.amountStatus = value === '' ? 'UNSET' : cents === 0 ? 'FREE' : 'CUSTOM'
    }

    function setPaymentStatus(charge, status) {
      charge.paymentStatus = status
      if (status === 'PAID' && !charge.paidAt) charge.paidAt = getTodayDate()
    }

    watch(selectedPassengerIds, () => refreshChargeForms(), { deep: true })
    watch(
      () => tripForm.value.tripMode,
      () => {
        if (editingTripId.value) return
        chargeForms.value = chargeForms.value.map((charge) => {
          if (charge.amountStatus === 'CUSTOM' || charge.amountStatus === 'FREE') return charge
          const passenger = passengers.value.find((item) => item.id === charge.passengerId)
          const defaultFare = getPassengerDefaultFareCents(passenger, tripForm.value.tripMode)
          return {
            ...charge,
            amount: defaultFare === null ? '' : formatCentsInput(defaultFare),
            amountStatus: defaultFare === null ? 'UNSET' : 'DEFAULT',
          }
        })
      },
    )

    async function saveTrip() {
      if (!tripForm.value.date || selectedPassengerIds.value.length === 0) {
        showToast(t('trips.needDateAndPassenger'))
        return
      }
      const charges = chargeForms.value.map((charge) => ({
        passengerId: charge.passengerId,
        amountCents: charge.amountStatus === 'UNSET' ? 0 : dollarsToCents(charge.amount),
        amountStatus: charge.amountStatus,
        paymentStatus: charge.paymentStatus,
        paidAt: charge.paymentStatus === 'PAID' ? charge.paidAt : undefined,
      }))
      if (charges.some((charge) => charge.amountCents === null)) {
        showToast(t('trips.invalidCharge'))
        return
      }
      if (
        charges.some((charge) => charge.paymentStatus === 'PAID' && charge.amountStatus === 'UNSET')
      ) {
        showToast(t('trips.paidNeedsAmount'))
        return
      }
      if (
        charges.some((charge) => charge.paymentStatus === 'PAID' && !parseLocalDate(charge.paidAt))
      ) {
        showToast(t('trips.paidNeedsDate'))
        return
      }
      const existing = trips.value.find((trip) => trip.id === editingTripId.value)
      await tripRepository.save(
        createTrip({
          ...existing,
          id: editingTripId.value || undefined,
          ...tripForm.value,
          charges,
        }),
      )
      await refreshData()
      showTripForm.value = false
      resetTripForm()
      showToast(t('trips.tripSaved'))
    }

    async function removeTrip(trip) {
      try {
        await showConfirmDialog({
          title: t('trips.deleteTitle'),
          message:
            t('trips.deleteMessage', { date: trip.date }) +
            (trip.charges.some((charge) => getChargeReceivedCents(charge) > 0)
              ? t('trips.deleteWithPayments')
              : ''),
        })
        await tripRepository.remove(trip.id)
        await refreshData()
        showToast(t('trips.deleted'))
      } catch (error) {
        if (error !== 'cancel') showToast(localizeMessage(error.message))
      }
    }

    function getPassengerName(passengerId) {
      return (
        passengers.value.find((passenger) => passenger.id === passengerId)?.name ||
        t('trips.inactivePassenger')
      )
    }

    function getTripTotalCents(trip) {
      return trip.charges.reduce((total, charge) => total + charge.amountCents, 0)
    }

    function openPaymentForm(trip, charge) {
      paymentTripId.value = trip.id
      paymentPassengerId.value = charge.passengerId
      paymentRemainingCents.value = charge.amountCents - getChargeReceivedCents(charge)
      paymentForm.value = {
        paidAt: getTodayDate(),
        amount: formatCentsInput(paymentRemainingCents.value),
      }
      showPaymentForm.value = true
    }

    async function savePayment() {
      const amountCents = dollarsToCents(paymentForm.value.amount)
      if (
        !parseLocalDate(paymentForm.value.paidAt) ||
        !Number.isSafeInteger(amountCents) ||
        amountCents <= 0 ||
        amountCents > paymentRemainingCents.value
      ) {
        showToast(t('trips.invalidPayment'))
        return
      }
      try {
        await tripRepository.addPayment(paymentTripId.value, paymentPassengerId.value, {
          paidAt: paymentForm.value.paidAt,
          amountCents,
        })
        showPaymentForm.value = false
        await refreshData()
        showToast(t('trips.paymentSaved'))
      } catch (error) {
        showToast(localizeMessage(error.message))
      }
    }

    let unsubscribeLedger = null
    onMounted(() => {
      unsubscribeLedger = subscribeToLedgerChanges(() =>
        refreshData().catch((error) => showToast(localizeMessage(error.message))),
      )
      refreshData().catch((error) => showToast(localizeMessage(error.message)))
    })
    onUnmounted(() => unsubscribeLedger?.())
    watch(authToken, () => {
      passengers.value = []
      trips.value = []
      refreshData().catch((error) => showToast(localizeMessage(error.message)))
    })

    // 讓首頁快捷操作可以直接打開新增表單
    expose({ openTripForm })

    return () => (
      <section className="trip-page app-page">
        <header className="trip-page__header app-page__header">
          <div>
            <h1>{t('trips.title')}</h1>
            <p>{t('trips.subtitle')}</p>
          </div>
          <div className="header-actions">
            <Button plain type="primary" size="small" onClick={() => openPassengerForm()}>
              {t('trips.addPassenger')}
            </Button>
            <Button
              type="primary"
              size="small"
              icon="plus"
              disabled={activePassengers.value.length === 0}
              onClick={() => startNewTrip()}
              className="app-page__action"
            >
              {t('trips.addTrip')}
            </Button>
          </div>
        </header>
        <section aria-labelledby="overview-title" className="overview app-page__card">
          <div className="overview__top">
            <div>
              <h2 id="overview-title">{t('trips.thisWeek')}</h2>
            </div>
            <button type="button" onClick={selectCurrentWeek} className="today-link">
              {t('expenses.backToThisWeek')}
            </button>
          </div>
          <div aria-label={t('expenses.switchWeekAria')} className="week-switcher">
            <button
              type="button"
              aria-label={t('common.previousWeek')}
              onClick={() => moveWeek(-1)}
            >
              <Icon name="arrow-left" />
            </button>
            <div className="week-switcher__label">
              <strong>{weekLabel.value}</strong>
              <span>{t('expenses.monToSun')}</span>
            </div>
            <button type="button" aria-label={t('common.nextWeek')} onClick={() => moveWeek(1)}>
              <Icon name="arrow" />
            </button>
          </div>
          {Boolean(weeklyTrips.value.length) && (
            <div className="overview__hero">
              <span>{t('trips.receivable')}</span>
              <strong>{displayAud(stats.value.receivableCents)}</strong>
              <small>{t('trips.agreedFares')}</small>
            </div>
          )}
          {weeklyTrips.value.length ? (
            <div className="summary-grid">
              <div className="summary-stat summary-stat--paid">
                <span aria-hidden="true" className="stat-dot" />
                <div>
                  <span>{t('trips.received')}</span>
                  <strong>{displayAud(stats.value.paidCents)}</strong>
                </div>
              </div>
              <div className="summary-stat summary-stat--pending">
                <span aria-hidden="true" className="stat-dot" />
                <div>
                  <span>{t('trips.pending')}</span>
                  <strong>{displayAud(stats.value.pendingCents)}</strong>
                </div>
              </div>
            </div>
          ) : (
            <p className="overview__empty">{t('trips.noTrips')}</p>
          )}
        </section>
        <section aria-labelledby="quick-people-title" className="trip-section quick-people">
          <div className="section-heading">
            <h2 id="quick-people-title">{t('trips.frequentPassengers')}</h2>
          </div>
          {!activePassengers.value.length ? (
            <p className="overview__empty">{t('trips.addPassengerFirst')}</p>
          ) : (
            <div className="quick-people__list">
              {each(activePassengers.value, (passenger) => (
                <div key={passenger.id} className="quick-person app-page__card">
                  <div>
                    <strong>{passenger.name}</strong>
                    <small>
                      {t('trips.defaultFares', {
                        oneWay:
                          passenger.defaultOneWayFareCents === null
                            ? t('trips.notSet')
                            : displayAud(passenger.defaultOneWayFareCents),
                        roundTrip:
                          passenger.defaultRoundTripFareCents === null
                            ? t('trips.notSet')
                            : displayAud(passenger.defaultRoundTripFareCents),
                      })}
                    </small>
                  </div>
                  <button type="button" onClick={() => startNewTrip(passenger.id)}>
                    {t('trips.addTrip')}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
        <section aria-labelledby="trips-title" className="trip-section">
          <div className="section-heading">
            <div>
              <h2 id="trips-title">
                {t('trips.weekTrips')}{' '}
                <span className="section-count">{filteredWeeklyTrips.value.length}</span>
              </h2>
            </div>
            <select
              value={selectedPassengerFilter.value ?? ''}
              onChange={(event) => {
                selectedPassengerFilter.value = event.target.value
              }}
              aria-label={t('trips.filterAria')}
              className="passenger-filter"
            >
              <option value="all">{t('trips.allPassengers')}</option>
              {each(passengers.value, (passenger) => (
                <option key={passenger.id} value={passenger.id}>
                  {passenger.name}
                </option>
              ))}
            </select>
          </div>
          {filteredWeeklyTrips.value.length === 0 && (
            <div className="empty-card">
              <strong>
                {selectedPassengerFilter.value === 'all'
                  ? t('trips.noTrips')
                  : t('trips.noMatching')}
              </strong>
              <span>
                {activePassengers.value.length
                  ? t('trips.switchHint')
                  : t('trips.addPassengerHint')}
              </span>
            </div>
          )}
          {each(filteredWeeklyTrips.value, (trip) => (
            <article key={trip.id} className="trip-card">
              <div className="trip-card__top">
                <div>
                  <span className="trip-card__date">{trip.date}</span>
                  <div className="trip-card__meta">
                    {typeLabel(trip.type)} · {modeLabel(trip.tripMode)} ·{' '}
                    {t('trips.passengerCount', { count: trip.charges.length })}
                  </div>
                </div>
                <strong className="trip-card__amount">{displayAud(getTripTotalCents(trip))}</strong>
              </div>
              <div className="trip-card__charges">
                {each(trip.charges, (charge) => (
                  <div key={charge.passengerId} className="charge-row">
                    <span className="charge-row__name">{getPassengerName(charge.passengerId)}</span>
                    <span className="charge-row__amount">
                      {charge.amountStatus === 'UNSET'
                        ? t('trips.unsetFare')
                        : displayAud(charge.amountCents)}
                    </span>
                    <span
                      className={cx([
                        'status-pill',
                        charge.paymentStatus === 'PAID'
                          ? 'status-pill--paid'
                          : 'status-pill--pending',
                      ])}
                    >
                      {charge.paymentStatus === 'PAID'
                        ? t('trips.received')
                        : charge.paymentStatus === 'PARTIAL'
                          ? t('trips.partial')
                          : t('trips.pending')}
                    </span>
                    {charge.paymentStatus === 'PARTIAL' && (
                      <small>
                        {t('trips.partialDetail', {
                          received: displayAud(getChargeReceivedCents(charge)),
                          pending: displayAud(charge.amountCents - getChargeReceivedCents(charge)),
                        })}
                      </small>
                    )}
                    {Boolean(
                      authToken.value && charge.amountCents > getChargeReceivedCents(charge),
                    ) && (
                      <Button
                        size="small"
                        plain
                        type="primary"
                        onClick={() => openPaymentForm(trip, charge)}
                      >
                        {t('trips.recordPayment')}
                      </Button>
                    )}
                  </div>
                ))}
              </div>
              {Boolean(trip.note) && (
                <p className="trip-card__note">{t('trips.noteLine', { text: trip.note })}</p>
              )}
              <div className="trip-card__actions">
                <button type="button" onClick={() => openTripForm(trip)}>
                  <Icon name="edit" /> {t('trips.editTrip')}
                </button>
                <button
                  type="button"
                  onClick={() => removeTrip(trip)}
                  className="trip-card__delete"
                >
                  {t('common.delete')}
                </button>
              </div>
            </article>
          ))}
        </section>
        {Boolean(stats.value.outstandingByPassenger.length) && (
          <section aria-labelledby="pending-title" className="trip-section">
            <div className="section-heading">
              <div>
                <h2 id="pending-title">{t('trips.pendingTitle')}</h2>
              </div>
            </div>
            <div className="pending-list">
              {each(stats.value.outstandingByPassenger, (summary) => (
                <div key={summary.passengerId} className="pending-list__row">
                  <span>{summary.passengerName}</span>
                  <strong>{displayAud(summary.pendingCents)}</strong>
                </div>
              ))}
            </div>
          </section>
        )}
        <section aria-labelledby="people-title" className="trip-section people-section">
          <button
            type="button"
            aria-expanded={showPassengerManager.value}
            onClick={() => {
              showPassengerManager.value = !showPassengerManager.value
            }}
            className="people-toggle"
          >
            <span className="people-toggle__icon">
              <Icon name="friends-o" />
            </span>
            <span className="people-toggle__text">
              <strong id="people-title">{t('trips.frequentPassengers')}</strong>
              <small>{t('trips.activeCount', { count: activePassengers.value.length })}</small>
            </span>
            <Icon name={showPassengerManager.value ? 'arrow-up' : 'arrow-down'} />
          </button>
          {Boolean(showPassengerManager.value) && (
            <div className="people-content">
              <Button
                block
                plain
                type="primary"
                icon="plus"
                onClick={() => openPassengerForm()}
                className="add-person-button"
              >
                {t('trips.addPassenger')}
              </Button>
              {passengers.value.length === 0 && (
                <div className="people-empty">{t('trips.noPassengers')}</div>
              )}
              {each(passengers.value, (passenger) => (
                <button
                  key={passenger.id}
                  type="button"
                  onClick={() => openPassengerForm(passenger)}
                  className="person-row"
                >
                  <span className="person-row__avatar">
                    {passenger.name.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="person-row__body">
                    <strong>{passenger.name}</strong>
                    <small>
                      {passenger.active
                        ? t('trips.defaultFares', {
                            oneWay:
                              passenger.defaultOneWayFareCents === null
                                ? t('trips.notSet')
                                : displayAud(passenger.defaultOneWayFareCents),
                            roundTrip:
                              passenger.defaultRoundTripFareCents === null
                                ? t('trips.notSet')
                                : displayAud(passenger.defaultRoundTripFareCents),
                          })
                        : t('trips.inactiveKept')}
                    </small>
                  </span>
                  <Icon name="arrow" />
                </button>
              ))}
            </div>
          )}
        </section>
        {Boolean(stats.value.passengerSummaries.length) && (
          <section aria-labelledby="passenger-stats-title" className="trip-section">
            <div className="section-heading">
              <div>
                <h2 id="passenger-stats-title">{t('trips.passengerStats')}</h2>
              </div>
            </div>
            <div className="passenger-stats">
              {each(stats.value.passengerSummaries, (summary) => (
                <div key={summary.passengerId} className="passenger-stats__row">
                  <span>
                    <strong>{summary.passengerName}</strong>
                    <small>{t('trips.tripCount', { count: summary.tripCount })}</small>
                  </span>
                  <span>{displayAud(summary.totalCents)}</span>
                </div>
              ))}
            </div>
          </section>
        )}
        <Popup
          show={showPassengerForm.value}
          onUpdateShow={(value) => {
            showPassengerForm.value = value
          }}
          teleport="body"
          position="bottom"
          round
          safeAreaInsetBottom
        >
          <form onSubmit={prevent(savePassenger)} className="sheet-form">
            <div className="sheet-header">
              <div>
                <h2>
                  {editingPassengerId.value ? t('trips.editPassenger') : t('trips.addPassenger')}
                </h2>
              </div>
              <button
                type="button"
                aria-label={t('common.close')}
                onClick={() => {
                  showPassengerForm.value = false
                }}
              >
                <Icon name="cross" />
              </button>
            </div>
            <div className="sheet-scroll">
              <p className="sheet-note">{t('trips.prefillNote')}</p>
              <CellGroup inset>
                <Field
                  modelValue={passengerForm.value.name}
                  onUpdateModelValue={(value) => {
                    passengerForm.value.name = value
                  }}
                  label={t('trips.passengerName')}
                  placeholder={t('trips.namePlaceholder')}
                  required
                  clearable
                />
                <Field
                  modelValue={passengerForm.value.oneWay}
                  onUpdateModelValue={(value) => {
                    passengerForm.value.oneWay = value
                  }}
                  label={t('trips.oneWayAud')}
                  type="number"
                  inputmode="decimal"
                  placeholder="0.00"
                />
                <Field
                  modelValue={passengerForm.value.roundTrip}
                  onUpdateModelValue={(value) => {
                    passengerForm.value.roundTrip = value
                  }}
                  label={t('trips.roundTripAud')}
                  type="number"
                  inputmode="decimal"
                  placeholder="0.00"
                />
                {Boolean(editingPassengerId.value) && (
                  <Cell
                    title={t('trips.active')}
                    label={t('trips.inactiveHint')}
                    slots={{
                      'right-icon': () => (
                        <Switch
                          modelValue={passengerForm.value.active}
                          onUpdateModelValue={(value) => {
                            passengerForm.value.active = value
                          }}
                          size="22"
                        />
                      ),
                    }}
                  />
                )}
              </CellGroup>
            </div>
            <div className="sheet-footer">
              <Button block type="primary" nativeType="submit">
                {t('trips.savePassenger')}
              </Button>
            </div>
          </form>
        </Popup>
        <Popup
          show={showTripForm.value}
          onUpdateShow={(value) => {
            showTripForm.value = value
          }}
          teleport="body"
          position="bottom"
          round
          safeAreaInsetBottom
        >
          <form onSubmit={prevent(saveTrip)} className="sheet-form">
            <div className="sheet-header">
              <div>
                <h2>{editingTripId.value ? t('trips.editTrip') : t('trips.newTrip')}</h2>
              </div>
              <button
                type="button"
                aria-label={t('common.close')}
                onClick={() => {
                  showTripForm.value = false
                }}
              >
                <Icon name="cross" />
              </button>
            </div>
            <div className="sheet-scroll">
              <div className="form-step">
                <span className="step-number">1</span>
                <h3>{t('trips.tripInfo')}</h3>
              </div>
              <CellGroup inset>
                <Field
                  modelValue={tripForm.value.date}
                  onUpdateModelValue={(value) => {
                    tripForm.value.date = value
                  }}
                  label={t('common.date')}
                  type="date"
                  required
                />
              </CellGroup>
              <p className="field-label">{t('trips.tripType')}</p>
              <RadioGroup
                modelValue={tripForm.value.type}
                onUpdateModelValue={(value) => {
                  tripForm.value.type = value
                }}
                className="choice-grid"
              >
                {(group) => (
                  <>
                    <Radio group={group} name="WORK">
                      {typeLabel('WORK')}
                    </Radio>
                    <Radio group={group} name="LEISURE">
                      {typeLabel('LEISURE')}
                    </Radio>
                    <Radio group={group} name="OTHER">
                      {typeLabel('OTHER')}
                    </Radio>
                  </>
                )}
              </RadioGroup>
              <p className="field-label">{t('trips.tripMode')}</p>
              <RadioGroup
                modelValue={tripForm.value.tripMode}
                onUpdateModelValue={(value) => {
                  tripForm.value.tripMode = value
                }}
                className="choice-grid"
              >
                {(group) => (
                  <>
                    <Radio group={group} name="ONE_WAY">
                      {modeLabel('ONE_WAY')}
                    </Radio>
                    <Radio group={group} name="ROUND_TRIP">
                      {modeLabel('ROUND_TRIP')}
                    </Radio>
                    <Radio group={group} name="CUSTOM">
                      {modeLabel('CUSTOM')}
                    </Radio>
                  </>
                )}
              </RadioGroup>
              <div className="form-step">
                <span className="step-number">2</span>
                <h3>{t('trips.choosePassengers')}</h3>
                <small>
                  {t('trips.selectedCount', { count: selectedPassengerIds.value.length })}
                </small>
              </div>
              {activePassengers.value.length === 0 ? (
                <div className="form-hint">{t('trips.addPassengersFirst')}</div>
              ) : (
                <CheckboxGroup
                  modelValue={selectedPassengerIds.value}
                  onUpdateModelValue={(value) => {
                    selectedPassengerIds.value = value
                  }}
                  className="person-choices"
                >
                  {(group) => (
                    <>
                      {each(activePassengers.value, (passenger) => (
                        <Checkbox group={group} key={passenger.id} name={passenger.id}>
                          {passenger.name}
                        </Checkbox>
                      ))}
                    </>
                  )}
                </CheckboxGroup>
              )}
              {Boolean(chargeForms.value.length) && (
                <>
                  <div className="form-step">
                    <span className="step-number">3</span>
                    <h3>{t('trips.amountAndPayment')}</h3>
                  </div>
                  <div className="charge-editor">
                    {each(chargeForms.value, (charge) => (
                      <div key={charge.passengerId} className="charge-editor__row">
                        <strong>
                          {t('trips.passengerLabel', {
                            name: getPassengerName(charge.passengerId),
                          })}
                        </strong>
                        <Field
                          modelValue={charge.amount}
                          type="number"
                          inputmode="decimal"
                          label="AUD $"
                          placeholder={t('trips.amountPlaceholder')}
                          onUpdateModelValue={(event) => setChargeAmount(charge, event)}
                        />
                        {charge.paymentStatus === 'PARTIAL' ? (
                          <p className="partial-note">{t('trips.partiallyPaidHint')}</p>
                        ) : (
                          <RadioGroup
                            modelValue={charge.paymentStatus}
                            onUpdateModelValue={(event) => setPaymentStatus(charge, event)}
                            className="payment-choices"
                          >
                            {(group) => (
                              <>
                                <Radio group={group} name="PENDING">
                                  {t('trips.pending')}
                                </Radio>
                                <Radio group={group} name="PAID">
                                  {t('trips.received')}
                                </Radio>
                              </>
                            )}
                          </RadioGroup>
                        )}
                        {charge.paymentStatus === 'PAID' && (
                          <Field
                            modelValue={charge.paidAt}
                            onUpdateModelValue={(value) => {
                              charge.paidAt = value
                            }}
                            type="date"
                            label={t('trips.paymentDate')}
                          />
                        )}
                      </div>
                    ))}
                  </div>
                </>
              )}
              <CellGroup inset className="note-field">
                <Field
                  modelValue={tripForm.value.note}
                  onUpdateModelValue={(value) => {
                    tripForm.value.note = value
                  }}
                  label={t('common.note')}
                  type="textarea"
                  autosize
                  placeholder={t('trips.notePlaceholder')}
                  clearable
                />
              </CellGroup>
            </div>
            <div className="sheet-footer">
              <Button block type="primary" nativeType="submit">
                {editingTripId.value ? t('expenses.saveChanges') : t('trips.saveTrip')}
              </Button>
            </div>
          </form>
        </Popup>
        <Popup
          show={showPaymentForm.value}
          onUpdateShow={(value) => {
            showPaymentForm.value = value
          }}
          teleport="body"
          position="bottom"
          round
          safeAreaInsetBottom
        >
          <form onSubmit={prevent(savePayment)} className="sheet-form">
            <h2>{t('trips.paymentTitle')}</h2>
            <p>{t('trips.remaining', { amount: displayAud(paymentRemainingCents.value) })}</p>
            <Field
              modelValue={paymentForm.value.paidAt}
              onUpdateModelValue={(value) => {
                paymentForm.value.paidAt = value
              }}
              label={t('trips.paymentDate')}
              type="date"
              required
            />
            <Field
              modelValue={paymentForm.value.amount}
              onUpdateModelValue={(value) => {
                paymentForm.value.amount = value
              }}
              label={t('trips.paymentAmount')}
              type="number"
              required
            />
            <div className="sheet-footer">
              <Button block type="primary" nativeType="submit">
                {t('trips.savePayment')}
              </Button>
            </div>
          </form>
        </Popup>
      </section>
    )
  },
  { name: 'TripTracker' },
)
