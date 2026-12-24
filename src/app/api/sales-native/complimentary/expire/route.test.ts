import { afterEach, describe, expect, it, vi } from 'vitest'

const expire = vi.hoisted(() => vi.fn(async () => ({ ok: true, dueForNotification: 0 })))
vi.mock('@/server/sales-native/complimentary-expiration', () => ({ expireComplimentaryBenefits: expire }))
import { GET } from './route'

describe('complimentary expiration cron endpoint', () => {
  afterEach(() => { vi.unstubAllEnvs(); expire.mockClear() })

  it('hides behind the Native Sales release gate', async () => {
    vi.stubEnv('LILLY_NATIVE_SALES_ENABLED', undefined)
    vi.stubEnv('CRON_SECRET', 'qa-secret')
    const response = await GET(new Request('https://app.test/api/sales-native/complimentary/expire', {
      headers: { Authorization: 'Bearer qa-secret' },
    }))
    expect(response.status).toBe(404)
    expect(expire).not.toHaveBeenCalled()
  })

  it('rejects requests without the scheduled-job secret', async () => {
    vi.stubEnv('LILLY_NATIVE_SALES_ENABLED', 'true')
    vi.stubEnv('CRON_SECRET', 'qa-secret')
    const response = await GET(new Request('https://app.test/api/sales-native/complimentary/expire'))
    expect(response.status).toBe(404)
    expect(expire).not.toHaveBeenCalled()
  })

  it('sweeps expired complimentary benefits only with the exact secret', async () => {
    vi.stubEnv('LILLY_NATIVE_SALES_ENABLED', 'true')
    vi.stubEnv('CRON_SECRET', 'qa-secret')
    const response = await GET(new Request('https://app.test/api/sales-native/complimentary/expire', {
      headers: { Authorization: 'Bearer qa-secret' },
    }))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true, dueForNotification: 0 })
    expect(expire).toHaveBeenCalledOnce()
  })

  it('reports a database failure as a retryable 503 without crashing the scheduler', async () => {
    vi.stubEnv('LILLY_NATIVE_SALES_ENABLED', 'true')
    vi.stubEnv('CRON_SECRET', 'qa-secret')
    expire.mockRejectedValueOnce(new Error('COMPLIMENTARY_EXPIRATION_UNAVAILABLE'))
    const response = await GET(new Request('https://app.test/api/sales-native/complimentary/expire', {
      headers: { Authorization: 'Bearer qa-secret' },
    }))
    expect(response.status).toBe(503)
  })
})
