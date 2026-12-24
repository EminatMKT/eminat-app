import { expect, it } from 'vitest'
import { PROVIDER_WRITE, STAGE } from '../constants'
import openRecords from '../records'
import type { Ledger, Stage } from '../types'
import openClient from './index'

const searchLabel = 'finds the customer by email unless it is missing: %s, %i found'
const writeLabel = 'journals both provider writes in the order they are attempted'
const reuseLabel = 'always links the first invoice it issued'
const realmId = '123'
const accessToken = 'synthetic'
const writes = [PROVIDER_WRITE.createCustomer, PROVIDER_WRITE.createInvoice]
const input = { customerId: '323', itemId: '7', amountCents: 19998 }
const cheaper = { customerId: '323', itemId: '7', amountCents: 100 }
const expectedInvoice = {
  Id: '808',
  DocNumber: 'CS-1',
  CustomerRef: { value: '323' },
  TotalAmt: 199.98,
  Balance: 199.98,
}

function start(stage: Stage) {
  const ledger: Ledger = { journal: [], faults: new Map() }
  const { customer } = openRecords(stage)
  const client = openClient(customer, stage, ledger)
  const opened = { client, customer, ledger }

  return opened
}

it.each([
  [STAGE.bound, 1],
  [STAGE.matched, 1],
  [STAGE.missing, 0],
] as const)(searchLabel, async (stage, count) => {
  const { client } = start(stage)
  const found = await client.customersByEmail()

  expect(found).toHaveLength(count)
})

it(writeLabel, async () => {
  const { client, customer, ledger } = start(STAGE.missing)
  const created = await client.createCustomer()
  const invoice = await client.createInvoice(realmId, accessToken, input)

  expect(created).toBe(customer)
  expect(invoice).toMatchObject(expectedInvoice)
  expect(ledger.journal).toEqual(writes)
})

it(reuseLabel, async () => {
  const { client } = start(STAGE.missing)
  const first = await client.createInvoice(realmId, accessToken, input)

  await client.createInvoice(realmId, accessToken, cheaper)
  const linked = await client.invoiceWithLink()

  expect(linked).toBe(first)
})
