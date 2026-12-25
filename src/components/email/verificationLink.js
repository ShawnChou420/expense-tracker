// Keep the single-use credential out of router state, saved sessions, referrers and analytics.
let pending = ''

export function captureVerificationLink(target = globalThis.window) {
  if (!target || !/^\/verify-email\/?$/.test(target.location.pathname)) return false
  const { hash, search } = target.location
  if (!hash && !search) return Boolean(pending)
  pending = ''
  try {
    target.history.replaceState(target.history.state, '', '/verify-email')
  } catch {
    return false
  }
  const match = /^#token=([a-zA-Z0-9_-]{43})$/.exec(hash)
  if (match) pending = match[1]
  return Boolean(pending)
}

export function takeVerificationLink() {
  captureVerificationLink()
  const token = pending
  pending = ''
  return token
}

export async function postConfirmation(endpoint, token, signal) {
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      body: JSON.stringify({ token }),
      signal,
    })
    const reply = await response.json().catch(() => ({}))
    if (response.ok && typeof reply.changed === 'boolean')
      return reply.changed ? 'changed' : 'success'
    if (response.status === 429) return 'limited'
    if (response.status === 409) return 'conflict'
    if (response.status === 410) {
      if (reply.detail === 'USED') return 'used'
      if (reply.detail === 'EXPIRED') return 'expired'
      if (reply.detail === 'REPLACED') return 'replaced'
    }
    return response.status === 400 || response.status === 410 ? 'invalid' : 'offline'
  } catch {
    return 'offline'
  }
}
