import { expectTypeOf, it } from 'vitest'
import type sendMailpitEmail from '.'

type Outcome = Awaited<ReturnType<typeof sendMailpitEmail>>
const statusField = 'status'

it('exposes exactly SENT, FAILED and UNKNOWN as Mailpit delivery statuses', () => {
  expectTypeOf<Outcome>().toHaveProperty(statusField).toEqualTypeOf<'SENT' | 'FAILED' | 'UNKNOWN'>()
})

it('requires a string providerId when Mailpit delivery is SENT', () => {
  expectTypeOf<Outcome>().toExtend<
    { status: 'SENT'; providerId: string } | { status: 'FAILED' | 'UNKNOWN' }
  >()
})
