import selectEmailTransport from '@/shared/mail/select-email-transport'
import { MAILPIT_KIND, RESEND_KIND } from '@/shared/mail/select-email-transport/constants'
import {
  NODE_ENV_DEVELOPMENT,
  NODE_ENV_TEST,
  LOOPBACK_HOSTNAME,
  LOCAL_ORIGIN_PROTOCOLS,
  EMAIL_PATTERN,
  OUTBOX_KEY_PATTERN,
  BASE64_ENCODING,
  OUTBOX_KEY_BYTE_LENGTH,
  EMPTY_STRING,
} from './constants'

type EmailEnv = Record<string, string | undefined>

const nullValue = null
const undefinedApiKey = undefined

const isLocalHttpEndpoint = ({ protocol, hostname, port }: URL) =>
  LOCAL_ORIGIN_PROTOCOLS.includes(protocol)
  && hostname === LOOPBACK_HOSTNAME
  && port !== EMPTY_STRING

function isBareLoopbackOrigin(value: string | undefined) {
  try {
    const url = new URL(value)
    const matches = url.origin === value && isLocalHttpEndpoint(url)

    return matches
  } catch {
    return nullValue
  }
}

function hasValidKey(key: string | undefined) {
  const candidate = key ?? EMPTY_STRING
  const valid = OUTBOX_KEY_PATTERN.test(candidate)
    && Buffer.from(candidate, BASE64_ENCODING).length === OUTBOX_KEY_BYTE_LENGTH

  return valid
}

function validatedSender({ PATIENT_EMAIL_FROM_ADDRESS, PATIENT_EMAIL_OUTBOX_KEY }: EmailEnv) {
  const address = PATIENT_EMAIL_FROM_ADDRESS?.trim() ?? EMPTY_STRING
  const valid = EMAIL_PATTERN.test(address) && hasValidKey(PATIENT_EMAIL_OUTBOX_KEY)
  const sender = valid ? address : nullValue

  return sender
}

const isLocalNodeEnv = (nodeEnv) => nodeEnv === NODE_ENV_DEVELOPMENT || nodeEnv === NODE_ENV_TEST

const readLocalOrigins = ({
  NEXT_PUBLIC_SUPABASE_URL: authOrigin,
  PATIENT_LOCAL_PORTAL_ORIGIN: portalOrigin,
  PATIENT_MAILPIT_ORIGIN: mailpitOrigin,
}: EmailEnv) => ({ authOrigin, portalOrigin, mailpitOrigin })

function resolveMailpitSelection(env: EmailEnv, address: string) {
  const origins = readLocalOrigins(env)
  const allBareLoopback = Object.values(origins).every(isBareLoopbackOrigin)
  const valid = isLocalNodeEnv(env.NODE_ENV) && allBareLoopback
  const selection = { kind: MAILPIT_KIND, address, ...origins }
  const result = valid ? selection : nullValue

  return result
}

const resolveResendSelection = ({ RESEND_API_KEY }: EmailEnv, address: string) => ({
  kind: RESEND_KIND,
  address,
  apiKey: RESEND_API_KEY || undefinedApiKey,
  outboxReady: true,
})

const resolveSelection = {
  [MAILPIT_KIND]: resolveMailpitSelection,
  [RESEND_KIND]: resolveResendSelection,
}

function patientEmailConfig(env: EmailEnv = process.env) {
  const candidate = selectEmailTransport(env)
  const address = validatedSender(env)
  const available = candidate !== null && address !== null
  const selection = available ? resolveSelection[candidate](env, address) : nullValue

  return selection
}

export default patientEmailConfig

// Validates patient email settings for the selected transport; an invalid tier or incomplete
// configuration has no fallback provider.
