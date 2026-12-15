// One GIS client per document. Every displayed button has its own state, including
// a new button for re-confirmation. A previous popup cannot act on the current UI.
const languages = { 'zh-TW': 'zh_TW', 'en-AU': 'en', ja: 'ja', ko: 'ko' }
let pending
let initializedClient
let active

function loadIdentityServices() {
  if (pending) return pending
  pending = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    const timeout = setTimeout(fail, 15000)
    function cleanup() {
      clearTimeout(timeout)
      script.onload = script.onerror = null
    }
    function fail() {
      cleanup()
      script.remove()
      pending = undefined
      reject(new Error('GIS_UNAVAILABLE'))
    }
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = script.defer = true
    script.referrerPolicy = 'strict-origin-when-cross-origin'
    script.onerror = fail
    script.onload = () => {
      const id = globalThis.google?.accounts?.id
      if (!id?.initialize || !id?.renderButton) return fail()
      cleanup()
      resolve(id)
    }
    document.head.appendChild(script)
  })
  return pending
}

function receiveCredential(response) {
  if (!active || response?.state !== active.state) return
  const button = active
  active = undefined
  if (typeof response.credential === 'string' && response.credential) {
    button.onCredential(response.credential)
  } else {
    button.onError?.()
  }
}

/**
 * @param {HTMLElement} element
 * @param {{clientId:string, onCredential:(credential:string)=>void, onError?:()=>void,
 *          locale:string, width:number, signal?:AbortSignal}} options
 */
export async function renderGoogleButton(
  element,
  { clientId, onCredential, onError, locale, width, signal },
) {
  if (!clientId || signal?.aborted) return
  const state = globalThis.crypto.randomUUID()
  active = { state, onCredential, onError }
  const cancel = () => {
    if (active?.state === state) active = undefined
  }
  signal?.addEventListener('abort', cancel, { once: true })
  try {
    const id = await loadIdentityServices()
    if (active?.state !== state) return
    if (!initializedClient) {
      id.initialize({ client_id: clientId, callback: receiveCredential, ux_mode: 'popup' })
      initializedClient = clientId
    }
    if (clientId !== initializedClient) throw new Error('GIS_CLIENT_CHANGED')
    element.replaceChildren()
    id.renderButton(element, {
      type: 'standard',
      theme: 'outline',
      size: 'large',
      text: 'continue_with',
      shape: 'pill',
      width: Math.min(400, Math.floor(width)),
      locale: languages[locale] || 'en',
      state,
    })
  } catch (failure) {
    cancel()
    throw failure
  }
}
