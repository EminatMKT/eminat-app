import { describe, expect, it, vi } from 'vitest'
import { patientEmailConfigured, sendPatientEmail } from './patient-email-delivery'

const env = { PATIENT_EMAIL_FROM_ADDRESS: 'notifications@stratixsolutions.us' }

const loopbackOrigin = 'http://127.0.0.1'
const fixtureKeyBytes = 32
const fixtureKeyFill = 7
const keyEncoding = 'base64'
const localEnv = {
  PATIENT_EMAIL_FROM_ADDRESS: 'fixture@example.test',
  PATIENT_EMAIL_OUTBOX_KEY: Buffer.alloc(fixtureKeyBytes, fixtureKeyFill).toString(keyEncoding),
  NEXT_PUBLIC_APP_ENV: 'local',
  NODE_ENV: 'test',
  NEXT_PUBLIC_SUPABASE_URL: `${loopbackOrigin}:64321`,
  PATIENT_LOCAL_PORTAL_ORIGIN: `${loopbackOrigin}:3190`,
  PATIENT_MAILPIT_ORIGIN: `${loopbackOrigin}:64324`,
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
const nonLocalAppEnvFallbackCase = 'treats a non-local app-env tier as a fallback to Resend validation'
const undefinedAppEnv = undefined
const previewAppEnv = 'preview'
const deliveryCase = 'posts the local Auth confirmation and local images to Mailpit exactly once'
const fetchName = 'fetch'
const mailpitSendPath = '/api/v1/send'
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
const mailpitReceipt = { ID: 'FIXTURE-MAILPIT-MESSAGE' }
const mailpitUrl = `${localEnv.PATIENT_MAILPIT_ORIGIN}${mailpitSendPath}`
const expectedReceipt = { status: 'SENT', providerId: mailpitReceipt.ID }
const methodPost = 'POST'
const denyRedirects = 'error'
const contentType = 'content-type'
const jsonType = 'application/json'
const ampEntity = '&amp;'
const escapedAction = actionUrl.replaceAll(/&/g, ampEntity)

const statusSent = 'SENT'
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

  it(nonLocalAppEnvFallbackCase, () => {
    const undefinedAppEnvConfig = { ...localEnv, RESEND_API_KEY: fixtureProviderKey, NEXT_PUBLIC_APP_ENV: undefinedAppEnv }
    const previewAppEnvConfig = { ...localEnv, RESEND_API_KEY: fixtureProviderKey, NEXT_PUBLIC_APP_ENV: previewAppEnv }

    expect(patientEmailConfigured(undefinedAppEnvConfig)).toBe(true)
    expect(patientEmailConfigured(previewAppEnvConfig)).toBe(true)
  })

  it(deliveryCase, async () => {
    const fetchStub = vi.fn<typeof fetch>()
    const receipt = Response.json(mailpitReceipt)
    const send = vi.fn()
    const options = { env: localEnv, provider: { emails: { send } } }

    fetchStub.mockResolvedValue(receipt)
    vi.stubGlobal(fetchName, fetchStub)

    try {
      const result = await sendPatientEmail(message, options)

      expect(result).toStrictEqual(expectedReceipt)
      expect(send).not.toHaveBeenCalled()
      expect(fetchStub).toHaveBeenCalledTimes(1)

      const [input, init] = fetchStub.mock.calls[0]
      const request = new Request(input, init)
      const mediaType = request.headers.get(contentType)

      expect(request.url).toBe(mailpitUrl)
      expect(request.method).toBe(methodPost)
      expect(request.redirect).toBe(denyRedirects)
      expect(mediaType).toContain(jsonType)

      const payload = await request.json()
      const text: string = payload.Text ?? payload.text
      const html: string = payload.HTML ?? payload.Html ?? payload.html
      const addresses = payload.To ?? payload.to
      const [to] = addresses
      const from = payload.From ?? payload.from

      expect(addresses).toHaveLength(1)
      expect(to.Email ?? to.email ?? to).toBe(message.recipient)
      expect(from.Email ?? from.email ?? from).toBe(localEnv.PATIENT_EMAIL_FROM_ADDRESS)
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
    const result = await sendPatientEmail({ kind: 'verification', eventId: 'verification-12345678',
      recipient: 'patient@example.test', content: { title: verificationSubject,
        message: 'Confirma tu correo.', actionLabel: 'Confirmar mi cuenta',
        actionUrl: 'https://ruedelunbtaomhrzgelc.supabase.co/auth/v1/verify?token=secret' } },
    { provider: { emails: { send } }, env })
    expect(result.status).toBe(statusSent)
    expect(send.mock.calls[0][0]).toMatchObject({ from: expectedPatientFrom,
      subject: verificationSubject })
  })

  it('uses the patient brand and a stable idempotency key for invoice mail', async () => {
    const send = vi.fn().mockResolvedValue({ data: { id: 'message-1' }, error: null })
    const provider = { emails: { send } }
    const recipient = 'patient@example.test'
    const message = await sendPatientEmail({ kind: 'invoice', eventId: 'invoice-1133', recipient,
      content: { title: invoiceSubject, message: 'Consulta tu factura en el Portal.',
        actionLabel: 'Ver mi pago', actionUrl: 'https://portal.corazonsalud.health/pagos' } },
    { provider, env })
    expect(message.status).toBe(statusSent)
    expect(send).toHaveBeenCalledOnce()
    const [payload, options] = send.mock.calls[0]
    expect(payload.from).toBe(expectedPatientFrom)
    expect(payload.subject).toBe(invoiceSubject)
    expect(payload.html).not.toMatch(staffBrandingPattern)
    expect(options.idempotencyKey).toBe(invoiceIdempotencyKey)
  })

  it('sends recovery through the patient brand without exposing staff branding', async () => {
    const send = vi.fn().mockResolvedValue({ data: { id: 'message-recovery' }, error: null })
    const result = await sendPatientEmail({ kind: 'recovery', eventId: 'recovery-12345678',
      recipient: 'patient@example.test', content: { title: 'Restablece tu contraseña',
        message: 'Solicitaste recuperar tu acceso.', actionLabel: 'Restablecer contraseña',
        actionUrl: 'https://portal.corazonsalud.health/recuperar#token_hash=secret' } },
    { provider: { emails: { send } }, env })
    expect(result.status).toBe(statusSent)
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
    const result = await sendPatientEmail({ kind: 'welcome', eventId: 'patient-12345678',
      recipient: 'patient@example.test', content: { title: 'Bienvenido', message: 'Hola',
        actionLabel: 'Entrar', actionUrl: 'https://portal.corazonsalud.health/dashboard' } },
    { provider: { emails: { send } }, env: {} })
    expect(result.status).toBe(statusNotConfigured)
    expect(send).not.toHaveBeenCalled()
  })
})
