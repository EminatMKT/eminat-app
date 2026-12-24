import { expect, it } from 'vitest'
import { FINISH_INVOICE_RPC, STAGE } from './constants'
import openWorld from './index'

const { missing } = STAGE
const claimLabel = 'claims a snapshot that later changes to the job do not touch'
const finishLabel = 'links the job when the invoice is finished'
const createLabel = 'journals each provider write and returns the created invoice with its link'
const stageLabel = 'starts a %s customer with %i customers and binding %j'
const claimRpc = 'native_sales_qbo_claim_invoice'
const bindingTable = 'sales_qbo_customer_bindings'
const claimed = 'CLAIMED'
const linked = 'LINKED'
const realmId = '123'
const accessToken = 'synthetic'
const writes = ['createCustomer', 'createInvoice']
const input = { customerId: '323', itemId: '7', amountCents: 19998 }
const expectedInvoice = { CustomerRef: { value: input.customerId }, TotalAmt: 199.98 }

it(claimLabel, async () => {
  const { job, journal, rpc } = openWorld(missing)
  const { data } = await rpc(claimRpc)
  const snapshot = { id: job.id, state: claimed }

  job.state = linked

  expect(data).toMatchObject([snapshot])
  expect(journal).toEqual([])
})

it(finishLabel, async () => {
  const { job, rpc } = openWorld(missing)

  await rpc(FINISH_INVOICE_RPC)

  expect(job.state).toBe(linked)
})

it(createLabel, async () => {
  const { client, journal } = openWorld(missing)
  const customer = await client.createCustomer()
  const invoice = await client.createInvoice(realmId, accessToken, input)
  const linkedInvoice = await client.invoiceWithLink()

  expect(customer.Id).toBe(input.customerId)
  expect(invoice).toMatchObject(expectedInvoice)
  expect(linkedInvoice).toEqual(invoice)
  expect(journal).toEqual(writes)
})

it.each([
  ['bound', 1, { qbo_customer_id: '321' }],
  ['matched', 1, null],
  [missing, 0, null],
] as const)(stageLabel, async (stage, count, binding) => {
  const { client, from } = openWorld(stage)
  const customers = await client.customersByEmail()
  const { data } = await from(bindingTable).maybeSingle()

  expect(customers).toHaveLength(count)
  expect(data).toEqual(binding)
})
