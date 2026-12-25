import { component, cx, each, onMounted, prevent } from '../lib/component.js'
import { computed } from '../lib/state.js'
import { Button, Icon, Skeleton } from '../ui/index.js'
import { FUEL_TYPE_OPTIONS, describeFuelFreshness, fuelFigures } from '../domain/fuel.js'
import { buildDirectionsUrl, stationDestination } from '../domain/navigation.js'
import { useFuelPrices } from '../composables/useFuelPrices.js'
import { HomeDisclosure } from './life/v22/HomeDisclosure.jsx'
import { t } from '../i18n/index.js'
import './FuelPriceCard.scoped.css'

export const FuelPriceCard = component(
  (props, { emit }) => {
    const {
      prefs,
      editing,
      postcodeDraft,
      loading,
      locating,
      temporary,
      result,
      error,
      load,
      chooseFuel,
      editLocation,
      usePostcode,
      useCurrentLocation,
    } = useFuelPrices({ preview: props.preview })
    const stations = computed(() => result.value?.stations ?? [])
    const figures = computed(() => fuelFigures(stations.value, props.hidden))
    const freshness = computed(() => {
      const text = describeFuelFreshness(result.value?.fetchedAt, props.now)
      if (!text) return ''
      const minutes = /^(\d+) 分鐘前更新$/.exec(text)
      const hours = /^(\d+) 小時前更新$/.exec(text)
      if (minutes) return t('fuel.minutesAgo', { minutes: minutes[1] })
      if (hours) return t('fuel.hoursAgo', { hours: hours[1] })
      return t('fuel.justUpdated')
    })
    const locationLabel = computed(() =>
      prefs.value.mode === 'GPS'
        ? t('fuel.nearby5km')
        : t('fuel.postcodeLabel', { postcode: prefs.value.postcode }),
    )

    const grade = computed(() =>
      prefs.value.fuelType === 'DL' ? t('fuel.diesel') : prefs.value.fuelType,
    )
    const title = computed(() => (props.historical ? t('fuel.current') : t('fuel.title')))
    const summary = computed(() => {
      if (props.preview) return '2680 · U91 · ' + t('fuel.lowest', { price: '179.9' })
      if (locating.value) return t('common.loading')
      if (editing.value) return t('fuel.setup')
      const place = prefs.value.mode === 'GPS' ? locationLabel.value : prefs.value.postcode
      const status = error.value
        ? t('fuel.' + error.value)
        : loading.value
          ? t('common.loading')
          : !stations.value.length
            ? t('fuel.noResults')
            : t('fuel.lowest', { price: figures.value.prices[0] })
      return [place, grade.value, status, result.value?.stale ? t('fuel.old') : '']
        .filter(Boolean)
        .join(' · ')
    })
    onMounted(() => {
      if (!props.preview) load()
    })

    return () => (
      <HomeDisclosure
        fixed={!props.home}
        icon="fuel"
        title={title.value}
        expanded={props.expanded}
        onToggle={() => emit('toggle')}
        className={cx('fuel-section', { 'app-page__card': !props.home })}
        slots={{ summary: () => <span className="fuel-summary">{summary.value}</span> }}
      >
        {!props.preview && (
          <div className="fuel-card">
            <div className="fuel-card__head">
              <div className="fuel-card__titles">
                {!editing.value ? (
                  <p>
                    {locationLabel.value} · {grade.value}
                    {Boolean(freshness.value) && <>· {freshness.value}</>}
                  </p>
                ) : (
                  <p>{t('fuel.subtitle')}</p>
                )}
                <p>{t('fuel.device')}</p>
              </div>
            </div>
            <div role="group" aria-label={t('fuel.fuelType')} className="fuel-card__fuels">
              {each(FUEL_TYPE_OPTIONS, (option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={prefs.value.fuelType === option.id}
                  onClick={() => chooseFuel(option.id)}
                  className={cx('fuel-card__fuel', {
                    'is-active': prefs.value.fuelType === option.id,
                  })}
                >
                  {option.id === 'DL' ? t('fuel.diesel') : option.label}
                </button>
              ))}
            </div>
            {Boolean(editing.value) && (
              <form onSubmit={prevent(usePostcode)} className="fuel-card__setup">
                <input
                  value={postcodeDraft.value ?? ''}
                  onChange={(event) => {
                    postcodeDraft.value = event.target.value
                  }}
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  placeholder={t('fuel.postcodeHint')}
                  aria-label={t('fuel.postcode')}
                />
                <Button nativeType="submit" size="small" type="primary">
                  {t('fuel.searchShort')}
                </Button>
                <Button
                  size="small"
                  plain
                  type="primary"
                  icon="aim"
                  loading={locating.value}
                  nativeType="button"
                  onClick={useCurrentLocation}
                >
                  {t('fuel.useMyLocation')}
                </Button>
              </form>
            )}
            {Boolean(error.value) && (
              <p role="alert" className="fuel-card__error">
                {t('fuel.' + error.value)}
              </p>
            )}
            {Boolean(!editing.value && !error.value) && (
              <>
                {loading.value && !result.value ? (
                  <Skeleton row={3} />
                ) : result.value && stations.value.length === 0 ? (
                  <p className="fuel-card__empty">{t('fuel.noPricesNearby')}</p>
                ) : stations.value.length ? (
                  <ol className="fuel-card__list">
                    {each(stations.value, (station, index) => (
                      <li key={`${station.name}-${station.address}`}>
                        <span className={cx('fuel-card__rank', { 'is-best': index === 0 })}>
                          {index + 1}
                        </span>
                        <span className="fuel-card__station">
                          <strong>{station.name}</strong>
                          <small>
                            {Boolean(
                              Number.isFinite(station.distanceKm) && station.distanceKm >= 0,
                            ) && <>{station.distanceKm} km ·</>}{' '}
                            {station.address}
                          </small>
                        </span>
                        <span className="fuel-card__price">
                          <strong>{figures.value.prices[index]}</strong>
                          <small>¢/L</small>
                        </span>
                        {Boolean(buildDirectionsUrl(stationDestination(station))) && (
                          <a
                            href={buildDirectionsUrl(stationDestination(station))}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={t('fuel.navigateTo', { name: station.name })}
                            className="fuel-card__nav"
                          >
                            <Icon name="guide-o" aria-hidden="true" />
                          </a>
                        )}
                      </li>
                    ))}
                  </ol>
                ) : null}
                {Boolean(prefs.value.mode !== 'GPS' && stations.value.length) && (
                  <button
                    type="button"
                    disabled={locating.value}
                    onClick={useCurrentLocation}
                    className="fuel-card__distance"
                  >
                    <Icon name="aim" aria-hidden="true" />
                    {t('fuel.showDistance')}
                  </button>
                )}
                {Boolean(figures.value.gap) && (
                  <p className="fuel-card__hint">
                    {t('fuel.cheaperBy', { gap: figures.value.gap })}
                  </p>
                )}
                {Boolean(result.value?.stale) && (
                  <p className="fuel-card__hint">{t('fuel.stale')}</p>
                )}
              </>
            )}
            {!editing.value && (
              <div className="fuel-card__buttons">
                <button
                  type="button"
                  disabled={loading.value || locating.value}
                  onClick={load}
                  className="et-link"
                >
                  {t(
                    error.value || !stations.value.length || result.value?.stale
                      ? 'common.retry'
                      : 'common.refresh',
                  )}
                </button>
                <button type="button" onClick={editLocation} className="et-link">
                  {t('fuel.changeLocation')}
                </button>
              </div>
            )}
            {Boolean(temporary.value) && (
              <p role="status" className="et-note">
                {t('home.temporary')}
              </p>
            )}
            <p className="fuel-card__source">{t('fuel.source')}</p>
          </div>
        )}
      </HomeDisclosure>
    )
  },
  {
    name: 'FuelPriceCard',
    props: {
      now: undefined,
      historical: false,
      hidden: false,
      preview: false,
      expanded: false,
      home: false,
    },
  },
)
