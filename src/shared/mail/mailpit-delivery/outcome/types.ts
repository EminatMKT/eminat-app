import type { STATUS_FAILED, STATUS_SENT, STATUS_UNKNOWN } from '../constants'

type SentReceipt = { status: typeof STATUS_SENT; providerId: string }
type NoReceipt = { status: typeof STATUS_FAILED | typeof STATUS_UNKNOWN }

export type MailpitOutcome = SentReceipt | NoReceipt
