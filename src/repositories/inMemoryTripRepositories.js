/**
 * 訪客用的記憶體儲存。可傳入初始資料與 onChange（見 inMemoryExpenseRepository.js）；
 * 沒有傳入時，關閉或重新整理就清除。
 * @param {any[]} [initialPassengers]
 * @param {(passengers: any[]) => void} [onChange]
 */
export function createInMemoryPassengerRepository(initialPassengers = [], onChange = () => {}) {
  let passengers = [...initialPassengers]
  return {
    async list() {
      return [...passengers]
    },
    async save(passenger) {
      const index = passengers.findIndex((item) => item.id === passenger.id)
      passengers =
        index === -1
          ? [...passengers, passenger]
          : passengers.map((item) => (item.id === passenger.id ? passenger : item))
      onChange([...passengers])
      return passenger
    },
    reset() {
      passengers = []
    },
  }
}

/**
 * @param {any[]} [initialTrips]
 * @param {(trips: any[]) => void} [onChange]
 */
export function createInMemoryTripRepository(initialTrips = [], onChange = () => {}) {
  let trips = [...initialTrips]
  return {
    async list() {
      return [...trips]
    },
    async listByDateRange(start, end) {
      return trips.filter((trip) => trip.date >= start && trip.date <= end)
    },
    async save(trip) {
      const index = trips.findIndex((item) => item.id === trip.id)
      trips =
        index === -1 ? [...trips, trip] : trips.map((item) => (item.id === trip.id ? trip : item))
      onChange([...trips])
      return trip
    },
    async remove(id) {
      trips = trips.filter((trip) => trip.id !== id)
      onChange([...trips])
    },
    reset() {
      trips = []
    },
  }
}
