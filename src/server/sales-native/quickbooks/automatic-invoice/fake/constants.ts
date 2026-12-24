/** How the customer of the job starts in QuickBooks. */
export const STAGE = {
  bound: 'bound',
  matched: 'matched',
  missing: 'missing',
} as const

/** Provider writes, as they are named in the client and in the journal. */
export const PROVIDER_WRITE = {
  createCustomer: 'createCustomer',
  createInvoice: 'createInvoice',
} as const

export const FINISH_INVOICE_RPC = 'native_sales_qbo_finish_invoice'
