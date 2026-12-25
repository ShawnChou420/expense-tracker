import { onScopeDispose, ref, watch } from '../lib/state.js'
import {
  buildFuelQueryPath,
  isValidPostcode,
  normalizeFuelPrefs,
  supportedPostcode,
} from '../domain/fuel.js'
import { fuelRepository } from '../repositories/fuelRepository.js'
import { userSeq } from '../services/authSession.js'

function currentPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('noGeolocation'))
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude }),
      (err) => reject(new Error(err.code === 1 ? 'permissionDenied' : 'locationFailed')),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 },
    )
  })
}

// One instance per visible card. Only fuel type and location preference survive unmount.
export function useFuelPrices({
  repository = fuelRepository,
  locate = currentPosition,
  owner = userSeq,
  preview = false,
} = {}) {
  const prefs = ref(normalizeFuelPrefs(preview ? null : repository.loadPrefs()))
  const postcodeDraft = ref(prefs.value.postcode)
  const editing = ref(prefs.value.mode !== 'POSTCODE' || !prefs.value.postcode)
  const loading = ref(false)
  const locating = ref(false)
  const temporary = ref(false)
  const result = ref(null)
  const error = ref('')
  let coordinates = null
  let generation = 0
  let pending = null
  let active = !preview

  function invalidate() {
    generation++
    pending = null
    loading.value = locating.value = false
    result.value = null
    error.value = ''
  }
  function dispose() {
    active = false
    coordinates = null
    invalidate()
  }
  onScopeDispose(dispose)
  watch(owner, dispose, { flush: 'sync' })

  function change(next) {
    prefs.value = normalizeFuelPrefs({ ...prefs.value, ...next })
    temporary.value = repository.savePrefs(prefs.value) === false
  }
  function load() {
    if (!active || editing.value) return
    const { fuelType, mode, postcode } = prefs.value
    if (mode === 'POSTCODE' && !supportedPostcode(postcode)) {
      invalidate()
      error.value = 'unsupported'
      return
    }
    const query = mode === 'POSTCODE' ? { fuelType, postcode } : { fuelType, ...coordinates }
    const path = buildFuelQueryPath(query)
    if (!path) return
    if (pending?.path === path) return pending.promise
    invalidate()
    const request = generation
    loading.value = true
    const promise = repository
      .nearby(query)
      .then((data) => {
        if (request !== generation) return
        if (!Array.isArray(data?.stations) || (data.fuelType && data.fuelType !== fuelType))
          throw new Error()
        const stations = data.stations
          .filter((s) => Number.isSafeInteger(s?.priceTenths) && s.priceTenths > 0)
          .sort((a, b) => a.priceTenths - b.priceTenths)
          .slice(0, 3)
        if (data.stations.length && !stations.length) throw new Error()
        result.value = { ...data, stations }
      })
      .catch(() => {
        if (request === generation) error.value = 'unavailable'
      })
      .finally(() => {
        if (request === generation) {
          pending = null
          loading.value = false
        }
      })
    pending = { path, promise }
    return promise
  }
  function chooseFuel(fuelType) {
    if (!active || prefs.value.fuelType === fuelType) return
    change({ fuelType })
    return load()
  }
  function editLocation() {
    invalidate()
    editing.value = true
  }
  function usePostcode() {
    if (!active) return
    const postcode = postcodeDraft.value.trim()
    if (!isValidPostcode(postcode)) {
      error.value = 'postcodeInvalid'
      return
    }
    coordinates = null
    change({ mode: 'POSTCODE', postcode })
    editing.value = false
    return load()
  }
  async function useCurrentLocation() {
    if (!active || locating.value) return
    invalidate()
    const request = generation
    locating.value = true
    try {
      const point = await locate()
      if (request !== generation) return
      coordinates = point
      change({ mode: 'GPS' })
      editing.value = false
      return load()
    } catch (reason) {
      if (request !== generation) return
      error.value = ['noGeolocation', 'locationFailed'].includes(reason?.message)
        ? reason.message
        : 'permissionDenied'
      editing.value = true
    } finally {
      if (request === generation) locating.value = false
    }
  }
  return {
    prefs,
    editing,
    postcodeDraft,
    result,
    loading,
    locating,
    temporary,
    error,
    chooseFuel,
    editLocation,
    usePostcode,
    useCurrentLocation,
    load,
  }
}
