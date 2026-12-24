export type Row = Record<string, unknown>

export type Failure = { message: string }

export type Filter = (row: Row) => boolean

export type Reply = { data: Row | null; error: Failure | null }

/** Attempted writes in order, and the one-time faults planned by a test. */
export type Ledger = { journal: string[]; faults: Map<string, Failure> }

export type Source = { table: string; row: Row | null; ledger: Ledger }

export type Stage = 'bound' | 'matched' | 'missing'

export type EmailAddress = { Address: string }

export type Customer = { Id: string; Active: boolean; PrimaryEmailAddr: EmailAddress }

export type Contact = Row & { email: string; phone: string | null }

export type InvoiceInput = { customerId: string; itemId: string; amountCents: number }
