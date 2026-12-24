/** Arguments of the patient who asks for the invoice: identity, intent and email. */
export const PATIENT = ['patient', 'intent', 'qa@example.com'] as const

/** What the patient gets back when the invoice is issued. */
export const CREATED = { status: 'INVOICE_CREATED', invoiceNumber: 'CS-1' } as const
