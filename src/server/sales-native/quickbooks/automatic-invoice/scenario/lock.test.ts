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

const orderLabel = 'locks once, before every other write, for a %s customer'
const successLabel = "invoices customer '%s' once when the customer is '%s'"
const refusedLabel = 'stops without writing when the lock reports an error'
const stolenLabel = 'stops without writing when the job is already %s at the lock'
const togetherLabel = 'issues one invoice for two simultaneous calls with a %s customer'
const uncertainLabel = 'never repeats %s after an ambiguous failure'
const parkedLabel = 'leaves a job already in PRECHECKING alone, without provider access'
const lock = 'update:PRECHECKING'
const binding = 'insert:sales_qbo_customer_bindings'
const claimed = 'CLAIMED'
const prechecking = 'PRECHECKING'
const linked = 'LINKED'
const pending = { status: 'PENDING_RECONCILIATION' }
const ambiguous = 'synthetic ambiguous failure'
const failure = new Error(ambiguous)
const realmId = '123'
const accessToken = 'synthetic'
const { createCustomer, createInvoice } = PROVIDER_WRITE
const providerWrites = [createCustomer, createInvoice]
const stages = [STAGE.bound, STAGE.matched, STAGE.missing]
const takenStates = [prechecking, 'CUSTOMER_LINKED', linked]
const noWrites = { customers: 0, bindings: 0 }
const onlyBinding = { customers: 0, bindings: 1 }
const bothWrites = { customers: 1, bindings: 1 }

const successes = [
  ['321', STAGE.bound, noWrites],
  ['322', STAGE.matched, onlyBinding],
  ['323', STAGE.missing, bothWrites],
] as const

function invoiceFor(customerId: string) {
  const charge = { customerId, itemId: '7', amountCents: 19998 }
  const invoice = expect.objectContaining(charge)

  return invoice
}

function stealAtLock({ job, rpc }: World, state: string) {
  const stale = { data: [{ ...job }], error: null }

  job.state = state
  rpc.mockResolvedValueOnce(stale)
}

function expectOneIssued(results: unknown[]) {
  expect(results).toHaveLength(2)
  expect(results).toContainEqual(CREATED)
  expect(results).toContainEqual(pending)
}

it.each(stages)(orderLabel, async (stage) => {
  const { count, issue, job, journal } = openScenario(stage, boundary)

  await expect(issue()).resolves.toEqual(CREATED)
  expect(journal[0]).toBe(lock)
  expect(count(lock)).toBe(1)
  expect(job.state).toBe(linked)
})

it.each(successes)(successLabel, async (customerId, stage, writes) => {
  const { client, count, issue } = openScenario(stage, boundary)
  const invoice = invoiceFor(customerId)

  await expect(issue()).resolves.toEqual(CREATED)
  expect(count(createCustomer)).toBe(writes.customers)
  expect(count(binding)).toBe(writes.bindings)
  expect(count(createInvoice)).toBe(1)
  expect(client.createInvoice).toHaveBeenCalledWith(realmId, accessToken, invoice)
})

it(refusedLabel, async () => {
  const { faults, issue, job, journal } = openScenario(STAGE.missing, boundary)

  faults.set(lock, failure)

  await expect(issue()).resolves.toEqual(pending)
  expect(journal).toEqual([lock])
  expect(job.state).toBe(claimed)
})

it.each(takenStates)(stolenLabel, async (state) => {
  const scenario = openScenario(STAGE.missing, boundary)

  stealAtLock(scenario, state)

  await expect(scenario.issue()).resolves.toEqual(pending)
  expect(scenario.journal).toEqual([lock])
  expect(scenario.job.state).toBe(state)
})

it.each(stages)(togetherLabel, async (stage) => {
  const { count, issue, job } = openScenario(stage, boundary)
  const results = await Promise.all([issue(), issue()])

  expectOneIssued(results)
  expect(count(createInvoice)).toBe(1)
  expect(count(createCustomer)).toBeLessThanOrEqual(1)
  expect(job.state).toBe(linked)
})

it.each(providerWrites)(uncertainLabel, async (step) => {
  const { client, count, issue } = openScenario(STAGE.missing, boundary)
  const write = client[step].mockRejectedValueOnce(failure)

  await expect(issue()).rejects.toThrow(failure)
  await expect(issue()).resolves.toEqual(pending)
  await expect(issue()).resolves.toEqual(pending)
  expect(write).toHaveBeenCalledTimes(1)
  expect(count(lock)).toBe(1)
})

it(parkedLabel, async () => {
  const { connect, issue, job, journal } = openScenario(STAGE.missing, boundary)

  job.state = prechecking

  await expect(issue()).resolves.toEqual(pending)
  expect(connect).not.toHaveBeenCalled()
  expect(journal).toEqual([])
  expect(job.state).toBe(prechecking)
})
