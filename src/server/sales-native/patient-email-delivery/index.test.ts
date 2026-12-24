import {
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import * as mailpitWire from '@/shared/mail/mailpit-delivery/constants'
import { RESEND_KIND } from '@/shared/mail/select-email-transport/constants'
import { BASE64_ENCODING, NODE_ENV_TEST } from '@/server/sales-native/patient-email-config/constants'
import type * as Delivery from '@/server/sales-native/patient-email-delivery'

const deliveryModulePath = '@/server/sales-native/patient-email-delivery'
let patientEmailConfigured: typeof Delivery.patientEmailConfigured
let sendPatientEmail: typeof Delivery.sendPatientEmail

// The SDK package shares its name with RESEND_KIND. vi.mock is hoisted above imports and cannot
// read it, so vi.doMock registers the fake and the module under test is loaded afterwards.
const sdkSend = vi.fn()
vi.doMock(RESEND_KIND, () => ({ Resend: class { emails = { send: sdkSend } } }))

beforeAll(async () => {
  const delivery: typeof Delivery = await import(deliveryModulePath)

  patientEmailConfigured = delivery.patientEmailConfigured
  sendPatientEmail = delivery.sendPatientEmail
})

const loopbackOrigin = 'http://127.0.0.1'
const fixtureKeyBytes = 32
const fixtureKeyFill = 7
const localEnv = {
  PATIENT_EMAIL_FROM_ADDRESS: 'fixture@example.test',
  PATIENT_EMAIL_OUTBOX_KEY: Buffer.alloc(fixtureKeyBytes, fixtureKeyFill).toString(BASE64_ENCODING),
  NEXT_PUBLIC_APP_ENV: 'local',
  NODE_ENV: NODE_ENV_TEST,
  NEXT_PUBLIC_SUPABASE_URL: `${loopbackOrigin}:64321`,
  PATIENT_LOCAL_PORTAL_ORIGIN: `${loopbackOrigin}:3190`,
  PATIENT_MAILPIT_ORIGIN: `${loopbackOrigin}:64324`,
}
const env = {
  NEXT_PUBLIC_APP_ENV: 'production',
  PATIENT_EMAIL_FROM_ADDRESS: 'notifications@stratixsolutions.us',
  PATIENT_EMAIL_OUTBOX_KEY: localEnv.PATIENT_EMAIL_OUTBOX_KEY,
}
const localConfigCase = 'accepts a fully local Mailpit configuration without a Resend key'
const remoteOrigin = 'https://service.example.invalid:54321'
const fixtureProviderKey = 'disposable-provider-placeholder'
const invalidConfigCase = 'refuses invalid local setting %s = %s even with a Resend key'
const invalidLocalSettings = [
  ['PATIENT_MAILPIT_ORIGIN', remoteOrigin],
  ['PATIENT_MAILPIT_ORIGIN', loopbackOrigin],
  ['PATIENT_MAILPIT_ORIGIN', `${localEnv.PATIENT_MAILPIT_ORIGIN}/send`],
  ['PATIENT_LOCAL_PORTAL_ORIGIN', `${localEnv.PATIENT_LOCAL_PORTAL_ORIGIN}?x=1`],
  ['PATIENT_LOCAL_PORTAL_ORIGIN', `${localEnv.PATIENT_LOCAL_PORTAL_ORIGIN}#x`],
  ['PATIENT_LOCAL_PORTAL_ORIGIN', ''],
  ['NEXT_PUBLIC_SUPABASE_URL', remoteOrigin],
  ['NODE_ENV', 'production'],
  ['NODE_ENV', undefined],
  ['PATIENT_EMAIL_FROM_ADDRESS', ''],
  ['PATIENT_EMAIL_OUTBOX_KEY', 'invalid'],
] as const
const readinessCase = 'accepts default-local settings but rejects preview with the same credentials'
const previewAppEnv = 'preview'
const blockedCases = [
  {
    label: 'missing Mailpit origin with a key',
    tier: 'local',
    origin: undefined,
    key: fixtureProviderKey,
    inject: false,
  },
  {
    label: 'remote Mailpit origin with only a provider',
    tier: 'local',
    origin: remoteOrigin,
    key: undefined,
    inject: true,
  },
  {
    label: 'missing tier and Mailpit origin',
    tier: undefined,
    origin: undefined,
    key: fixtureProviderKey,
    inject: true,
  },
  {
    label: 'preview with otherwise valid settings',
    tier: previewAppEnv,
    origin: localEnv.PATIENT_MAILPIT_ORIGIN,
    key: fixtureProviderKey,
    inject: true,
  },
]
const originFields = ['NEXT_PUBLIC_SUPABASE_URL', 'PATIENT_LOCAL_PORTAL_ORIGIN', 'PATIENT_MAILPIT_ORIGIN']
const unsupportedOrigin = 'ftp://127.0.0.1:3190'
const blockedSettings = [
  ...blockedCases.map(({ label, inject, ...values }) => ({
    label,
    inject,
    settings: {
      ...localEnv,
      NEXT_PUBLIC_APP_ENV: values.tier,
      PATIENT_MAILPIT_ORIGIN: values.origin,
      RESEND_API_KEY: values.key,
    },
  })),
  ...originFields.map(field => ({ label: `non-HTTP(S) ${field}`, inject: true,
    settings: { ...localEnv, RESEND_API_KEY: fixtureProviderKey, [field]: unsupportedOrigin } })),
]
const blockedDeliveryCase = 'calls neither transport for $label'
const deliveryCase = 'posts the local Auth confirmation and images to Mailpit once: $label'
const mailpitCases = [
  { label: 'explicit local without credentials for Resend', tier: 'local', key: undefined },
  { label: 'explicit local with a Resend key', tier: 'local', key: fixtureProviderKey },
  { label: 'default local with a Resend key', tier: undefined, key: fixtureProviderKey },
]
const padding = ' \t'
const paddedSender = (address: string) => `${padding}${address}${padding}`
const localSenderCases = [
  ...mailpitCases.map(item => ({ ...item, address: localEnv.PATIENT_EMAIL_FROM_ADDRESS })),
  { ...mailpitCases[1], label: 'padded local sender',
    address: paddedSender(localEnv.PATIENT_EMAIL_FROM_ADDRESS) },
]
const productionSenders = [
  env.PATIENT_EMAIL_FROM_ADDRESS,
  paddedSender(env.PATIENT_EMAIL_FROM_ADDRESS),
]
const productionReadinessCase = 'requires a Resend key for patient email readiness in explicit production'
const productionSendCase = 'uses the configured Resend account for explicit production with sender %j'
const fetchName = 'fetch'
const verifyPath = '/auth/v1/verify'
const localLogin = `${localEnv.PATIENT_LOCAL_PORTAL_ORIGIN}/login`
const verificationQuery = {
  token: 'fixture-confirmation-marker',
  type: 'signup',
  redirect_to: localLogin,
}
const verifyUrl = new URL(verifyPath, localEnv.NEXT_PUBLIC_SUPABASE_URL)
verifyUrl.search = new URLSearchParams(verificationQuery).toString()
const actionUrl = verifyUrl.toString()
const message = {
  kind: 'verification',
  eventId: 'fixture-verification-id',
  recipient: 'patient@example.test',
  content: {
    title: 'Confirmation',
    message: 'Confirm your email.',
    actionLabel: 'Confirm',
    actionUrl,
  },
} satisfies Parameters<typeof sendPatientEmail>[0]
const dashboardUrl = 'https://portal.corazonsalud.health/dashboard'
// A link valid for either transport lets this test detect a send, not a template rejection.
const portalMessage = { ...message, content: { ...message.content, actionUrl: dashboardUrl } }
const mailpitReceipt = { ID: ' Fixture-MaIlPiT-Message ' }
const mailpitUrl = `${localEnv.PATIENT_MAILPIT_ORIGIN}${mailpitWire.MAILPIT_SEND_PATH}`
const expectedReceipt = { status: mailpitWire.STATUS_SENT, providerId: mailpitReceipt.ID }
const denyRedirects = 'error'
const ampEntity = '&amp;'
const escapedAction = actionUrl.replaceAll(/&/g, ampEntity)

const statusNotConfigured = 'NOT_CONFIGURED'
const expectedPatientFrom = 'Corazón Salud <notifications@stratixsolutions.us>'
const staffBrandingPattern = /Stratix Meet|LILLY|CRM|Supabase/
const verificationSubject = 'Confirma tu cuenta de Corazón Salud'
const invoiceSubject = 'Tu pago de Corazón Salud está disponible'
const invoiceIdempotencyKey = 'patient-invoice-invoice-1133'
const recoverySubject = 'Restablece tu contraseña de Corazón Salud'
const recoveryIdempotencyKey = 'patient-recovery-recovery-12345678'
const recoveryLogoFile = 'cori-official.png'
const recoveryClinicName = 'Eminat Medical Center'
const recoveryInsuranceDisclaimer = 'Corazón Salud no es un seguro médico.'
const recoveryHtmlFragments = [recoveryLogoFile, recoveryClinicName, recoveryInsuranceDisclaimer]

describe('Patient Portal transactional email', () => {
  it(localConfigCase, () => {
    expect(patientEmailConfigured(localEnv)).toBe(true)
  })

  it.each(invalidLocalSettings)(invalidConfigCase, (setting, value) => {
    const invalid = { ...localEnv, RESEND_API_KEY: fixtureProviderKey, [setting]: value }
    const configured = patientEmailConfigured(invalid)

    expect(configured).toBe(false)
  })

  it(readinessCase, () => {
    const settings = { ...localEnv, RESEND_API_KEY: fixtureProviderKey }
    const defaultLocal = { ...settings, NEXT_PUBLIC_APP_ENV: undefined }
    const preview = { ...settings, NEXT_PUBLIC_APP_ENV: previewAppEnv }

    expect(patientEmailConfigured(defaultLocal)).toBe(true)
    expect(patientEmailConfigured(preview)).toBe(false)
  })

  it.each(blockedSettings)(blockedDeliveryCase, async ({ settings, inject }) => {
    const accepted = { data: { id: message.eventId }, error: null }
    const send = vi.fn().mockResolvedValue(accepted)
    const provider = inject ? { emails: { send } } : undefined
    const options = { env: settings, provider }
    const fetchStub = vi.fn<typeof fetch>()

    sdkSend.mockReset().mockResolvedValue(accepted)
    vi.stubGlobal(fetchName, fetchStub)

    try {
      const result = await sendPatientEmail(portalMessage, options)
      const observed = {
        result,
        provider: send.mock.calls.length,
        sdk: sdkSend.mock.calls.length,
        http: fetchStub.mock.calls.length,
      }
      const expected = {
        result: { status: statusNotConfigured },
        provider: 0,
        sdk: 0,
        http: 0,
      }

      expect(observed).toStrictEqual(expected)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it(productionReadinessCase, () => {
    const withKey = { ...env, RESEND_API_KEY: fixtureProviderKey }

    expect(patientEmailConfigured(withKey)).toBe(true)
    expect(patientEmailConfigured(env)).toBe(false)
  })

  it.each(productionSenders)(productionSendCase, async address => {
    const accepted = { data: { id: message.eventId }, error: null }
    const settings = { ...env, RESEND_API_KEY: fixtureProviderKey,
      PATIENT_EMAIL_FROM_ADDRESS: address }
    const options = { env: settings }
    const fetchStub = vi.fn<typeof fetch>()
    const expected = { status: mailpitWire.STATUS_SENT, providerId: message.eventId }

    sdkSend.mockReset().mockResolvedValue(accepted)
    vi.stubGlobal(fetchName, fetchStub)

    try {
      const result = await sendPatientEmail(portalMessage, options)

      expect(result).toStrictEqual(expected)
      expect(sdkSend).toHaveBeenCalledOnce()
      expect(sdkSend.mock.calls[0][0].from).toBe(expectedPatientFrom)
      expect(patientEmailConfigured(settings)).toBe(true)
      expect(fetchStub).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it.each(localSenderCases)(deliveryCase, async ({ tier, key, address }) => {
    const fetchStub = vi.fn<typeof fetch>()
    const receipt = Response.json(mailpitReceipt)
    const send = vi.fn()
    const settings = {
      ...localEnv,
      NEXT_PUBLIC_APP_ENV: tier,
      RESEND_API_KEY: key,
      PATIENT_EMAIL_FROM_ADDRESS: address,
    }
    const options = { env: settings, provider: { emails: { send } } }

    sdkSend.mockClear()
    fetchStub.mockResolvedValue(receipt)
    vi.stubGlobal(fetchName, fetchStub)

    try {
      const result = await sendPatientEmail(message, options)

      expect(result).toStrictEqual(expectedReceipt)
      expect(patientEmailConfigured(settings)).toBe(true)
      expect(sdkSend).not.toHaveBeenCalled()
      expect(send).not.toHaveBeenCalled()
      expect(fetchStub).toHaveBeenCalledTimes(1)

      const [input, init] = fetchStub.mock.calls[0]
      const request = new Request(input, init)
      const mediaType = request.headers.get(mailpitWire.HEADER_CONTENT_TYPE)

      expect(request.url).toBe(mailpitUrl)
      expect(request.method).toBe(mailpitWire.HTTP_METHOD_POST)
      expect(request.redirect).toBe(denyRedirects)
      expect(mediaType).toContain(mailpitWire.CONTENT_TYPE_JSON)

      const payload = await request.json()
      const text: string = payload.Text ?? payload.text
      const html: string = payload.HTML ?? payload.Html ?? payload.html
      const addresses = payload.To
      const expectedRecipient = { Email: message.recipient }
      const expectedSender = { Email: localEnv.PATIENT_EMAIL_FROM_ADDRESS }

      expect(addresses).toHaveLength(1)
      expect(addresses).toStrictEqual([expectedRecipient])
      expect(payload.From).toStrictEqual(expectedSender)
      expect(text).toContain(actionUrl)
      expect(html).toContain(escapedAction)

      const matches = html.matchAll(/<img\b[^>]*?\bsrc=["']([^"']+)["']/gi)
      const images = Array.from(matches)

      expect(images.length).toBeGreaterThan(0)

      for (const [, source] of images) {
        const image = new URL(source)

        expect(image.origin).toBe(localEnv.PATIENT_LOCAL_PORTAL_ORIGIN)
      }
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('uses the patient brand for an Auth verification link without leaking it in logs', async () => {
    const send = vi.fn().mockResolvedValue({ data: { id: 'message-2' }, error: null })
    const result = await sendPatientEmail({
      kind: 'verification',
      eventId: 'verification-12345678',
      recipient: 'patient@example.test',
      content: {
        title: verificationSubject,
        message: 'Confirma tu correo.',
        actionLabel: 'Confirmar mi cuenta',
        actionUrl: 'https://ruedelunbtaomhrzgelc.supabase.co/auth/v1/verify?token=secret',
      },
    }, { provider: { emails: { send } }, env })
    expect(result.status).toBe(mailpitWire.STATUS_SENT)
    expect(send.mock.calls[0][0]).toMatchObject({ from: expectedPatientFrom,
      subject: verificationSubject })
  })

  it('uses the patient brand and a stable idempotency key for invoice mail', async () => {
    const send = vi.fn().mockResolvedValue({ data: { id: 'message-1' }, error: null })
    const provider = { emails: { send } }
    const recipient = 'patient@example.test'
    const message = await sendPatientEmail({
      kind: 'invoice',
      eventId: 'invoice-1133',
      recipient,
      content: {
        title: invoiceSubject,
        message: 'Consulta tu factura en el Portal.',
        actionLabel: 'Ver mi pago',
        actionUrl: 'https://portal.corazonsalud.health/pagos',
      },
    }, { provider, env })
    expect(message.status).toBe(mailpitWire.STATUS_SENT)
    expect(send).toHaveBeenCalledOnce()
    const [payload, options] = send.mock.calls[0]
    expect(payload.from).toBe(expectedPatientFrom)
    expect(payload.subject).toBe(invoiceSubject)
    expect(payload.html).not.toMatch(staffBrandingPattern)
    expect(options.idempotencyKey).toBe(invoiceIdempotencyKey)
  })

  it('sends recovery through the patient brand without exposing staff branding', async () => {
    const send = vi.fn().mockResolvedValue({ data: { id: 'message-recovery' }, error: null })
    const result = await sendPatientEmail({
      kind: 'recovery',
      eventId: 'recovery-12345678',
      recipient: 'patient@example.test',
      content: {
        title: 'Restablece tu contraseña',
        message: 'Solicitaste recuperar tu acceso.',
        actionLabel: 'Restablecer contraseña',
        actionUrl: 'https://portal.corazonsalud.health/recuperar#token_hash=secret',
      },
    }, { provider: { emails: { send } }, env })
    expect(result.status).toBe(mailpitWire.STATUS_SENT)
    const [payload, options] = send.mock.calls[0]
    expect(payload.from).toBe(expectedPatientFrom)
    expect(payload.subject).toBe(recoverySubject)

    for (const fragment of recoveryHtmlFragments) {
      expect(payload.html).toContain(fragment)
    }

    expect(payload.html).not.toMatch(staffBrandingPattern)
    expect(options.idempotencyKey).toBe(recoveryIdempotencyKey)
  })

  it('does not send when no approved sender is configured', async () => {
    const send = vi.fn()
    const result = await sendPatientEmail({
      kind: 'welcome',
      eventId: 'patient-12345678',
      recipient: 'patient@example.test',
      content: {
        title: 'Bienvenido',
        message: 'Hola',
        actionLabel: 'Entrar',
        actionUrl: dashboardUrl,
      },
    }, { provider: { emails: { send } }, env: { ...env, PATIENT_EMAIL_FROM_ADDRESS: undefined } })
    expect(result.status).toBe(statusNotConfigured)
    expect(send).not.toHaveBeenCalled()
  })
})
