import 'server-only'
import { supabaseAdmin } from '@/shared/db/supabaseAdmin'
import { EMC_ORGANIZATION_ID } from './quickbooks/connection'
import { complimentarySchemaReady } from './complimentary'

/**
 * Cron-only status sweep. `native_sales_complimentary_due` already performs the
 * ACTIVE -> EXPIRED transition (and its own audit-event insert) atomically, using
 * `FOR UPDATE SKIP LOCKED`, before it computes notification-candidate rows; calling
 * it again for the same benefits is a no-op because the transition only matches rows
 * still in `ACTIVE` status, so this worker is safe to invoke more than once.
 *
 * The candidate rows the RPC returns are for a reminder-email flow this app never
 * calls: patient notification categories were intentionally excluded here due to
 * vendor privacy restrictions. This worker only triggers the status transition and
 * never reads recipient data out of that array, by design.
 */
export async function expireComplimentaryBenefits() {
  if (!complimentarySchemaReady()) return { ok: true as const, skipped: 'SCHEMA_NOT_READY' as const }
  const { data, error } = await supabaseAdmin({ noStore: true }).rpc('native_sales_complimentary_due', {
    p_org: EMC_ORGANIZATION_ID,
  })
  if (error) throw new Error('COMPLIMENTARY_EXPIRATION_UNAVAILABLE')
  return { ok: true as const, dueForNotification: Array.isArray(data) ? data.length : 0 }
}
