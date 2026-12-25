import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

describe('Google Identity Services button', () => {
  let scripts, id, render, callback
  const clientId = 'test-client'
  const mount = () => ({ replaceChildren: vi.fn() })
  const options = () => ({ clientId, onCredential: vi.fn(), locale: 'zh-TW', width: 490 })
  beforeEach(async () => {
    vi.resetModules()
    vi.useFakeTimers()
    scripts = []
    id = {
      initialize: vi.fn((params) => {
        callback = params.callback
      }),
      renderButton: vi.fn(),
    }
    vi.stubGlobal('document', {
      createElement: (tag) => ({ tag, remove: vi.fn() }),
      head: { appendChild: (s) => scripts.push(s) },
    })
    render = (await import('../src/services/googleIdentity.js')).renderGoogleButton
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  function resolveSdk() {
    vi.stubGlobal('google', { accounts: { id } })
    scripts.at(-1).onload()
  }

  it('loads the SDK once, initializes popup once, and renders only the latest button', async () => {
    const first = render(mount(), options())
    const el = mount()
    const current = options()
    const second = render(el, current)
    expect(scripts).toHaveLength(1)
    expect(scripts[0]).toMatchObject({
      tag: 'script',
      src: 'https://accounts.google.com/gsi/client',
      async: true,
      defer: true,
      referrerPolicy: 'strict-origin-when-cross-origin',
    })
    resolveSdk()
    await Promise.all([first, second])
    expect(id.initialize).toHaveBeenCalledWith({
      client_id: clientId,
      ux_mode: 'popup',
      callback: expect.any(Function),
    })
    expect(id.renderButton).toHaveBeenCalledTimes(1)
    expect(id.renderButton).toHaveBeenCalledWith(el, {
      type: 'standard',
      theme: 'outline',
      size: 'large',
      text: 'continue_with',
      shape: 'pill',
      locale: 'zh_TW',
      width: 400,
      state: expect.any(String),
    })
    for (const [locale, expected] of [
      ['en-AU', 'en'],
      ['ja', 'ja'],
      ['ko', 'ko'],
    ]) {
      await render(el, { ...current, locale, width: 261 })
      expect(id.renderButton.mock.calls.at(-1)[1]).toMatchObject({ locale: expected, width: 261 })
    }
    expect(id.initialize).toHaveBeenCalledTimes(1)
    expect(scripts).toHaveLength(1)
  })

  it('discards unlabelled, late, duplicate and cancelled credentials even after switching actions', async () => {
    const a = options()
    const login = render(mount(), a)
    resolveSdk()
    await login
    const first = id.renderButton.mock.calls[0][1].state
    const b = options()
    await render(mount(), b)
    const second = id.renderButton.mock.calls[1][1].state
    expect(second).not.toBe(first)
    callback({ credential: 'late-login', state: first })
    callback({ credential: 'ambiguous' })
    expect(a.onCredential).not.toHaveBeenCalled()
    expect(b.onCredential).not.toHaveBeenCalled()
    callback({ credential: 'opaque.to.client', state: second })
    callback({ credential: 'again', state: second })
    expect(b.onCredential).toHaveBeenCalledExactlyOnceWith('opaque.to.client')
    const controller = new globalThis.AbortController()
    const c = options()
    await render(mount(), { ...c, signal: controller.signal })
    controller.abort()
    callback({ credential: 'late-delete', state: id.renderButton.mock.calls[2][1].state })
    expect(c.onCredential).not.toHaveBeenCalled()
  })

  it('cannot revive a button closed before the SDK loaded', async () => {
    const controller = new globalThis.AbortController()
    const pending = render(mount(), { ...options(), signal: controller.signal })
    controller.abort()
    resolveSdk()
    await pending
    expect(id.renderButton).not.toHaveBeenCalled()
    expect(id.initialize).not.toHaveBeenCalled()
  })

  it.each(['load', 'timeout', 'missing-api'])('retries after SDK failure (%s)', async (reason) => {
    const rejected = expect(render(mount(), options())).rejects.toThrow()
    if (reason === 'timeout') await vi.advanceTimersByTimeAsync(30_000)
    else if (reason === 'load') scripts[0].onerror()
    else scripts[0].onload()
    await rejected
    expect(scripts[0].remove).toHaveBeenCalled()
    const retry = render(mount(), options())
    expect(scripts).toHaveLength(2)
    resolveSdk()
    await retry
    expect(id.renderButton).toHaveBeenCalledTimes(1)
  })
})
