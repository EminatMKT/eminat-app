import type { PatientEmail } from '@/server/sales-native/patient-email-template'

export type PatientEmailKind = 'verification' | 'welcome' | 'invoice' | 'activation' | 'recovery'

export type PatientEmailRequest = {
  kind: PatientEmailKind
  eventId: string
  recipient: string
  content: PatientEmail
}

type ProviderMessage = {
  from: string
  to: string
  subject: string
  html: string
  text: string
}

type ProviderOptions = { idempotencyKey: string }
type ProviderData = { id: string }
type ProviderError = { message: string }
type ProviderReply = { data: ProviderData | null; error: ProviderError | null }
type ProviderEmails = {
  send: (message: ProviderMessage, options: ProviderOptions) => Promise<ProviderReply>
}

export type Provider = { emails: ProviderEmails }
