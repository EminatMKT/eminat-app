import type { supabaseAdmin } from '@/shared/db/supabaseAdmin'
import { now } from '@/shared/utils/dates'
import { INVOICE_TABLE, JOB_COLUMN } from '@/server/sales-native/quickbooks/invoice-state/constants'
import type { JobStep } from '@/server/sales-native/quickbooks/invoice-state/types'

type Db = ReturnType<typeof supabaseAdmin>

/** Compare-and-set on the job state. False means another request owns the job. */
export default async function advanceJob(db: Db, jobId: string, step: JobStep) {
  const payload = { state: step.to, updated_at: now().toISOString() }
  const { data, error } = await db.from(INVOICE_TABLE.jobs).update(payload)
    .eq(JOB_COLUMN.id, jobId).eq(JOB_COLUMN.state, step.from)
    .select(JOB_COLUMN.id).maybeSingle()
  const advanced = !error && Boolean(data)

  return advanced
}

// Moves an invoice job from one state to the next, only if it is still in the expected state.
// It is the lock taken before any write to QuickBooks. A database error also returns false, so
// the caller stops instead of writing without the lock.
