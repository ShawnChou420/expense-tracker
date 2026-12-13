import { apiRequest, authToken } from '../services/authSession.js'

/** @param {string} path @param {string} [method] @param {unknown} [body] */
async function member(path, method = 'GET', body = undefined) {
  const identity = authToken.value
  if (!identity) throw new Error('AUTH_REQUIRED')
  const result = await apiRequest('/autopay' + path, { method, body })
  if (identity !== authToken.value) throw new Error('SESSION_CHANGED')
  return result
}

const id = (value) => encodeURIComponent(String(value))

// The browser never receives a device key. Only the native action exchanges a one-time code.
export const autoPayRepository = {
  status: () => member('/status'),
  inbox: (offset = 0, compact = false) =>
    member('/inbox?offset=' + Math.max(0, offset) + '&compact=' + Boolean(compact)),
  installOpened: () => member('/installation-opened', 'POST'),
  issue: (label, replacesId) => member('/pairing-codes', 'POST', { label, replacesId }),
  cancel: (codeId) => member('/pairing-codes/' + id(codeId), 'DELETE'),
  revoke: (deviceId) => member('/devices/' + id(deviceId), 'DELETE'),
  direct: (deviceId, directBook) => member('/devices/' + id(deviceId), 'PATCH', { directBook }),
  confirm: (eventId, review) => member('/events/' + id(eventId) + '/confirm', 'POST', review),
  dismiss: (eventId) => member('/events/' + id(eventId) + '/dismiss', 'POST'),
  undo: (eventId) => member('/events/' + id(eventId) + '/undo', 'POST'),
}
