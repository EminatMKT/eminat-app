import {
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { MAILPIT_KIND, RESEND_KIND } from '@/shared/mail/select-email-transport/constants'
import { BASE64_ENCODING, NODE_ENV_DEVELOPMENT, NODE_ENV_TEST } from './constants'
import patientEmailConfig from '.'

const loopbackOrigin = 'http://127.0.0.1'
const localSupabaseOrigin = `${loopbackOrigin}:64321`
const localPortalOrigin = `${loopbackOrigin}:3190`
const localMailpitOrigin = `${loopbackOrigin}:64324`
const remoteOrigin = 'https://service.example.invalid:54321'
const secureLoopbackOrigin = 'https://127.0.0.1'
const ftpLoopbackOrigin = 'ftp://127.0.0.1:64324'
const wsLoopbackOrigin = 'ws://127.0.0.1:64324'
const wssLoopbackOrigin = 'wss://127.0.0.1:64324'
const embeddedWhitespace = 'fix\tture@example.test'
const queryStringSuffix = '?x=1'
const fragmentSuffix = '#x'
const pathSuffix = '/send'

const fixtureKeyBytes = 32
const fixtureKeyFill = 7
const outboxKey = Buffer.alloc(fixtureKeyBytes, fixtureKeyFill).toString(BASE64_ENCODING)
const wrongLengthKeyBytes = 16
const wrongLengthKey = Buffer.alloc(wrongLengthKeyBytes, fixtureKeyFill).toString(BASE64_ENCODING)
const invalidKeyLiteral = 'invalid'

const fromAddress = 'fixture@example.test'
const invalidAddressLiteral = 'not-an-email'
const fixtureProviderKey = 'disposable-provider-placeholder'
const emptyStringValue = ''

const appEnvLocal = 'local'
const appEnvPreview = 'preview'
const productionLiteral = 'production'

const appEnvVarName = 'NEXT_PUBLIC_APP_ENV'
const fromAddressVarName = 'PATIENT_EMAIL_FROM_ADDRESS'
const outboxKeyVarName = 'PATIENT_EMAIL_OUTBOX_KEY'
const resendApiKeyVarName = 'RESEND_API_KEY'
const functionTypeofTag = 'function'
const defaultExportKey = 'default'
const namedExportKey = 'patientEmailConfig'
const configModulePath = '.'

const localEnv = {
  PATIENT_EMAIL_FROM_ADDRESS: fromAddress,
  PATIENT_EMAIL_OUTBOX_KEY: outboxKey,
  NEXT_PUBLIC_APP_ENV: appEnvLocal,
  NODE_ENV: NODE_ENV_TEST,
  NEXT_PUBLIC_SUPABASE_URL: localSupabaseOrigin,
  PATIENT_LOCAL_PORTAL_ORIGIN: localPortalOrigin,
  PATIENT_MAILPIT_ORIGIN: localMailpitOrigin,
}

const resendBaseEnv = {
  NEXT_PUBLIC_APP_ENV: productionLiteral,
  PATIENT_EMAIL_FROM_ADDRESS: fromAddress,
  PATIENT_EMAIL_OUTBOX_KEY: outboxKey,
}

const expectedMailpitSelection = {
  kind: MAILPIT_KIND,
  address: fromAddress,
  authOrigin: localSupabaseOrigin,
  portalOrigin: localPortalOrigin,
  mailpitOrigin: localMailpitOrigin,
}

const expectedResendDefault = {
  kind: RESEND_KIND,
  address: fromAddress,
  apiKey: undefined,
  outboxReady: true,
}

const expectedResendWithProviderKey = {
  kind: RESEND_KIND,
  address: fromAddress,
  apiKey: fixtureProviderKey,
  outboxReady: true,
}

const mailpitSelectionCase = 'returns a mailpit selection when every local Mailpit condition holds'

const invalidMailpitCase = 'returns null for invalid local setting %s = %s, even with a provider key'
const localOriginFields = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'PATIENT_LOCAL_PORTAL_ORIGIN',
  'PATIENT_MAILPIT_ORIGIN',
]
const unsupportedOrigins = [ftpLoopbackOrigin, wsLoopbackOrigin, wssLoopbackOrigin]
const schemeCases = localOriginFields.flatMap(field =>
  unsupportedOrigins.map((origin): [string, string] => [field, origin]))
const secureOriginsCase = 'accepts bare HTTPS loopback origins with explicit non-default ports'
const localInvalidSettings = [
  ...schemeCases,
  ['PATIENT_EMAIL_FROM_ADDRESS', embeddedWhitespace],
  ['NEXT_PUBLIC_SUPABASE_URL', `${localSupabaseOrigin}${queryStringSuffix}`],
  ['NEXT_PUBLIC_SUPABASE_URL', `${localSupabaseOrigin}${fragmentSuffix}`],
  ['NEXT_PUBLIC_SUPABASE_URL', `${localSupabaseOrigin}${pathSuffix}`],
  ['NEXT_PUBLIC_SUPABASE_URL', undefined],
  ['NEXT_PUBLIC_SUPABASE_URL', remoteOrigin],
  ['PATIENT_LOCAL_PORTAL_ORIGIN', `${localPortalOrigin}${queryStringSuffix}`],
  ['PATIENT_LOCAL_PORTAL_ORIGIN', `${localPortalOrigin}${fragmentSuffix}`],
  ['PATIENT_LOCAL_PORTAL_ORIGIN', `${localPortalOrigin}${pathSuffix}`],
  ['PATIENT_LOCAL_PORTAL_ORIGIN', undefined],
  ['PATIENT_LOCAL_PORTAL_ORIGIN', remoteOrigin],
  ['PATIENT_MAILPIT_ORIGIN', `${localMailpitOrigin}${queryStringSuffix}`],
  ['PATIENT_MAILPIT_ORIGIN', `${localMailpitOrigin}${fragmentSuffix}`],
  ['PATIENT_MAILPIT_ORIGIN', `${localMailpitOrigin}${pathSuffix}`],
  ['PATIENT_MAILPIT_ORIGIN', undefined],
  ['PATIENT_MAILPIT_ORIGIN', remoteOrigin],
  ['NODE_ENV', productionLiteral],
  ['NODE_ENV', undefined],
  ['PATIENT_EMAIL_FROM_ADDRESS', emptyStringValue],
  ['PATIENT_EMAIL_FROM_ADDRESS', invalidAddressLiteral],
  ['PATIENT_EMAIL_OUTBOX_KEY', emptyStringValue],
  ['PATIENT_EMAIL_OUTBOX_KEY', invalidKeyLiteral],
  ['PATIENT_EMAIL_OUTBOX_KEY', wrongLengthKey],
] as const

const invalidTierCase = 'rejects unrecognized app tier %j even when both transports have credentials'
const invalidTiers = [
  appEnvPreview,
  emptyStringValue,
  NODE_ENV_DEVELOPMENT,
  'Production',
  'production ',
]

const resendApiKeyCase = 'resolves RESEND_API_KEY = %s to apiKey %s in the Resend selection'
const resendApiKeyVariants: Array<[string, ReturnType<typeof patientEmailConfig>]> = [
  [fixtureProviderKey, expectedResendWithProviderKey],
  [emptyStringValue, expectedResendDefault],
]

const resendInvalidCase = 'returns null for a non-local %s = %s, even with a provider key present'
const resendInvalidSettings: Array<[string, string | undefined]> = [
  ['PATIENT_EMAIL_FROM_ADDRESS', embeddedWhitespace],
  ['PATIENT_EMAIL_FROM_ADDRESS', undefined],
  ['PATIENT_EMAIL_FROM_ADDRESS', emptyStringValue],
  ['PATIENT_EMAIL_FROM_ADDRESS', invalidAddressLiteral],
  ['PATIENT_EMAIL_OUTBOX_KEY', undefined],
  ['PATIENT_EMAIL_OUTBOX_KEY', emptyStringValue],
  ['PATIENT_EMAIL_OUTBOX_KEY', invalidKeyLiteral],
  ['PATIENT_EMAIL_OUTBOX_KEY', wrongLengthKey],
]

function expectConfigResult(
  env: Record<string, string | undefined>,
  expected: ReturnType<typeof patientEmailConfig>,
) {
  const result = patientEmailConfig(env)

  expect(result).toStrictEqual(expected)
}

function expectConfigRejected(env: Record<string, string | undefined>) {
  const result = patientEmailConfig(env)

  expect(result).toBeNull()
}

function expectInvalidWithProviderKey(
  baseEnv: Record<string, string | undefined>,
  setting: string,
  value: string | undefined,
) {
  const invalid = { ...baseEnv, RESEND_API_KEY: fixtureProviderKey, [setting]: value }

  expectConfigRejected(invalid)
}

describe('patientEmailConfig', () => {
  it(mailpitSelectionCase, () => {
    expectConfigResult(localEnv, expectedMailpitSelection)
  })

  it(secureOriginsCase, () => {
    const authOrigin = `${secureLoopbackOrigin}:64321`
    const portalOrigin = `${secureLoopbackOrigin}:3190`
    const mailpitOrigin = `${secureLoopbackOrigin}:64324`
    const env = {
      ...localEnv,
      NEXT_PUBLIC_SUPABASE_URL: authOrigin,
      PATIENT_LOCAL_PORTAL_ORIGIN: portalOrigin,
      PATIENT_MAILPIT_ORIGIN: mailpitOrigin,
    }
    const selection = {
      ...expectedMailpitSelection,
      authOrigin,
      portalOrigin,
      mailpitOrigin,
    }

    expectConfigResult(env, selection)
  })

  it.each(localInvalidSettings)(invalidMailpitCase, (setting, value) => {
    expectInvalidWithProviderKey(localEnv, setting, value)
  })

  it('defaults a missing tier to Mailpit even with a Resend key', () => {
    const env = { ...localEnv, NEXT_PUBLIC_APP_ENV: undefined, RESEND_API_KEY: fixtureProviderKey }

    expectConfigResult(env, expectedMailpitSelection)
  })

  it('does not default a missing tier to Resend when Mailpit is incomplete', () => {
    const env = {
      ...resendBaseEnv,
      NEXT_PUBLIC_APP_ENV: undefined,
      RESEND_API_KEY: fixtureProviderKey,
    }

    expectConfigRejected(env)
  })

  it.each(invalidTiers)(invalidTierCase, tier => {
    expectInvalidWithProviderKey(localEnv, appEnvVarName, tier)
  })

  it('selects Resend for explicit production even with the local origins present', () => {
    const env = {
      ...localEnv,
      NEXT_PUBLIC_APP_ENV: productionLiteral,
      RESEND_API_KEY: fixtureProviderKey,
    }

    expectConfigResult(env, expectedResendWithProviderKey)
  })

  it.each(resendApiKeyVariants)(resendApiKeyCase, (apiKeyValue, expected) => {
    const env = { ...resendBaseEnv, RESEND_API_KEY: apiKeyValue }

    expectConfigResult(env, expected)
  })

  it('returns a Resend selection with apiKey undefined when RESEND_API_KEY is absent', () => {
    expectConfigResult(resendBaseEnv, expectedResendDefault)
  })

  it.each(resendInvalidSettings)(resendInvalidCase, (setting, value) => {
    expectInvalidWithProviderKey(resendBaseEnv, setting, value)
  })

  it('returns null when both the sender address and the outbox key are missing', () => {
    expectConfigRejected({ RESEND_API_KEY: fixtureProviderKey })
  })

  it('reads process.env when called without an env argument', () => {
    try {
      vi.stubEnv(appEnvVarName, productionLiteral)
      vi.stubEnv(fromAddressVarName, fromAddress)
      vi.stubEnv(outboxKeyVarName, outboxKey)
      vi.stubEnv(resendApiKeyVarName, emptyStringValue)

      const result = patientEmailConfig()

      expect(result).toStrictEqual(expectedResendDefault)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('is exported as the default export, not a named export', async () => {
    const moduleNamespace: Record<string, unknown> = await import(configModulePath)

    expect(typeof moduleNamespace[defaultExportKey]).toBe(functionTypeofTag)
    expect(moduleNamespace).not.toHaveProperty(namedExportKey)
  })
})
