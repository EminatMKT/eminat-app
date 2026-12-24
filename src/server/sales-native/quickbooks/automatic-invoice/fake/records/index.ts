import type {
  Contact,
  Customer,
  Stage,
} from '@/server/sales-native/quickbooks/automatic-invoice/fake/types'

const email = 'qa@example.com'

const selection = {
  opportunity_id: 'opportunity',
  plan: 'ESSENTIAL',
  membership_type: 'FAMILY',
  duration: 'MONTHLY',
  amount_cents: 19998,
}

const claimedJob = {
  ...selection,
  id: 'job',
  organization_id: 'emc',
  enrollment_intent_id: 'intent',
  patient_identity_id: 'patient',
  contact_id: 'contact',
  state: 'CLAIMED',
  qbo_customer_id: null,
  qbo_invoice_id: null,
  qbo_invoice_number: null,
  created_at: '2026-10-23T23:57:21Z',
}

const completeContact: Contact = {
  id: 'contact',
  first_name: 'QA',
  last_name: 'Patient',
  email,
  phone: '+13055550100',
  address: { street: '1 Main St', city: 'Miami', country: 'US' },
  do_not_email: false,
}

const fixedRows = {
  sales_patient_enrollment_intents: selection,
  sales_patient_agreement_acceptances: { id: 'acceptance' },
  sales_patient_identities: { contact_id: 'contact' },
}

const customerIds = { bound: '321', matched: '322', missing: '323' }
const bindings = { bound: { qbo_customer_id: customerIds.bound }, matched: null, missing: null }

function openRows(stage: Stage) {
  const job = { ...claimedJob }
  const contact = { ...completeContact }
  const changing = { sales_qbo_invoice_jobs: job, sales_contacts: contact }
  const rows = { ...fixedRows, ...changing, sales_qbo_customer_bindings: bindings[stage] }
  const opened = { contact, job, rows }

  return opened
}

export default function openRecords(stage: Stage) {
  const PrimaryEmailAddr = { Address: email }
  const customer: Customer = { Id: customerIds[stage], Active: true, PrimaryEmailAddr }
  const records = { ...openRows(stage), customer }

  return records
}

// Holds the synthetic patient, the CLAIMED job and the QuickBooks customer the invoice must use.
// Every stage has its own customer id, so an invoice sent to the wrong customer is visible.
