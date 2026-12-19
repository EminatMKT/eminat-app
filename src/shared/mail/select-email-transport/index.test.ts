import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import selectEmailTransport from './index'

const suiteName = 'selectEmailTransport'
const tierCase = 'selects $expected for tier $tier without other settings'
const independentCase = 'keeps the same candidate for tier $tier despite unrelated settings'
const absentCase = 'selects Mailpit when the tier property is absent'
const local = 'local'
const production = 'production'
const mailpit = 'mailpit'
const resend = 'resend'
const tiers = [
  { tier: local, expected: mailpit },
  { tier: undefined, expected: mailpit },
  { tier: production, expected: resend },
  { tier: '', expected: null },
  { tier: 'preview', expected: null },
  { tier: 'Production', expected: null },
  { tier: 'production ', expected: null },
  { tier: ' local', expected: null },
]
const unrelatedSettings = {
  RESEND_API_KEY: 'fixture-provider-key',
  PATIENT_EMAIL_FROM_ADDRESS: 'not-an-address',
  PATIENT_EMAIL_OUTBOX_KEY: 'not-an-outbox-key',
  PATIENT_MAILPIT_ORIGIN: 'not-an-origin',
}
const fetchName = 'fetch'
const http = vi.fn<typeof fetch>()

describe(suiteName, () => {
  beforeEach(() => {
    http.mockReset()
    vi.stubGlobal(fetchName, http)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    expect(http).not.toHaveBeenCalled()
  })

  it(absentCase, () => {
    const env = {}

    expect(selectEmailTransport(env)).toBe(mailpit)
  })

  it.each(tiers)(tierCase, ({ tier, expected }) => {
    const env = { NEXT_PUBLIC_APP_ENV: tier }

    expect(selectEmailTransport(env)).toBe(expected)
  })

  it.each(tiers)(independentCase, ({ tier, expected }) => {
    const env = {
      ...unrelatedSettings,
      NEXT_PUBLIC_APP_ENV: tier,
      NODE_ENV: tier === production ? 'development' : production,
    }

    expect(selectEmailTransport(env)).toBe(expected)
  })
})
