import { describe, expect, it, vi, afterEach } from 'vitest'
import { fetchRouteWithRetry } from './routing'

const from = { lat: 59.437, lon: 24.747 }
const to = { lat: 59.44, lon: 24.76 }

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('fetchRouteWithRetry', () => {
  it('returns route summary on first successful request', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        code: 'Ok',
        routes: [
          {
            distance: 1234,
            duration: 456,
            geometry: {
              coordinates: [
                [24.747, 59.437],
                [24.76, 59.44],
              ],
            },
          },
        ],
      }),
    } as Response)

    const route = await fetchRouteWithRetry(from, to, {
      maxRetryWindowMs: 1000,
      retryDelayMs: 10,
    })

    expect(route.distanceMeters).toBe(1234)
    expect(route.durationSeconds).toBe(456)
    expect(route.points.length).toBe(2)
  })

  it('retries after failures and succeeds within retry window', async () => {
    vi.useFakeTimers()
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new Error('network 1'))
      .mockRejectedValueOnce(new Error('network 2'))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          code: 'Ok',
          routes: [
            {
              distance: 100,
              duration: 50,
              geometry: {
                coordinates: [
                  [24.747, 59.437],
                  [24.748, 59.438],
                ],
              },
            },
          ],
        }),
      } as Response)

    const promise = fetchRouteWithRetry(from, to, {
      maxRetryWindowMs: 5000,
      retryDelayMs: 1000,
    })

    await vi.advanceTimersByTimeAsync(3000)
    const route = await promise
    expect(route.distanceMeters).toBe(100)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })
})
