import type { MembershipType, Plan, SaleDuration } from '@/server/sales-native/pricing'
import type { FamilyInvoiceSnapshot } from '../family-invoice-lines'
import type { InvoiceState } from './constants'

export type JobStep = { from: InvoiceState; to: InvoiceState }

export type Job = FamilyInvoiceSnapshot & {
  id: string
  organization_id: string
  enrollment_intent_id: string
  patient_identity_id: string
  contact_id: string
  opportunity_id: string
  plan: Plan
  membership_type: MembershipType
  duration: SaleDuration
  amount_cents: number
  state: InvoiceState
  qbo_customer_id: string | null
  qbo_invoice_id: string | null
  qbo_invoice_number: string | null
  created_at: string
  purpose?: 'ENROLLMENT' | 'RENEWAL' | 'FAMILY_ADDITION'
}
