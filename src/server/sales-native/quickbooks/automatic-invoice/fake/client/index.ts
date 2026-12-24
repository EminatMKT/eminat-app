import { vi } from 'vitest'
import { PROVIDER_WRITE, STAGE } from '../constants'
import type {
  Customer,
  InvoiceInput,
  Ledger,
  Stage,
} from '../types'

type Invoice = ReturnType<typeof makeInvoice>

const hostedUrl = 'https://connect.intuit.com/t/qa-link'
const company = { name: 'Eminat Medical Center LLC', legalName: 'Eminat Medical Center LLC' }
const item = { Id: '7', Taxable: false }
const issuedIds = { Id: '808', DocNumber: 'CS-1', InvoiceLink: hostedUrl }

function makeLine({ itemId, amountCents }: InvoiceInput) {
  const Amount = amountCents / 100
  const SalesItemLineDetail = { ItemRef: { value: itemId }, Qty: 1 }
  const line = { Amount, DetailType: 'SalesItemLineDetail', SalesItemLineDetail }

  return line
}

function makeInvoice(input: InvoiceInput) {
  const line = makeLine(input)
  const content = { CustomerRef: { value: input.customerId }, Line: [line] }
  const totals = { TotalAmt: line.Amount, Balance: line.Amount }
  const invoice = { ...issuedIds, ...content, ...totals }

  return invoice
}

function openReads(customer: Customer, found: Customer[]) {
  const reads = {
    companyInfo: vi.fn(async () => company),
    itemByName: vi.fn(async () => item),
    customer: vi.fn(async () => customer),
    customersByEmail: vi.fn(async () => found),
  }

  return reads
}

function openCreateCustomer(customer: Customer, { journal }: Ledger) {
  const create = async () => {
    journal.push(PROVIDER_WRITE.createCustomer)

    return customer
  }
  const createCustomer = vi.fn(create)

  return createCustomer
}

function issueInvoice(issued: Invoice[], { journal }: Ledger, input: InvoiceInput) {
  const invoice = makeInvoice(input)

  journal.push(PROVIDER_WRITE.createInvoice)
  issued.push(invoice)

  return invoice
}

function openInvoices(ledger: Ledger) {
  const issued: Invoice[] = []
  const create = async (_realm: string, _token: string, input: InvoiceInput) =>
    issueInvoice(issued, ledger, input)
  const createInvoice = vi.fn(create)
  const invoices = { createInvoice, invoiceWithLink: vi.fn(async () => issued[0]) }

  return invoices
}

export default function openClient(customer: Customer, stage: Stage, ledger: Ledger) {
  const found = stage === STAGE.missing ? [] : [customer]
  const createCustomer = openCreateCustomer(customer, ledger)
  const client = { ...openReads(customer, found), ...openInvoices(ledger), createCustomer }

  return client
}

// Stands in for the QuickBooks client. Reads answer with the company, the item and the customer
// that let an invoice through. The two writes are listed in the journal when they are attempted.
// Every method is a plain mock, so a test makes one fail with `mockRejectedValueOnce`.
