import { beforeEach, describe, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('@/shared/db/supabaseAdmin', () => ({ supabaseAdmin: () => ({ rpc: mocks.rpc }) }))
import { EMC_ORGANIZATION_ID } from './quickbooks/connection'
import { expireComplimentaryBenefits } from './complimentary-expiration'

describe('complimentary expiration sweep', () => {
  beforeEach(() => {
    vi.stubEnv('LILLY_COMPLIMENTARY_SCHEMA_READY', 'true')
    mocks.rpc.mockReset()
  })

  it('never calls the database before the schema activation flag is set', async () => {
    vi.stubEnv('LILLY_COMPLIMENTARY_SCHEMA_READY', undefined)
    const result = await expireComplimentaryBenefits()
    expect(result).toEqual({ ok: true, skipped: 'SCHEMA_NOT_READY' })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('invokes the service-role-only due() function for the operating organization', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: [], error: null })
    await expireComplimentaryBenefits()
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('native_sales_complimentary_due', { p_org: EMC_ORGANIZATION_ID })
  })

  it('marks an expired benefit by delegating the status transition to the RPC', async () => {
    // native_sales_complimentary_due() flips ACTIVE -> EXPIRED (and logs its own audit
    // event) atomically before returning candidate rows; a non-empty candidate list here
    // stands in for "an expired benefit existed and was transitioned this pass".
    mocks.rpc.mockResolvedValueOnce({
      data: [{ id: 'benefit-1', plan: 'MAX', expires_at: '2026-01-01T00:00:00Z', timezone: 'UTC', email: 'patient@example.test', preferred_language: 'en', days: 0 }],
      error: null,
    })
    const result = await expireComplimentaryBenefits()
    expect(result).toEqual({ ok: true, dueForNotification: 1 })
  })

  it('leaves a still-active benefit untouched (RPC reports nothing due)', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: [], error: null })
    const result = await expireComplimentaryBenefits()
    expect(result).toEqual({ ok: true, dueForNotification: 0 })
  })

  it('is safe to call twice in a row: the second call is a idempotent no-op', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: [{ id: 'benefit-1' }], error: null })
    mocks.rpc.mockResolvedValueOnce({ data: [], error: null })
    const first = await expireComplimentaryBenefits()
    const second = await expireComplimentaryBenefits()
    expect(first).toEqual({ ok: true, dueForNotification: 1 })
    expect(second).toEqual({ ok: true, dueForNotification: 0 })
    expect(mocks.rpc).toHaveBeenCalledTimes(2)
  })

  it('surfaces a database failure without masking it as success', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: 'COMPLIMENTARY_FORBIDDEN' } })
    await expect(expireComplimentaryBenefits()).rejects.toThrow('COMPLIMENTARY_EXPIRATION_UNAVAILABLE')
  })

  it('never sends a patient notification: no mail/SMS provider is imported by this worker', async () => {
    const source = await import('node:fs/promises')
      .then(fs => fs.readFile(new URL('./complimentary-expiration.ts', import.meta.url), 'utf8'))
    const imports = source.match(/^import .+$/gm) ?? []
    expect(imports.join('\n')).not.toMatch(/resend|sendPatient|mail|sms/i)
  })
})
