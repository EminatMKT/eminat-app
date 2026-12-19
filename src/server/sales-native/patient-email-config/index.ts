import {
  NODE_ENV_DEVELOPMENT,
  NODE_ENV_TEST,
  LOOPBACK_HOSTNAME,
  EMAIL_PATTERN,
  OUTBOX_KEY_PATTERN,
  BASE64_ENCODING,
  OUTBOX_KEY_BYTE_LENGTH,
  MAILPIT_KIND,
  RESEND_KIND,
  EMPTY_STRING,
} from './constants'
import { isLocalAppEnv } from '@/shared/db/env.client'

const nullValue = null

function parseUrlOrNull(text) {
  try {
    const parsed = new URL(text)

    return parsed
  } catch {
    return nullValue
  }
}

const originMatches = (url, value) =>
  url.origin === value && url.hostname === LOOPBACK_HOSTNAME && url.port !== EMPTY_STRING

function isBareLoopbackOrigin(value) {
  const text = String(value)
  const parsed = parseUrlOrNull(text)
  const matches = parsed !== null && originMatches(parsed, text)

  return matches
}

const isValidEmailAddress = (address) =>
  typeof address === 'string' && EMAIL_PATTERN.test(address)

const isValidOutboxKeyFormat = (key) =>
  typeof key === 'string' && OUTBOX_KEY_PATTERN.test(key)

const isValidOutboxKeyLength = (key) =>
  Buffer.from(key, BASE64_ENCODING).length === OUTBOX_KEY_BYTE_LENGTH

const isValidOutboxKey = (key) => isValidOutboxKeyFormat(key) && isValidOutboxKeyLength(key)

const isLocalNodeEnv = (nodeEnv) => nodeEnv === NODE_ENV_DEVELOPMENT || nodeEnv === NODE_ENV_TEST

const mailpitOriginList = (env) =>
  [env.NEXT_PUBLIC_SUPABASE_URL, env.PATIENT_LOCAL_PORTAL_ORIGIN, env.PATIENT_MAILPIT_ORIGIN]

const hasValidMailpitOrigins = (env) => mailpitOriginList(env).every(isBareLoopbackOrigin)

const hasValidEmailCredentials = (env) =>
  isValidEmailAddress(env.PATIENT_EMAIL_FROM_ADDRESS)
    && isValidOutboxKey(env.PATIENT_EMAIL_OUTBOX_KEY)

const isValidMailpitEnv = (env) =>
  isLocalNodeEnv(env.NODE_ENV)
    && hasValidMailpitOrigins(env)
    && hasValidEmailCredentials(env)

const buildMailpitSelection = (env) => ({
  kind: MAILPIT_KIND,
  address: env.PATIENT_EMAIL_FROM_ADDRESS,
  authOrigin: env.NEXT_PUBLIC_SUPABASE_URL,
  portalOrigin: env.PATIENT_LOCAL_PORTAL_ORIGIN,
  mailpitOrigin: env.PATIENT_MAILPIT_ORIGIN,
})

const resolveMailpitSelection = (env) =>
  isValidMailpitEnv(env) ? buildMailpitSelection(env) : nullValue

const undefinedApiKey = undefined

const resendApiKey = (env) => (env.RESEND_API_KEY ? env.RESEND_API_KEY : undefinedApiKey)

const buildResendSelection = (env) => ({
  kind: RESEND_KIND,
  address: env.PATIENT_EMAIL_FROM_ADDRESS,
  apiKey: resendApiKey(env),
  outboxReady: true,
})

const resolveResendSelection = (env) =>
  hasValidEmailCredentials(env) ? buildResendSelection(env) : nullValue

function patientEmailConfig(env: Record<string, string | undefined> = process.env) {
  const isLocal = isLocalAppEnv(env)

  if (isLocal === null) return nullValue

  const selection = isLocal ? resolveMailpitSelection(env) : resolveResendSelection(env)

  return selection
}

export default patientEmailConfig

// Decides whether patient-facing email goes to local Mailpit, Resend, or nowhere, based on
// NEXT_PUBLIC_APP_ENV/NODE_ENV and the Mailpit/Resend env vars.
