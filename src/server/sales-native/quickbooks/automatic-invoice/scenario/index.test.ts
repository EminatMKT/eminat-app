import { expect, it, vi } from 'vitest'
import { issuePatientQboInvoice } from '@/server/sales-native/quickbooks/automatic-invoice'
import { PROVIDER_WRITE, STAGE } from '../fake/constants'
import { CREATED } from './constants'
import openScenario from './index'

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

const issueLabel = 'issues the invoice against the world it opened'
const countLabel = 'counts how many times a write was attempted'
const linked = 'LINKED'
const unknownWrite = 'unknown'

it(issueLabel, async () => {
  const { connect, issue, job } = openScenario(STAGE.missing, boundary)

  await expect(issue()).resolves.toEqual(CREATED)
  expect(connect).toHaveBeenCalledTimes(1)
  expect(job.state).toBe(linked)
})

it(countLabel, () => {
  const { count, journal } = openScenario(STAGE.missing, boundary)

  journal.push(PROVIDER_WRITE.createInvoice, PROVIDER_WRITE.createInvoice)

  expect(count(PROVIDER_WRITE.createInvoice)).toBe(2)
  expect(count(unknownWrite)).toBe(0)
})
