import { expect, it, vi } from 'vitest'
import { issuePatientQboInvoice } from '@/server/sales-native/quickbooks/automatic-invoice'
import { PROVIDER_WRITE, STAGE } from '../fake/constants'
import { CREATED } from './constants'
import openScenario from './index'
import type { World } from './types'

const hoisted = vi.hoisted(() => ({
  adminPath: '@/shared/db/supabaseAdmin',
  connectionPath: '@/server/sales-native/quickbooks/connection',
  deliveryPath: '@/server/sales-native/patient-email-delivery',
  boundary: { connect: vi.fn(), db: vi.fn(), email: vi.fn() },
}))
const boundary = { ...hoisted.boundary, requestInvoice: issuePatientQboInvoice }

vi.mock(hoisted.adminPath, () => ({ supabaseAdmin: hoisted.boundary.db }))
vi.mock(hoisted.connectionPath, () => ({
  EMC_ORGANIZATION_ID: 'emc',
  connectedQboReadAccess: hoisted.boundary.connect,
}))
vi.mock(hoisted.deliveryPath, () => ({ sendPatientInvoice: hoisted.boundary.email }))

const untouchedLabel = "leaves the job CLAIMED and writes nothing: '%s', '%s' customer, '%s'"
const resumedLabel = "completes on the next call: '%s', '%s' customer, '%s'"
const profileLabel = 'checks the claimed profile before any provider access'
const claimed = 'CLAIMED'
const linked = 'LINKED'
const profileRequired = 'PATIENT_PROFILE_COMPLETION_REQUIRED'
const incomplete = new Error(profileRequired)
const bindingRead = 'select:sales_qbo_customer_bindings'
const unavailable = 'QBO_CUSTOMER_BINDING_UNAVAILABLE'
const mismatch = 'QBO_CUSTOMER_BINDING_MISMATCH'
const duplicate = 'QBO_CUSTOMER_DUPLICATE_REVIEW'
const offline = 'synthetic read failure'
const failure = new Error(offline)
const otherCompany = { name: 'Other LLC', legalName: 'Other LLC' }
const taxedItem = { Id: '7', Taxable: true }
const otherEmail = { PrimaryEmailAddr: { Address: 'other@example.com' } }
const inactive = { Active: false }

function deactivate({ client, customer }: World) {
  const deactivated = { ...customer, ...inactive }

  client.customer.mockResolvedValueOnce(deactivated)
}

function changeEmail({ client, customer }: World) {
  const changed = { ...customer, ...otherEmail }

  client.customer.mockResolvedValueOnce(changed)
}

function findTwo({ client, customer }: World) {
  const matches = [customer, customer]

  client.customersByEmail.mockResolvedValueOnce(matches)
}

function findInactive({ client, customer }: World) {
  const matches = [{ ...customer, ...inactive }]

  client.customersByEmail.mockResolvedValueOnce(matches)
}

const plans = {
  'provider access': ({ connect }: World) => connect.mockRejectedValueOnce(failure),
  companyInfo: ({ client }: World) => client.companyInfo.mockRejectedValueOnce(failure),
  itemByName: ({ client }: World) => client.itemByName.mockRejectedValueOnce(failure),
  customer: ({ client }: World) => client.customer.mockRejectedValueOnce(failure),
  customersByEmail: ({ client }: World) => client.customersByEmail.mockRejectedValueOnce(failure),
  'binding read': ({ faults }: World) => faults.set(bindingRead, failure),
  'other company': ({ client }: World) => client.companyInfo.mockResolvedValueOnce(otherCompany),
  'taxed item': ({ client }: World) => client.itemByName.mockResolvedValueOnce(taxedItem),
  'inactive binding': deactivate,
  'other email': changeEmail,
  'two matches': findTwo,
  'one match': findInactive,
}

const failures = [
  ['provider access', STAGE.missing, offline],
  ['companyInfo', STAGE.missing, offline],
  ['itemByName', STAGE.missing, offline],
  ['customer', STAGE.bound, offline],
  ['customersByEmail', STAGE.missing, offline],
  ['binding read', STAGE.bound, unavailable],
  ['other company', STAGE.missing, 'QBO_COMPANY_MISMATCH'],
  ['taxed item', STAGE.missing, 'QBO_ITEM_TAX_MISMATCH'],
  ['inactive binding', STAGE.bound, mismatch],
  ['other email', STAGE.bound, mismatch],
  ['two matches', STAGE.matched, duplicate],
  ['one match', STAGE.matched, 'QBO_CUSTOMER_INACTIVE'],
] as const

function openFailing(step: keyof typeof plans, stage: Parameters<typeof openScenario>[0]) {
  const scenario = openScenario(stage, boundary)
  const failing = { ...scenario, original: { ...scenario.job } }

  plans[step](scenario)

  return failing
}

function losePhoneAtClaim({ contact, job, rpc }: World) {
  const claim = async () => {
    contact.phone = null
    const reply = { data: [{ ...job }], error: null }

    return reply
  }

  rpc.mockImplementationOnce(claim)
}

it.each(failures)(untouchedLabel, async (step, stage, error) => {
  const { issue, job, journal, original } = openFailing(step, stage)
  const expected = new Error(error)

  await expect(issue()).rejects.toThrow(expected)
  expect(job.state).toBe(claimed)
  expect(job).toEqual(original)
  expect(journal).toEqual([])
})

it.each(failures)(resumedLabel, async (step, stage, error) => {
  const { count, issue, job } = openFailing(step, stage)
  const expected = new Error(error)

  await expect(issue()).rejects.toThrow(expected)
  await expect(issue()).resolves.toEqual(CREATED)
  expect(job.state).toBe(linked)
  expect(count(PROVIDER_WRITE.createInvoice)).toBe(1)
})

it(profileLabel, async () => {
  const scenario = openScenario(STAGE.missing, boundary)

  losePhoneAtClaim(scenario)

  await expect(scenario.issue()).rejects.toThrow(incomplete)
  expect(scenario.connect).not.toHaveBeenCalled()
  expect(scenario.journal).toEqual([])
  expect(scenario.job.state).toBe(claimed)
})
