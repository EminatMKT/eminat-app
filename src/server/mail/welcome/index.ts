import { Resend } from 'resend'
import { serverEnv, clientEnv } from '@/server/db'
import { ADMIN_ERRORS } from '@/shared/errors'
import { MAIL_FROM, MARKETING_COORDINATOR_EMAIL } from '@/shared/constants/contacts'
import selectEmailTransport from '@/shared/mail/select-email-transport'
import { RESEND_KIND } from '@/shared/mail/select-email-transport/constants'
import WELCOME_COPY from './copy'
import buildWelcomeEmail from './html'
import type { WelcomeArgs } from './types'

/** Sends the new person their temporary credentials; answers a warning for the admin, or `null`. */
export default async function sendWelcomeEmail(args: WelcomeArgs): Promise<string | null> {
  try {
    const { RESEND_API_KEY } = serverEnv
    if (!RESEND_API_KEY) return ADMIN_ERRORS.emailMissingKey
    const candidate = selectEmailTransport(clientEnv)
    const resendUnavailable = candidate !== RESEND_KIND

    // The recipient is a real corporate inbox and the password travels in the body.
    if (resendUnavailable) {
      const warning = ADMIN_ERRORS.emailNotProduction(clientEnv.NEXT_PUBLIC_APP_ENV)

      return warning
    }
    const message = {
      from: MAIL_FROM,
      to: args.email,
      cc: MARKETING_COORDINATOR_EMAIL,
      subject: WELCOME_COPY.subject,
      html: buildWelcomeEmail(args),
    }
    const { error } = await new Resend(RESEND_API_KEY).emails.send(message)
    return error ? ADMIN_ERRORS.emailFailed(error.message) : null
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : ''
    return ADMIN_ERRORS.emailFailed(detail || ADMIN_ERRORS.emailUnknownError)
  }
}

// Best effort by design: the user already exists when this runs, so a failure is a warning the
// admin sees (CredentialsPanel appends `admin.shareManually`), never a failed request.
