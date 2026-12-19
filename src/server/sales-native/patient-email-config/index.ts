import selectEmailTransport from '@/shared/mail/select-email-transport'
import { MAILPIT_KIND, RESEND_KIND } from '@/shared/mail/select-email-transport/constants'
import {
  NODE_ENV_DEVELOPMENT,
  NODE_ENV_TEST,
  LOOPBACK_HOSTNAME,
  EMAIL_PATTERN,
  OUTBOX_KEY_PATTERN,
  BASE64_ENCODING,
  OUTBOX_KEY_BYTE_LENGTH,
  EMPTY_STRING,
} from './constants'

type EmailEnv = Record<string, string | undefined>

const nullValue = null
const undefinedApiKey = undefined

function isBareLoopbackOrigin(value: string | undefined) {
  try {
    const { origin, hostname, port } = new URL(value)
    const matches = origin === value && hostname === LOOPBACK_HOSTNAME && port !== EMPTY_STRING

    return matches
  } catch {
    return nullValue
  }
}

const hasValidKey = (key: string | undefined) => typeof key === 'string'
  && OUTBOX_KEY_PATTERN.test(key) && Buffer.from(key, BASE64_ENCODING).length === OUTBOX_KEY_BYTE_LENGTH

const hasValidCredentials = ({
  PATIENT_EMAIL_FROM_ADDRESS: address, PATIENT_EMAIL_OUTBOX_KEY: key,
}: EmailEnv) => typeof address === 'string' && EMAIL_PATTERN.test(address) && hasValidKey(key)

const isLocalNodeEnv = (nodeEnv) => nodeEnv === NODE_ENV_DEVELOPMENT || nodeEnv === NODE_ENV_TEST

function resolveMailpitSelection(env: EmailEnv) {
  const { NEXT_PUBLIC_SUPABASE_URL: authOrigin, PATIENT_LOCAL_PORTAL_ORIGIN: portalOrigin,
    PATIENT_MAILPIT_ORIGIN: mailpitOrigin, PATIENT_EMAIL_FROM_ADDRESS: address, NODE_ENV } = env
  const origins = [authOrigin, portalOrigin, mailpitOrigin]
  const valid = isLocalNodeEnv(NODE_ENV) && origins.every(isBareLoopbackOrigin)
  const selection = { kind: MAILPIT_KIND, address, authOrigin, portalOrigin, mailpitOrigin }
  const result = valid ? selection : nullValue

  return result
}

const resolveResendSelection = ({ PATIENT_EMAIL_FROM_ADDRESS: address, RESEND_API_KEY }: EmailEnv) => ({
  kind: RESEND_KIND, address, apiKey: RESEND_API_KEY || undefinedApiKey, outboxReady: true,
})

const resolveSelection = {
  [MAILPIT_KIND]: resolveMailpitSelection,
  [RESEND_KIND]: resolveResendSelection,
}

function patientEmailConfig(env: EmailEnv = process.env) {
  const candidate = selectEmailTransport(env)
  const unavailable = candidate === null || !hasValidCredentials(env)

  if (unavailable) return nullValue

  const selection = resolveSelection[candidate](env)

  return selection
}

export default patientEmailConfig

// Validates patient email settings for the selected transport; an invalid tier or incomplete
// configuration has no fallback provider.
