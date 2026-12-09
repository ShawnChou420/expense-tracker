import { describe, expect, it } from 'vitest'
import { hasNoCamera } from './camera.js'

const devices = (list) => ({ enumerateDevices: async () => list })

describe('hasNoCamera', () => {
  it('列出裝置但沒有 videoinput 才判定沒有相機', async () => {
    expect(await hasNoCamera(devices([{ kind: 'audioinput' }]))).toBe(true)
    expect(await hasNoCamera(devices([{ kind: 'audioinput' }, { kind: 'videoinput' }]))).toBe(false)
  })
  it('不支援、空列表或出錯時保留拍照入口', async () => {
    expect(await hasNoCamera(undefined)).toBe(false)
    expect(await hasNoCamera({})).toBe(false)
    expect(await hasNoCamera(devices([]))).toBe(false)
    expect(
      await hasNoCamera({
        enumerateDevices: async () => {
          throw new Error('NotAllowedError')
        },
      }),
    ).toBe(false)
  })
})
