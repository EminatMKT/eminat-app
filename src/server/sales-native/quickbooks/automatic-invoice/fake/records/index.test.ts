import { expect, it } from 'vitest'
import openRecords from '@/server/sales-native/quickbooks/automatic-invoice/fake/records'

const bindingLabel = 'gives a %s customer the id %s and the binding %j'
const freshLabel = 'gives each caller its own job and contact'
const bound = 'bound'
const claimed = 'CLAIMED'
const linked = 'LINKED'
const phone = '+13055550100'

it.each([
  [bound, '321', { qbo_customer_id: '321' }],
  ['matched', '322', null],
  ['missing', '323', null],
] as const)(bindingLabel, (stage, id, binding) => {
  const { contact, customer, rows } = openRecords(stage)

  expect(customer.Id).toBe(id)
  expect(customer.PrimaryEmailAddr.Address).toBe(contact.email)
  expect(rows.sales_qbo_customer_bindings).toEqual(binding)
})

it(freshLabel, () => {
  const first = openRecords(bound)
  const second = openRecords(bound)

  first.job.state = linked
  first.contact.phone = null

  expect(first.rows.sales_qbo_invoice_jobs).toBe(first.job)
  expect(second.job.state).toBe(claimed)
  expect(second.contact.phone).toBe(phone)
})
