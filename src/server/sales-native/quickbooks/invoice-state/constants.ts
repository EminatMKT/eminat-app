/** States allowed by the CHECK constraint on `sales_qbo_invoice_jobs.state`. */
export const INVOICE_STATE = {
  CLAIMED: 'CLAIMED',
  PRECHECKING: 'PRECHECKING',
  CUSTOMER_WRITE_STARTED: 'CUSTOMER_WRITE_STARTED',
  CUSTOMER_LINKED: 'CUSTOMER_LINKED',
  INVOICE_WRITE_STARTED: 'INVOICE_WRITE_STARTED',
  INVOICE_CREATED: 'INVOICE_CREATED',
  LINKED: 'LINKED',
  NEEDS_REVIEW: 'NEEDS_REVIEW',
} as const

export type InvoiceState = (typeof INVOICE_STATE)[keyof typeof INVOICE_STATE]

/** Tables written while the customer of an invoice job is resolved. */
export const INVOICE_TABLE = {
  jobs: 'sales_qbo_invoice_jobs',
  customerBindings: 'sales_qbo_customer_bindings',
} as const

/** Job columns used by the compare-and-set updates. */
export const JOB_COLUMN = {
  id: 'id',
  state: 'state',
} as const

/** Error codes raised while the customer of an invoice job is resolved. */
export const CUSTOMER_ERROR = {
  duplicateReview: 'QBO_CUSTOMER_DUPLICATE_REVIEW',
  inactive: 'QBO_CUSTOMER_INACTIVE',
  writeLockFailed: 'QBO_CUSTOMER_WRITE_LOCK_FAILED',
  mismatch: 'QBO_CUSTOMER_MISMATCH',
  bindingConflict: 'QBO_CUSTOMER_BINDING_CONFLICT',
} as const
