import { isLocalAppEnv } from '@/shared/db/env.client'
import { MAILPIT_KIND, RESEND_KIND } from './constants'

const noTransport: null = null

export default function selectEmailTransport(env: Record<string, string | undefined>) {
  const isLocal = isLocalAppEnv(env)

  if (isLocal === null) return noTransport

  const kind = isLocal ? MAILPIT_KIND : RESEND_KIND

  return kind
}

// Selects a transport candidate by app tier only. Callers still decide whether their
// message may use that transport and whether its delivery settings are complete.
